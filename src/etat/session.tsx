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
import { derivierCles, depuisBase64, nouveauSel, versBase64, type Cles } from '../lib/crypto'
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

  activer: (phrase: string, memoriser: boolean) => Promise<void>
  deverrouiller: (phrase: string, memoriser: boolean) => Promise<void>
  verrouiller: () => Promise<void>
  oublierSurCetAppareil: () => Promise<void>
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
      if (cleStockee) setCles({ chiffrement: cleStockee, motDePasseAuth: '' })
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

  const echangerJeton = useCallback(async (chemin: string, motDePasseAuth: string) => {
    const reponse = await fetch(chemin, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ motDePasseAuth }),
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

  const activer = useCallback(
    async (phrase: string, garder: boolean) => {
      const nouveau = nouveauSel()
      const nouvelles = await derivierCles(phrase, nouveau)
      const jetonNeuf = await echangerJeton('/api/compte', nouvelles.motDePasseAuth)

      await bd.reglages.put({ cle: CLE_SEL, valeur: versBase64(nouveau) })
      await bd.reglages.put({ cle: CLE_JETON, valeur: jetonNeuf })
      await memoriser(nouvelles, garder)

      setSel(nouveau)
      setCles(nouvelles)
      setJeton(jetonNeuf)
      setConfiguree(true)
    },
    [echangerJeton, memoriser],
  )

  const deverrouiller = useCallback(
    async (phrase: string, garder: boolean) => {
      const selCourant = sel ?? depuisBase64((await lireReglage<string>(CLE_SEL)) ?? '')
      const nouvelles = await derivierCles(phrase, selCourant)
      const jetonNeuf = await echangerJeton('/api/session', nouvelles.motDePasseAuth)

      await bd.reglages.put({ cle: CLE_JETON, valeur: jetonNeuf })
      await memoriser(nouvelles, garder)

      setCles(nouvelles)
      setJeton(jetonNeuf)
      setSel(selCourant)
    },
    [sel, echangerJeton, memoriser],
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
      deverrouiller,
      verrouiller,
      oublierSurCetAppareil,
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
      deverrouiller,
      verrouiller,
      oublierSurCetAppareil,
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
