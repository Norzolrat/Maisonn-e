import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/**
 * Un import que le navigateur ne saura pas charger.
 *
 * En développement, Vite sert chaque module à une URL calquée sur son chemin, et
 * `server.proxy` détourne tout ce qui commence par `/api` vers le service Deno.
 * Un fichier importé depuis `api/` reçoit donc l'URL `/api/…`, part au proxy, et
 * revient en 404 : le graphe de modules casse et l'application n'affiche plus
 * qu'une page blanche.
 *
 * Rien ne l'attrapait. `vitest` résout depuis le disque et `vite build` empaquette
 * sans proxy : les deux passaient au vert pendant que l'application ne démarrait
 * plus. D'où ce test, qui vérifie la seule chose que les autres ne voient pas —
 * la forme des chemins, pas leur contenu.
 */

const RACINE = resolve(__dirname, '../..')

/** Les préfixes d'URL que `vite.config.ts` détourne vers un autre service. */
const PROXIFIES = ['api']

function fichiersSource(dossier: string): string[] {
  return readdirSync(dossier).flatMap((entree) => {
    const chemin = join(dossier, entree)
    if (statSync(chemin).isDirectory()) return fichiersSource(chemin)
    return /\.tsx?$/.test(entree) ? [chemin] : []
  })
}

/** Les cibles d'import relatives, telles qu'écrites dans le fichier. */
function importsRelatifs(source: string): string[] {
  const cibles: string[] = []
  for (const m of source.matchAll(/(?:from|import)\s*'([^']+)'/g)) {
    const cible = m[1]
    if (cible?.startsWith('.')) cibles.push(cible)
  }
  return cibles
}

describe('les imports du client restent chargeables par le navigateur', () => {
  it('ne pointe vers aucun dossier détourné par le proxy de développement', () => {
    const fautifs: string[] = []

    for (const fichier of fichiersSource(join(RACINE, 'src'))) {
      for (const cible of importsRelatifs(readFileSync(fichier, 'utf-8'))) {
        const resolu = relative(RACINE, resolve(join(fichier, '..'), cible))
        const premier = resolu.split('/')[0]
        if (premier !== undefined && PROXIFIES.includes(premier)) {
          fautifs.push(`${relative(RACINE, fichier)} → ${cible}`)
        }
      }
    }

    // Le code partagé avec le service vit dans `partage/`, précisément pour
    // rester en dehors de ce que le proxy détourne.
    expect(fautifs).toEqual([])
  })
})
