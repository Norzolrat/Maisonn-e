import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx'
import { analyserMarkdown, type Fragment } from './markdown'

/**
 * Exports du rapport — §5.4.
 *
 * Les deux formats partent du même arbre markdown que l'aperçu écran : ce qu'elle
 * relit est donc exactement ce qu'elle exporte.
 *
 * Le mot « brouillon » figure en tête du document (§9). Le rapport reste son
 * écrit professionnel ; l'application produit une base de travail, jamais un
 * document à signer tel quel.
 */

export const MENTION_BROUILLON =
  'BROUILLON — à relire, corriger et compléter avant toute transmission.'

/** `Rapport_Lucas_2026-06.docx` (§5.4). */
export function nomFichier(prenom: string, debut: string, extension: string): string {
  const sansAccent = prenom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
  return `Rapport_${sansAccent || 'Enfant'}_${debut.slice(0, 7)}.${extension}`
}

function enRuns(fragments: readonly Fragment[]): TextRun[] {
  return fragments.map((fragment) => new TextRun({ text: fragment.texte, bold: fragment.gras }))
}

export function construireDocument(params: {
  contenu: string
  prenom: string
  debut: string
  fin: string
}): Document {
  const corps: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: MENTION_BROUILLON, bold: true })],
      spacing: { after: 240 },
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: `Rapport de situation — ${params.prenom}` })],
    }),
    new Paragraph({
      children: [new TextRun({ text: `Période du ${params.debut} au ${params.fin}`, italics: true })],
      spacing: { after: 240 },
    }),
  ]

  for (const bloc of analyserMarkdown(params.contenu)) {
    switch (bloc.type) {
      case 'titre':
        corps.push(
          new Paragraph({
            heading:
              bloc.niveau === 1
                ? HeadingLevel.HEADING_1
                : bloc.niveau === 2
                  ? HeadingLevel.HEADING_2
                  : HeadingLevel.HEADING_3,
            children: enRuns(bloc.fragments),
            spacing: { before: 240, after: 120 },
          }),
        )
        break
      case 'paragraphe':
        corps.push(new Paragraph({ children: enRuns(bloc.fragments), spacing: { after: 120 } }))
        break
      case 'liste':
        for (const element of bloc.elements) {
          corps.push(new Paragraph({ children: enRuns(element), bullet: { level: 0 } }))
        }
        break
    }
  }

  return new Document({ sections: [{ children: corps }] })
}

export async function exporterDocx(params: {
  contenu: string
  prenom: string
  debut: string
  fin: string
}): Promise<void> {
  const blob = await Packer.toBlob(construireDocument(params))
  telecharger(blob, nomFichier(params.prenom, params.debut, 'docx'))
}

export function telecharger(blob: Blob, nom: string): void {
  const url = URL.createObjectURL(blob)
  const lien = document.createElement('a')
  lien.href = url
  lien.download = nom
  document.body.appendChild(lien)
  lien.click()
  lien.remove()
  URL.revokeObjectURL(url)
}

/**
 * PDF : on passe par l'impression du navigateur plutôt que par une bibliothèque.
 * Elle rend le Source Serif 4 comme à l'écran, fonctionne sur téléphone, et
 * n'ajoute aucune dépendance à un projet qui manipule des données sensibles.
 * Le titre du document devient le nom de fichier proposé.
 */
export function exporterPdf(prenom: string, debut: string): void {
  const titreInitial = document.title
  document.title = nomFichier(prenom, debut, 'pdf').replace(/\.pdf$/, '')
  window.print()
  // `print()` est bloquant dans les navigateurs de bureau, mais pas partout :
  // on rend le titre après le prochain tour de boucle pour couvrir les deux cas.
  setTimeout(() => {
    document.title = titreInitial
  }, 0)
}
