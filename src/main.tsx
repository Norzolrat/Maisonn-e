import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Polices auto-hébergées : embarquées dans le bundle, jamais chargées depuis un
// CDN tiers (§2). Une seule graisse variable suffit pour le rendu document.
import '@fontsource/atkinson-hyperlegible/400.css'
import '@fontsource/atkinson-hyperlegible/700.css'
import '@fontsource-variable/source-serif-4'

import './index.css'
import { App } from './App'
import { amorcerDemonstration } from './db/seed'
import { marquerPlateforme } from './lib/plateforme'
import { appliquerTheme, themeEnregistre } from './lib/theme'

// Avant tout rendu : sinon l'application s'affiche un instant dans le mauvais
// thème. Le mode « système » ne pose aucun attribut et reste géré par la CSS,
// donc sans clignotement du tout.
appliquerTheme(themeEnregistre())

// De même : ce qui décide de l'affichage du bouton « Retour » doit être posé
// avant le premier rendu, faute de quoi il apparaîtrait puis disparaîtrait.
marquerPlateforme()

// Sans attendre : le seed ne s'exécute qu'en développement et sur base vide,
// et l'interface se met à jour d'elle-même quand les données arrivent.
void amorcerDemonstration()

const racine = document.getElementById('racine')
if (!racine) {
  throw new Error("L'élément #racine est absent de index.html")
}

createRoot(racine).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
