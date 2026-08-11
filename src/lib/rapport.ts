import type { CategorieNote, Enfant, Note } from '../db/types'
import { composerMessage, CONSIGNE } from '../../partage/consigne.ts'
import { age } from './dates'
import {
  demasquer,
  fuitesRestantes,
  fusionnerTables,
  masquer,
  tableDe,
  type Table,
} from './pseudonymiseur'

/**
 * Génération du rapport — §6.4, côté client.
 *
 * Tout ce qui part sur le réseau passe par `preparerEnvoi`, qui masque avant de
 * composer la charge utile. Le démasquage se fait ici, localement, sur la
 * réponse reçue : le serveur ne voit jamais une identité, ni à l'aller ni au
 * retour.
 */

export type NoteMasquee = { date: string; contenu: string }
export type GroupeMasque = { categorie: CategorieNote; notes: NoteMasquee[] }

export type ChargeRapport = {
  debut: string
  fin: string
  typeAccueil: string
  /** L'âge n'identifie personne et change beaucoup la façon d'écrire un rapport. */
  age: number
  groupes: GroupeMasque[]
}

export type Envoi = {
  charge: ChargeRapport
  table: Table
  /** Doit toujours être vide. Non vide, l'envoi est refusé. */
  fuites: string[]
}

const ORDRE: readonly CategorieNote[] = [
  'sante',
  'scolarite',
  'observation',
  'famille',
  'incident',
  'activite',
]

export function preparerEnvoi(params: {
  enfant: Enfant
  notes: readonly Note[]
  debut: string
  fin: string
  termesLibres?: readonly string[]
}): Envoi {
  const { enfant, notes, debut, fin, termesLibres = [] } = params

  const tables: Table[] = []
  const parCategorie = new Map<CategorieNote, NoteMasquee[]>()

  for (const note of notes) {
    const masquage = masquer(note.contenu, enfant, termesLibres)
    tables.push(masquage.table)
    const groupe = parCategorie.get(note.categorie) ?? []
    groupe.push({ date: note.date.slice(0, 10), contenu: masquage.texte })
    parCategorie.set(note.categorie, groupe)
  }

  const groupes: GroupeMasque[] = ORDRE.filter((c) => parCategorie.has(c)).map((categorie) => ({
    categorie,
    notes: (parCategorie.get(categorie) ?? []).sort((a, b) => a.date.localeCompare(b.date)),
  }))

  const charge: ChargeRapport = {
    debut,
    fin,
    typeAccueil: enfant.typeAccueil,
    age: age(enfant.dateNaissance),
    groupes,
  }

  // Dernier verrou avant le réseau : on relit la charge sérialisée telle qu'elle
  // partira, et non les morceaux qui l'ont composée.
  const fuites = fuitesRestantes(JSON.stringify(charge), enfant, termesLibres)

  // La table de base d'abord : le modèle emploiera `[ENFANT]` même si aucune note
  // ne nomme l'enfant, et il faut savoir le restituer.
  return { charge, table: fusionnerTables([tableDe(enfant, termesLibres), ...tables]), fuites }
}

/** Ce que l'écran d'aperçu montre : exactement ce qui sera envoyé (§5.4). */
export function apercuEnvoi(charge: ChargeRapport): string {
  return JSON.stringify(charge, null, 2)
}

/**
 * Le prompt exact, tel que le service `api` le composera depuis cette charge.
 *
 * Consigne et message viennent du module que le serveur importe lui aussi : ce
 * que cet écran affiche ne peut pas diverger de ce qui part, tant que les deux
 * lisent le même fichier.
 */
export function apercuPrompt(charge: ChargeRapport): { consigne: string; message: string } {
  return { consigne: CONSIGNE, message: composerMessage(charge) }
}

export class ErreurGeneration extends Error {}

export type Generation = {
  contenu: string
  /** Présent quand le modèle a été coupé avant la fin : le brouillon s'arrête
   *  au milieu d'une rubrique et ne doit pas passer pour complet. */
  avertissement?: string
}

/**
 * Appelle la micro-API, en même origine. La clé d'API n'existe que de l'autre
 * côté : elle n'est jamais dans ce bundle, y compris temporairement (§9).
 */
export async function genererRapport(
  charge: ChargeRapport,
  options: { signal?: AbortSignal } = {},
): Promise<Generation> {
  let reponse: Response
  try {
    reponse = await fetch('/api/rapport', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(charge),
      signal: options.signal,
    })
  } catch (erreur) {
    if (erreur instanceof DOMException && erreur.name === 'AbortError') throw erreur
    throw new ErreurGeneration(
      "Le service de génération est injoignable. Vos notes sont intactes sur cet appareil ; réessayez plus tard.",
    )
  }

  const charge_reponse: unknown = await reponse.json().catch(() => null)
  const corps = (charge_reponse ?? {}) as {
    contenu?: unknown
    erreur?: unknown
    avertissement?: unknown
  }

  if (!reponse.ok) {
    throw new ErreurGeneration(
      typeof corps.erreur === 'string'
        ? corps.erreur
        : 'La génération a échoué. Vos notes sont intactes sur cet appareil.',
    )
  }

  if (typeof corps.contenu !== 'string' || corps.contenu.trim() === '') {
    throw new ErreurGeneration('La génération est revenue vide. Réessayez.')
  }

  return typeof corps.avertissement === 'string'
    ? { contenu: corps.contenu, avertissement: corps.avertissement }
    : { contenu: corps.contenu }
}

/** Remet les identités en place, **localement** (§6.3). */
export function restituer(contenu: string, table: Table): string {
  return demasquer(contenu, table)
}
