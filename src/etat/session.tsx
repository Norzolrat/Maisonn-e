import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { nombreEnAttente } from '../db/depot'
import { bd } from '../db/schema'
import { derivierCles, depuisBase64, selDepuisPhrase, versBase64, type Cles } from '../lib/crypto'
import { genererPhrase, normaliserPhrase } from '../lib/phraseSecrete'
import {
  derniereSynchro,
  ErreurSynchronisation,
  oublierHorodatage,
  synchroniser,
} from '../lib/synchronisation'

/**
 * État de la synchronisation — §6.1.
 *
 * **La phrase secrète est facultative et ne commande que la synchronisation.**
 * Sans elle, l'application reste entièrement locale, ce qu'elle doit savoir faire
 * de toute façon (§2, local-first). L'activer, c'est accepter qu'un miroir
 * chiffré existe sur le serveur — jamais autre chose.
 *
 * La clé vit en mémoire pour la session. Elle n'est écrite dans IndexedDB que si
 * l'utilisatrice coche « rester connectée sur cet appareil ».
 */

const CLE_SEL = 'sync:sel'
const CLE_JETON = 'sync:jeton'
const CLE_MEMOIRE = 'sync:cle'
const INTERVALLE_MS = 60_000

export type EtatSynchro = {
  /** Une phrase secrète a été configurée sur cet appareil. */
  configuree: boolean
  /** La clé est en mémoire : la synchronisation peut tourner. */
  deverrouillee: boolean
  cles: Cles | null
  sel: Uint8Array | null
  enCours: boolean
  derniere: string | null
  enAttente: number
  erreur: string | null

  /**
   * Met les données en ligne pour la première fois. Rend la phrase tirée au
   * sort : c'est le seul moment où elle est connue de l'application, et le seul
   * où l'utilisatrice peut la noter.
   */
  activer: (memoriser: boolean) => Promise<string>
  /**
   * Rejoint un compte existant depuis n'importe quel appareil, la phrase seule
   * suffisant à retrouver le sel puis les clés.
   */
  rejoindre: (phrase: string, memoriser: boolean) => Promise<void>
  deverrouiller: (phrase: string, memoriser: boolean) => Promise<void>
  verrouiller: () => Promise<void>
  oublierSurCetAppareil: () => Promise<void>
  /**
   * Vide cet appareil : enfants, notes, rapports, phrase et registre de
   * synchronisation. Le miroir chiffré, lui, n'est pas touché — réentrer la
   * phrase ailleurs ramène tout.
   */
  effacerCetAppareil: () => Promise<void>
  /**
   * Efface le miroir **puis** cet appareil. Irréversible : plus rien, nulle
   * part, et la phrase ne ramène plus rien.
   */
  effacerPartout: () => Promise<void>
  synchroniserMaintenant: () => Promise<void>
  adopter: (cles: Cles, sel: Uint8Array, memoriser: boolean) => Promise<void>
}

const Contexte = createContext<EtatSynchro | null>(null)

async function lireReglage<T>(cle: string): Promise<T | undefined> {
  const reglage = await bd.reglages.get(cle)
  return reglage?.valeur as T | undefined
}

export function FournisseurSession({ children }: { children: ReactNode }) {
  const [cles, setCles] = useState<Cles | null>(null)
  const [sel, setSel] = useState<Uint8Array | null>(null)
  const [jeton, setJeton] = useState<string | null>(null)
  const [configuree, setConfiguree] = useState(false)
  const [enCours, setEnCours] = useState(false)
  const [derniere, setDerniere] = useState<string | null>(null)
  // Observé plutôt que compté à la main : `bd.on('changes')` demanderait
  // l'extension dexie-observable, alors que useLiveQuery suit déjà la table.
  const enAttente = useLiveQuery(() => nombreEnAttente(), [], 0)
  const [erreur, setErreur] = useState<string | null>(null)
  const enVol = useRef(false)

  // Reprise au démarrage : sel, jeton, et la clé si elle a été mémorisée.
  useEffect(() => {
    let annule = false
    void (async () => {
      const selStocke = await lireReglage<string>(CLE_SEL)
      const jetonStocke = await lireReglage<string>(CLE_JETON)
      const cleStockee = await lireReglage<CryptoKey>(CLE_MEMOIRE)
      const horodatage = await derniereSynchro()
      if (annule) return

      setConfiguree(typeof selStocke === 'string')
      if (typeof selStocke === 'string') setSel(depuisBase64(selStocke))
      if (typeof jetonStocke === 'string') setJeton(jetonStocke)
      // Reprise sans la phrase : la clé suffit à déchiffrer, et le jeton déjà
      // obtenu suffit à parler au serveur. Ni le secret d'authentification ni
      // l'identifiant n'ont à être conservés — les redériver demanderait la
      // phrase, et les écrire les mettrait au repos sur l'appareil pour rien.
      if (cleStockee) setCles({ chiffrement: cleStockee, motDePasseAuth: '', identifiant: '' })
      setDerniere(horodatage)
    })()
    return () => {
      annule = true
    }
  }, [])

  const synchroniserMaintenant = useCallback(async () => {
    if (!cles || !jeton || enVol.current) return
    enVol.current = true
    setEnCours(true)
    setErreur(null)
    try {
      const resultat = await synchroniser(cles.chiffrement, jeton)
      setDerniere(resultat.horodatage)
    } catch (e) {
      setErreur(
        e instanceof ErreurSynchronisation
          ? e.message
          : 'Synchronisation impossible, vos notes sont enregistrées sur cet appareil.',
      )
    } finally {
      enVol.current = false
      setEnCours(false)
    }
  }, [cles, jeton])

  // À l'ouverture, puis toutes les 60 secondes si en ligne (§6.1).
  useEffect(() => {
    if (!cles || !jeton) return
    void synchroniserMaintenant()
    const tic = setInterval(() => {
      if (navigator.onLine !== false) void synchroniserMaintenant()
    }, INTERVALLE_MS)
    return () => clearInterval(tic)
  }, [cles, jeton, synchroniserMaintenant])

  const memoriser = useCallback(async (nouvelles: Cles, garder: boolean) => {
    if (garder) {
      try {
        // IndexedDB sait stocker une CryptoKey non extractible : la clé reste
        // inutilisable ailleurs, mais l'appareil n'a plus à redemander la phrase.
        await bd.reglages.put({ cle: CLE_MEMOIRE, valeur: nouvelles.chiffrement })
      } catch {
        // Navigateur qui refuse de sérialiser une clé : on continue en mémoire.
      }
    } else {
      await bd.reglages.delete(CLE_MEMOIRE)
    }
  }, [])

  const echangerJeton = useCallback(async (chemin: string, cles: Cles) => {
    const reponse = await fetch(chemin, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // L'identifiant dit **quel** compte, le secret prouve que c'est le sien.
      // Le serveur en héberge plusieurs et ne peut pas rehacher le secret contre
      // chacun d'eux pour trouver le bon (§6.1).
      body: JSON.stringify({ identifiant: cles.identifiant, motDePasseAuth: cles.motDePasseAuth }),
    }).catch(() => null)

    if (!reponse) {
      throw new Error('Le serveur de synchronisation est injoignable.')
    }
    const corps = (await reponse.json().catch(() => null)) as { jeton?: string; erreur?: string } | null
    if (!reponse.ok || typeof corps?.jeton !== 'string') {
      throw new Error(corps?.erreur ?? 'Connexion impossible.')
    }
    return corps.jeton
  }, [])

  /**
   * Ouvre la session pour une phrase donnée, que le compte soit à créer ou déjà
   * là. Le sel se déduit de la phrase : c'est ce qui rend la reprise possible
   * sur un appareil qui ne sait rien du premier.
   */
  const ouvrirAvec = useCallback(
    async (phrase: string, chemin: string, garder: boolean) => {
      const selDerive = await selDepuisPhrase(phrase)
      const nouvelles = await derivierCles(phrase, selDerive)
      const jetonNeuf = await echangerJeton(chemin, nouvelles)

      await bd.reglages.put({ cle: CLE_SEL, valeur: versBase64(selDerive) })
      await bd.reglages.put({ cle: CLE_JETON, valeur: jetonNeuf })
      await memoriser(nouvelles, garder)

      setSel(selDerive)
      setCles(nouvelles)
      setJeton(jetonNeuf)
      setConfiguree(true)
    },
    [echangerJeton, memoriser],
  )

  const activer = useCallback(
    async (garder: boolean) => {
      // Tirée au sort, jamais choisie : c'est ce qui garantit les 63 bits sur
      // lesquels repose le serveur aveugle du §2.
      const phrase = genererPhrase()
      await ouvrirAvec(phrase, '/api/compte', garder)
      return phrase
    },
    [ouvrirAvec],
  )

  const rejoindre = useCallback(
    async (phrase: string, garder: boolean) => {
      await ouvrirAvec(normaliserPhrase(phrase), '/api/session', garder)
    },
    [ouvrirAvec],
  )

  const deverrouiller = useCallback(
    async (phrase: string, garder: boolean) => {
      await ouvrirAvec(normaliserPhrase(phrase), '/api/session', garder)
    },
    [ouvrirAvec],
  )

  /** Après une restauration : on adopte les clés du fichier sans redemander la phrase. */
  const adopter = useCallback(
    async (nouvelles: Cles, nouveauxSels: Uint8Array, garder: boolean) => {
      await bd.reglages.put({ cle: CLE_SEL, valeur: versBase64(nouveauxSels) })
      await memoriser(nouvelles, garder)
      setSel(nouveauxSels)
      setCles(nouvelles)
      setConfiguree(true)
    },
    [memoriser],
  )

  const verrouiller = useCallback(async () => {
    await bd.reglages.delete(CLE_MEMOIRE)
    setCles(null)
  }, [])

  const oublierSurCetAppareil = useCallback(async () => {
    await bd.reglages.delete(CLE_MEMOIRE)
    await bd.reglages.delete(CLE_JETON)
    await bd.reglages.delete(CLE_SEL)
    await oublierHorodatage()
    setCles(null)
    setJeton(null)
    setSel(null)
    setConfiguree(false)
    setDerniere(null)
  }, [])

  /**
   * Efface les données locales. Ne demande aucune session : c'est le cas
   * courant, une utilisatrice qui n'a jamais activé la synchronisation.
   */
  const effacerCetAppareil = useCallback(async () => {
    await bd.transaction(
      'rw',
      bd.enfants,
      bd.notes,
      bd.rapports,
      bd.reglages,
      bd.suivi,
      async () => {
        await bd.enfants.clear()
        await bd.notes.clear()
        await bd.rapports.clear()
        // `reglages` porte la phrase mémorisée, le sel et le jeton : les laisser
        // ferait redémarrer l'application sur un compte dont plus rien ne reste.
        await bd.reglages.clear()
        await bd.suivi.clear()
      },
    )

    setCles(null)
    setJeton(null)
    setSel(null)
    setConfiguree(false)
    setDerniere(null)
    setErreur(null)
  }, [])

  const effacerPartout = useCallback(async () => {
    if (!jeton) throw new Error("Aucune synchronisation active : il n'y a rien à effacer en ligne.")

    const reponse = await fetch('/api/compte', {
      method: 'DELETE',
      headers: { authorization: `Bearer ${jeton}` },
    }).catch(() => null)

    if (!reponse?.ok) {
      // On n'efface pas l'appareil quand le serveur n'a pas répondu : ce serait
      // perdre la seule copie encore lisible tout en laissant le miroir debout.
      throw new Error(
        'Le serveur est injoignable : rien n’a été effacé. Vos données sont intactes.',
      )
    }

    await effacerCetAppareil()
  }, [jeton, effacerCetAppareil])

  const valeur = useMemo<EtatSynchro>(
    () => ({
      configuree,
      deverrouillee: cles !== null,
      cles,
      sel,
      enCours,
      derniere,
      enAttente,
      erreur,
      activer,
      rejoindre,
      deverrouiller,
      verrouiller,
      oublierSurCetAppareil,
      effacerCetAppareil,
      effacerPartout,
      synchroniserMaintenant,
      adopter,
    }),
    [
      configuree,
      cles,
      sel,
      enCours,
      derniere,
      enAttente,
      erreur,
      activer,
      rejoindre,
      deverrouiller,
      verrouiller,
      oublierSurCetAppareil,
      effacerCetAppareil,
      effacerPartout,
      synchroniserMaintenant,
      adopter,
    ],
  )

  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>
}

export function useSession(): EtatSynchro {
  const session = useContext(Contexte)
  if (!session) throw new Error('useSession doit être utilisé dans FournisseurSession')
  return session
}
