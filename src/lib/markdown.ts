/**
 * Analyseur markdown minimal, limité à ce que le rapport contient réellement :
 * des titres, des paragraphes, des listes et du gras.
 *
 * Deux raisons de ne pas prendre une bibliothèque. D'abord le §2 : moins de
 * dépendances, moins de surface. Ensuite et surtout, le texte vient d'un modèle
 * de langue — le rendre en éléments React plutôt qu'en HTML brut supprime toute
 * possibilité d'injection, et le même arbre sert à l'aperçu écran et à l'export
 * Word, qui restent donc identiques par construction.
 */

export type Fragment = { texte: string; gras: boolean }

export type Bloc =
  | { type: 'titre'; niveau: 1 | 2 | 3; fragments: Fragment[] }
  | { type: 'paragraphe'; fragments: Fragment[] }
  | { type: 'liste'; elements: Fragment[][] }

const TITRE = /^(#{1,3})\s+(.*)$/
const PUCE = /^\s*[-*+]\s+(.*)$/

/** Découpe le gras. Le reste de la syntaxe inline est laissé tel quel, volontairement. */
export function analyserFragments(ligne: string): Fragment[] {
  const fragments: Fragment[] = []
  let reste = ligne

  while (reste.length > 0) {
    const debut = reste.indexOf('**')
    if (debut === -1) break
    const fin = reste.indexOf('**', debut + 2)
    if (fin === -1) break

    if (debut > 0) fragments.push({ texte: reste.slice(0, debut), gras: false })
    const contenu = reste.slice(debut + 2, fin)
    if (contenu !== '') fragments.push({ texte: contenu, gras: true })
    reste = reste.slice(fin + 2)
  }

  if (reste.length > 0) fragments.push({ texte: reste, gras: false })
  return fragments.length > 0 ? fragments : [{ texte: '', gras: false }]
}

export function analyserMarkdown(source: string): Bloc[] {
  const blocs: Bloc[] = []
  let paragraphe: string[] = []
  let liste: string[] = []

  const viderParagraphe = () => {
    if (paragraphe.length === 0) return
    blocs.push({ type: 'paragraphe', fragments: analyserFragments(paragraphe.join(' ')) })
    paragraphe = []
  }
  const viderListe = () => {
    if (liste.length === 0) return
    blocs.push({ type: 'liste', elements: liste.map(analyserFragments) })
    liste = []
  }

  for (const ligne of source.replace(/\r\n?/g, '\n').split('\n')) {
    const titre = TITRE.exec(ligne)
    if (titre) {
      viderParagraphe()
      viderListe()
      const niveau = Math.min(titre[1]?.length ?? 1, 3) as 1 | 2 | 3
      blocs.push({ type: 'titre', niveau, fragments: analyserFragments(titre[2] ?? '') })
      continue
    }

    const puce = PUCE.exec(ligne)
    if (puce) {
      viderParagraphe()
      liste.push(puce[1] ?? '')
      continue
    }

    if (ligne.trim() === '') {
      viderParagraphe()
      viderListe()
      continue
    }

    viderListe()
    paragraphe.push(ligne.trim())
  }

  viderParagraphe()
  viderListe()
  return blocs
}

/** Texte brut d'un bloc — pour les titres de fichiers et les aperçus. */
export function texteDe(fragments: readonly Fragment[]): string {
  return fragments.map((f) => f.texte).join('')
}
