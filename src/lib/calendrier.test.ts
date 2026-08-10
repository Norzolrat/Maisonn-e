import { describe, expect, it } from 'vitest'
import type { Note } from '../db/types'
import {
  bornesDuMois,
  compterParJour,
  decalerMois,
  estDansLeMois,
  formaterMois,
  moisDe,
  semainesDuMois,
} from './calendrier'

describe('bornesDuMois', () => {
  it('trouve le dernier jour sans le coder en dur', () => {
    expect(bornesDuMois('2026-08')).toEqual({ debut: '2026-08-01', fin: '2026-08-31' })
    expect(bornesDuMois('2026-04')).toEqual({ debut: '2026-04-01', fin: '2026-04-30' })
  })

  it('gère février, année bissextile comprise', () => {
    expect(bornesDuMois('2026-02').fin).toBe('2026-02-28')
    expect(bornesDuMois('2028-02').fin).toBe('2028-02-29')
  })
})

describe('decalerMois', () => {
  it('franchit les fins d’année dans les deux sens', () => {
    expect(decalerMois('2026-12', 1)).toBe('2027-01')
    expect(decalerMois('2026-01', -1)).toBe('2025-12')
    expect(decalerMois('2026-08', 0)).toBe('2026-08')
  })
})

describe('semainesDuMois', () => {
  it('commence chaque semaine un lundi', () => {
    for (const mois of ['2026-01', '2026-02', '2026-08', '2027-03']) {
      for (const semaine of semainesDuMois(mois)) {
        const premier = new Date(`${semaine[0]}T12:00:00`)
        expect(premier.getDay()).toBe(1)
      }
    }
  })

  it('rend des semaines complètes de sept jours', () => {
    for (const semaine of semainesDuMois('2026-08')) expect(semaine).toHaveLength(7)
  })

  it('couvre tout le mois, du premier au dernier jour', () => {
    const jours = semainesDuMois('2026-08').flat()
    expect(jours).toContain('2026-08-01')
    expect(jours).toContain('2026-08-31')
  })

  it('complète avec les jours voisins pour garder une grille rectangulaire', () => {
    // Août 2026 commence un samedi : la première semaine déborde sur juillet.
    const premiere = semainesDuMois('2026-08')[0]
    expect(premiere?.[0]).toBe('2026-07-27')
    expect(estDansLeMois('2026-07-27', '2026-08')).toBe(false)
    expect(estDansLeMois('2026-08-01', '2026-08')).toBe(true)
  })

  it('ne saute aucun jour et n’en répète aucun', () => {
    const jours = semainesDuMois('2026-03').flat()
    expect(new Set(jours).size).toBe(jours.length)
    for (let i = 1; i < jours.length; i += 1) {
      const veille = new Date(`${jours[i - 1]}T12:00:00`)
      veille.setDate(veille.getDate() + 1)
      expect(jours[i]).toBe(
        `${veille.getFullYear()}-${String(veille.getMonth() + 1).padStart(2, '0')}-${String(veille.getDate()).padStart(2, '0')}`,
      )
    }
  })

  it('tient un mois de février commençant un lundi en exactement quatre semaines', () => {
    // Février 2027 : 28 jours, commence un lundi. Aucune case de débordement.
    const semaines = semainesDuMois('2027-02')
    expect(semaines).toHaveLength(4)
    expect(semaines.flat().every((j) => estDansLeMois(j, '2027-02'))).toBe(true)
  })
})

describe('formaterMois', () => {
  it('écrit le mois en toutes lettres, en français', () => {
    expect(formaterMois('2026-08')).toBe('août 2026')
    expect(formaterMois('2026-01')).toBe('janvier 2026')
  })
})

describe('compterParJour', () => {
  const note = (id: string, date: string): Note => ({
    id,
    enfantId: 'e1',
    date,
    creeLe: `${date}T12:00:00.000Z`,
    categorie: 'observation',
    contenu: 'x',
    source: 'clavier',
    brouillon: false,
  })

  it('compte les notes de chaque jour', () => {
    const compte = compterParJour([note('a', '2026-08-10'), note('b', '2026-08-10'), note('c', '2026-08-12')])
    expect(compte.get('2026-08-10')).toBe(2)
    expect(compte.get('2026-08-12')).toBe(1)
    expect(compte.get('2026-08-11')).toBeUndefined()
  })

  it('accepte une date ISO complète', () => {
    expect(compterParJour([note('a', '2026-08-10T09:00:00.000Z')]).get('2026-08-10')).toBe(1)
  })
})

describe('moisDe', () => {
  it('extrait le mois', () => {
    expect(moisDe('2026-08-10')).toBe('2026-08')
  })
})
