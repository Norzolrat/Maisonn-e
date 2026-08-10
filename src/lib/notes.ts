import type { CategorieNote, Note } from '../db/types'

export type JourneeDeNotes = {
  date: string
  notes: Note[]
}

/**
 * Notes groupées par jour, du plus récent au plus ancien (§5.2).
 *
 * Un jour sans note n'apparaît tout simplement pas : le journal ne meuble pas.
 * À l'intérieur d'une journée, l'observation la plus tardive passe en premier ;
 * à heure égale — ou sur les notes antérieures à l'ajout de l'heure — c'est la
 * date de saisie qui départage.
 */
export function grouperParJour(notes: readonly Note[]): JourneeDeNotes[] {
  const parJour = new Map<string, Note[]>()

  for (const note of notes) {
    const jour = note.date.slice(0, 10)
    const deja = parJour.get(jour)
    if (deja) deja.push(note)
    else parJour.set(jour, [note])
  }

  return [...parJour.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, duJour]) => ({
      date,
      notes: [...duJour].sort(
        (x, y) => y.date.localeCompare(x.date) || y.creeLe.localeCompare(x.creeLe),
      ),
    }))
}

/** Aucune catégorie retenue signifie « toutes » : le filtre ne cache rien par défaut. */
export function filtrerParCategories(
  notes: readonly Note[],
  categories: readonly CategorieNote[],
): Note[] {
  if (categories.length === 0) return [...notes]
  const retenues = new Set(categories)
  return notes.filter((note) => retenues.has(note.categorie))
}

/** Première ligne d'une note, pour les aperçus. */
export function apercu(contenu: string, longueurMax = 120): string {
  const ligne = contenu.trim().split('\n')[0] ?? ''
  return ligne.length > longueurMax ? `${ligne.slice(0, longueurMax).trimEnd()}…` : ligne
}
