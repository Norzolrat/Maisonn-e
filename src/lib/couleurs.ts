/**
 * Les six couleurs d'enfant du §7. C'est l'élément signature de l'application :
 * la couleur accompagne l'enfant partout — languette sur sa carte, bande latérale
 * sur ses notes, filet en tête de sa fiche — et c'est le seul repère nécessaire
 * pour savoir où l'on se trouve.
 *
 * Six et pas davantage : l'utilisatrice accueille jusqu'à six enfants, et au-delà
 * les teintes cesseraient d'être distinguables côte à côte.
 */
export const COULEURS_ENFANT = [
  '#2E6B5E',
  '#7A4A7C',
  '#B5563F',
  '#3B5FA8',
  '#8A7220',
  '#4A6572',
] as const

export type CouleurEnfant = (typeof COULEURS_ENFANT)[number]

/**
 * Première couleur non utilisée par un enfant présent. Si les six sont prises —
 * ce qui suppose six enfants actifs simultanément, le maximum légal — on reprend
 * la première : mieux vaut un doublon qu'un blocage à la création.
 */
export function couleurLibre(dejaPrises: readonly string[]): CouleurEnfant {
  const prises = new Set(dejaPrises.map((c) => c.toUpperCase()))
  return COULEURS_ENFANT.find((c) => !prises.has(c)) ?? COULEURS_ENFANT[0]
}
