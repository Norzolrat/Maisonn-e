import { describe, expect, it } from 'vitest'
import {
  chiffrer,
  dechiffrer,
  depuisBase64,
  derivierClesDirectement,
  ErreurDechiffrement,
  ITERATIONS,
  nouveauSel,
  versBase64,
} from './crypto'

// La dérivation est coûteuse par construction : on la fait une fois pour toutes.
const sel = nouveauSel()
const autreSel = nouveauSel()
const cles = await derivierClesDirectement('phrase secrète de démonstration', sel)

describe('dérivation', () => {
  it('respecte le plancher de 300 000 itérations (§6.1)', () => {
    expect(ITERATIONS).toBeGreaterThanOrEqual(300_000)
  })

  it('rend la même clé pour la même phrase et le même sel', async () => {
    const bis = await derivierClesDirectement('phrase secrète de démonstration', sel)
    expect(bis.motDePasseAuth).toBe(cles.motDePasseAuth)

    // Et la clé de chiffrement suit : ce qu'une dérivation scelle, l'autre l'ouvre.
    const enveloppe = await chiffrer(cles.chiffrement, { note: 'bonjour' })
    await expect(dechiffrer(bis.chiffrement, enveloppe)).resolves.toEqual({ note: 'bonjour' })
  })

  it('rend des clés différentes pour une phrase différente', async () => {
    const autre = await derivierClesDirectement('une autre phrase', sel)
    expect(autre.motDePasseAuth).not.toBe(cles.motDePasseAuth)
  })

  it('rend des clés différentes pour un sel différent', async () => {
    const autre = await derivierClesDirectement('phrase secrète de démonstration', autreSel)
    expect(autre.motDePasseAuth).not.toBe(cles.motDePasseAuth)
  })

  it("ne transmet jamais la phrase : le secret d'authentification ne la contient pas", () => {
    // Le serveur ne reçoit que ceci. Il doit être opaque.
    expect(cles.motDePasseAuth).not.toContain('phrase')
    expect(cles.motDePasseAuth).toMatch(/^[0-9a-f]{64}$/)
  })

  it("la clé de chiffrement n'est pas extractible", () => {
    // Même avec la main sur l'onglet, on ne peut pas l'exporter pour l'exfiltrer.
    expect(cles.chiffrement.extractable).toBe(false)
  })
})

describe('chiffrer / déchiffrer', () => {
  it("fait l'aller-retour sur un objet métier", async () => {
    const note = {
      id: 'n1',
      contenu: 'Lucas a bien mangé — accents, apostrophes ’ et emoji 🍎',
      categorie: 'observation',
    }
    const enveloppe = await chiffrer(cles.chiffrement, note)
    await expect(dechiffrer(cles.chiffrement, enveloppe)).resolves.toEqual(note)
  })

  it('ne laisse rien de lisible dans le chiffré (§2)', async () => {
    const enveloppe = await chiffrer(cles.chiffrement, { contenu: 'Lucas a bien mangé' })
    const clair = new TextDecoder().decode(depuisBase64(enveloppe.ciphertext))
    expect(clair).not.toContain('Lucas')
    expect(enveloppe.ciphertext).not.toContain('Lucas')
  })

  it('emploie un IV neuf à chaque fois', async () => {
    const a = await chiffrer(cles.chiffrement, { x: 1 })
    const b = await chiffrer(cles.chiffrement, { x: 1 })
    expect(a.iv).not.toBe(b.iv)
    // Deux chiffrés du même contenu ne doivent pas se ressembler.
    expect(a.ciphertext).not.toBe(b.ciphertext)
  })

  it('refuse une mauvaise clé plutôt que de rendre n’importe quoi', async () => {
    const autre = await derivierClesDirectement('mauvaise phrase', sel)
    const enveloppe = await chiffrer(cles.chiffrement, { secret: 'oui' })

    await expect(dechiffrer(autre.chiffrement, enveloppe)).rejects.toThrow(ErreurDechiffrement)
  })

  it('détecte une altération du chiffré', async () => {
    const enveloppe = await chiffrer(cles.chiffrement, { secret: 'oui' })
    const octets = depuisBase64(enveloppe.ciphertext)
    octets[0] = (octets[0] ?? 0) ^ 0xff

    await expect(
      dechiffrer(cles.chiffrement, { ...enveloppe, ciphertext: versBase64(octets) }),
    ).rejects.toThrow(ErreurDechiffrement)
  })

  it("dit ce qui s'est passé, sans jargon (§7)", async () => {
    const autre = await derivierClesDirectement('mauvaise phrase', sel)
    const enveloppe = await chiffrer(cles.chiffrement, { x: 1 })

    await expect(dechiffrer(autre.chiffrement, enveloppe)).rejects.toThrow(/phrase secrète/)
  })
})

describe('base64', () => {
  it("fait l'aller-retour sur des octets quelconques", () => {
    const octets = new Uint8Array([0, 1, 127, 128, 255, 42])
    expect([...depuisBase64(versBase64(octets))]).toEqual([...octets])
  })
})
