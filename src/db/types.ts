/**
 * Modèle de données — §4 du BRIEF, repris tel quel.
 * Ces types sont la référence : ils ne sont pas redéfinis ailleurs.
 */

export type TypeAccueil =
  | 'permanent'
  | 'sequentiel' // week-ends, vacances
  | 'urgence'
  | 'relais'
  | 'pad' // placement à domicile

export type Enfant = {
  id: string
  prenom: string
  initialeNom: string // on ne stocke pas le nom complet
  dateNaissance: string // ISO
  dateArrivee: string
  typeAccueil: TypeAccueil
  actif: boolean // un enfant parti reste consultable
  couleur: string // identifiant visuel, voir §7

  // Cadre administratif
  servicePlaceur?: string
  referentAse?: string
  contactReferent?: string
  echeanceMesure?: string // date de fin de mesure ou d'audience

  // Scolarité
  etablissement?: string
  classe?: string
  suiviScolaire?: string // PPS, AESH, PPRE...

  // Santé
  medecin?: string
  allergies?: string
  traitements?: string
  suivisSante?: string // CMP, orthophonie, psychomotricité...

  // Liens familiaux
  rythmeVisites?: string
  modalitesVisites?: string // médiatisées, libres, en lieu neutre...
  observationsRetours?: string

  // Quotidien
  sommeil?: string
  alimentation?: string
  interets?: string
  pointsVigilance?: string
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
  sequentiel: 'Accueil séquentiel',
  urgence: "Accueil d'urgence",
  relais: 'Accueil relais',
  pad: 'Placement à domicile',
}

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
