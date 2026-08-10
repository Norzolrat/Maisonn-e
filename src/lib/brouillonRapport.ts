import type { CategorieNote, Enfant, Note } from '../db/types'
import { formaterJour, heureDe } from './dates'

/**
 * Brouillon de rapport assemblé **sans intelligence artificielle**.
 *
 * Les notes sont réparties dans les rubriques du §6.4, triées par date et
 * citées **telles quelles**. Aucune phrase n'est produite : ce module ne sait
 * que recopier et ranger.
 *
 * C'est précisément l'intérêt. Le §9 pose que l'invention d'un fait est l'échec
 * le plus grave possible pour ce produit ; ici elle est impossible par
 * construction, et la relecture consiste à rédiger les liaisons plutôt qu'à
 * vérifier chaque affirmation. Le document fonctionne aussi hors ligne, sans
 * clé, sans que rien ne sorte de l'appareil.
 */

export type Rubrique = {
  titre: string
  categories: readonly CategorieNote[]
}

/**
 * L'ordre et les intitulés sont ceux du §6.4, pour que le document ait la forme
 * attendue par l'employeur, que le texte vienne d'un modèle ou d'ici.
 *
 * « Autonomie » n'a aucune catégorie qui l'alimente : le modèle de données du §4
 * n'en comporte pas, et deviner laquelle des observations relève de l'autonomie
 * reviendrait à inventer. La rubrique est donc signalée comme non documentée
 * plutôt que remplie au jugé.
 */
export const RUBRIQUES: readonly Rubrique[] = [
  { titre: 'Santé', categories: ['sante'] },
  { titre: 'Scolarité', categories: ['scolarite'] },
  { titre: 'Développement et comportement', categories: ['observation', 'incident'] },
  { titre: 'Socialisation', categories: ['activite'] },
  { titre: 'Relations familiales', categories: ['famille'] },
  { titre: 'Autonomie', categories: [] },
]

export const RUBRIQUE_FINALE = 'Synthèse et perspectives'

function citer(note: Note): string {
  const heure = heureDe(note.date)
  const quand = `${formaterJour(note.date)}${heure ? `, ${heure}` : ''}`
  // Le contenu est recopié sans retouche : c'est son écrit, pas une reformulation.
  const contenu = note.contenu.trim().replace(/\s*\n\s*/g, ' ')
  return `- **${quand}** — ${contenu}`
}

export function assemblerBrouillon(params: {
  enfant: Enfant
  notes: readonly Note[]
  debut: string
  fin: string
}): string {
  const { enfant, notes, debut, fin } = params

  const triees = [...notes].sort(
    (a, b) => a.date.localeCompare(b.date) || a.creeLe.localeCompare(b.creeLe),
  )

  const lignes: string[] = []
  const sansNote: string[] = []

  for (const rubrique of RUBRIQUES) {
    const retenues = triees.filter((n) => rubrique.categories.includes(n.categorie))
    if (retenues.length === 0) {
      // §6.4 : une rubrique sans note n'est jamais remplie de généralités.
      sansNote.push(rubrique.titre)
      continue
    }
    lignes.push(`## ${rubrique.titre}`, '', ...retenues.map(citer), '')
  }

  // La synthèse est la seule rubrique qui lui revient entièrement : c'est là que
  // s'exerce son jugement professionnel, et aucune machine n'a à l'écrire.
  lignes.push(`## ${RUBRIQUE_FINALE}`, '', '_À rédiger._', '')

  if (sansNote.length > 0) {
    lignes.push(
      '---',
      '',
      `**Rubriques sans note sur cette période :** ${sansNote.join(', ')}. À compléter si la situation le demande.`,
      '',
    )
  }

  lignes.push(
    `**${notes.length} note${notes.length > 1 ? 's' : ''}** reprise${notes.length > 1 ? 's' : ''} pour ${enfant.prenom}, du ${debut} au ${fin}, citées telles qu’elles ont été écrites.`,
  )

  return lignes.join('\n')
}
