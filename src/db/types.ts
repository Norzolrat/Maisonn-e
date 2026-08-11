/**
 * Modèle de données — §4 du BRIEF, repris tel quel.
 * Ces types sont la référence : ils ne sont pas redéfinis ailleurs.
 */

/**
 * Statut d'accueil. `inactif` en fait partie plutôt que d'être un booléen à
 * côté : les deux ne pouvaient que se contredire — un enfant « permanent » et
 * non actif ne voulait rien dire, et il fallait lire deux champs pour savoir
 * si l'enfant est là. Un enfant inactif reste consultable.
 */
export type TypeAccueil = 'permanent' | 'relais' | 'urgence' | 'inactif'

export type Enfant = {
  id: string
  prenom: string
  initialeNom: string // on ne stocke pas le nom complet
  dateNaissance: string // ISO
  dateArrivee: string
  typeAccueil: TypeAccueil
  niveauScolaire?: string // « CE2 », « 6e », « Moyenne section »…
  couleur: string // identifiant visuel, voir §7
}

/** Un enfant est accueilli tant que son statut n'est pas `inactif`. */
export function estAccueilli(enfant: Enfant): boolean {
  return enfant.typeAccueil !== 'inactif'
}

export type CategorieNote =
  | 'observation'
  | 'sante'
  | 'scolarite'
  | 'famille' // visites, appels, retours
  | 'incident'
  | 'activite'

export type Note = {
  id: string
  enfantId: string
  date: string // ISO, date de l'observation (≠ date de saisie)
  creeLe: string
  categorie: CategorieNote
  contenu: string
  source: 'clavier' | 'dictee'
  brouillon: boolean // dictée non relue
}

export type Rapport = {
  id: string
  enfantId: string
  debut: string
  fin: string
  categories: CategorieNote[]
  notesIds: string[]
  contenu: string // markdown éditable
  genereLe: string
}

/** Libellés d'interface. Le §7 impose le vocabulaire : note, journal, fiche, rapport. */
export const LIBELLE_TYPE_ACCUEIL: Record<TypeAccueil, string> = {
  permanent: 'Accueil permanent',
  relais: 'Accueil relais',
  urgence: "Accueil d'urgence",
  inactif: 'Inactif',
}

/** L'ordre des statuts dans les listes de choix. */
export const TYPES_ACCUEIL: readonly TypeAccueil[] = [
  'permanent',
  'relais',
  'urgence',
  'inactif',
] as const

export const LIBELLE_CATEGORIE: Record<CategorieNote, string> = {
  observation: 'Observation',
  sante: 'Santé',
  scolarite: 'Scolarité',
  famille: 'Famille',
  incident: 'Incident',
  activite: 'Activité',
}

export const CATEGORIES: readonly CategorieNote[] = [
  'observation',
  'sante',
  'scolarite',
  'famille',
  'incident',
  'activite',
] as const
