import { FournisseurNavigation, useNavigation } from './etat/navigation'
import { TableauDeBord } from './ecrans/TableauDeBord'
import { FicheEnfant } from './ecrans/FicheEnfant'
import { SaisieNote } from './ecrans/SaisieNote'
import { NouvelEnfant } from './ecrans/NouvelEnfant'
import { Rapport } from './ecrans/Rapport'
import { Reglages } from './ecrans/Reglages'
import { FournisseurSession } from './etat/session'
import { BandeauHorsLigne } from './ui/BandeauHorsLigne'

export function App() {
  return (
    <FournisseurSession>
      <FournisseurNavigation>
        {/* Premier élément focalisable de la page : permet de sauter les actions
            d'en-tête pour aller droit au contenu, au clavier comme au lecteur d'écran. */}
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-encre focus:px-4 focus:py-2 focus:text-papier"
        >
          Aller au contenu
        </a>
        <BandeauHorsLigne />
        <Ecrans />
      </FournisseurNavigation>
    </FournisseurSession>
  )
}

function Ecrans() {
  const { route } = useNavigation()

  switch (route.nom) {
    case 'tableau':
      return <TableauDeBord />
    case 'nouvelEnfant':
      return <NouvelEnfant />
    case 'reglages':
      return <Reglages />
    case 'enfant':
      return <FicheEnfant key={route.id} id={route.id} onglet={route.onglet} />
    case 'rapport':
      return <Rapport key={route.enfantId} enfantId={route.enfantId} />
    case 'note':
      return (
        <SaisieNote
          key={route.noteId ?? `nouvelle-${route.enfantId}`}
          enfantId={route.enfantId}
          noteId={route.noteId}
          dicter={route.dicter}
          jour={route.jour}
        />
      )
  }
}
