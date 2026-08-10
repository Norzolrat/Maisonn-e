import { beforeEach, describe, expect, it } from 'vitest'
import { bd } from './schema'
import { amorcerDemonstration } from './seed'

async function viderLaBase() {
  await bd.transaction('rw', bd.enfants, bd.notes, bd.rapports, async () => {
    await bd.enfants.clear()
    await bd.notes.clear()
    await bd.rapports.clear()
  })
}

describe('jeu de démonstration', () => {
  beforeEach(viderLaBase)

  it('crée trois enfants et une trentaine de notes', async () => {
    await amorcerDemonstration()

    expect(await bd.enfants.count()).toBe(3)
    expect(await bd.notes.count()).toBeGreaterThanOrEqual(30)
  })

  it("n'écrase jamais une base qui contient déjà des données", async () => {
    // Le garde-fou du §8 : le seed ne doit pas pouvoir détruire les notes réelles
    // d'une utilisatrice, même si quelqu'un l'appelle par erreur.
    await bd.enfants.add({
      id: 'reel-1',
      prenom: 'Enfant',
      initialeNom: 'R',
      dateNaissance: '2015-01-01',
      dateArrivee: '2024-01-01',
      typeAccueil: 'permanent',
      actif: true,
      couleur: '#2E6B5E',
    })

    await amorcerDemonstration()

    expect(await bd.enfants.count()).toBe(1)
    expect(await bd.notes.count()).toBe(0)
  })

  it('est idempotent : deux appels ne dupliquent rien', async () => {
    await amorcerDemonstration()
    const enfants = await bd.enfants.count()
    const notes = await bd.notes.count()

    await amorcerDemonstration()

    expect(await bd.enfants.count()).toBe(enfants)
    expect(await bd.notes.count()).toBe(notes)
  })

  it('rattache chaque note à un enfant existant', async () => {
    await amorcerDemonstration()

    const ids = new Set((await bd.enfants.toArray()).map((e) => e.id))
    const orphelines = (await bd.notes.toArray()).filter((n) => !ids.has(n.enfantId))

    expect(orphelines).toEqual([])
  })

  it('couvre les six catégories de note', async () => {
    await amorcerDemonstration()

    const categories = new Set((await bd.notes.toArray()).map((n) => n.categorie))

    expect(categories.size).toBe(6)
  })

  it('donne à chaque enfant une couleur distincte (§7)', async () => {
    await amorcerDemonstration()

    const couleurs = (await bd.enfants.toArray()).map((e) => e.couleur)

    expect(new Set(couleurs).size).toBe(couleurs.length)
  })
})

describe("index [enfantId+date] — la requête du journal (§5.2)", () => {
  beforeEach(async () => {
    await viderLaBase()
    await amorcerDemonstration()
  })

  it("ne remonte que les notes de l'enfant demandé, triées par date", async () => {
    const notes = await bd.notes
      .where('[enfantId+date]')
      .between(['demo-lucas', ''], ['demo-lucas', '￿'], true, true)
      .toArray()

    expect(notes.length).toBeGreaterThan(0)
    expect(notes.every((n) => n.enfantId === 'demo-lucas')).toBe(true)

    const dates = notes.map((n) => n.date)
    expect(dates).toEqual([...dates].sort())
  })

  it('isole bien les enfants les uns des autres', async () => {
    const lucas = await bd.notes
      .where('[enfantId+date]')
      .between(['demo-lucas', ''], ['demo-lucas', '￿'], true, true)
      .count()
    const total = await bd.notes.count()

    expect(lucas).toBeGreaterThan(0)
    expect(lucas).toBeLessThan(total)
  })
})
