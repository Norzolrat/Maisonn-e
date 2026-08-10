import { bd } from './schema'
import type { CategorieNote, Enfant, Note } from './types'
import { COULEURS_ENFANT } from '../lib/couleurs'
import { ilYAJours } from '../lib/dates'

/**
 * Jeu de démonstration : trois enfants fictifs et une trentaine de notes.
 *
 * Deux garde-fous, et ils ne sont pas négociables : le seed ne s'exécute qu'en
 * développement, et uniquement si la base est vide. Il ne doit jamais pouvoir
 * écraser les notes réelles d'une utilisatrice.
 */
export async function amorcerDemonstration(): Promise<void> {
  if (!import.meta.env.DEV) return
  if ((await bd.enfants.count()) > 0) return

  const enfants = construireEnfants()
  const notes = construireNotes(enfants)

  await bd.transaction('rw', bd.enfants, bd.notes, async () => {
    await bd.enfants.bulkAdd(enfants)
    await bd.notes.bulkAdd(notes)
  })
}

/** Remet le jeu de démonstration à zéro. Développement uniquement. */
export async function reinitialiserDemonstration(): Promise<void> {
  if (!import.meta.env.DEV) return
  await bd.transaction('rw', bd.enfants, bd.notes, bd.rapports, async () => {
    await bd.enfants.clear()
    await bd.notes.clear()
    await bd.rapports.clear()
  })
  await amorcerDemonstration()
}

function construireEnfants(): Enfant[] {
  return [
    {
      id: 'demo-lucas',
      prenom: 'Lucas',
      initialeNom: 'B',
      dateNaissance: '2017-03-14',
      dateArrivee: ilYAJours(760),
      typeAccueil: 'permanent',
      actif: true,
      couleur: COULEURS_ENFANT[0],
      servicePlaceur: 'ASE — circonscription Nord',
      referentAse: 'Mme Rivière',
      contactReferent: '02 00 00 00 01',
      echeanceMesure: ilYAJours(-120),
      etablissement: 'École élémentaire Jean-Moulin',
      classe: 'CE2',
      suiviScolaire: 'PPRE en lecture depuis septembre',
      medecin: 'Dr Aubert',
      allergies: 'Arachide — trousse d’urgence dans le cartable',
      suivisSante: 'CMP, un mercredi sur deux',
      rythmeVisites: 'Un samedi sur deux, 14 h – 17 h',
      modalitesVisites: 'Médiatisées, en lieu neutre',
      observationsRetours: 'Retours souvent agités, se calme après le bain',
      sommeil: 'Endormissement long, veilleuse indispensable',
      alimentation: 'Bon appétit, refuse les légumes verts',
      interets: 'Football, dessin, dinosaures',
      pointsVigilance: 'Réagit fortement aux changements de programme non annoncés',
    },
    {
      id: 'demo-ines',
      prenom: 'Inès',
      initialeNom: 'M',
      dateNaissance: '2013-09-02',
      dateArrivee: ilYAJours(400),
      typeAccueil: 'sequentiel',
      actif: true,
      couleur: COULEURS_ENFANT[1],
      servicePlaceur: 'ASE — circonscription Sud',
      referentAse: 'M. Delacroix',
      contactReferent: '02 00 00 00 02',
      etablissement: 'Collège Camille-Claudel',
      classe: '6e',
      suiviScolaire: 'AESH 12 h par semaine',
      medecin: 'Dr Aubert',
      traitements: 'Aucun',
      suivisSante: 'Orthophonie, le jeudi',
      rythmeVisites: 'Retour au domicile familial en semaine',
      modalitesVisites: 'Libres',
      sommeil: 'Sans difficulté',
      alimentation: 'Variée',
      interets: 'Danse, lecture, cuisine',
      pointsVigilance: 'Se met une forte pression sur les résultats scolaires',
    },
    {
      id: 'demo-noah',
      prenom: 'Noah',
      initialeNom: 'T',
      dateNaissance: '2020-11-21',
      dateArrivee: ilYAJours(22),
      typeAccueil: 'urgence',
      actif: true,
      couleur: COULEURS_ENFANT[2],
      servicePlaceur: 'ASE — accueil d’urgence',
      referentAse: 'Mme Fontaine',
      contactReferent: '02 00 00 00 03',
      echeanceMesure: ilYAJours(-40),
      etablissement: 'École maternelle Les Tilleuls',
      classe: 'Moyenne section',
      medecin: 'Dr Aubert',
      suivisSante: 'Bilan psychomoteur à programmer',
      rythmeVisites: 'Non défini à ce jour',
      sommeil: 'Réveils nocturnes fréquents depuis l’arrivée',
      alimentation: 'Petites quantités, mange mieux le soir',
      interets: 'Voitures, comptines',
      pointsVigilance: 'Arrivée très récente — repères en construction',
    },
  ]
}

type Ebauche = [
  enfantId: string,
  jours: number,
  categorie: CategorieNote,
  heure: string,
  contenu: string,
]

function construireNotes(enfants: readonly Enfant[]): Note[] {
  // Les décalages en jours laissent volontairement des journées sans note :
  // le journal doit savoir ne rien afficher plutôt que meubler (§5.2).
  const ebauches: Ebauche[] = [
    // ── Lucas ───────────────────────────────────────────────────────────────
    ['demo-lucas', 0, 'observation', '18:40', "A mis la table sans qu'on le lui demande. L'a signalé deux fois."],
    ['demo-lucas', 1, 'scolarite', '17:15', 'Devoirs faits en 20 minutes, sans opposition. Lecture à voix haute plus fluide qu’en septembre.'],
    ['demo-lucas', 3, 'famille', '17:10', 'Visite médiatisée samedi 14 h – 17 h. Retour silencieux dans la voiture, a demandé son plat préféré au dîner.'],
    ['demo-lucas', 4, 'sante', '10:30', 'Rendez-vous CMP à 10 h. La psychologue propose de passer à un rendez-vous hebdomadaire jusqu’aux vacances.'],
    ['demo-lucas', 6, 'activite', '18:00', 'Entraînement de football. A joué gardien à sa demande, a tenu tout le match.'],
    ['demo-lucas', 9, 'incident', '20:45', "Refus d'aller se coucher, a claqué la porte de sa chambre. S'est calmé après dix minutes. Nous en avons reparlé le lendemain matin au petit-déjeuner."],
    ['demo-lucas', 10, 'observation', '08:20', 'A demandé de lui-même à parler de la visite de samedi. A dit qu’il aimerait la voir « plus souvent mais moins longtemps ».'],
    ['demo-lucas', 13, 'scolarite', '16:45', "Réunion avec l'enseignante. Progrès en lecture confirmés. Reste en difficulté sur les problèmes écrits."],
    ['demo-lucas', 17, 'famille', '19:00', 'Appel téléphonique de dix minutes. A raccroché en pleurant, s’est apaisé en jouant dehors.'],
    ['demo-lucas', 21, 'sante', '11:15', 'Contrôle chez le Dr Aubert. Taille et poids dans la courbe. Renouvellement de la trousse d’urgence.'],
    ['demo-lucas', 26, 'activite', '15:30', 'Sortie piscine avec le centre de loisirs. A accepté de mettre la tête sous l’eau pour la première fois.'],
    ['demo-lucas', 31, 'observation', '10:00', 'A rangé sa chambre seul après une seule demande. Trois semaines plus tôt cela demandait plusieurs rappels.'],
    ['demo-lucas', 38, 'incident', '16:30', 'Dispute avec un camarade à la récréation, signalée par l’école. Pas de coup porté. En a parlé le soir sans y être invité.'],

    // ── Inès ────────────────────────────────────────────────────────────────
    ['demo-ines', 0, 'scolarite', '17:50', 'Contrôle de mathématiques rendu : 14/20. A dit être déçue, visait 16.'],
    ['demo-ines', 2, 'observation', '19:20', 'A préparé le dîner pour tout le monde. A demandé qu’on goûte avant de servir.'],
    ['demo-ines', 5, 'famille', '20:10', 'Retour du domicile familial dimanche soir. Fatiguée, peu bavarde, a préféré monter tôt.'],
    ['demo-ines', 7, 'sante', '14:00', 'Séance d’orthophonie. La praticienne signale une nette amélioration de la lecture à voix haute.'],
    ['demo-ines', 11, 'activite', '18:30', 'Cours de danse. Prépare le spectacle de fin d’année, a montré la chorégraphie au salon.'],
    ['demo-ines', 14, 'scolarite', '17:00', "Bulletin du trimestre. Moyenne générale en hausse. L'AESH note qu'elle sollicite moins d'aide qu'au premier trimestre."],
    ['demo-ines', 19, 'observation', '21:00', 'A évoqué son avenir : voudrait « travailler avec les enfants ». Première fois qu’elle en parle spontanément.'],
    ['demo-ines', 24, 'famille', '19:40', 'Retour du domicile familial. A raconté son week-end de bonne humeur pendant tout le trajet.'],
    ['demo-ines', 29, 'sante', '20:30', 'Maux de tête en fin de journée, deux jours de suite. À surveiller. Écran limité le soir.'],
    ['demo-ines', 35, 'activite', '16:15', 'A emprunté trois romans à la médiathèque. En a terminé un dans la soirée.'],

    // ── Noah ────────────────────────────────────────────────────────────────
    ['demo-noah', 0, 'observation', '07:30', 'A appelé par son prénom pour la première fois. Est venu chercher un câlin au réveil.'],
    ['demo-noah', 1, 'sante', '04:10', 'Réveil à 2 h et à 4 h. S’est rendormi dans les bras. Quatrième nuit de suite.'],
    ['demo-noah', 2, 'activite', '16:00', 'A joué vingt minutes avec les voitures, seul, sans chercher un adulte du regard.'],
    ['demo-noah', 5, 'scolarite', '08:45', 'Rentrée en moyenne section. Est resté accroché au portail dix minutes. L’enseignante rappelle en fin de matinée : journée sans pleurs.'],
    ['demo-noah', 8, 'observation', '12:30', 'A mangé un repas complet pour la première fois depuis son arrivée.'],
    ['demo-noah', 12, 'sante', '07:00', 'Une seule nuit sans réveil. À confirmer.'],
    ['demo-noah', 16, 'famille', '15:45', 'Aucune visite programmée à ce jour. Demande où est sa maman, plusieurs fois dans la journée.'],
    ['demo-noah', 20, 'observation', '07:15', 'Se dirige vers la cuisine au réveil sans hésiter. Les repères du quotidien semblent installés.'],
  ]

  const idsConnus = new Set(enfants.map((e) => e.id))

  return ebauches.map(([enfantId, jours, categorie, heure, contenu]) => {
    if (!idsConnus.has(enfantId)) {
      throw new Error(`Note de démonstration rattachée à un enfant inconnu : ${enfantId}`)
    }
    const jour = ilYAJours(jours)
    const date = `${jour}T${heure}`
    return {
      id: `demo-${enfantId}-${jours}-${categorie}`,
      enfantId,
      date,
      creeLe: new Date(`${jour}T19:30:00`).toISOString(),
      categorie,
      contenu,
      source: 'clavier',
      brouillon: false,
    } satisfies Note
  })
}
