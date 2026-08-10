import { describe, expect, it } from 'vitest'
import type { CategorieNote, Note } from '../db/types'
import { apercu, filtrerParCategories, grouperParJour } from './notes'

function note(partiel: Partial<Note> & Pick<Note, 'id' | 'date'>): Note {
  return {
    enfantId: 'e1',
    creeLe: `${partiel.date}T12:00:00.000Z`,
    categorie: 'observation',
    contenu: 'contenu',
    source: 'clavier',
    brouillon: false,
    ...partiel,
  }
}

describe('grouperParJour', () => {
  it('groupe par jour, du plus récent au plus ancien', () => {
    const journees = grouperParJour([
      note({ id: 'a', date: '2026-08-03' }),
      note({ id: 'b', date: '2026-08-10' }),
      note({ id: 'c', date: '2026-08-03' }),
    ])

    expect(journees.map((j) => j.date)).toEqual(['2026-08-10', '2026-08-03'])
    expect(journees[1]?.notes).toHaveLength(2)
  })

  it("n'invente aucune journée entre deux notes éloignées", () => {
    // Un jour vide n'affiche rien plutôt qu'un vide décoratif (§5.2).
    const journees = grouperParJour([
      note({ id: 'a', date: '2026-08-01' }),
      note({ id: 'b', date: '2026-08-20' }),
    ])

    expect(journees).toHaveLength(2)
  })

  it('place la note saisie en dernier en tête de sa journée', () => {
    const journees = grouperParJour([
      note({ id: 'tot', date: '2026-08-10', creeLe: '2026-08-10T08:00:00.000Z' }),
      note({ id: 'tard', date: '2026-08-10', creeLe: '2026-08-10T21:00:00.000Z' }),
    ])

    expect(journees[0]?.notes.map((n) => n.id)).toEqual(['tard', 'tot'])
  })

  it('ne modifie pas le tableau reçu', () => {
    const entree = [note({ id: 'a', date: '2026-08-03' }), note({ id: 'b', date: '2026-08-10' })]
    const copie = [...entree]

    grouperParJour(entree)

    expect(entree).toEqual(copie)
  })

  it('accepte une date ISO complète comme une date courte', () => {
    const journees = grouperParJour([
      note({ id: 'a', date: '2026-08-10T09:30:00.000Z' }),
      note({ id: 'b', date: '2026-08-10' }),
    ])

    expect(journees).toHaveLength(1)
    expect(journees[0]?.date).toBe('2026-08-10')
  })
})

describe('filtrerParCategories', () => {
  const notes = [
    note({ id: 'a', date: '2026-08-10', categorie: 'sante' }),
    note({ id: 'b', date: '2026-08-10', categorie: 'incident' }),
    note({ id: 'c', date: '2026-08-10', categorie: 'observation' }),
  ]

  it('sans catégorie retenue, ne cache rien', () => {
    expect(filtrerParCategories(notes, [])).toHaveLength(3)
  })

  it('retient exactement les catégories demandées', () => {
    const retenues: CategorieNote[] = ['sante', 'incident']
    expect(filtrerParCategories(notes, retenues).map((n) => n.id)).toEqual(['a', 'b'])
  })
})

describe('apercu', () => {
  it("ne garde que la première ligne", () => {
    expect(apercu('Première ligne\nSeconde ligne')).toBe('Première ligne')
  })

  it('tronque proprement les lignes longues', () => {
    expect(apercu('a'.repeat(200), 10)).toBe(`${'a'.repeat(10)}…`)
  })

  it('supporte un contenu vide', () => {
    expect(apercu('')).toBe('')
  })
})
