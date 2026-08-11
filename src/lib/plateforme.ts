/**
 * Ce que la plateforme offre déjà, et qu'il serait donc inutile de redessiner.
 *
 * Le bouton « Retour » en tête d'écran doublait le geste de retour du système
 * sur téléphone : il prenait une ligne en haut de chaque écran pour proposer ce
 * qu'un balayage fait déjà. Il ne s'affiche plus là où le système s'en charge.
 *
 * La règle est portée par la CSS (`(pointer: coarse)`), qui suit l'appareil sans
 * qu'on ait à surveiller quoi que ce soit — brancher une souris sur une tablette
 * fait réapparaître le bouton. Ce module ne traite que l'exception que la CSS ne
 * peut pas voir.
 */

/**
 * Une application installée depuis Safari tourne sans barre d'outils **et** sans
 * geste de retour : le balayage depuis le bord ne navigue pas en mode autonome.
 * C'est le seul appareil tactile où retirer le bouton laisserait des écrans sans
 * issue, d'où ce rattrapage.
 *
 * `standalone` est propre à Safari — ailleurs la propriété n'existe pas, et la
 * comparaison stricte à `true` suffit à s'en assurer.
 */
export function estIosAutonome(navigateur: Navigator): boolean {
  const safari = navigateur as Navigator & { standalone?: unknown }
  return safari.standalone === true
}

/**
 * Pose l'attribut que lit la feuille de style, une fois pour toutes au
 * démarrage : à la différence du thème ou du pointeur, ce mode ne change pas
 * pendant l'exécution — on est lancé depuis l'écran d'accueil ou on ne l'est pas.
 */
export function marquerPlateforme(
  racine: HTMLElement = document.documentElement,
  navigateur: Navigator = navigator,
): void {
  if (estIosAutonome(navigateur)) racine.setAttribute('data-ios-autonome', '')
  else racine.removeAttribute('data-ios-autonome')
}
