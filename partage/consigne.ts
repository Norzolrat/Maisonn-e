/**
 * Ce qui est réellement dit au modèle — consigne système et message rédigé
 * depuis la charge utile.
 *
 * Ce fichier est importé **des deux côtés** : par `main.ts`, qui compose l'appel
 * à la passerelle, et par le client, qui doit montrer le prompt exact avant
 * l'envoi (§6.3). C'est la raison d'être de ce module : recopier la consigne
 * dans l'écran d'aperçu l'aurait laissée diverger du texte réellement envoyé, et
 * un aperçu qui ment est pire que pas d'aperçu du tout.
 *
 * Il ne dépend donc ni de Deno, ni du navigateur, ni d'un paquet : uniquement
 * du TypeScript que les deux savent lire.
 *
 * Il vit **hors de `api/`**, et ce n'est pas un détail de rangement : le proxy de
 * développement envoie tout `/api` vers le service Deno. Placé là, le client
 * demandait `/api/consigne.ts`, recevait le 404 du service, et l'application ne
 * démarrait plus — sans que ni les tests ni le build ne s'en aperçoivent.
 * Compose monte ce dossier dans le conteneur `api`.
 */

export const CATEGORIES = [
  'observation',
  'sante',
  'scolarite',
  'famille',
  'incident',
  'activite',
] as const

export type Categorie = (typeof CATEGORIES)[number]

export type NoteMasquee = { date: string; contenu: string }
export type GroupeMasque = { categorie: Categorie; notes: NoteMasquee[] }

export type DemandeRapport = {
  debut: string
  fin: string
  typeAccueil: string
  age: number
  groupes: GroupeMasque[]
}

/**
 * §6.4 — la structure est imposée, et l'interdiction d'inventer est répétée
 * parce que c'est l'échec le plus grave possible pour ce produit : un fait
 * inventé dans un écrit professionnel sur un enfant placé.
 */
export const CONSIGNE = `Tu rédiges le brouillon d'un rapport de situation pour une assistante familiale, à partir de ses notes d'observation.

Structure, dans cet ordre, en titres de niveau 2 :
## Santé
## Scolarité
## Développement et comportement
## Socialisation
## Relations familiales
## Autonomie
## Synthèse et perspectives

Règles impératives :
- N'écris QUE ce qui figure dans les notes fournies. N'ajoute aucun fait, aucun chiffre, aucun nom, aucune date qui n'y soit pas. Inventer un fait est l'échec le plus grave possible.
- Omets entièrement une rubrique si aucune note ne l'alimente. Ne la remplis jamais de généralités ni de formules d'attente.
- Registre professionnel et factuel. Décris ce qui a été observé, pas ce que tu en déduis. Quand une note rapporte une hypothèse ou une impression, présente-la explicitement comme telle ("l'assistante familiale observe que...", "il semble que...").
- Rattache les faits marquants à leur date.
- Les identités sont remplacées par des jetons entre crochets : [ENFANT], [AUTRE_1], [AUTRE_2]... Réutilise-les tels quels, à l'identique. N'invente jamais de prénom ni de nom, et ne cherche pas à deviner ce que masque un jeton.
- Le genre de l'enfant ne t'est pas donné. N'écris jamais "il/elle", "revenu(e)" ni aucun doublet de ce genre : si les notes rendent l'accord évident, suis-le ; sinon tourne la phrase pour l'éviter, en reprenant [ENFANT] comme sujet ou en nominalisant.
- Écris en français, en markdown simple : titres de niveau 2, paragraphes, listes à puces. Pas de tableau, pas de titre de niveau 1.
- Ne rédige ni introduction, ni conclusion en dehors de la rubrique "Synthèse et perspectives".`

const LIBELLES: Record<Categorie, string> = {
  observation: 'Observations',
  sante: 'Santé',
  scolarite: 'Scolarité',
  famille: 'Famille',
  incident: 'Incidents',
  activite: 'Activités',
}

/** Le message utilisateur, composé depuis la charge utile pseudonymisée. */
export function composerMessage(demande: DemandeRapport): string {
  const corps = demande.groupes
    .map((groupe) => {
      const lignes = [...groupe.notes]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((note) => `- ${note.date} : ${note.contenu}`)
        .join('\n')
      return `### ${LIBELLES[groupe.categorie]}\n${lignes}`
    })
    .join('\n\n')

  return `Période couverte : du ${demande.debut} au ${demande.fin}.
Type d'accueil : ${demande.typeAccueil}. Âge de l'enfant : ${demande.age} ans.

Notes, groupées par catégorie et triées par date :

${corps}`
}
