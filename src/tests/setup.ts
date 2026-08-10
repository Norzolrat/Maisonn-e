// IndexedDB n'existe pas dans Node. `fake-indexeddb/auto` l'installe sur globalThis
// avant que Dexie n'ouvre quoi que ce soit — d'où le chargement en setupFile et non
// dans les fichiers de test.
import 'fake-indexeddb/auto'

// jsdom n'implémente pas le défilement ; la navigation l'appelle à chaque écran.
if (typeof window !== 'undefined' && !window.scrollTo) {
  window.scrollTo = () => {}
}

// Le défaut de Testing Library est d'une seconde. Un écran monte ici sept requêtes
// Dexie au-dessus de fake-indexeddb, qui est un ordre de grandeur plus lent qu'un
// vrai IndexedDB : la limite était atteinte par la lenteur du banc d'essai, pas par
// celle de l'application.
if (typeof window !== 'undefined') {
  const { configure } = await import('@testing-library/dom')
  configure({ asyncUtilTimeout: 5000 })
}
