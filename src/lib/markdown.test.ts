import { describe, expect, it } from 'vitest'
import { analyserFragments, analyserMarkdown, texteDe } from './markdown'

describe('analyserMarkdown', () => {
  it('reconnaît les titres du rapport (§6.4)', () => {
    const blocs = analyserMarkdown('## Santé\n\nRien à signaler.')
    expect(blocs[0]).toEqual({ type: 'titre', niveau: 2, fragments: [{ texte: 'Santé', gras: false }] })
    expect(blocs[1]?.type).toBe('paragraphe')
  })

  it('regroupe les lignes consécutives en un seul paragraphe', () => {
    const blocs = analyserMarkdown('Première ligne\nsuite de la phrase.\n\nAutre paragraphe.')
    expect(blocs).toHaveLength(2)
    expect(blocs[0]?.type === 'paragraphe' && texteDe(blocs[0].fragments)).toBe(
      'Première ligne suite de la phrase.',
    )
  })

  it('reconnaît les listes à puces', () => {
    const blocs = analyserMarkdown('- premier\n- second')
    expect(blocs[0]?.type).toBe('liste')
    expect(blocs[0]?.type === 'liste' && blocs[0].elements).toHaveLength(2)
  })

  it('ferme une liste quand un paragraphe suit', () => {
    const blocs = analyserMarkdown('- un\nTexte après.')
    expect(blocs.map((b) => b.type)).toEqual(['liste', 'paragraphe'])
  })

  it('ne fabrique aucun bloc à partir de rien', () => {
    expect(analyserMarkdown('')).toEqual([])
    expect(analyserMarkdown('\n\n  \n')).toEqual([])
  })
})

describe('analyserFragments', () => {
  it('découpe le gras', () => {
    expect(analyserFragments('Un **mot** important')).toEqual([
      { texte: 'Un ', gras: false },
      { texte: 'mot', gras: true },
      { texte: ' important', gras: false },
    ])
  })

  it("laisse le texte tel quel quand le gras n'est pas refermé", () => {
    expect(analyserFragments('Un **mot')).toEqual([{ texte: 'Un **mot', gras: false }])
  })
})
