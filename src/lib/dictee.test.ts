// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  demarrerDicteeLocale,
  installerModeleLocal,
  joindreTexte,
  messageErreur,
  sonderDicteeLocale,
  type EvenementResultat,
} from './dictee'

type Fenetre = { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }
const fenetre = window as unknown as Fenetre

/** Reconnaissance factice : retient `processLocally` et laisse pousser des résultats. */
function fabriquerReconnaissance(options: { retientLeLocal?: boolean } = {}) {
  const instances: FausseReconnaissance[] = []

  class FausseReconnaissance {
    lang = ''
    continuous = false
    interimResults = false
    maxAlternatives = 1
    demarree = false
    arretee = false
    onresult: ((e: EvenementResultat) => void) | null = null
    onerror: ((e: { error: string }) => void) | null = null
    onend: (() => void) | null = null

    #local: boolean | undefined
    // Un navigateur qui ignore la consigne se comporte exactement comme ceci :
    // il accepte l'affectation et n'en garde rien.
    set processLocally(valeur: boolean) {
      if (options.retientLeLocal !== false) this.#local = valeur
    }
    get processLocally(): boolean | undefined {
      return this.#local
    }

    constructor() {
      instances.push(this)
    }
    start() {
      this.demarree = true
    }
    stop() {
      this.arretee = true
    }
    abort() {
      this.arretee = true
    }
  }

  return { FausseReconnaissance, instances }
}

function evenement(morceaux: Array<{ texte: string; final: boolean }>): EvenementResultat {
  return {
    resultIndex: 0,
    results: {
      length: morceaux.length,
      ...Object.fromEntries(
        morceaux.map((m, i) => [i, { isFinal: m.final, 0: { transcript: m.texte } }]),
      ),
    },
  }
}

afterEach(() => {
  delete fenetre.SpeechRecognition
  delete fenetre.webkitSpeechRecognition
  vi.restoreAllMocks()
})

describe('sonderDicteeLocale', () => {
  it("répond `absente` quand le navigateur n'a pas l'API (Safari iOS)", async () => {
    expect(await sonderDicteeLocale()).toBe('absente')
  })

  it('répond `indisponible` pour une API sans mode local', async () => {
    // Un navigateur qui ne sait faire que de la reconnaissance en ligne ne doit
    // jamais être considéré comme utilisable ici (§2).
    const { FausseReconnaissance } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = FausseReconnaissance

    expect(await sonderDicteeLocale()).toBe('indisponible')
  })

  it("traduit chaque statut de l'API", async () => {
    const { FausseReconnaissance } = fabriquerReconnaissance()
    const attendus = {
      available: 'prete',
      downloadable: 'telechargeable',
      downloading: 'telechargement',
      unavailable: 'indisponible',
      'statut-inconnu': 'indisponible',
    } as const

    for (const [statut, attendu] of Object.entries(attendus)) {
      fenetre.SpeechRecognition = Object.assign(FausseReconnaissance, {
        available: () => Promise.resolve(statut),
      })
      expect(await sonderDicteeLocale()).toBe(attendu)
    }
  })

  it("répond `indisponible` plutôt que d'échouer si l'API lève", async () => {
    const { FausseReconnaissance } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = Object.assign(FausseReconnaissance, {
      available: () => Promise.reject(new Error('boum')),
    })

    expect(await sonderDicteeLocale()).toBe('indisponible')
  })

  it("demande bien le français ET le traitement local", async () => {
    const { FausseReconnaissance } = fabriquerReconnaissance()
    const available = vi.fn(() => Promise.resolve('available'))
    fenetre.SpeechRecognition = Object.assign(FausseReconnaissance, { available })

    await sonderDicteeLocale()

    expect(available).toHaveBeenCalledWith({ langs: ['fr-FR'], processLocally: true })
  })
})

describe('installerModeleLocal', () => {
  it("rend false quand l'API ne sait pas installer", async () => {
    const { FausseReconnaissance } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = FausseReconnaissance

    expect(await installerModeleLocal()).toBe(false)
  })

  it('demande le modèle français local', async () => {
    const { FausseReconnaissance } = fabriquerReconnaissance()
    const install = vi.fn(() => Promise.resolve(true))
    fenetre.SpeechRecognition = Object.assign(FausseReconnaissance, { install })

    expect(await installerModeleLocal()).toBe(true)
    expect(install).toHaveBeenCalledWith({ langs: ['fr-FR'], processLocally: true })
  })
})

describe('demarrerDicteeLocale', () => {
  const rappelsMuets = { surTexte: () => {}, surErreur: () => {}, surFin: () => {} }

  it("refuse d'écouter si le navigateur ne retient pas le traitement local", () => {
    // C'est le garde-fou central : sans lui, l'audio partirait vers les serveurs
    // du navigateur sans que rien ne le signale.
    const { FausseReconnaissance, instances } = fabriquerReconnaissance({ retientLeLocal: false })
    fenetre.SpeechRecognition = FausseReconnaissance

    expect(demarrerDicteeLocale(rappelsMuets)).toBeNull()
    expect(instances[0]?.demarree).toBe(false)
  })

  it('écoute en français, en continu, quand le local est retenu', () => {
    const { FausseReconnaissance, instances } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = FausseReconnaissance

    const ecoute = demarrerDicteeLocale(rappelsMuets)

    expect(ecoute).not.toBeNull()
    expect(instances[0]?.demarree).toBe(true)
    expect(instances[0]?.lang).toBe('fr-FR')
    expect(instances[0]?.continuous).toBe(true)
    expect(instances[0]?.interimResults).toBe(true)
    expect(instances[0]?.processLocally).toBe(true)
  })

  it('accumule les résultats définitifs et remplace le provisoire', () => {
    const { FausseReconnaissance, instances } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = FausseReconnaissance
    const vus: Array<[string, string]> = []

    demarrerDicteeLocale({ ...rappelsMuets, surTexte: (f, p) => vus.push([f, p]) })
    const reco = instances[0]

    reco?.onresult?.(evenement([{ texte: 'A mangé', final: true }]))
    reco?.onresult?.(evenement([{ texte: ' un peu', final: false }]))
    reco?.onresult?.(evenement([{ texte: ' correctement.', final: true }]))

    expect(vus).toEqual([
      ['A mangé', ''],
      ['A mangé', ' un peu'],
      ['A mangé correctement.', ''],
    ])
  })

  it("ne signale pas d'erreur quand c'est nous qui arrêtons", () => {
    const { FausseReconnaissance, instances } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = FausseReconnaissance
    const erreurs: string[] = []

    const ecoute = demarrerDicteeLocale({ ...rappelsMuets, surErreur: (m) => erreurs.push(m) })
    ecoute?.arreter()
    instances[0]?.onerror?.({ error: 'aborted' })

    expect(erreurs).toEqual([])
    expect(instances[0]?.arretee).toBe(true)
  })

  it('signale les vraies erreurs en français', () => {
    const { FausseReconnaissance, instances } = fabriquerReconnaissance()
    fenetre.SpeechRecognition = FausseReconnaissance
    const erreurs: string[] = []

    demarrerDicteeLocale({ ...rappelsMuets, surErreur: (m) => erreurs.push(m) })
    instances[0]?.onerror?.({ error: 'not-allowed' })

    expect(erreurs[0]).toContain('micro')
  })
})

describe('messageErreur', () => {
  it('explique quoi faire, jamais un code brut', () => {
    expect(messageErreur('not-allowed')).toContain('Autorisez')
    expect(messageErreur('audio-capture')).toContain('micro')
    expect(messageErreur('network')).toContain('interrompue')
    expect(messageErreur('code-jamais-vu')).toContain('clavier')
  })
})

describe('joindreTexte', () => {
  it('sépare les phrases sans coller les mots', () => {
    expect(joindreTexte('A mangé.', 'A dormi.')).toBe('A mangé. A dormi.')
  })

  it("n'ajoute pas d'espace quand il y en a déjà un", () => {
    expect(joindreTexte('A mangé.\n', 'A dormi.')).toBe('A mangé.\nA dormi.')
  })

  it('gère les bords', () => {
    expect(joindreTexte('', 'A dormi.')).toBe('A dormi.')
    expect(joindreTexte('A mangé.', '')).toBe('A mangé.')
    expect(joindreTexte('A mangé.', '   ')).toBe('A mangé.')
  })
})
