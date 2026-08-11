// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { retenirVue, vueEnregistree } from './vueJournal'

afterEach(() => {
  // Le bouchon d'abord : tant qu'il est en place, `localStorage` est l'objet
  // partiel du test, qui n'a pas de `clear`.
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('vueEnregistree', () => {
  it('part sur la liste tant que rien n’a été choisi', () => {
    expect(vueEnregistree()).toBe('liste')
  })

  it('rend le calendrier une fois retenu', () => {
    retenirVue('calendrier')
    expect(vueEnregistree()).toBe('calendrier')
  })

  it('ignore une valeur inconnue plutôt que de la rendre telle quelle', () => {
    localStorage.setItem('maisonnee:vue-journal', 'grille')
    expect(vueEnregistree()).toBe('liste')
  })

  it('retombe sur la liste quand le stockage est refusé', () => {
    // Navigation privée verrouillée : lire jette, et l'application doit
    // continuer de s'afficher plutôt que de tomber.
    vi.stubGlobal('localStorage', {
      getItem() {
        throw new Error('stockage refusé')
      },
      setItem() {
        throw new Error('stockage refusé')
      },
    })

    expect(vueEnregistree()).toBe('liste')
    expect(() => retenirVue('calendrier')).not.toThrow()
  })
})
