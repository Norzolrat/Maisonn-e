// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { FournisseurSession, useSession } from './session'
import { bd } from '../db/schema'
import { enregistrerNote, marquerEnvoye } from '../db/depot'
import { derivierClesDirectement, nouveauSel, versBase64 } from '../lib/crypto'
import { genererPhrase } from '../lib/phraseSecrete'
import type { Note } from '../db/types'

/**
 * Ce que le fournisseur de session doit savoir faire tout seul.
 *
 * Ces deux comportements manquaient et se voyaient de la même façon : la
 * synchronisation s'arrêtait sans que rien ne l'explique. Ils sont testés ici
 * plutôt qu'au niveau des fonctions, parce que c'est l'enchaînement — un 401,
 * un nouveau jeton, une seconde passe — qui était absent, pas un calcul.
 */

function Temoin() {
  const session = useSession()
  return (
    <>
      <span data-testid="erreur">{session.erreur ?? ''}</span>
      <span data-testid="attente">{session.enAttente}</span>
    </>
  )
}

function TemoinQuiRejoint({ phrase }: { phrase: string }) {
  const session = useSession()
  return (
    <button onClick={() => void session.rejoindre(phrase, true)}>rejoindre</button>
  )
}

const note: Note = {
  id: 'n1',
  enfantId: 'e1',
  date: '2026-08-10',
  creeLe: '2026-08-10T19:00:00.000Z',
  categorie: 'observation',
  contenu: 'Une note déjà synchronisée ailleurs.',
  source: 'clavier',
  brouillon: false,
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

afterEach(cleanup)

/** Pose l'état qu'un appareil retrouve au démarrage après « rester connectée ». */
async function appareilDejaConnecte(avecDeQuoiRouvrir: boolean) {
  const cles = await derivierClesDirectement('phrase de test', nouveauSel())
  await bd.reglages.put({ cle: 'sync:sel', valeur: versBase64(nouveauSel()) })
  await bd.reglages.put({ cle: 'sync:jeton', valeur: 'jeton-perime' })
  await bd.reglages.put({ cle: 'sync:cle', valeur: cles.chiffrement })
  if (avecDeQuoiRouvrir) {
    await bd.reglages.put({ cle: 'sync:identifiant', valeur: 'a'.repeat(64) })
    await bd.reglages.put({ cle: 'sync:secret', valeur: 'b'.repeat(64) })
  }
}

describe('jeton qui n’est plus reconnu', () => {
  it('redemande un jeton et reprend la synchronisation', async () => {
    await appareilDejaConnecte(true)

    const appels: string[] = []
    const fetchFactice = vi.fn(async (url: string | URL, options?: RequestInit) => {
      const chemin = String(url)
      appels.push(`${options?.method ?? 'GET'} ${chemin.split('?')[0]}`)

      if (chemin.startsWith('/api/session')) {
        return new Response(JSON.stringify({ jeton: 'jeton-neuf' }), { status: 200 })
      }
      // Le jeton d'avant est refusé ; celui qu'on vient d'obtenir passe.
      const entetes = new Headers(options?.headers)
      if (entetes.get('authorization') === 'Bearer jeton-perime') {
        return new Response(JSON.stringify({ erreur: 'Non autorisé.' }), { status: 401 })
      }
      return new Response(
        JSON.stringify({ enregistrements: [], horodatage: '2026-08-10T20:00:00.000Z' }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchFactice)

    render(
      <FournisseurSession>
        <Temoin />
      </FournisseurSession>,
    )

    await waitFor(async () => {
      const stocke = await bd.reglages.get('sync:jeton')
      expect(stocke?.valeur).toBe('jeton-neuf')
    })

    expect(appels).toContain('POST /api/session')
    expect(screen.getByTestId('erreur').textContent).toBe('')
  })

  it('ne boucle pas : une seule tentative de reprise', async () => {
    await appareilDejaConnecte(true)

    const fetchFactice = vi.fn(async (url: string | URL) => {
      if (String(url).startsWith('/api/session')) {
        return new Response(JSON.stringify({ jeton: 'jeton-neuf' }), { status: 200 })
      }
      // Le serveur refuse tout, même le jeton neuf : la reprise doit renoncer.
      return new Response(JSON.stringify({ erreur: 'Non autorisé.' }), { status: 401 })
    })
    vi.stubGlobal('fetch', fetchFactice)

    render(
      <FournisseurSession>
        <Temoin />
      </FournisseurSession>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('erreur').textContent).toContain('Session expirée')
    })

    const sessions = fetchFactice.mock.calls.filter((appel) =>
      String(appel[0]).startsWith('/api/session'),
    )
    expect(sessions).toHaveLength(1)
  })

  it('demande la phrase quand rien ne permet de rouvrir la session', async () => {
    // « Rester connectée » décochée, ou appareil d'avant que ces valeurs soient
    // conservées : il n'y a rien pour redemander un jeton.
    await appareilDejaConnecte(false)

    // Le paramètre est déclaré même s'il ne sert pas ici : sans lui, le type des
    // appels enregistrés est le tuple vide et `appel[0]` ne compile pas.
    const fetchFactice = vi.fn(
      async (_url: string | URL) =>
        new Response(JSON.stringify({ erreur: 'Non autorisé.' }), { status: 401 }),
    )
    vi.stubGlobal('fetch', fetchFactice)

    render(
      <FournisseurSession>
        <Temoin />
      </FournisseurSession>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('erreur').textContent).toContain('Session expirée')
    })

    const sessions = fetchFactice.mock.calls.filter((appel) =>
      String(appel[0]).startsWith('/api/session'),
    )
    expect(sessions).toHaveLength(0)
  })
})

describe('changement de compte', () => {
  it('refait monter le contenu local, déjà envoyé à un autre compte', async () => {
    await enregistrerNote(note)
    // L'appareil a déjà synchronisé ailleurs : plus rien n'est en attente.
    await marquerEnvoye(['notes:n1'])
    expect(await bd.suivi.get('notes:n1')).toMatchObject({ aEnvoyer: 0 })

    const pousses: string[] = []
    const fetchFactice = vi.fn(async (url: string | URL, options?: RequestInit) => {
      const chemin = String(url)
      if (chemin.startsWith('/api/session')) {
        return new Response(JSON.stringify({ jeton: 'jeton-neuf' }), { status: 200 })
      }
      if (options?.method === 'POST') {
        const corps = JSON.parse(String(options.body)) as {
          enregistrements: { id: string }[]
        }
        for (const e of corps.enregistrements) pousses.push(e.id)
        return new Response(JSON.stringify({ horodatage: '2026-08-10T20:00:00.000Z' }), {
          status: 200,
        })
      }
      return new Response(
        JSON.stringify({ enregistrements: [], horodatage: '2026-08-10T20:00:00.000Z' }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchFactice)

    render(
      <FournisseurSession>
        <TemoinQuiRejoint phrase={genererPhrase()} />
      </FournisseurSession>,
    )

    screen.getByText('rejoindre').click()

    // Sans la remise en file d'attente, la note resterait sur l'appareil et le
    // nouveau compte serait vide sans que rien ne le signale.
    await waitFor(() => {
      expect(pousses).toContain('notes:n1')
    })
  })
})
