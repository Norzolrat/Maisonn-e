// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appliquerTheme, themeEffectif, themeEnregistre, THEMES } from './theme'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})
afterEach(() => vi.unstubAllGlobals())

describe('choix du thème', () => {
  it('suit le système tant que rien n’a été choisi', () => {
    expect(themeEnregistre()).toBe('systeme')
  })

  it('retient un choix explicite d’une session à l’autre', () => {
    appliquerTheme('sombre')
    expect(themeEnregistre()).toBe('sombre')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('retire l’attribut en mode système, pour rendre la main à la CSS', () => {
    // Poser data-theme="light" figerait le thème et ignorerait le réglage de
    // l'appareil : c'est l'absence d'attribut qui laisse agir prefers-color-scheme.
    appliquerTheme('sombre')
    appliquerTheme('systeme')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(localStorage.getItem('maisonnee:theme')).toBeNull()
  })

  it('permet de forcer le clair sur un appareil réglé en sombre', () => {
    appliquerTheme('clair')
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
  })

  it('ignore une valeur abîmée dans le stockage', () => {
    localStorage.setItem('maisonnee:theme', 'fluo')
    expect(themeEnregistre()).toBe('systeme')
  })

  it('ne casse pas si le stockage est refusé (navigation privée)', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('refusé') },
      setItem: () => { throw new Error('refusé') },
      removeItem: () => { throw new Error('refusé') },
    })
    expect(themeEnregistre()).toBe('systeme')
    expect(() => appliquerTheme('sombre')).not.toThrow()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })
})

describe('themeEffectif', () => {
  it('résout « système » selon la préférence de l’appareil', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(themeEffectif('systeme')).toBe('sombre')
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(themeEffectif('systeme')).toBe('clair')
  })

  it('rend le choix explicite tel quel', () => {
    expect(themeEffectif('clair')).toBe('clair')
    expect(themeEffectif('sombre')).toBe('sombre')
  })
})

describe('THEMES', () => {
  it('propose les trois états, système en premier', () => {
    expect(THEMES.map((t) => t.valeur)).toEqual(['systeme', 'clair', 'sombre'])
  })
})
