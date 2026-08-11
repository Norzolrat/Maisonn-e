import { describe, expect, it } from 'vitest'
import type { Enfant } from '../db/types'
import { demasquer, fuitesRestantes, masquer, plier } from './pseudonymiseur'

const lucas: Enfant = {
  id: 'e1',
  prenom: 'Lucas',
  initialeNom: 'B',
  dateNaissance: '2017-03-14',
  dateArrivee: '2024-06-01',
  typeAccueil: 'permanent',
  niveauScolaire: 'CE2',
  couleur: '#2E6B5E',
}

/**
 * La fiche ne porte plus que l'identité : le référent, le médecin et
 * l'établissement ne viennent plus du modèle, ils passent par les termes
 * libres. C'est le seul mécanisme qui alimente encore le masquage au-delà du
 * prénom, donc c'est lui qu'on éprouve ici.
 */
const ENTOURAGE = ['Mme Rivière', 'Dr Aubert', 'École élémentaire Jean-Moulin']

describe('masquer', () => {
  it("remplace le prénom par un jeton", () => {
    expect(masquer('Lucas a bien mangé.', lucas).texte).toBe('[ENFANT] a bien mangé.')
  })

  it('ignore la casse et les accents (§6.3)', () => {
    const { texte } = masquer('lucas et LUCAS. Mme riviere a appelé.', lucas, ENTOURAGE)
    expect(texte).toBe('[ENFANT] et [ENFANT]. [AUTRE_1] a appelé.')
  })

  it("masque « Prénom Initiale. » d'un seul tenant", () => {
    // Sans le tri par longueur, « Lucas » masquerait le début et laisserait « B. ».
    expect(masquer('Lucas B. a rangé sa chambre.', lucas).texte).toBe(
      '[ENFANT] a rangé sa chambre.',
    )
  })

  it("ne masque jamais l'initiale seule", () => {
    // Une lettre isolée se retrouve partout : la masquer détruirait la note.
    const { texte } = masquer('Vitamine B recommandée. Plan B envisagé.', lucas)
    expect(texte).toBe('Vitamine B recommandée. Plan B envisagé.')
  })

  it("respecte les frontières de mot", () => {
    const lea: Enfant = { ...lucas, prenom: 'Léa', initialeNom: 'M' }
    const { texte } = masquer('Léandre a vu Léa. Malea joue.', lea)
    expect(texte).toBe('Léandre a vu [ENFANT]. Malea joue.')
  })

  it('masque plusieurs termes libres dans la même note', () => {
    const { texte } = masquer(
      'Rendez-vous avec Dr Aubert. École élémentaire Jean-Moulin a écrit.',
      lucas,
      ENTOURAGE,
    )
    expect(texte).toContain('[AUTRE_2]')
    expect(texte).toContain('[AUTRE_3]')
    expect(texte).not.toContain('Aubert')
    expect(texte).not.toContain('Jean-Moulin')
  })

  it("ne connaît du modèle que le prénom", () => {
    // La fiche réduite à l'identité (§5.2) ne fournit plus le référent ni le
    // médecin : sans terme libre, ils passent. C'est la limite assumée du §6.3,
    // et l'écran d'aperçu du §5.4 est ce qui la rend visible avant l'envoi.
    const { texte } = masquer('Mme Rivière a appelé au sujet de Lucas.', lucas)
    expect(texte).toBe('Mme Rivière a appelé au sujet de [ENFANT].')
  })

  it("ne se re-remplace pas lui-même quand un prénom heurte un jeton", () => {
    // Un enfant prénommé « Enfant » : une seconde passe verrait « ENFANT »
    // dans le jeton déjà posé et le masquerait à nouveau.
    const bizarre: Enfant = { ...lucas, prenom: 'Enfant' }
    expect(masquer('Enfant a dormi.', bizarre).texte).toBe('[ENFANT] a dormi.')
  })

  it('laisse le texte intact quand rien ne correspond', () => {
    const texte = 'La séance de psychomotricité s’est bien passée.'
    expect(masquer(texte, lucas, ENTOURAGE).texte).toBe(texte)
  })
})

describe('demasquer', () => {
  it("restitue le texte d'origine", () => {
    const { texte, table } = masquer('Lucas a vu Dr Aubert.', lucas, ENTOURAGE)
    expect(demasquer(texte, table)).toBe('Lucas a vu Dr Aubert.')
  })

  it("restitue aussi ce que l'IA a rédigé autour des jetons", () => {
    const { table } = masquer('Lucas a vu Dr Aubert.', lucas, ENTOURAGE)
    const reponse = '[ENFANT] progresse. Le suivi avec [AUTRE_2] se poursuit.'
    expect(demasquer(reponse, table)).toBe('Lucas progresse. Le suivi avec Dr Aubert se poursuit.')
  })

  it('reste stable sur un aller-retour', () => {
    const original = 'Lucas B. et Mme Rivière ont parlé à Dr Aubert.'
    const { texte, table } = masquer(original, lucas, ENTOURAGE)
    expect(texte).not.toContain('Lucas')
    // « Lucas B. » revient sous la forme « Lucas » : l'initiale n'est pas restituée,
    // et c'est très bien — elle n'a pas à figurer dans un écrit professionnel.
    expect(demasquer(texte, table)).toBe('Lucas et Mme Rivière ont parlé à Dr Aubert.')
  })
})

describe('fuitesRestantes — le verrou du §6.3', () => {
  it('ne trouve rien dans une charge correctement masquée', () => {
    const notes = [
      'Lucas a bien mangé.',
      'Appel de Mme Rivière au sujet de Lucas B.',
      'Rendez-vous chez Dr Aubert.',
    ]
    const charge = JSON.stringify(notes.map((n) => masquer(n, lucas, ENTOURAGE).texte))

    expect(fuitesRestantes(charge, lucas, ENTOURAGE)).toEqual([])
  })

  it("repère un prénom oublié, même avec une casse ou des accents différents", () => {
    expect(fuitesRestantes(JSON.stringify(['LUCAS a dormi']), lucas)).toContain('Lucas')

    const lea: Enfant = { ...lucas, prenom: 'Léa' }
    expect(fuitesRestantes(JSON.stringify(['lea a dormi']), lea)).toContain('Léa')
  })

  it('repère un terme libre oublié', () => {
    expect(
      fuitesRestantes(JSON.stringify(['Mme Rivière a appelé']), lucas, ENTOURAGE),
    ).toContain('Mme Rivière')
  })
})

describe('plier', () => {
  it('réduit à une forme comparable sans décaler les indices', () => {
    const texte = 'Léa ÉCOLE Æ'
    expect(plier(texte).length).toBe([...texte].length)
    expect(plier(texte).join('')).toBe('lea ecole æ')
  })
})
