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
  niveauScolaire: 'CE2',
  couleur: '#2E6B5E',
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

/**
 * L'entourage ne vient plus de la fiche, qui s'est réduite à l'identité (§5.2) :
 * c'est l'utilisatrice qui le déclare. Les tests le passent donc explicitement,
 * comme l'appelant réel doit le faire.
 */
const ENTOURAGE = ['Mme Rivière', 'Dr Aubert', 'École élémentaire Jean-Moulin']

describe("le test du §6.3 : rien d'identifiant ne doit sortir", () => {
  it("ne laisse aucun prénom d'enfant dans le corps de requête sortant", () => {
    const { charge } = preparerEnvoi({ enfant: lucas, notes, debut: '2026-06-01', fin: '2026-06-30' })
    const corpsSortant = JSON.stringify(charge)

    // L'assertion que le brief exige, écrite le plus littéralement possible.
    expect(corpsSortant.toLowerCase()).not.toContain('lucas')
  })

  it("ne laisse sortir aucune des identités déclarées en termes libres", () => {
    const { charge, fuites } = preparerEnvoi({
      enfant: lucas,
      notes,
      debut: '2026-06-01',
      fin: '2026-06-30',
      termesLibres: ENTOURAGE,
    })
    const corpsSortant = JSON.stringify(charge)

    expect(fuites).toEqual([])
    for (const identite of ['Rivière', 'Aubert', 'Jean-Moulin']) {
      expect(corpsSortant).not.toContain(identite)
    }
  })

  it("laisse sortir l'entourage non déclaré — la limite assumée du §6.3", () => {
    // Depuis que la fiche ne porte plus le référent ni le médecin, rien ne les
    // masque tant que l'utilisatrice ne les a pas saisis. L'écran d'aperçu du
    // §5.4 est le seul endroit où cela se voit avant l'envoi : ce test existe
    // pour que la régression soit constatée, pas oubliée.
    const { charge } = preparerEnvoi({
      enfant: lucas,
      notes,
      debut: '2026-06-01',
      fin: '2026-06-30',
    })
    const corpsSortant = JSON.stringify(charge)

    expect(corpsSortant.toLowerCase()).not.toContain('lucas')
    expect(corpsSortant).toContain('Aubert')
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
    const { table } = preparerEnvoi({
      enfant: lucas,
      notes,
      debut: '2026-06-01',
      fin: '2026-06-30',
      termesLibres: ENTOURAGE,
    })
    const reponse = '## Santé\n\n[ENFANT] a vu [AUTRE_2] le 10 juin.'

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

    await expect(genererRapport(charge)).resolves.toEqual({ contenu: '## Santé' })
    vi.unstubAllGlobals()
  })

  it('remonte l’avertissement de troncature', async () => {
    // Un brouillon coupé au milieu d'une rubrique ne doit jamais passer pour
    // complet : l'écran de relecture s'appuie sur ce champ pour le signaler.
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ contenu: '## Santé', avertissement: 'tronqué' }), {
            status: 200,
          }),
        ),
      ),
    )

    await expect(genererRapport(charge)).resolves.toEqual({
      contenu: '## Santé',
      avertissement: 'tronqué',
    })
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
