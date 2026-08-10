import { appliquerDistant } from '../db/depot'
import { bd } from '../db/schema'
import type { Enfant, Note } from '../db/types'
import {
  chiffrer,
  dechiffrer,
  depuisBase64,
  derivierCles,
  versBase64,
  type Cles,
} from './crypto'
import { telecharger } from './export'

/**
 * Sauvegarde chiffrée exportable — §5.5 et §6.1.
 *
 * Le §6.1 demande de prévoir explicitement le cas de la phrase secrète oubliée :
 * les données sont alors irrécupérables, par construction. Ce fichier est la
 * seule parade, et il répond aussi au changement d'appareil — il porte le sel,
 * sans lequel la même phrase ne redonnerait pas la même clé.
 *
 * Le contenu est chiffré : le fichier peut être posé sur une clé USB ou un
 * disque externe sans que personne ne puisse le lire.
 */

export const FORMAT = 'maisonnee-sauvegarde'
/** L'application s'est d'abord appelée Cahier : ses sauvegardes restent lisibles. */
const FORMATS_ACCEPTES = [FORMAT, 'cahier-sauvegarde']

export type Sauvegarde = {
  format: typeof FORMAT
  version: 1
  creeLe: string
  /** Public par nature, et indispensable pour redériver la clé ailleurs. */
  sel: string
  enregistrements: Array<{
    id: string
    type: 'enfants' | 'notes'
    modifieLe: string
    ciphertext: string
    iv: string
  }>
}

export async function construireSauvegarde(cle: CryptoKey, sel: Uint8Array): Promise<Sauvegarde> {
  const enregistrements: Sauvegarde['enregistrements'] = []
  const maintenant = new Date().toISOString()

  for (const enfant of await bd.enfants.toArray()) {
    const trace = await bd.suivi.get(`enfants:${enfant.id}`)
    enregistrements.push({
      id: `enfants:${enfant.id}`,
      type: 'enfants',
      modifieLe: trace?.modifieLe ?? maintenant,
      ...(await chiffrer(cle, enfant)),
    })
  }

  for (const note of await bd.notes.toArray()) {
    const trace = await bd.suivi.get(`notes:${note.id}`)
    enregistrements.push({
      id: `notes:${note.id}`,
      type: 'notes',
      modifieLe: trace?.modifieLe ?? note.creeLe,
      ...(await chiffrer(cle, note)),
    })
  }

  return { format: FORMAT, version: 1, creeLe: maintenant, sel: versBase64(sel), enregistrements }
}

export function nomSauvegarde(date = new Date()): string {
  return `maisonnee-sauvegarde-${date.toISOString().slice(0, 10)}.maisonnee-backup`
}

export async function exporterSauvegarde(cle: CryptoKey, sel: Uint8Array): Promise<void> {
  const sauvegarde = await construireSauvegarde(cle, sel)
  telecharger(
    new Blob([JSON.stringify(sauvegarde)], { type: 'application/json' }),
    nomSauvegarde(),
  )
}

export class ErreurSauvegarde extends Error {}

export function lireSauvegarde(texte: string): Sauvegarde {
  let brut: unknown
  try {
    brut = JSON.parse(texte)
  } catch {
    throw new ErreurSauvegarde("Ce fichier n'est pas une sauvegarde Maisonnée.")
  }

  const s = brut as Partial<Sauvegarde>
  if (!FORMATS_ACCEPTES.includes(s.format as string) || s.version !== 1 || typeof s.sel !== 'string' || !Array.isArray(s.enregistrements)) {
    throw new ErreurSauvegarde("Ce fichier n'est pas une sauvegarde Maisonnée.")
  }
  return s as Sauvegarde
}

export type Restauration = { enfants: number; notes: number; cles: Cles; sel: Uint8Array }

/**
 * Restaure une sauvegarde. La phrase secrète est redérivée avec le sel du
 * fichier : c'est ce qui permet de repartir sur un appareil neuf.
 */
export async function restaurer(sauvegarde: Sauvegarde, phrase: string): Promise<Restauration> {
  const sel = depuisBase64(sauvegarde.sel)
  const cles = await derivierCles(phrase, sel)

  let enfants = 0
  let notes = 0

  for (const enregistrement of sauvegarde.enregistrements) {
    const valeur = await dechiffrer<Enfant | Note>(cles.chiffrement, {
      ciphertext: enregistrement.ciphertext,
      iv: enregistrement.iv,
    })
    const [table, ...reste] = enregistrement.id.split(':')
    const id = reste.join(':')
    if ((table !== 'enfants' && table !== 'notes') || id === '') continue

    await appliquerDistant(table, id, enregistrement.modifieLe, valeur)
    if (table === 'enfants') enfants += 1
    else notes += 1
  }

  return { enfants, notes, cles, sel }
}
