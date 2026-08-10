import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bd } from '../db/schema'
import {
  enregistrerEnfant,
  enregistrerNote,
  nombreEnAttente,
  supprimerNote,
} from '../db/depot'
import type { Enfant, Note } from '../db/types'
import { chiffrer, dechiffrer, derivierClesDirectement, nouveauSel } from './crypto'
import { oublierHorodatage, synchroniser, type EnveloppeReseau } from './synchronisation'

const cles = await derivierClesDirectement('phrase de test', nouveauSel())
const cle = cles.chiffrement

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

function note(id: string, contenu: string): Note {
  return {
    id,
    enfantId: 'e1',
    date: '2026-08-10',
    creeLe: '2026-08-10T19:00:00.000Z',
    categorie: 'observation',
    contenu,
    source: 'clavier',
    brouillon: false,
  }
}

/** Serveur factice : il ne voit que des octets, exactement comme le vrai. */
function serveur(initial: EnveloppeReseau[] = []) {
  const stockage = new Map(initial.map((e) => [e.id, e]))
  const recus: EnveloppeReseau[] = []

  const fetchFactice = vi.fn(async (url: string | URL, options?: RequestInit) => {
    const chemin = String(url)
    if (options?.method === 'POST') {
      const corps = JSON.parse(String(options.body)) as { enregistrements: EnveloppeReseau[] }
      for (const e of corps.enregistrements) {
        recus.push(e)
        const existant = stockage.get(e.id)
        // Dernier écrit gagnant, comme la clause `where` du vrai serveur.
        if (!existant || existant.modifieLe < e.modifieLe) stockage.set(e.id, e)
      }
      return new Response(JSON.stringify({ horodatage: '2026-08-10T20:00:00.000Z' }), { status: 200 })
    }

    const depuis = new URL(chemin, 'http://x').searchParams.get('depuis')
    const enregistrements = [...stockage.values()].filter((e) => !depuis || e.modifieLe > depuis)
    return new Response(
      JSON.stringify({ enregistrements, horodatage: '2026-08-10T20:00:00.000Z' }),
      { status: 200 },
    )
  })

  return { stockage, recus, fetchFactice }
}

beforeEach(async () => {
  await bd.transaction('rw', bd.enfants, bd.notes, bd.reglages, bd.suivi, async () => {
    await bd.enfants.clear()
    await bd.notes.clear()
    await bd.reglages.clear()
    await bd.suivi.clear()
  })
  vi.unstubAllGlobals()
})

describe('envoi', () => {
  it("n'envoie que du chiffré : rien de lisible ne sort (§2)", async () => {
    await enregistrerEnfant(lucas)
    await enregistrerNote(note('n1', 'Lucas a bien mangé.'))

    const { recus, fetchFactice } = serveur()
    vi.stubGlobal('fetch', fetchFactice)
    await synchroniser(cle, 'jeton')

    const corpsSortant = JSON.stringify(recus)
    expect(corpsSortant.toLowerCase()).not.toContain('lucas')
    expect(corpsSortant).not.toContain('bien mangé')
    expect(recus).toHaveLength(2)
  })

  it('envoie ce que le serveur peut relire avec la même clé', async () => {
    await enregistrerEnfant(lucas)

    const { recus, fetchFactice } = serveur()
    vi.stubGlobal('fetch', fetchFactice)
    await synchroniser(cle, 'jeton')

    const enveloppe = recus.find((e) => e.id === 'enfants:e1')
    await expect(dechiffrer(cle, { ciphertext: enveloppe!.ciphertext, iv: enveloppe!.iv })).resolves.toEqual(
      lucas,
    )
  })

  it('ne renvoie pas deux fois la même modification', async () => {
    await enregistrerEnfant(lucas)
    const { fetchFactice } = serveur()
    vi.stubGlobal('fetch', fetchFactice)

    const premier = await synchroniser(cle, 'jeton')
    const second = await synchroniser(cle, 'jeton')

    expect(premier.envoyes).toBe(1)
    expect(second.envoyes).toBe(0)
    expect(await nombreEnAttente()).toBe(0)
  })

  it('propage une suppression sous forme de pierre tombale (§6.1)', async () => {
    await enregistrerNote(note('n1', 'à supprimer'))
    const { fetchFactice, stockage } = serveur()
    vi.stubGlobal('fetch', fetchFactice)
    await synchroniser(cle, 'jeton')

    await supprimerNote('n1')
    await synchroniser(cle, 'jeton')

    const tombe = stockage.get('notes:n1')
    expect(tombe?.supprimeLe).not.toBeNull()
    expect(tombe?.ciphertext).toBe('')
  })
})

describe('réception', () => {
  it('applique un enregistrement distant inconnu ici', async () => {
    const distant = await chiffrer(cle, note('n9', 'Venue du serveur.'))
    const { fetchFactice } = serveur([
      {
        id: 'notes:n9',
        type: 'notes',
        modifieLe: '2026-08-10T12:00:00.000Z',
        supprimeLe: null,
        ...distant,
      },
    ])
    vi.stubGlobal('fetch', fetchFactice)

    const resultat = await synchroniser(cle, 'jeton')

    expect(resultat.recus).toBe(1)
    expect((await bd.notes.get('n9'))?.contenu).toBe('Venue du serveur.')
  })

  it("n'écrase pas une modification locale plus récente", async () => {
    await enregistrerNote(note('n1', 'version locale, plus récente'))
    const ancien = await chiffrer(cle, note('n1', 'version serveur, plus ancienne'))
    const { fetchFactice } = serveur([
      {
        id: 'notes:n1',
        type: 'notes',
        modifieLe: '2020-01-01T00:00:00.000Z',
        supprimeLe: null,
        ...ancien,
      },
    ])
    vi.stubGlobal('fetch', fetchFactice)

    await synchroniser(cle, 'jeton')

    expect((await bd.notes.get('n1'))?.contenu).toBe('version locale, plus récente')
  })

  it('applique une suppression distante', async () => {
    await enregistrerNote(note('n1', 'sera supprimée ailleurs'))
    const { fetchFactice } = serveur([
      {
        id: 'notes:n1',
        type: 'notes',
        modifieLe: '2099-01-01T00:00:00.000Z',
        supprimeLe: '2099-01-01T00:00:00.000Z',
        ciphertext: '',
        iv: '',
      },
    ])
    vi.stubGlobal('fetch', fetchFactice)

    await synchroniser(cle, 'jeton')

    expect(await bd.notes.get('n1')).toBeUndefined()
  })

  it('ne ressuscite pas une note supprimée ici — le rôle des pierres tombales', async () => {
    await enregistrerNote(note('n1', 'supprimée sur cet appareil'))
    const ancien = await chiffrer(cle, note('n1', 'encore vivante sur le serveur'))
    const { fetchFactice } = serveur([
      {
        id: 'notes:n1',
        type: 'notes',
        modifieLe: '2020-01-01T00:00:00.000Z',
        supprimeLe: null,
        ...ancien,
      },
    ])
    vi.stubGlobal('fetch', fetchFactice)

    await supprimerNote('n1')
    await synchroniser(cle, 'jeton')

    expect(await bd.notes.get('n1')).toBeUndefined()
  })

  it('ne se renvoie pas ce qu’il vient de recevoir', async () => {
    const distant = await chiffrer(cle, note('n9', 'venue du serveur'))
    const { fetchFactice, recus } = serveur([
      {
        id: 'notes:n9',
        type: 'notes',
        modifieLe: '2026-08-10T12:00:00.000Z',
        supprimeLe: null,
        ...distant,
      },
    ])
    vi.stubGlobal('fetch', fetchFactice)

    await synchroniser(cle, 'jeton')
    const apres = await synchroniser(cle, 'jeton')

    expect(apres.envoyes).toBe(0)
    expect(recus).toHaveLength(0)
  })
})

describe('pannes', () => {
  it('rassure au lieu de perdre les notes (§7)', async () => {
    await enregistrerEnfant(lucas)
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('réseau'))))

    await expect(synchroniser(cle, 'jeton')).rejects.toThrow(/enregistrées sur cet appareil/)
    // Et surtout : rien n'est perdu, la modification reste à envoyer.
    expect(await nombreEnAttente()).toBe(1)
  })

  it('relaie le message du serveur', async () => {
    await enregistrerEnfant(lucas)
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(JSON.stringify({ erreur: 'Non autorisé.' }), { status: 401 }))),
    )

    await expect(synchroniser(cle, 'jeton')).rejects.toThrow('Non autorisé.')
  })

  it('refuse de déchiffrer avec une autre phrase secrète', async () => {
    const autres = await derivierClesDirectement('une autre phrase', nouveauSel())
    const distant = await chiffrer(autres.chiffrement, note('n9', 'chiffrée autrement'))
    const { fetchFactice } = serveur([
      {
        id: 'notes:n9',
        type: 'notes',
        modifieLe: '2026-08-10T12:00:00.000Z',
        supprimeLe: null,
        ...distant,
      },
    ])
    vi.stubGlobal('fetch', fetchFactice)

    await expect(synchroniser(cle, 'jeton')).rejects.toThrow(/phrase secrète/)
  })
})

describe('horodatage', () => {
  it('ne redemande que ce qui a changé depuis la dernière fois', async () => {
    await enregistrerEnfant(lucas)
    const { fetchFactice } = serveur()
    vi.stubGlobal('fetch', fetchFactice)

    await synchroniser(cle, 'jeton')
    fetchFactice.mockClear()
    await synchroniser(cle, 'jeton')

    const appelLecture = fetchFactice.mock.calls.find(([, options]) => options?.method !== 'POST')
    expect(String(appelLecture?.[0])).toContain('depuis=')
  })

  it('retire tout depuis l’origine après remise à zéro', async () => {
    await enregistrerEnfant(lucas)
    const { fetchFactice } = serveur()
    vi.stubGlobal('fetch', fetchFactice)
    await synchroniser(cle, 'jeton')

    await oublierHorodatage()
    fetchFactice.mockClear()
    await synchroniser(cle, 'jeton')

    const appelLecture = fetchFactice.mock.calls.find(([, options]) => options?.method !== 'POST')
    expect(String(appelLecture?.[0])).not.toContain('depuis=')
  })
})
