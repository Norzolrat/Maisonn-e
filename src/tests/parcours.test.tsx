// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App } from '../App'
import { bd } from '../db/schema'
import { amorcerDemonstration } from '../db/seed'
import { formaterJour, heureDe, ilYAJours, jourDe, jourISO } from '../lib/dates'
import { decalerMois, formaterMois, moisDe } from '../lib/calendrier'

/**
 * Les parcours que l'utilisatrice fera cent fois. On les traverse vraiment —
 * clic par clic — plutôt que de tester les fonctions séparément : c'est le
 * branchement entre écrans qui casse, pas le tri d'un tableau.
 */

beforeEach(async () => {
  window.history.replaceState(null, '', '/')
  await bd.transaction('rw', bd.enfants, bd.notes, bd.reglages, bd.rapports, async () => {
    await bd.enfants.clear()
    await bd.notes.clear()
    await bd.reglages.clear()
    // Sans cela, les notes reprises par un rapport d'un test précédent
    // arrivent « déjà utilisées » et décochées dans le test suivant.
    await bd.rapports.clear()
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

  it("bascule vers la fiche, qui ne porte plus que l'identité (§5.2)", async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fiche' }))

    expect(await screen.findByLabelText(/Prénom/)).toBeDefined()
    expect(screen.getByLabelText(/Niveau scolaire/)).toBeDefined()
    expect(screen.getByLabelText(/Type d'accueil/)).toBeDefined()

    // Les blocs santé, administratif, liens familiaux et quotidien ont été
    // retirés : la fiche ne redemande plus par écrit ce que le journal raconte.
    expect(screen.queryByText('Cadre administratif')).toBeNull()
    expect(screen.queryByText('Liens familiaux')).toBeNull()
    expect(screen.queryByText('Quotidien')).toBeNull()
  })

  it("n'affiche aucune action de note sur l'onglet Fiche", async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))

    // La barre basse est là sur le journal…
    expect(await screen.findByRole('button', { name: 'Écrire ou dicter' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Générer un rapport' })).toBeDefined()

    // …et pas sur la fiche, où elle recouvrirait les champs qu'on modifie.
    fireEvent.click(screen.getByRole('button', { name: 'Fiche' }))
    await screen.findByLabelText(/Prénom/)
    expect(screen.queryByRole('button', { name: 'Écrire ou dicter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Générer un rapport' })).toBeNull()
  })
})

describe('retour au tableau de bord', () => {
  it('ramène au point de départ depuis une note, en un geste', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))
    await screen.findByPlaceholderText(/Ce que vous avez observé/)

    // Deux écrans plus loin : « Retour » ne remonterait que d'un cran, et sur
    // téléphone il n'est même pas affiché.
    fireEvent.click(screen.getByRole('button', { name: 'Maisonnée' }))

    expect(await screen.findByRole('heading', { name: 'Maisonnée' })).toBeDefined()
  })

  it("n'est pas proposé sur le tableau de bord lui-même", async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Maisonnée' })

    expect(screen.queryByRole('button', { name: 'Maisonnée' })).toBeNull()
  })
})

describe('écrire une note', () => {
  it("enregistre la note et la retrouve dans le journal", async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))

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
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))

    const bouton = await screen.findByRole('button', { name: 'Enregistrer la note' })
    expect(bouton.hasAttribute('disabled')).toBe(true)
  })

  it('marque une note dictée comme étant à relire (§6.2)', async () => {
    render(<App />)
    // La capture rapide du tableau de bord est le seul chemin qui annonce une
    // dictée avant la saisie : le micro du clavier a pu servir sans que
    // l'application le sache, donc la note part en brouillon par précaution.
    fireEvent.click(await screen.findByRole('button', { name: 'Dicter une note' }))
    fireEvent.click(await screen.findByRole('button', { name: /Noah T\./ }))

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
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))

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
      expect(camille?.typeAccueil).toBe('permanent')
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
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))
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

describe('choix de la période et des notes (§5.4)', () => {
  async function ouvrirLeRapport() {
    // Les tests qui rouvrent l'application après un rapport repartent du
    // tableau de bord : sans cela l'URL pointe encore sur l'écran quitté.
    window.history.replaceState(null, '', '/')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Générer un rapport' }))
    await screen.findByRole('heading', { name: 'Générer un rapport' })
  }

  /** Élargit la période : par défaut elle ne couvre qu'hier. */
  async function toutePeriode() {
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: ilYAJours(60) } })
    fireEvent.change(screen.getByLabelText('au'), { target: { value: jourISO() } })
    await screen.findByText(/Contrôle chez le Dr Aubert/)
  }

  async function genererUnRapport() {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(JSON.stringify({ contenu: '## Santé' }), { status: 200 })),
      ),
    )
    await ouvrirLeRapport()
    fireEvent.click(screen.getByRole('button', { name: "Rédiger avec l'IA" }))
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer et rédiger' }))
    await screen.findByRole('heading', { name: 'Relire le brouillon' })
    vi.unstubAllGlobals()
  }

  it('propose la journée en cours par défaut', async () => {
    await ouvrirLeRapport()

    // Le rapport se rédige sur ce qu'on vient d'observer : une période plus
    // large ferait relire des notes déjà reprises ailleurs.
    expect((screen.getByLabelText('Du') as HTMLInputElement).value).toBe(jourISO())
    expect((screen.getByLabelText('au') as HTMLInputElement).value).toBe(jourISO())
  })

  it('retient les notes de la période choisie', async () => {
    await ouvrirLeRapport()
    await toutePeriode()

    expect(await screen.findByText(/notes retenues/)).toBeDefined()
  })

  it('signale une note déjà reprise et la laisse décochée', async () => {
    await genererUnRapport()
    cleanup()

    await ouvrirLeRapport()

    // La note d'hier a servi au rapport précédent : elle porte son macaron et
    // ne repart pas d'elle-même, ce qui évite de la redire.
    expect(await screen.findByText('déjà utilisée')).toBeDefined()
    expect(
      screen.getByRole('button', { name: "Rédiger avec l'IA" }).hasAttribute('disabled'),
    ).toBe(true)
  })

  it('rouvre le rapport qu’on vient de rédiger, sans rien envoyer', async () => {
    await genererUnRapport()
    cleanup()

    const reseau = vi.fn(() => Promise.reject(new Error('aucune requête ne doit partir')))
    vi.stubGlobal('fetch', reseau)

    await ouvrirLeRapport()
    fireEvent.click(await screen.findByRole('button', { name: /1 rapport précédent/ }))
    const dialogue = await screen.findByRole('dialog')
    fireEvent.click(within(dialogue).getAllByRole('button', { name: /Rédigé le/ })[0]!)

    // Le seul écran du §5.4 qui fonctionne encore sans passerelle joignable.
    expect(await screen.findByRole('heading', { name: 'Relire le brouillon' })).toBeDefined()
    expect(screen.getByText(/Notes sources/)).toBeDefined()
    expect(reseau).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('garde tous les rapports, du plus récent au plus ancien', async () => {
    // Écrits directement : ce test porte sur la liste, pas sur la génération.
    await bd.rapports.bulkAdd([
      {
        id: 'r-ancien',
        enfantId: 'demo-lucas',
        debut: ilYAJours(40),
        fin: ilYAJours(35),
        categories: [],
        notesIds: [],
        contenu: '## Santé\n\nLe plus ancien.',
        genereLe: '2026-07-02T10:00:00.000Z',
      },
      {
        id: 'r-recent',
        enfantId: 'demo-lucas',
        debut: ilYAJours(10),
        fin: ilYAJours(5),
        categories: [],
        notesIds: [],
        contenu: '## Santé\n\nLe plus récent.',
        genereLe: '2026-08-01T10:00:00.000Z',
      },
    ])

    await ouvrirLeRapport()
    fireEvent.click(await screen.findByRole('button', { name: /2 rapports précédents/ }))

    const dialogue = await screen.findByRole('dialog')
    const entrees = within(dialogue).getAllByRole('button', { name: /Rédigé le/ })
    expect(entrees).toHaveLength(2)

    // Le plus récent en tête : c'est celui de tout à l'heure qu'on rouvre.
    fireEvent.click(entrees[0]!)
    expect(await screen.findByText(/Le plus récent/)).toBeDefined()
  })

  it('propose les exports depuis la relecture', async () => {
    await genererUnRapport()

    expect(await screen.findByRole('button', { name: 'Exporter en Word' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Exporter en PDF' })).toBeDefined()
  })
})

describe('rapport rédigé par l’IA (§6.3, §6.4)', () => {
  async function ouvrirLApercu() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Générer un rapport' }))
    await screen.findByRole('heading', { name: 'Générer un rapport' })
    // La période par défaut ne couvre qu'hier : ces tests portent sur les notes
    // de démonstration réparties sur deux mois, on l'élargit d'autant.
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: ilYAJours(60) } })
    fireEvent.change(screen.getByLabelText('au'), { target: { value: jourISO() } })
    await screen.findByText(/Contrôle chez le Dr Aubert/)
    fireEvent.click(screen.getByRole('button', { name: "Rédiger avec l'IA" }))
    return await screen.findByRole('heading', { name: 'Ce qui va être envoyé' })
  }

  it("montre la charge utile et n'envoie rien avant confirmation", async () => {
    // Le §6.3 impose que l'aperçu précède l'envoi. Préparer ne doit toucher au
    // réseau à aucun moment.
    const reseau = vi.fn(() => Promise.reject(new Error('aucune requête ne doit partir')))
    vi.stubGlobal('fetch', reseau)

    await ouvrirLApercu()

    expect(screen.getByRole('button', { name: 'Envoyer et rédiger' })).toBeDefined()
    expect(reseau).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('pseudonymise : aucune identité dans la charge utile affichée', async () => {
    await ouvrirLApercu()
    // La charge utile n'occupe plus l'écran : elle s'ouvre depuis l'avertissement.
    fireEvent.click(screen.getByRole('button', { name: /Voir ce qui sera envoyé/ }))
    await screen.findByRole('dialog')

    // L'aperçu est sérialisé depuis l'objet réellement posté : ce que ce test
    // lit à l'écran est ce qui partira.
    const charge = screen.getByText(/"groupes"/).textContent ?? ''

    // Le prénom de l'enfant, exigence explicite du §6.3.
    expect(charge).not.toMatch(/Lucas/)

    // La fiche ne porte plus le médecin ni le référent (§5.2) : le « Dr Aubert »
    // d'une note de démonstration sort donc en clair tant qu'il n'a pas été
    // déclaré en terme libre. L'aperçu est précisément là pour qu'on le voie.
    expect(charge).toMatch(/Aubert/)
  })

  it('montre le prompt exact, celui que le service compose vraiment', async () => {
    await ouvrirLApercu()
    fireEvent.click(screen.getByRole('button', { name: /Voir ce qui sera envoyé/ }))
    await screen.findByRole('dialog')

    // Consigne et message viennent du module que le service `api` importe lui
    // aussi : l'écran ne peut pas montrer autre chose que ce qui partira.
    expect(screen.getByText(/Inventer un fait est l’échec le plus grave possible|Inventer un fait est l'échec le plus grave possible/)).toBeDefined()
    expect(screen.getByText(/Notes, groupées par catégorie/)).toBeDefined()
  })

  it('poste vers /api/rapport et restitue les identités localement', async () => {
    // Typé avec ses paramètres : sans cela `mock.calls[0][0]` n'existe pas
    // pour TypeScript, et l'assertion sur l'URL ne compilerait pas.
    const reseau = vi.fn((_entree: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(
        new Response(JSON.stringify({ contenu: '## Santé\n\n[ENFANT] va bien.' }), { status: 200 }),
      ),
    )
    vi.stubGlobal('fetch', reseau)

    await ouvrirLApercu()
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer et rédiger' }))

    // Le jeton est remplacé sur l'appareil : le serveur n'a jamais vu le prénom.
    expect(await screen.findByText(/Lucas va bien\./)).toBeDefined()
    expect(reseau).toHaveBeenCalledTimes(1)
    expect(reseau.mock.calls[0]?.[0]).toBe('/api/rapport')
    vi.unstubAllGlobals()
  })

  it('rassure quand la passerelle est injoignable, sans perdre les notes', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('réseau'))))

    await ouvrirLApercu()
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer et rédiger' }))

    expect((await screen.findByRole('alert')).textContent).toMatch(/notes sont intactes/)
    // On reste sur l'aperçu : l'utilisatrice peut réessayer ou renoncer.
    expect(screen.getByRole('button', { name: 'Envoyer et rédiger' })).toBeDefined()
    vi.unstubAllGlobals()
  })

  it('signale un brouillon tronqué au lieu de le donner pour complet', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ contenu: '## Santé', avertissement: 'Le brouillon a été tronqué' }),
            { status: 200 },
          ),
        ),
      ),
    )

    await ouvrirLApercu()
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer et rédiger' }))

    expect((await screen.findByRole('alert')).textContent).toMatch(/tronqué/)
    vi.unstubAllGlobals()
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

  it('date la note du jour ouvert, et non d’aujourd’hui', async () => {
    await ouvrirLeCalendrier()
    // Un jour sans note du mois courant : la modale y propose d'en écrire une.
    const veille = ilYAJours(2)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(formaterJour(veille)) }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire une note' }))

    const zone = await screen.findByPlaceholderText(/Ce que vous avez observé/)
    fireEvent.change(zone, { target: { value: 'Observation de ce jour-là.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la note' }))

    // Vérifié en base : on revient au journal en vue calendrier, qui n'affiche
    // pas la ligne de la note.
    await waitFor(async () => {
      const note = (await bd.notes.toArray()).find((n) => n.contenu.startsWith('Observation de ce'))
      expect(jourDe(note?.date ?? '')).toBe(veille)
    })
  })

  it('garde le jour ouvert pour la barre d’actions, modale refermée', async () => {
    await ouvrirLeCalendrier()
    const veille = ilYAJours(2)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(formaterJour(veille)) }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fermer' }))

    // On vient de désigner un jour : « Écrire ou dicter » ne doit pas retomber
    // sur aujourd'hui sous prétexte que la modale est refermée.
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))
    const champ = (await screen.findByLabelText(
      /Date de l’observation|Date de l'observation/,
    )) as HTMLInputElement
    expect(champ.value).toBe(veille)
  })

  it('oublie le jour dès qu’on revient à la liste', async () => {
    await ouvrirLeCalendrier()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(formaterJour(ilYAJours(2))) }))
    fireEvent.click(await screen.findByRole('button', { name: 'Fermer' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Liste' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))
    const champ = (await screen.findByLabelText(
      /Date de l’observation|Date de l'observation/,
    )) as HTMLInputElement
    expect(champ.value).toBe(jourISO())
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
})

describe('horodatage des notes', () => {
  async function ouvrirLaSaisie() {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /Ouvrir le journal de Lucas/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Écrire ou dicter' }))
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
    fireEvent.change(screen.getByLabelText(/Date de l’observation|Date de l'observation/), {
      target: { value: ilYAJours(1) },
    })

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
