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
  // `typeAccueil` n'est délibérément PAS indexé : avec six enfants au maximum,
  // filtrer en mémoire ne coûte rien. Même raison pour `brouillon`.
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

/**
 * Champs portés par la version 2 de la fiche et retirés depuis. Ils sont
 * nommés ici, et non devinés, pour que la purge n'emporte que ce qu'on a
 * décidé d'emporter : un champ ajouté plus tard survivra à cette migration.
 */
const CHAMPS_RETIRES = [
  'actif',
  'servicePlaceur',
  'referentAse',
  'contactReferent',
  'echeanceMesure',
  'etablissement',
  'classe',
  'suiviScolaire',
  'medecin',
  'allergies',
  'traitements',
  'suivisSante',
  'rythmeVisites',
  'modalitesVisites',
  'observationsRetours',
  'sommeil',
  'alimentation',
  'interets',
  'pointsVigilance',
] as const

/**
 * Version 3 : la fiche se réduit à l'identité (§5.2).
 *
 * Trois mouvements, dans cet ordre :
 *  - `classe` devient `niveauScolaire`, la seule information de scolarité qui
 *    reste — la recopier évite de la faire ressaisir ;
 *  - les statuts disparus (`sequentiel`, `pad`) et les enfants marqués
 *    `actif: false` passent à `inactif`, qui absorbe l'ancien booléen ;
 *  - les champs des blocs supprimés sont effacés.
 *
 * La purge est délibérée : les laisser en base ferait vivre indéfiniment des
 * données de santé et d'état civil que plus aucun écran ne montre ni ne permet
 * d'effacer.
 */
bd.version(3)
  .stores({ enfants: 'id, prenom' })
  .upgrade((transaction) =>
    transaction
      .table('enfants')
      .toCollection()
      .modify((enfant: Record<string, unknown>) => {
        if (typeof enfant.classe === 'string' && enfant.niveauScolaire === undefined) {
          enfant.niveauScolaire = enfant.classe
        }

        const statut = enfant.typeAccueil
        const connu = statut === 'permanent' || statut === 'relais' || statut === 'urgence'
        if (!connu || enfant.actif === false) enfant.typeAccueil = 'inactif'

        for (const champ of CHAMPS_RETIRES) delete enfant[champ]
      }),
  )
