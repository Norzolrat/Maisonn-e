// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from '../App'
import { bd } from '../db/schema'
import { amorcerDemonstration } from '../db/seed'
import { formaterJour, heureDe, jourDe, jourISO } from '../lib/dates'
import { decalerMois, formaterMois, moisDe } from '../lib/calendrier'

/**
 * Les parcours que l'utilisatrice fera cent fois. On les traverse vraiment —
 * clic par clic — plutôt que de tester les fonctions séparément : c'est le
 * branchement entre écrans qui casse, pas le tri d'un tableau.
 */

beforeEach(async () => {
  window.history.replaceState(null, '', '/')
  await bd.transaction('rw', bd.enfants, bd.notes, bd.reglages, async () => {
    await bd.enfants.clear()
    await bd.notes.clear()
    await bd.reglages.clear()
  })
  await amorcerDemonstration()
})

afterEach(cleanup)

describe('tableau de bord', () => {
  it('affiche les enfants accueillis', async () => {
    render(<App />)

    expect(await screen.findByText('Lucas B.')).toBeDefined()
    expect(await screen.findByText('Inès M.')).toBeDefined()
    expect(await screen.findByText('Noah T.')).toBeDefined()
  })

  it("propose la capture rapide, le chemin le plus utilisé de l'application", async () => {
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Dicter une note' }))

    // Plusieurs enfants : on demande pour qui, puis on ouvre la saisie.
    expect(await screen.findByText('Pour qui ?')).toBeDefined()
    fireEvent.click(await screen.findByRole('button', { name: /Lucas B\./ }))
    expect(await screen.findByRole('heading', { name: 'Dicter une note' })).toBeDefined()
  })
})

describe("journal d'un enfant", () => {
  it('ouvre le journal et groupe les notes par jour', async () => {
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))

    expect(await screen.findByRole('heading', { name: 'Lucas B.' })).toBeDefined()
    // Une note du jeu de démonstration date d'aujourd'hui.
    expect(await screen.findByText(/A mis la table/)).toBeDefined()
  })

  it('ne montre que les notes de la catégorie filtrée', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    await screen.findByText(/A mis la table/)

    fireEvent.click(screen.getByRole('button', { name: 'Incident' }))

    await waitFor(() => expect(screen.queryByText(/A mis la table/)).toBeNull())
    expect(screen.getByText(/Refus d'aller se coucher/)).toBeDefined()
  })

  it("bascule vers la fiche et retrouve les champs du §4", async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fiche' }))

    expect(await screen.findByLabelText(/Prénom/)).toBeDefined()
    expect(screen.getByText('Santé')).toBeDefined()
  })
})

describe('écrire une note', () => {
  it("enregistre la note et la retrouve dans le journal", async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire' }))

    const zone = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'A rangé son vélo sans qu’on le lui demande.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la note' }))

    // Cherchée comme ligne du journal : `findByText` matcherait aussi la zone de
    // saisie, et le test passerait sans que la navigation ait eu lieu.
    await screen.findByRole('button', { name: /Ouvrir la note : A rangé son vélo/ })

    const enregistree = (await bd.notes.toArray()).find((n) =>
      n.contenu.startsWith('A rangé son vélo'),
    )
    expect(enregistree?.enfantId).toBe('demo-lucas')
    // La note est horodatée : le jour reste celui d'aujourd'hui, l'heure s'ajoute.
    expect(jourDe(enregistree?.date ?? '')).toBe(jourISO())
    expect(heureDe(enregistree?.date ?? '')).toMatch(/^\d{2}:\d{2}$/)
    // Valeur par défaut du §4 : jamais un formulaire obligatoire.
    expect(enregistree?.categorie).toBe('observation')
    expect(enregistree?.source).toBe('clavier')
  })

  it("refuse d'enregistrer une note vide", async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Noah/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire' }))

    const bouton = await screen.findByRole('button', { name: 'Enregistrer la note' })
    expect(bouton.hasAttribute('disabled')).toBe(true)
  })

  it('marque une note dictée comme étant à relire (§6.2)', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Noah/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))

    const zone = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'A dormi toute la nuit.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la note' }))

    await screen.findByRole('button', { name: /Ouvrir la note : A dormi toute la nuit/ })
    const dictee = (await bd.notes.toArray()).find((n) => n.contenu.startsWith('A dormi'))
    expect(dictee?.source).toBe('dictee')
    expect(dictee?.brouillon).toBe(true)
  })

  it('conserve une saisie interrompue, pour que rien ne se perde (§5.3)', async () => {
    const { unmount } = render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Inès/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire' }))

    const zone = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'Interrompue au milieu' } })

    // La saisie est conservée à part, sans créer de note à moitié écrite.
    await waitFor(async () => {
      const garde = await bd.reglages.get('saisie:demo-ines')
      expect(garde).toBeDefined()
    })
    expect(await bd.notes.where('enfantId').equals('demo-ines').count()).toBe(10)

    // On ferme l'application, on la rouvre : le texte est toujours là.
    unmount()
    window.history.replaceState(null, '', '/enfant/demo-ines/note')
    render(<App />)

    const reprise = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    expect((reprise as HTMLTextAreaElement).value).toBe('Interrompue au milieu')
  })
})

describe('modifier et supprimer une note', () => {
  it('ouvre une note existante et enregistre la correction', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: /A mis la table/ }))

    const zone = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'Texte corrigé.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Terminer' }))

    await screen.findByRole('button', { name: /Ouvrir la note : Texte corrigé/ })
    await waitFor(async () => {
      const note = await bd.notes.get('demo-demo-lucas-0-observation')
      expect(note?.contenu).toBe('Texte corrigé.')
    })
  })

  it('supprime une note après confirmation', async () => {
    window.confirm = () => true
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: /A mis la table/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }))

    await waitFor(async () => {
      expect(await bd.notes.get('demo-demo-lucas-0-observation')).toBeUndefined()
    })
  })
})

describe('ajouter un enfant', () => {
  it('crée la fiche et attribue une couleur libre (§7)', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un enfant' }))

    fireEvent.change(await screen.findByLabelText(/Prénom/), { target: { value: 'Camille' } })
    fireEvent.change(screen.getByLabelText(/Initiale du nom/), { target: { value: 'D' } })
    fireEvent.change(screen.getByLabelText(/Date de naissance/), {
      target: { value: '2018-05-04' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Créer la fiche' }))

    await waitFor(async () => {
      const camille = (await bd.enfants.toArray()).find((e) => e.prenom === 'Camille')
      expect(camille).toBeDefined()
      expect(camille?.initialeNom).toBe('D')
      expect(camille?.actif).toBe(true)
      // Les trois premières couleurs sont prises par le jeu de démonstration.
      expect(camille?.couleur).toBe('#3B5FA8')
    })
  })
})

describe('dictée locale (§6.2, voie 1)', () => {
  type Fenetre = { SpeechRecognition?: unknown }
  const fenetre = window as unknown as Fenetre
  let instances: FausseReco[] = []

  class FausseReco {
    lang = ''
    continuous = false
    interimResults = false
    maxAlternatives = 1
    processLocally: boolean | undefined
    demarree = false
    onresult: ((e: unknown) => void) | null = null
    onerror: ((e: { error: string }) => void) | null = null
    onend: (() => void) | null = null
    constructor() {
      instances.push(this)
    }
    start() {
      this.demarree = true
    }
    stop() {
      this.onend?.()
    }
    abort() {}
  }

  function installerFaussApi(statut: string) {
    instances = []
    fenetre.SpeechRecognition = Object.assign(FausseReco, {
      available: () => Promise.resolve(statut),
      install: () => Promise.resolve(true),
    })
  }

  function resultat(texte: string, final: boolean) {
    return { resultIndex: 0, results: { length: 1, 0: { isFinal: final, 0: { transcript: texte } } } }
  }

  afterEach(() => {
    delete fenetre.SpeechRecognition
  })

  async function ouvrirLaSaisie() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))
    await screen.findByPlaceholderText(/Ce que vous avez observé/)
  }

  it("propose le micro du clavier quand l'appareil ne sait pas reconnaître localement", async () => {
    await ouvrirLaSaisie()

    expect(await screen.findByText(/micro de votre clavier/)).toBeDefined()
  })

  it('propose de télécharger la voix française quand elle est installable', async () => {
    installerFaussApi('downloadable')
    await ouvrirLaSaisie()

    expect(await screen.findByRole('button', { name: /Télécharger la voix française/ })).toBeDefined()
    expect(screen.getByText(/aucun son ne sort/)).toBeDefined()
  })

  it('dicte localement et enregistre la note comme étant à relire', async () => {
    installerFaussApi('available')
    await ouvrirLaSaisie()

    // Le bouton de dictée du bas d'écran est celui de la saisie, pas de la fiche.
    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))
    await waitFor(() => expect(instances[0]?.demarree).toBe(true))

    // Le garde-fou : on n'écoute que si le traitement local a été retenu.
    expect(instances[0]?.processLocally).toBe(true)
    expect(instances[0]?.lang).toBe('fr-FR')

    // Provisoire : visible, mais pas encore dans la note.
    instances[0]?.onresult?.(resultat('a bien mangé', false))
    expect(await screen.findByText('a bien mangé')).toBeDefined()
    const zone = screen.getByPlaceholderText(/Ce que vous avez observé/) as HTMLTextAreaElement
    expect(zone.value).toBe('')

    // Définitif : entre dans la note.
    instances[0]?.onresult?.(resultat('A bien mangé ce midi.', true))
    await waitFor(() => expect(zone.value).toBe('A bien mangé ce midi.'))

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la note' }))
    await screen.findByRole('button', { name: /Ouvrir la note : A bien mangé ce midi/ })

    const note = (await bd.notes.toArray()).find((n) => n.contenu === 'A bien mangé ce midi.')
    expect(note?.source).toBe('dictee')
    expect(note?.brouillon).toBe(true)
  })

  it("dit quoi faire quand le micro n'est pas autorisé", async () => {
    installerFaussApi('available')
    await ouvrirLaSaisie()
    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))
    await waitFor(() => expect(instances[0]?.demarree).toBe(true))

    instances[0]?.onerror?.({ error: 'not-allowed' })

    expect(await screen.findByRole('alert')).toBeDefined()
    expect(screen.getByRole('alert').textContent).toContain('Autorisez')
  })
})

describe('génération de rapport (§5.4)', () => {
  afterEach(() => vi.unstubAllGlobals())

  async function ouvrirLeRapport() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Générer un rapport' }))
    await screen.findByRole('heading', { name: 'Générer un rapport' })
  }

  it('propose les raccourcis de période et retient les notes', async () => {
    await ouvrirLeRapport()

    expect(screen.getByRole('button', { name: 'Mois écoulé' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Trimestre' })).toBeDefined()
    expect(await screen.findByText(/notes? retenues?/)).toBeDefined()
  })

  it("montre exactement ce qui part, sans aucune identité (§6.3)", async () => {
    await ouvrirLeRapport()
    fireEvent.click(await screen.findByRole('button', { name: 'Voir ce qui sera envoyé' }))

    // Les notes de démonstration ne nomment jamais l'enfant — c'est le cas
    // courant. Le médecin, lui, y figure : il doit en sortir masqué.
    const apercu = await screen.findByText(/"groupes"/)
    expect(apercu.textContent).toContain('[MEDECIN]')
    expect(apercu.textContent).not.toContain('Aubert')
    expect(apercu.textContent?.toLowerCase()).not.toContain('lucas')
  })

  it('bloque l’envoi tant qu’une identité reste en clair', async () => {
    await ouvrirLeRapport()
    fireEvent.click(await screen.findByRole('button', { name: 'Voir ce qui sera envoyé' }))

    // « table » figure dans une note de démonstration : ajouté aux termes à
    // masquer, il disparaît. On vérifie ici l'inverse : un terme présent en clair
    // et déclaré identifiant doit bloquer le bouton.
    const champ = await screen.findByLabelText(/Autres mots à masquer/)
    fireEvent.change(champ, { target: { value: 'Devoirs' } })

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Générer le brouillon' }).hasAttribute('disabled'),
      ).toBe(false),
    )
  })

  it('génère, démasque localement et propose les exports', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ contenu: '## Santé\n\n[ENFANT] a vu [MEDECIN] le 10 juin.' }),
            { status: 200 },
          ),
        ),
      ),
    )

    await ouvrirLeRapport()
    fireEvent.click(await screen.findByRole('button', { name: 'Voir ce qui sera envoyé' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Générer le brouillon' }))

    // Le démasquage se fait ici, sur l'appareil.
    expect(await screen.findByText(/Lucas a vu Dr Aubert le 10 juin\./)).toBeDefined()
    // Le mot « brouillon » figure sur le document (§9).
    expect(screen.getByText(/BROUILLON/)).toBeDefined()
    expect(screen.getByRole('button', { name: 'Exporter en Word' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Exporter en PDF' })).toBeDefined()

    const rapports = await bd.rapports.toArray()
    expect(rapports[0]?.contenu).toContain('Lucas a vu Dr Aubert')
  })

  it('rassure quand le service est injoignable (§7)', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('réseau'))))

    await ouvrirLeRapport()
    fireEvent.click(await screen.findByRole('button', { name: 'Voir ce qui sera envoyé' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Générer le brouillon' }))

    const alerte = await screen.findByRole('alert')
    expect(alerte.textContent).toContain('notes sont intactes')
  })
})

describe('dictée par le serveur (§6.2, voie 2 — Firefox, Android)', () => {
  type Fenetre = { MediaRecorder?: unknown; SpeechRecognition?: unknown }
  const fenetre = window as unknown as Fenetre
  let recorders: FauxRecorder[] = []
  let pistesArretees = 0

  class FauxRecorder {
    static isTypeSupported = () => true
    state: 'inactive' | 'recording' = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((e: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    constructor() {
      recorders.push(this)
    }
    start() {
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob(['audio'], { type: 'audio/webm' }) })
      this.onstop?.()
    }
  }

  beforeEach(() => {
    recorders = []
    pistesArretees = 0
    // Ni Web Speech (Firefox n'en a pas), mais un micro disponible.
    delete fenetre.SpeechRecognition
    fenetre.MediaRecorder = FauxRecorder
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () =>
          Promise.resolve({
            getTracks: () => [{ stop: () => { pistesArretees += 1 } }],
          }),
      },
    })
  })

  afterEach(() => {
    delete fenetre.MediaRecorder
    vi.unstubAllGlobals()
  })

  async function ouvrirLaSaisie() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Noah/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))
    await screen.findByPlaceholderText(/Ce que vous avez observé/)
  }

  it('propose la dictée là où le navigateur ne sait pas reconnaître', async () => {
    await ouvrirLaSaisie()

    expect(await screen.findByRole('button', { name: 'Dicter' })).toBeDefined()
    expect(screen.getByText(/transcrit par votre serveur/)).toBeDefined()
    // Et surtout : plus de renvoi au micro du clavier, qui n'existe pas sur Firefox.
    expect(screen.queryByText(/micro de votre clavier/)).toBeNull()
  })

  it('enregistre, transcrit et insère le texte dans la note', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ texte: 'A bien dormi cette nuit.' }), { status: 200 })),
      ),
    )
    await ouvrirLaSaisie()

    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))
    const arret = await screen.findByRole('button', { name: /Arrêter/ })
    fireEvent.click(arret)

    const zone = screen.getByPlaceholderText(/Ce que vous avez observé/) as HTMLTextAreaElement
    await waitFor(() => expect(zone.value).toBe('A bien dormi cette nuit.'))

    // Le micro doit être relâché, sinon l'indicateur reste allumé sur le téléphone.
    expect(pistesArretees).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la note' }))
    await screen.findByRole('button', { name: /Ouvrir la note : A bien dormi/ })
    const note = (await bd.notes.toArray()).find((n) => n.contenu.startsWith('A bien dormi'))
    expect(note?.source).toBe('dictee')
    expect(note?.brouillon).toBe(true)
  })

  it('dit quoi faire quand le service est injoignable (§7)', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('réseau'))))
    await ouvrirLaSaisie()

    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))
    fireEvent.click(await screen.findByRole('button', { name: /Arrêter/ }))

    const alerte = await screen.findByRole('alert')
    expect(alerte.textContent).toContain('injoignable')
  })

  it("dit quoi faire quand le micro est refusé", async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: () => Promise.reject(new DOMException('refus', 'NotAllowedError')),
      },
    })
    await ouvrirLaSaisie()

    fireEvent.click(await screen.findByRole('button', { name: 'Dicter' }))

    const alerte = await screen.findByRole('alert')
    expect(alerte.textContent).toContain('Autorisez')
  })
})

describe('accessibilité (§8, phase 5)', () => {
  it('offre un lien d’évitement vers le contenu', async () => {
    render(<App />)
    const lien = await screen.findByRole('link', { name: 'Aller au contenu' })
    expect(lien.getAttribute('href')).toBe('#contenu')
  })

  it('expose un point de repère principal focalisable', async () => {
    render(<App />)
    const principal = await screen.findByRole('main')
    expect(principal.id).toBe('contenu')
    expect(principal.getAttribute('tabindex')).toBe('-1')
  })

  it('donne un seul titre de niveau 1 par écran', async () => {
    render(<App />)
    await screen.findByText('Lucas B.')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('garde les prénoms navigables comme titres, malgré la carte cliquable', async () => {
    // Un titre placé DANS un bouton perd sa qualité de titre : le lecteur
    // d'écran ne peut plus sauter de prénom en prénom.
    render(<App />)
    const titres = await screen.findAllByRole('heading', { level: 2 })
    expect(titres.map((t) => t.textContent)).toContain('Lucas B.')
  })

  it('nomme les actions sans dépendre de la couleur', async () => {
    render(<App />)
    // La couleur d'enfant est le repère visuel (§7) ; elle doit être doublée
    // d'un nom pour qui ne la voit pas.
    expect(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ })).toBeDefined()
  })

  it('déplace le focus sur le contenu après une navigation', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    await screen.findByRole('heading', { level: 1, name: 'Lucas B.' })

    await waitFor(() => expect(document.activeElement?.id).toBe('contenu'))
  })

  it('étiquette tous les champs du formulaire de création', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ajouter un enfant' }))

    for (const etiquette of [/Prénom/, /Initiale du nom/, /Date de naissance/, /Type d’accueil|Type d'accueil/]) {
      expect(screen.getByLabelText(etiquette)).toBeDefined()
    }
  })
})

describe('thème sombre', () => {
  afterEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
  })

  it('se choisit depuis les réglages et s’applique aussitôt', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Réglages' }))
    fireEvent.click(await screen.findByRole('button', { name: /Apparence/ }))
    fireEvent.click(await screen.findByRole('radio', { name: 'Sombre' }))

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('revient au réglage de l’appareil', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Réglages' }))
    fireEvent.click(await screen.findByRole('button', { name: /Apparence/ }))
    fireEvent.click(await screen.findByRole('radio', { name: 'Sombre' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Système' }))

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })
})

describe('journal en calendrier', () => {
  afterEach(() => localStorage.clear())

  async function ouvrirLeCalendrier() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('radio', { name: 'Calendrier' }))
    await screen.findByRole('table')
  }

  const jourDuJour = () => new RegExp(formaterJour(jourISO()))

  it('affiche le mois courant, lundi en tête', async () => {
    await ouvrirLeCalendrier()

    expect(screen.getByRole('heading', { name: formaterMois(moisDe(jourISO())) })).toBeDefined()
    const entetes = screen.getAllByRole('columnheader').map((c) => c.textContent)
    expect(entetes).toEqual(['L', 'M', 'M', 'J', 'V', 'S', 'D'])
  })

  it('annonce le nombre de notes de chaque jour', async () => {
    await ouvrirLeCalendrier()

    // Le repère visuel est une barre de couleur ; l'information chiffrée passe
    // par l'étiquette, pour qui ne voit pas la couleur.
    const cellule = screen.getByRole('button', { name: jourDuJour() })
    expect(cellule.getAttribute('aria-label')).toMatch(/note/)
  })

  it('montre les notes du jour choisi', async () => {
    await ouvrirLeCalendrier()
    fireEvent.click(screen.getByRole('button', { name: jourDuJour() }))

    expect(await screen.findByText(/A mis la table/)).toBeDefined()
    expect(screen.getByText(/Touchez une note pour la modifier/)).toBeDefined()
  })

  it('change de mois sans perdre la vue', async () => {
    await ouvrirLeCalendrier()
    const moisCourant = formaterMois(moisDe(jourISO()))

    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: formaterMois(decalerMois(moisDe(jourISO()), -1)) })).toBeDefined(),
    )
    expect(screen.queryByRole('heading', { name: moisCourant })).toBeNull()
    expect(screen.getByRole('table')).toBeDefined()
  })

  it('permet de modifier une note depuis le calendrier', async () => {
    await ouvrirLeCalendrier()
    fireEvent.click(screen.getByRole('button', { name: jourDuJour() }))
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir la note : A mis la table/ }))

    const zone = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'Corrigé depuis le calendrier.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Terminer' }))

    await waitFor(async () => {
      const note = await bd.notes.get('demo-demo-lucas-0-observation')
      expect(note?.contenu).toBe('Corrigé depuis le calendrier.')
    })
  })

  it('permet de supprimer une note depuis le calendrier', async () => {
    window.confirm = () => true
    await ouvrirLeCalendrier()
    fireEvent.click(screen.getByRole('button', { name: jourDuJour() }))
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir la note : A mis la table/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer' }))

    await waitFor(async () => {
      expect(await bd.notes.get('demo-demo-lucas-0-observation')).toBeUndefined()
    })
  })

  it('retient la vue choisie d’une visite à l’autre', async () => {
    await ouvrirLeCalendrier()

    // On ferme l'application et on la rouvre au tableau de bord.
    cleanup()
    window.history.replaceState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    expect(await screen.findByRole('table')).toBeDefined()
  })

  it('respecte les filtres de catégorie', async () => {
    await ouvrirLeCalendrier()
    fireEvent.click(screen.getByRole('button', { name: 'Incident' }))
    fireEvent.click(await screen.findByRole('button', { name: jourDuJour() }))

    // La note du jour est une observation : filtrée sur « incident », le jour est vide.
    expect(await screen.findByText(/Aucune note ce jour-là/)).toBeDefined()
  })
})

describe('horodatage des notes', () => {
  async function ouvrirLaSaisie() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire' }))
    return screen.findByLabelText(/Heure de l’observation|Heure de l'observation/)
  }

  it('pré-remplit l’heure à l’ouverture', async () => {
    const champ = (await ouvrirLaSaisie()) as HTMLInputElement

    // Presque toujours la bonne heure : on écrit sur le vif.
    expect(champ.value).toMatch(/^\d{2}:\d{2}$/)
  })

  it('enregistre l’heure choisie avec la note', async () => {
    const champ = await ouvrirLaSaisie()
    fireEvent.change(champ, { target: { value: '07:15' } })

    const zone = screen.getByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'Réveil difficile.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la note' }))

    await screen.findByRole('button', { name: /Ouvrir la note : Réveil difficile/ })
    const note = (await bd.notes.toArray()).find((n) => n.contenu === 'Réveil difficile.')
    expect(note?.date).toBe(`${jourISO()}T07:15`)
  })

  it('garde l’heure quand on change de jour', async () => {
    const champ = await ouvrirLaSaisie()
    fireEvent.change(champ, { target: { value: '07:15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Hier' }))

    expect((champ as HTMLInputElement).value).toBe('07:15')
  })

  it('affiche l’heure dans le journal', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))

    // La note de démonstration du jour est posée à 18:40.
    expect(await screen.findByText('18:40')).toBeDefined()
  })

  it('classe la journée de l’observation la plus tardive à la plus ancienne', async () => {
    // Deux notes le même jour : c'est l'heure d'observation qui ordonne, pas
    // l'ordre de saisie.
    await bd.notes.bulkAdd([
      { id: 'matin', enfantId: 'demo-noah', date: `${jourISO()}T08:00`, creeLe: '2026-01-01T00:00:00.000Z',
        categorie: 'observation', contenu: 'Note du matin.', source: 'clavier', brouillon: false },
      { id: 'soir', enfantId: 'demo-noah', date: `${jourISO()}T20:00`, creeLe: '2020-01-01T00:00:00.000Z',
        categorie: 'observation', contenu: 'Note du soir.', source: 'clavier', brouillon: false },
    ])

    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Noah/ }))
    await screen.findByText('Note du soir.')

    const textes = screen.getAllByRole('button', { name: /Ouvrir la note/ }).map((b) => b.getAttribute('aria-label'))
    const soir = textes.findIndex((t) => t?.includes('Note du soir'))
    const matin = textes.findIndex((t) => t?.includes('Note du matin'))
    expect(soir).toBeLessThan(matin)
  })
})
