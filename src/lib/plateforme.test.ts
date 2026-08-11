// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { estIosAutonome, marquerPlateforme } from './plateforme'

/** Un navigateur minimal : seule `standalone` nous intéresse ici. */
function navigateur(standalone?: unknown): Navigator {
  return (standalone === undefined ? {} : { standalone }) as Navigator
}

describe('estIosAutonome', () => {
  it('reconnaît une application installée depuis Safari', () => {
    expect(estIosAutonome(navigateur(true))).toBe(true)
  })

  it('rend faux quand Safari tourne dans son onglet', () => {
    expect(estIosAutonome(navigateur(false))).toBe(false)
  })

  it("rend faux là où la propriété n'existe pas", () => {
    // Le cas de tous les autres navigateurs : ne pas confondre `undefined`
    // avec « installé », sinon le bouton reviendrait partout.
    expect(estIosAutonome(navigateur())).toBe(false)
  })

  it('ne se laisse pas prendre à une valeur seulement vraisemblable', () => {
    expect(estIosAutonome(navigateur('true'))).toBe(false)
    expect(estIosAutonome(navigateur(1))).toBe(false)
  })
})

describe('marquerPlateforme', () => {
  it("pose l'attribut lu par la feuille de style, et le retire sinon", () => {
    const racine = document.createElement('html')

    marquerPlateforme(racine, navigateur(true))
    expect(racine.hasAttribute('data-ios-autonome')).toBe(true)

    marquerPlateforme(racine, navigateur())
    expect(racine.hasAttribute('data-ios-autonome')).toBe(false)
  })
})
