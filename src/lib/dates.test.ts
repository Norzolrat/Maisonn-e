import { describe, expect, it } from 'vitest'
import {
  age,
  combinerJourEtHeure,
  composerJour,
  formulerAnciennete,
  heureCourante,
  heureDe,
  ilYAJours,
  jourDe,
  jourDeSemaine,
  joursDansLeMois,
  joursDepuis,
  jourISO,
} from './dates'

describe('jourISO', () => {
  it("rend la date locale au format AAAA-MM-JJ, sans décalage d'un jour", () => {
    // Construite en heure locale : un passage par toISOString() décalerait la date
    // d'un jour pour toute personne située à l'ouest de Greenwich.
    expect(jourISO(new Date(2026, 7, 10, 23, 30))).toBe('2026-08-10')
    expect(jourISO(new Date(2026, 0, 1, 0, 15))).toBe('2026-01-01')
  })
})

describe('age', () => {
  const aujourdhui = new Date(2026, 7, 10) // 10 août 2026

  it("compte les années révolues, pas les années entamées", () => {
    expect(age('2017-03-14', aujourdhui)).toBe(9)
  })

  it("n'ajoute l'année qu'à partir du jour de l'anniversaire", () => {
    expect(age('2016-08-11', aujourdhui)).toBe(9) // la veille
    expect(age('2016-08-10', aujourdhui)).toBe(10) // le jour même
    expect(age('2016-08-09', aujourdhui)).toBe(10) // le lendemain
  })

  it('reste juste sur les années bissextiles', () => {
    // Une division par 365,25 se trompe ici. C'est le genre de détail qui
    // décrédibilise un rapport professionnel.
    expect(age('2020-02-29', new Date(2026, 1, 28))).toBe(5)
    expect(age('2020-02-29', new Date(2026, 2, 1))).toBe(6)
  })
})

describe('ilYAJours / joursDepuis', () => {
  const aujourdhui = new Date(2026, 7, 10)

  it('font l’aller-retour sans dérive', () => {
    for (const n of [0, 1, 7, 30, 365]) {
      expect(joursDepuis(ilYAJours(n, aujourdhui), aujourdhui)).toBe(n)
    }
  })

  it('accepte un décalage négatif pour une échéance à venir', () => {
    expect(joursDepuis(ilYAJours(-30, aujourdhui), aujourdhui)).toBe(-30)
  })
})

describe('formulerAnciennete', () => {
  const aujourdhui = new Date(2026, 7, 10)
  const ilYA = (n: number) => formulerAnciennete(ilYAJours(n, aujourdhui), aujourdhui)

  it('emploie les mots que dirait une personne', () => {
    expect(ilYA(0)).toBe("aujourd'hui")
    expect(ilYA(1)).toBe('hier')
    expect(ilYA(3)).toBe('il y a 3 jours')
    expect(ilYA(9)).toBe('la semaine dernière')
    expect(ilYA(21)).toBe('il y a 3 semaines')
  })
})

describe('heure de l’observation', () => {
  it('sépare le jour et l’heure d’un horodatage', () => {
    expect(jourDe('2026-08-10T14:30')).toBe('2026-08-10')
    expect(heureDe('2026-08-10T14:30')).toBe('14:30')
  })

  it('accepte les notes écrites avant l’ajout de l’heure', () => {
    // Elles ne portent qu'un jour : rien ne doit se casser, ni inventer minuit.
    expect(jourDe('2026-08-10')).toBe('2026-08-10')
    expect(heureDe('2026-08-10')).toBe('')
  })

  it('recompose un horodatage, et n’en invente pas', () => {
    expect(combinerJourEtHeure('2026-08-10', '14:30')).toBe('2026-08-10T14:30')
    expect(combinerJourEtHeure('2026-08-10', '')).toBe('2026-08-10')
    expect(combinerJourEtHeure('2026-08-10T09:00', '14:30')).toBe('2026-08-10T14:30')
    expect(combinerJourEtHeure('2026-08-10', 'n’importe quoi')).toBe('2026-08-10')
  })

  it('lit l’heure courante au format d’un champ time', () => {
    expect(heureCourante(new Date(2026, 7, 10, 9, 5))).toBe('09:05')
    expect(heureCourante(new Date(2026, 7, 10, 21, 45))).toBe('21:45')
  })

  it('garde le groupement par jour insensible à la présence d’une heure', () => {
    expect(jourDe('2026-08-10T23:59')).toBe(jourDe('2026-08-10'))
  })
})

describe('jourDeSemaine', () => {
  it('rend le seul mot que le sélecteur de date n’affiche pas', () => {
    expect(jourDeSemaine('2026-08-11')).toBe('mardi')
    expect(jourDeSemaine('2026-08-16')).toBe('dimanche')
  })

  it('ignore une heure accolée, comme le reste du module', () => {
    expect(jourDeSemaine('2026-08-11T23:59')).toBe('mardi')
  })
})

describe('joursDansLeMois', () => {
  it('connaît les mois courts', () => {
    expect(joursDansLeMois(2026, 2)).toBe(28)
    expect(joursDansLeMois(2026, 4)).toBe(30)
    expect(joursDansLeMois(2026, 12)).toBe(31)
  })

  it('connaît les années bissextiles, y compris la règle séculaire', () => {
    expect(joursDansLeMois(2024, 2)).toBe(29)
    expect(joursDansLeMois(1900, 2)).toBe(28)
    expect(joursDansLeMois(2000, 2)).toBe(29)
  })
})

describe('composerJour', () => {
  it('compose une date ISO, zéros de tête compris', () => {
    expect(composerJour(2017, 3, 4)).toBe('2017-03-04')
  })

  it('ramène le jour au dernier du mois plutôt que de déborder', () => {
    // Un 31 février deviendrait le 2 ou 3 mars : la date affichée ne serait
    // plus celle qu'on vient de choisir.
    expect(composerJour(2026, 2, 31)).toBe('2026-02-28')
    expect(composerJour(2024, 2, 31)).toBe('2024-02-29')
    expect(composerJour(2026, 4, 31)).toBe('2026-04-30')
  })
})
