import { describe, expect, it } from 'vitest'
import { MOTS } from './mots'
import { formeValide, genererPhrase, normaliserPhrase, NOMBRE_DE_MOTS } from './phraseSecrete'

describe('la liste de mots', () => {
  it('compte exactement 512 mots distincts', () => {
    // C'est de ce nombre que dépend l'entropie annoncée : 9 bits par mot.
    expect(MOTS).toHaveLength(512)
    expect(new Set(MOTS).size).toBe(512)
  })

  it('ne contient que des mots recopiables sans hésitation', () => {
    // Sans accent ni trait d'union : la phrase se retape à la main sur un
    // second appareil, et un accent mal saisi rendrait les notes illisibles.
    for (const mot of MOTS) {
      expect(mot).toMatch(/^[a-z]{3,12}$/)
    }
  })
})

describe('genererPhrase', () => {
  it('rend sept mots de la liste', () => {
    const mots = genererPhrase().split(' ')
    expect(mots).toHaveLength(NOMBRE_DE_MOTS)
    for (const mot of mots) expect(MOTS).toContain(mot)
  })

  it('ne rend pas deux fois la même phrase', () => {
    // Ce n'est pas une mesure d'entropie, seulement le garde-fou qui attraperait
    // un générateur figé — le plus banal des bugs de ce genre de code.
    const phrases = new Set(Array.from({ length: 50 }, () => genererPhrase()))
    expect(phrases.size).toBe(50)
  })

  it('couvre toute la liste et pas seulement son début', () => {
    // Le repli par modulo favoriserait les premiers indices ; on vérifie qu'un
    // tirage massif atteint bien la fin de la liste.
    const vus = new Set<string>()
    for (let i = 0; i < 2000; i += 1) {
      for (const mot of genererPhrase().split(' ')) vus.add(mot)
    }
    expect(vus.has(MOTS.at(-1) ?? '')).toBe(true)
    expect(vus.size).toBeGreaterThan(400)
  })
})

describe('normaliserPhrase', () => {
  it('absorbe ce qu’une recopie à la main ajoute', () => {
    expect(normaliserPhrase('  Galet   BRUME\n cerise ')).toBe('galet brume cerise')
  })

  it('absorbe les accents posés par une correction automatique', () => {
    expect(normaliserPhrase('cérise galèt')).toBe('cerise galet')
  })
})

describe('formeValide', () => {
  it('accepte une phrase que le générateur vient de rendre', () => {
    expect(formeValide(genererPhrase())).toBe(true)
  })

  it('accepte la même phrase mal recopiée mais juste', () => {
    const phrase = genererPhrase()
    expect(formeValide(` ${phrase.toUpperCase()} `)).toBe(true)
  })

  it('refuse un mot manquant', () => {
    const mots = genererPhrase().split(' ')
    expect(formeValide(mots.slice(0, -1).join(' '))).toBe(false)
  })

  it('refuse un mot étranger à la liste', () => {
    const mots = genererPhrase().split(' ')
    mots[2] = 'zorglub'
    expect(formeValide(mots.join(' '))).toBe(false)
  })
})
