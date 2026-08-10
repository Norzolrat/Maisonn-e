import { describe, expect, it, vi } from 'vitest'
import type { Enfant, Note } from '../db/types'
import { fuitesRestantes } from './pseudonymiseur'
import { ErreurGeneration, genererRapport, preparerEnvoi, restituer } from './rapport'

const lucas: Enfant = {
  id: 'e1',
  prenom: 'Lucas',
  initialeNom: 'B',
  dateNaissance: '2017-03-14',
  dateArrivee: '2024-06-01',
  typeAccueil: 'permanent',
  actif: true,
  couleur: '#2E6B5E',
  referentAse: 'Mme Rivière',
  servicePlaceur: 'ASE — circonscription Nord',
  etablissement: 'École élémentaire Jean-Moulin',
  medecin: 'Dr Aubert',
  contactReferent: '02 00 00 00 01',
}

function note(id: string, date: string, categorie: Note['categorie'], contenu: string): Note {
  return {
    id,
    enfantId: 'e1',
    date,
    creeLe: `${date}T19:00:00.000Z`,
    categorie,
    contenu,
    source: 'clavier',
    brouillon: false,
  }
}

const notes: Note[] = [
  note('1', '2026-06-03', 'observation', 'Lucas a mis la table sans qu’on le lui demande.'),
  note('2', '2026-06-10', 'sante', 'Rendez-vous chez Dr Aubert avec Lucas B. Tout va bien.'),
  note('3', '2026-06-14', 'famille', 'Mme Rivière a appelé au sujet de Lucas.'),
  note('4', '2026-06-20', 'scolarite', 'École élémentaire Jean-Moulin signale des progrès.'),
]

describe("le test du §6.3 : rien d'identifiant ne doit sortir", () => {
  it("ne laisse aucun prénom d'enfant dans le corps de requête sortant", () => {
    const { charge } = preparerEnvoi({ enfant: lucas, notes, debut: '2026-06-01', fin: '2026-06-30' })
    const corpsSortant = JSON.stringify(charge)

    // L'assertion que le brief exige, écrite le plus littéralement possible.
    expect(corpsSortant.toLowerCase()).not.toContain('lucas')
  })

  it("ne laisse sortir aucune des autres identités de la fiche", () => {
    const { charge, fuites } = preparerEnvoi({
      enfant: lucas,
      notes,
      debut: '2026-06-01',
      fin: '2026-06-30',
    })
    const corpsSortant = JSON.stringify(charge)

    expect(fuites).toEqual([])
    for (const identite of ['Rivière', 'Aubert', 'Jean-Moulin', 'circonscription']) {
      expect(corpsSortant).not.toContain(identite)
    }
  })

  it('attrape une fuite quand la note contient une variante non masquée', () => {
    // Vérifie que le verrou détecte quelque chose, plutôt que de toujours dire oui.
    const avecFrere = [...notes, note('5', '2026-06-22', 'famille', 'Son frère Théo est venu.')]
    const { charge } = preparerEnvoi({
      enfant: lucas,
      notes: avecFrere,
      debut: '2026-06-01',
      fin: '2026-06-30',
    })

    // Théo n'est pas dans la fiche : le module ne peut pas le connaître, et c'est
    // exactement la limite que l'écran d'aperçu doit rendre visible (§6.3).
    expect(JSON.stringify(charge)).toContain('Théo')
    expect(fuitesRestantes(JSON.stringify(charge), lucas, ['Théo'])).toContain('Théo')

    // Ajouté aux termes libres, il est masqué et la fuite disparaît.
    const avecTerme = preparerEnvoi({
      enfant: lucas,
      notes: avecFrere,
      debut: '2026-06-01',
      fin: '2026-06-30',
      termesLibres: ['Théo'],
    })
    expect(JSON.stringify(avecTerme.charge)).not.toContain('Théo')
    expect(avecTerme.fuites).toEqual([])
  })
})

describe('preparerEnvoi', () => {
  it('groupe par catégorie et trie par date (§6.4)', () => {
    const { charge } = preparerEnvoi({ enfant: lucas, notes, debut: '2026-06-01', fin: '2026-06-30' })

    expect(charge.groupes.map((g) => g.categorie)).toEqual([
      'sante',
      'scolarite',
      'observation',
      'famille',
    ])
    const famille = charge.groupes.find((g) => g.categorie === 'famille')
    expect(famille?.notes[0]?.date).toBe('2026-06-14')
  })

  it("joint la période, le type d'accueil et l'âge", () => {
    const { charge } = preparerEnvoi({ enfant: lucas, notes, debut: '2026-06-01', fin: '2026-06-30' })

    expect(charge.debut).toBe('2026-06-01')
    expect(charge.fin).toBe('2026-06-30')
    expect(charge.typeAccueil).toBe('permanent')
    expect(charge.age).toBeGreaterThan(0)
  })

  it("n'émet aucun groupe vide", () => {
    const { charge } = preparerEnvoi({
      enfant: lucas,
      notes: [notes[0] as Note],
      debut: '2026-06-01',
      fin: '2026-06-30',
    })

    expect(charge.groupes).toHaveLength(1)
    expect(charge.groupes[0]?.notes).toHaveLength(1)
  })
})

describe('restituer', () => {
  it('remet les identités localement dans la réponse', () => {
    const { table } = preparerEnvoi({ enfant: lucas, notes, debut: '2026-06-01', fin: '2026-06-30' })
    const reponse = '## Santé\n\n[ENFANT] a vu [MEDECIN] le 10 juin.'

    expect(restituer(reponse, table)).toBe('## Santé\n\nLucas a vu Dr Aubert le 10 juin.')
  })
})

describe('genererRapport', () => {
  const charge = { debut: '2026-06-01', fin: '2026-06-30', typeAccueil: 'permanent', age: 9, groupes: [] }

  it('rend le contenu quand le service répond', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ contenu: '## Santé' }), { status: 200 }))),
    )

    await expect(genererRapport(charge)).resolves.toBe('## Santé')
    vi.unstubAllGlobals()
  })

  it("relaie le message du service plutôt qu'un code brut", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ erreur: 'Clé absente.' }), { status: 503 })),
      ),
    )

    await expect(genererRapport(charge)).rejects.toThrow('Clé absente.')
    vi.unstubAllGlobals()
  })

  it('rassure quand le service est injoignable (§7)', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('réseau'))))

    // Le message doit dire ce qui s'est passé ET que rien n'est perdu.
    await expect(genererRapport(charge)).rejects.toThrow(ErreurGeneration)
    await expect(genererRapport(charge)).rejects.toThrow(/notes sont intactes/)
    vi.unstubAllGlobals()
  })
})
