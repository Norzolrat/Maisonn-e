/**
 * Icônes de l'interface, dessinées à la main en SVG inline.
 *
 * Pas de bibliothèque et pas de fichier : le §2 interdit toute ressource
 * chargée depuis un CDN, et un jeu d'icônes complet coûterait un paquet entier
 * pour les deux dessins dont l'application a besoin.
 *
 * Elles sont **décoratives** — `aria-hidden` — et n'apparaissent que dans des
 * boutons qui portent leur propre nom. Le §7 pose qu'aucune icône ne doit avoir
 * à être décodée : celles-ci accompagnent un libellé lu par les lecteurs
 * d'écran, jamais un bouton muet.
 *
 * `currentColor` et non une couleur en dur : l'icône suit l'encre du bouton,
 * qui s'inverse quand il est actif, et le §7 interdit d'écrire une couleur
 * ailleurs que dans les variables CSS.
 */

const COMMUN = {
  width: 20,
  height: 20,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const

/** Trois lignes : le journal déroulé, du plus récent au plus ancien. */
export function IconeListe() {
  return (
    <svg {...COMMUN}>
      <path d="M3 5h14M3 10h14M3 15h9" />
    </svg>
  )
}

/** Une maison : le tableau de bord, d'où part toute l'application. */
export function IconeMaison() {
  return (
    <svg {...COMMUN}>
      <path d="M3 8.5 10 3l7 5.5V16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5Z" />
      <path d="M8 17v-5h4v5" />
    </svg>
  )
}

/** Une grille de mois, avec la reliure du haut. */
export function IconeCalendrier() {
  return (
    <svg {...COMMUN}>
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M3 8.5h14M7 3v3M13 3v3" />
    </svg>
  )
}
