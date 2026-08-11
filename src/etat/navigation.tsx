import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

/**
 * Navigation maison. Quatre écrans ne justifient pas une bibliothèque de routage :
 * l'historique du navigateur suffit, et c'est lui qui fait marcher le bouton retour
 * du téléphone — le geste le plus utilisé après la capture rapide.
 */
export type Route =
  | { nom: 'tableau' }
  | { nom: 'enfant'; id: string; onglet: 'journal' | 'fiche' }
  // `dicter` et `jour` ne figurent pas dans l'URL : ce sont des intentions
  // d'ouverture, pas des adresses. Rouvrir le lien doit rendre une saisie
  // vierge, datée d'aujourd'hui.
  | { nom: 'note'; enfantId: string; noteId?: string; dicter?: boolean; jour?: string }
  | { nom: 'rapport'; enfantId: string }
  | { nom: 'nouvelEnfant' }
  | { nom: 'reglages' }

export function lireChemin(chemin: string): Route {
  const morceaux = chemin.split('/').filter(Boolean)

  if (morceaux[0] === 'nouvel-enfant') return { nom: 'nouvelEnfant' }
  if (morceaux[0] === 'reglages') return { nom: 'reglages' }

  if (morceaux[0] === 'enfant' && morceaux[1]) {
    const id = decodeURIComponent(morceaux[1])
    if (morceaux[2] === 'fiche') return { nom: 'enfant', id, onglet: 'fiche' }
    if (morceaux[2] === 'rapport') return { nom: 'rapport', enfantId: id }
    if (morceaux[2] === 'note') {
      const noteId = morceaux[3] ? decodeURIComponent(morceaux[3]) : undefined
      return noteId ? { nom: 'note', enfantId: id, noteId } : { nom: 'note', enfantId: id }
    }
    return { nom: 'enfant', id, onglet: 'journal' }
  }

  return { nom: 'tableau' }
}

export function ecrireChemin(route: Route): string {
  switch (route.nom) {
    case 'tableau':
      return '/'
    case 'nouvelEnfant':
      return '/nouvel-enfant'
    case 'reglages':
      return '/reglages'
    case 'enfant':
      return `/enfant/${encodeURIComponent(route.id)}${route.onglet === 'fiche' ? '/fiche' : ''}`
    case 'note':
      return `/enfant/${encodeURIComponent(route.enfantId)}/note${
        route.noteId ? `/${encodeURIComponent(route.noteId)}` : ''
      }`
    case 'rapport':
      return `/enfant/${encodeURIComponent(route.enfantId)}/rapport`
  }
}

type Navigation = {
  route: Route
  aller: (route: Route, options?: { remplacer?: boolean }) => void
  retour: () => void
}

const ContexteNavigation = createContext<Navigation | null>(null)

export function FournisseurNavigation({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => lireChemin(window.location.pathname))

  useEffect(() => {
    const surRetour = () => setRoute(lireChemin(window.location.pathname))
    window.addEventListener('popstate', surRetour)
    return () => window.removeEventListener('popstate', surRetour)
  }, [])

  // Le focus suit l'écran. Sans cela, après un clic sur une carte, le lecteur
  // d'écran reste sur le bouton disparu et n'annonce pas la fiche ouverte ; au
  // clavier, la tabulation repart du haut du document.
  const premierRendu = useRef(true)
  useEffect(() => {
    if (premierRendu.current) {
      premierRendu.current = false
      return
    }
    document.getElementById('contenu')?.focus()
  }, [route])

  const aller = useCallback<Navigation['aller']>((cible, options) => {
    const chemin = ecrireChemin(cible)
    if (options?.remplacer) {
      window.history.replaceState(null, '', chemin)
    } else {
      window.history.pushState(null, '', chemin)
    }
    setRoute(cible)
    window.scrollTo(0, 0)
  }, [])

  const retour = useCallback(() => {
    // S'il n'y a pas d'historique — page ouverte directement sur une note, par
    // exemple — on remonte au tableau de bord plutôt que de sortir de l'app.
    if (window.history.length > 1) window.history.back()
    else aller({ nom: 'tableau' }, { remplacer: true })
  }, [aller])

  const valeur = useMemo(() => ({ route, aller, retour }), [route, aller, retour])

  return <ContexteNavigation.Provider value={valeur}>{children}</ContexteNavigation.Provider>
}

export function useNavigation(): Navigation {
  const navigation = useContext(ContexteNavigation)
  if (!navigation) throw new Error('useNavigation doit être utilisé dans FournisseurNavigation')
  return navigation
}
