import type { Note } from '../db/types'

/**
 * Grille mensuelle pour la vue calendrier du journal.
 *
 * Tout est calculé sur des dates locales et rendu en `AAAA-MM-JJ`, jamais via
 * `toISOString()` : celui-ci bascule en UTC et décale d'un jour toute personne
 * située à l'ouest de Greenwich — une note du 1er passerait au 31.
 */

/** `2026-08-10` → `2026-08`. */
export function moisDe(iso: string): string {
  return iso.slice(0, 7)
}

function morceaux(mois: string): { annee: number; index: number } {
  const [annee, numero] = mois.split('-')
  return { annee: Number(annee), index: Number(numero) - 1 }
}

function jourLocal(date: Date): string {
  const annee = date.getFullYear()
  const mois = String(date.getMonth() + 1).padStart(2, '0')
  const jour = String(date.getDate()).padStart(2, '0')
  return `${annee}-${mois}-${jour}`
}

export function decalerMois(mois: string, delta: number): string {
  const { annee, index } = morceaux(mois)
  const date = new Date(annee, index + delta, 1)
  return moisDe(jourLocal(date))
}

export function bornesDuMois(mois: string): { debut: string; fin: string } {
  const { annee, index } = morceaux(mois)
  return {
    debut: jourLocal(new Date(annee, index, 1)),
    // Le jour 0 du mois suivant est le dernier du mois courant, y compris en février.
    fin: jourLocal(new Date(annee, index + 1, 0)),
  }
}

/** Lundi en tête, comme un calendrier français. */
export const JOURS_SEMAINE = ['L', 'M', 'M', 'J', 'V', 'S', 'D'] as const

/**
 * Les semaines à afficher, complétées par les jours débordant des mois voisins
 * pour que la grille reste rectangulaire. Quatre à six semaines selon le mois.
 */
export function semainesDuMois(mois: string): string[][] {
  const { annee, index } = morceaux(mois)
  const premier = new Date(annee, index, 1)
  const dernier = new Date(annee, index + 1, 0)

  // getDay() rend 0 pour dimanche : on décale pour que lundi vaille 0.
  const depuisLundi = (premier.getDay() + 6) % 7
  const debut = new Date(annee, index, 1 - depuisLundi)

  const semaines: string[][] = []
  const curseur = new Date(debut)
  while (curseur <= dernier || semaines.length === 0 || curseur.getDay() !== 1) {
    const semaine: string[] = []
    for (let i = 0; i < 7; i += 1) {
      semaine.push(jourLocal(curseur))
      curseur.setDate(curseur.getDate() + 1)
    }
    semaines.push(semaine)
    if (curseur > dernier) break
  }
  return semaines
}

export function estDansLeMois(jour: string, mois: string): boolean {
  return moisDe(jour) === mois
}

const FORMAT_MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

/** « août 2026 ». */
export function formaterMois(mois: string): string {
  const { annee, index } = morceaux(mois)
  return FORMAT_MOIS.format(new Date(annee, index, 15))
}

/** Combien de notes par jour, pour marquer les cases occupées. */
export function compterParJour(notes: readonly Note[]): Map<string, number> {
  const compte = new Map<string, number>()
  for (const note of notes) {
    const jour = note.date.slice(0, 10)
    compte.set(jour, (compte.get(jour) ?? 0) + 1)
  }
  return compte
}
