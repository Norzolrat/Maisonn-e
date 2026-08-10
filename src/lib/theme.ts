/**
 * Thème clair ou sombre.
 *
 * Trois états, et non deux : sans choix explicite on suit le réglage du système,
 * ce qui est le comportement attendu et évite d'imposer un thème à quelqu'un qui
 * a déjà décidé au niveau de son téléphone.
 *
 * Le choix est gardé dans `localStorage` et non dans Dexie, parce qu'il doit être
 * lu **avant le premier rendu** : IndexedDB est asynchrone, l'écran clignoterait.
 * C'est une préférence d'affichage, sans rapport avec les notes.
 */

export type Theme = 'systeme' | 'clair' | 'sombre'

const CLE = 'maisonnee:theme'

export const THEMES: ReadonlyArray<{ valeur: Theme; libelle: string; description: string }> = [
  { valeur: 'systeme', libelle: 'Système', description: 'Suit le réglage de l’appareil' },
  { valeur: 'clair', libelle: 'Clair', description: 'Fond papier, comme un cahier' },
  { valeur: 'sombre', libelle: 'Sombre', description: 'Pour consulter le soir' },
]

function estTheme(valeur: unknown): valeur is Theme {
  return valeur === 'systeme' || valeur === 'clair' || valeur === 'sombre'
}

export function themeEnregistre(): Theme {
  try {
    const valeur = localStorage.getItem(CLE)
    return estTheme(valeur) ? valeur : 'systeme'
  } catch {
    // Navigation privée verrouillée, stockage refusé : on suit le système.
    return 'systeme'
  }
}

/**
 * Pose l'attribut que lit la feuille de style. En mode « système », on retire
 * l'attribut plutôt que d'en poser un : c'est la requête `prefers-color-scheme`
 * qui reprend la main, sans que l'application ait à surveiller ses changements.
 */
export function appliquerTheme(theme: Theme): void {
  const racine = document.documentElement
  if (theme === 'systeme') racine.removeAttribute('data-theme')
  else racine.setAttribute('data-theme', theme === 'sombre' ? 'dark' : 'light')

  try {
    if (theme === 'systeme') localStorage.removeItem(CLE)
    else localStorage.setItem(CLE, theme)
  } catch {
    // Le thème s'applique quand même, il ne sera simplement pas retenu.
  }
}

/** Ce qui est réellement affiché, une fois le système pris en compte. */
export function themeEffectif(theme: Theme): 'clair' | 'sombre' {
  if (theme !== 'systeme') return theme
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
    ? 'sombre'
    : 'clair'
}
