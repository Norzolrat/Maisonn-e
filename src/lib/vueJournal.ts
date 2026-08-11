/**
 * Liste ou calendrier : comment le journal s'affiche (§5.2).
 *
 * Le choix vit ici, et non dans le composant `Journal`, parce que le sélecteur
 * a rejoint la rangée d'onglets de la fiche enfant — deux composants le lisent
 * donc, et aucun des deux n'a de raison d'en être propriétaire.
 *
 * Gardé dans `localStorage` et non dans Dexie, comme le thème : c'est une
 * préférence d'affichage, sans rapport avec les notes, et elle doit être lue
 * avant le premier rendu.
 */

export type VueJournal = 'liste' | 'calendrier'

const CLE = 'maisonnee:vue-journal'

export function vueEnregistree(): VueJournal {
  try {
    return localStorage.getItem(CLE) === 'calendrier' ? 'calendrier' : 'liste'
  } catch {
    // Navigation privée verrouillée, stockage refusé : on retombe sur la liste.
    return 'liste'
  }
}

export function retenirVue(vue: VueJournal): void {
  try {
    localStorage.setItem(CLE, vue)
  } catch {
    // Le choix vaut pour la session, sans être retenu.
  }
}
