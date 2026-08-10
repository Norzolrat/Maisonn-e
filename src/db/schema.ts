import Dexie, { type EntityTable } from 'dexie'
import type { Enfant, Note, Rapport } from './types'

/**
 * Journal des modifications locales, pour la synchronisation (§6.1).
 *
 * Les types du §4 restent intacts : plutôt que d'y ajouter un `updated_at`, on
 * tient ce registre à côté. Il porte aussi les **pierres tombales** — sans elles,
 * un enfant supprimé sur l'appareil réapparaîtrait à la synchronisation suivante.
 */
export type Suivi = {
  /** `enfants:<id>` ou `notes:<id>`. */
  cle: string
  table: 'enfants' | 'notes'
  id: string
  modifieLe: string
  /** Renseignée, la ligne est une pierre tombale : l'objet a été supprimé ici. */
  supprimeLe: string | null
  /** 1 tant que la modification n'a pas été poussée. IndexedDB n'indexe pas les booléens. */
  aEnvoyer: number
}

/**
 * Clé/valeur pour les préférences locales : phrase secrète mémorisée ou non,
 * consentement à la dictée cloud (§6.2), date de dernière synchronisation.
 * Rien de tout cela ne part sur le réseau.
 */
export type Reglage = {
  cle: string
  valeur: unknown
}

/**
 * IndexedDB est la source de vérité (§2, local-first). Le serveur n'en est qu'un
 * miroir chiffré, et l'application doit fonctionner entièrement sans lui.
 */
// Le nom de la base porte l'ancien nom de l'application, et le garde : le
// renommer ouvrirait une base vide à côté, laissant orphelines les notes déjà
// écrites et surtout le sel, sans lequel la phrase secrète ne redonne pas la
// même clé. Un identifiant de stockage n'a pas à suivre le nom du produit.
export const bd = new Dexie('cahier') as Dexie & {
  enfants: EntityTable<Enfant, 'id'>
  notes: EntityTable<Note, 'id'>
  rapports: EntityTable<Rapport, 'id'>
  reglages: EntityTable<Reglage, 'cle'>
  suivi: EntityTable<Suivi, 'cle'>
}

bd.version(1).stores({
  // `actif` n'est délibérément PAS indexé : IndexedDB n'accepte pas les booléens
  // comme clés, l'index serait silencieusement inopérant. Avec six enfants au
  // maximum, filtrer en mémoire ne coûte rien. Même raison pour `brouillon`.
  enfants: 'id, prenom',
  // [enfantId+date] est l'index du journal (§5.2) : notes d'un enfant, du plus
  // récent au plus ancien, en chargement progressif. C'est la requête la plus
  // fréquente de l'application, elle ne doit jamais faire un balayage complet.
  notes: 'id, enfantId, date, categorie, [enfantId+date], [enfantId+categorie]',
  rapports: 'id, enfantId, genereLe',
  reglages: 'cle',
})

// Version 2 : le registre de synchronisation. Les données existantes ne bougent
// pas — un enregistrement jamais modifié depuis n'a rien à pousser.
bd.version(2).stores({
  suivi: 'cle, table, aEnvoyer',
})
