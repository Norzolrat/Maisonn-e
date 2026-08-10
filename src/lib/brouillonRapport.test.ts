import { describe, expect, it } from 'vitest'
import type { Enfant, Note } from '../db/types'
import { assemblerBrouillon, RUBRIQUES } from './brouillonRapport'

const lucas: Enfant = {
  id: 'e1',
  prenom: 'Lucas',
  initialeNom: 'B',
  dateNaissance: '2017-03-14',
  dateArrivee: '2024-06-01',
  typeAccueil: 'permanent',
  actif: true,
  couleur: '#2E6B5E',
}

function note(
  id: string,
  date: string,
  categorie: Note['categorie'],
  contenu: string,
): Note {
  return {
    id,
    enfantId: 'e1',
    date,
    creeLe: `${date.slice(0, 10)}T19:00:00.000Z`,
    categorie,
    contenu,
    source: 'clavier',
    brouillon: false,
  }
}

const periode = { debut: '2026-06-01', fin: '2026-06-30' }

describe('assemblage du brouillon', () => {
  it('suit les rubriques du §6.4, dans l’ordre', () => {
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [
        note('1', '2026-06-10', 'famille', 'Visite médiatisée.'),
        note('2', '2026-06-05', 'sante', 'Contrôle chez le médecin.'),
        note('3', '2026-06-07', 'scolarite', 'Devoirs faits sans opposition.'),
      ],
      ...periode,
    })

    const titres = [...brouillon.matchAll(/^## (.+)$/gm)].map((m) => m[1])
    expect(titres).toEqual([
      'Santé',
      'Scolarité',
      'Relations familiales',
      'Synthèse et perspectives',
    ])
  })

  it('cite les notes telles quelles, sans reformuler', () => {
    const contenu = 'A mis la table sans qu’on le lui demande. L’a signalé deux fois.'
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [note('1', '2026-06-10', 'observation', contenu)],
      ...periode,
    })

    expect(brouillon).toContain(contenu)
  })

  it('n’invente rien : chaque mot du corps vient des notes ou de la trame', () => {
    // Le test qui justifie ce module. Tout ce qui n'est ni un intitulé fixe ni
    // une date doit provenir mot pour mot des notes fournies.
    const notes = [
      note('1', '2026-06-05', 'sante', 'Contrôle chez le médecin.'),
      note('2', '2026-06-07', 'scolarite', 'Devoirs faits sans opposition.'),
    ]
    const brouillon = assemblerBrouillon({ enfant: lucas, notes, ...periode })

    const trame = [
      ...RUBRIQUES.map((r) => r.titre),
      'Synthèse et perspectives',
      'À rédiger',
      'Rubriques sans note sur cette période',
      'À compléter si la situation le demande',
      'notes',
      'reprises',
      'pour',
      'citées telles qu’elles ont été écrites',
      'Lucas',
      'du',
      'au',
      '2026-06-01',
      '2026-06-30',
    ]

    // On retire la trame, les dates formatées et la ponctuation ; il ne doit
    // rester que du texte présent dans les notes.
    let reste = brouillon
    for (const morceau of trame) reste = reste.split(morceau).join(' ')
    for (const n of notes) reste = reste.split(n.contenu.trim()).join(' ')
    reste = reste
      .replace(/\*\*[^*]*\*\*/g, ' ') // les en-têtes de date déjà consommés
      .replace(/^[#\-_*|\s.,:;—–-]*$/gm, '')
      .trim()

    expect(reste).toBe('')
  })

  it('omet une rubrique sans note et la signale, plutôt que de la meubler', () => {
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [note('1', '2026-06-05', 'sante', 'Contrôle.')],
      ...periode,
    })

    expect(brouillon).not.toContain('## Scolarité')
    expect(brouillon).toContain('Rubriques sans note sur cette période')
    expect(brouillon).toContain('Scolarité')
    expect(brouillon).toContain('Autonomie')
  })

  it('regroupe observations et incidents dans « Développement et comportement »', () => {
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [
        note('1', '2026-06-05', 'observation', 'A rangé sa chambre.'),
        note('2', '2026-06-06', 'incident', 'Refus d’aller se coucher.'),
      ],
      ...periode,
    })

    const section = brouillon.split('## Développement et comportement')[1]?.split('##')[0] ?? ''
    expect(section).toContain('A rangé sa chambre.')
    expect(section).toContain('Refus d’aller se coucher.')
  })

  it('trie chaque rubrique par date, du plus ancien au plus récent', () => {
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [
        note('tard', '2026-06-20', 'sante', 'Deuxième rendez-vous.'),
        note('tot', '2026-06-05', 'sante', 'Premier rendez-vous.'),
      ],
      ...periode,
    })

    expect(brouillon.indexOf('Premier rendez-vous')).toBeLessThan(
      brouillon.indexOf('Deuxième rendez-vous'),
    )
  })

  it('affiche l’heure quand la note en porte une', () => {
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [note('1', '2026-06-05T11:15', 'sante', 'Contrôle.')],
      ...periode,
    })

    expect(brouillon).toContain('11:15')
  })

  it('n’invente pas de minuit pour une note sans heure', () => {
    const brouillon = assemblerBrouillon({
      enfant: lucas,
      notes: [note('1', '2026-06-05', 'sante', 'Contrôle.')],
      ...periode,
    })

    expect(brouillon).not.toContain('00:00')
  })

  it('laisse toujours la synthèse à rédiger : c’est son jugement, pas le nôtre', () => {
    const brouillon = assemblerBrouillon({ enfant: lucas, notes: [], ...periode })

    expect(brouillon).toContain('## Synthèse et perspectives')
    expect(brouillon).toContain('_À rédiger._')
  })

  it('reste lisible sans aucune note', () => {
    const brouillon = assemblerBrouillon({ enfant: lucas, notes: [], ...periode })

    expect(brouillon).toContain('Rubriques sans note sur cette période')
    expect(brouillon).toContain('0 note')
  })
})
