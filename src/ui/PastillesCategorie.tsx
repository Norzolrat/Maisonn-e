import { CATEGORIES, LIBELLE_CATEGORIE, type CategorieNote } from '../db/types'

const BASE =
  'shrink-0 rounded-full px-4 text-sm transition ring-2 inline-flex items-center justify-center'
const CHOISIE = 'bg-encre text-papier ring-encre font-bold'
const LIBRE = 'bg-transparent text-encre ring-encre/20'

/**
 * Choix de la catégorie à la saisie (§5.3) : en un geste, `observation` déjà
 * sélectionnée. Jamais un formulaire obligatoire — c'est cette catégorie qui
 * permettra au rapport de s'organiser sans intervention.
 */
export function PastillesCategorie({
  valeur,
  onChange,
}: {
  valeur: CategorieNote
  onChange: (categorie: CategorieNote) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Catégorie de la note"
      className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1"
    >
      {CATEGORIES.map((categorie) => (
        <button
          key={categorie}
          type="button"
          role="radio"
          aria-checked={valeur === categorie}
          onClick={() => onChange(categorie)}
          className={`${BASE} ${valeur === categorie ? CHOISIE : LIBRE}`}
        >
          {LIBELLE_CATEGORIE[categorie]}
        </button>
      ))}
    </div>
  )
}

/** Filtres du journal (§5.2). Aucune catégorie cochée signifie « toutes ». */
export function FiltresCategorie({
  actives,
  onChange,
}: {
  actives: readonly CategorieNote[]
  onChange: (categories: CategorieNote[]) => void
}) {
  const basculer = (categorie: CategorieNote) => {
    onChange(
      actives.includes(categorie)
        ? actives.filter((c) => c !== categorie)
        : [...actives, categorie],
    )
  }

  return (
    <div className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1">
      <button
        type="button"
        aria-pressed={actives.length === 0}
        onClick={() => onChange([])}
        className={`${BASE} ${actives.length === 0 ? CHOISIE : LIBRE}`}
      >
        Tout
      </button>
      {CATEGORIES.map((categorie) => (
        <button
          key={categorie}
          type="button"
          aria-pressed={actives.includes(categorie)}
          onClick={() => basculer(categorie)}
          className={`${BASE} ${actives.includes(categorie) ? CHOISIE : LIBRE}`}
        >
          {LIBELLE_CATEGORIE[categorie]}
        </button>
      ))}
    </div>
  )
}
