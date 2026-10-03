import { appliquerDistant, enAttenteDEnvoi, marquerEnvoye } from '../db/depot'
import { bd } from '../db/schema'
import type { Enfant, Note } from '../db/types'
import { chiffrer, dechiffrer, type Enveloppe } from './crypto'

/**
 * Synchronisation chiffrée — §6.1.
 *
 * IndexedDB reste la source de vérité ; le serveur n'est qu'un miroir. Tout
 * part chiffré, tout revient chiffré, et le déchiffrement n'a lieu qu'ici, sur
 * l'appareil. Le serveur compare des dates et recopie des octets : il ne sait
 * pas ce qu'il stocke.
 *
 * Résolution de conflit au dernier écrit gagnant, sur `modifieLe`. Le volume est
 * minuscule — six enfants, quelques milliers de notes — et l'utilisatrice est
 * seule : inutile d'aller chercher plus subtil.
 */

const CLE_HORODATAGE = 'sync:horodatage'

export type EnveloppeReseau = {
  id: string
  type: 'enfants' | 'notes'
  modifieLe: string
  supprimeLe: string | null
  ciphertext: string
  iv: string
}

export type Resultat = {
  envoyes: number
  recus: number
  horodatage: string
}

export class ErreurSynchronisation extends Error {}

/**
 * Le serveur ne reconnaît plus le jeton.
 *
 * Distincte parce qu'elle appelle une conduite différente de toutes les autres :
 * il ne s'agit pas de réessayer plus tard, mais d'aller rechercher un jeton. Un
 * jeton ne périme pas de lui-même — mais il disparaît quand un autre appareil se
 * déconnecte, et il ne désignait aucun compte pour les appareils d'avant le
 * passage au multi-compte. Sans ce cas à part, ces appareils restaient muets
 * pour toujours sur un « Non autorisé. » que personne ne pouvait interpréter.
 */
export class ErreurAuthentification extends ErreurSynchronisation {}

function entetes(jeton: string): HeadersInit {
  return { authorization: `Bearer ${jeton}`, 'content-type': 'application/json' }
}

async function lire(reponse: Response): Promise<unknown> {
  const corps = await reponse.json().catch(() => null)
  if (!reponse.ok) {
    const message = (corps as { erreur?: unknown } | null)?.erreur
    const texte =
      typeof message === 'string'
        ? message
        : 'Synchronisation impossible, vos notes sont enregistrées sur cet appareil.'
    if (reponse.status === 401) throw new ErreurAuthentification(texte)
    throw new ErreurSynchronisation(texte)
  }
  return corps
}

export async function derniereSynchro(): Promise<string | null> {
  const reglage = await bd.reglages.get(CLE_HORODATAGE)
  return typeof reglage?.valeur === 'string' ? reglage.valeur : null
}

/** Une passe complète : on envoie ce qui a changé ici, on reçoit le reste. */
export async function synchroniser(cle: CryptoKey, jeton: string): Promise<Resultat> {
  const envoyes = await pousser(cle, jeton)
  const { recus, horodatage } = await tirer(cle, jeton)
  await bd.reglages.put({ cle: CLE_HORODATAGE, valeur: horodatage })
  return { envoyes, recus, horodatage }
}

async function pousser(cle: CryptoKey, jeton: string): Promise<number> {
  const traces = await enAttenteDEnvoi()
  if (traces.length === 0) return 0

  const enveloppes: EnveloppeReseau[] = []
  for (const trace of traces) {
    if (trace.supprimeLe) {
      // Pierre tombale : rien à chiffrer, mais la ligne doit exister côté serveur
      // pour que la suppression se propage au lieu de se faire écraser (§6.1).
      enveloppes.push({
        id: trace.cle,
        type: trace.table,
        modifieLe: trace.modifieLe,
        supprimeLe: trace.supprimeLe,
        ciphertext: '',
        iv: '',
      })
      continue
    }

    const valeur =
      trace.table === 'enfants' ? await bd.enfants.get(trace.id) : await bd.notes.get(trace.id)
    if (!valeur) continue

    const scelle = await chiffrer(cle, valeur)
    enveloppes.push({
      id: trace.cle,
      type: trace.table,
      modifieLe: trace.modifieLe,
      supprimeLe: null,
      ...scelle,
    })
  }

  if (enveloppes.length === 0) return 0

  let reponse: Response
  try {
    reponse = await fetch('/api/sync', {
      method: 'POST',
      headers: entetes(jeton),
      body: JSON.stringify({ enregistrements: enveloppes }),
    })
  } catch {
    throw new ErreurSynchronisation(
      'Synchronisation impossible, vos notes sont enregistrées sur cet appareil. Nouvelle tentative dans une minute.',
    )
  }

  await lire(reponse)
  await marquerEnvoye(enveloppes.map((e) => e.id))
  return enveloppes.length
}

async function tirer(cle: CryptoKey, jeton: string): Promise<{ recus: number; horodatage: string }> {
  const depuis = await derniereSynchro()
  const url = depuis ? `/api/sync?depuis=${encodeURIComponent(depuis)}` : '/api/sync'

  let reponse: Response
  try {
    reponse = await fetch(url, { headers: entetes(jeton) })
  } catch {
    throw new ErreurSynchronisation(
      'Synchronisation impossible, vos notes sont enregistrées sur cet appareil. Nouvelle tentative dans une minute.',
    )
  }

  const corps = (await lire(reponse)) as {
    enregistrements?: EnveloppeReseau[]
    horodatage?: string
  }
  const distants = corps.enregistrements ?? []
  const horodatage = corps.horodatage ?? new Date().toISOString()

  let recus = 0
  for (const distant of distants) {
    const local = await bd.suivi.get(distant.id)
    // Dernier écrit gagnant : ce qui est plus ancien ici ne remplace rien.
    if (local && local.modifieLe >= distant.modifieLe) continue

    const [table, ...reste] = distant.id.split(':')
    const id = reste.join(':')
    if ((table !== 'enfants' && table !== 'notes') || id === '') continue

    if (distant.supprimeLe) {
      await appliquerDistant(table, id, distant.modifieLe, null)
    } else {
      const valeur = await dechiffrer<Enfant | Note>(cle, {
        ciphertext: distant.ciphertext,
        iv: distant.iv,
      } satisfies Enveloppe)
      await appliquerDistant(table, id, distant.modifieLe, valeur)
    }
    recus += 1
  }

  return { recus, horodatage }
}

/** Remet le curseur à zéro : la prochaine passe retire tout depuis l'origine. */
export async function oublierHorodatage(): Promise<void> {
  await bd.reglages.delete(CLE_HORODATAGE)
}
