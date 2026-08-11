import type { ReactNode } from 'react'
// Importée et non lue depuis `public/` : le bundle lui donne un nom portant
// une empreinte, donc une URL neuve à chaque fois que le dessin change.
import dessinMarque from './logo.png'
import { IconeMaison } from './icones'

type VarianteBouton = 'principal' | 'secondaire' | 'discret' | 'danger'

const STYLES_BOUTON: Record<VarianteBouton, string> = {
  principal: 'bg-encre text-papier font-bold',
  secondaire: 'bg-transparent text-encre font-bold ring-2 ring-encre/25',
  discret: 'bg-transparent text-gris',
  danger: 'bg-transparent text-alerte font-bold ring-2 ring-alerte/30',
}

export function Bouton({
  children,
  onClick,
  variante = 'secondaire',
  principale = false,
  type = 'button',
  desactive = false,
  pleineLargeur = false,
}: {
  children: ReactNode
  onClick?: () => void
  variante?: VarianteBouton
  /** Les trois actions principales du §7 : 56 px au lieu de 48. */
  principale?: boolean
  type?: 'button' | 'submit'
  desactive?: boolean
  pleineLargeur?: boolean
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={desactive}
      style={principale ? { minHeight: 'var(--spacing-cible-principale)' } : undefined}
      className={[
        'inline-flex items-center justify-center gap-2 rounded-lg px-5 transition',
        'disabled:opacity-40',
        pleineLargeur ? 'w-full' : '',
        STYLES_BOUTON[variante],
      ].join(' ')}
    >
      {children}
    </button>
  )
}

/** Écrans vides : une phrase et un bouton, jamais un vide décoratif (§7). */
export function EcranVide({ phrase, action }: { phrase: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 py-10">
      <p className="m-0 text-gris">{phrase}</p>
      {action}
    </div>
  )
}

export function EnTete({
  titre,
  sousTitre,
  couleur,
  retour,
  accueil,
  actions,
  marque = false,
}: {
  titre: string
  sousTitre?: string
  /** Le filet de couleur en tête de fiche : on sait chez qui l'on est sans lire (§7). */
  couleur?: string
  retour?: () => void
  /**
   * Retour direct au tableau de bord. À passer sur tous les écrans sauf
   * lui-même : le bouton « Retour » remonte d'un cran, et sur téléphone il
   * n'existe même pas — sans ce raccourci, revenir au point de départ depuis
   * une note demande autant de gestes qu'on en a faits pour y arriver.
   */
  accueil?: () => void
  actions?: ReactNode
  /** Affiche la marque à gauche du titre. Réservé au tableau de bord. */
  marque?: boolean
}) {
  return (
    <header className="mb-6">
      {couleur ? (
        <div aria-hidden className="mb-4 h-1.5 w-16 rounded-full" style={{ backgroundColor: couleur }} />
      ) : null}

      {retour || accueil ? (
        // Bande de navigation : d'où l'on vient à gauche, le point de départ à
        // droite. La rangée subsiste quand « Retour » s'efface sur tactile,
        // pour que le raccourci reste dans son coin.
        <div className="mb-2 flex items-center justify-between gap-3">
          {retour ? (
            // `sans-tactile` : sur téléphone, le geste de retour du système rend
            // ce bouton redondant, et la place qu'il occupe est prise sur le
            // contenu.
            <button
              type="button"
              onClick={retour}
              className="sans-tactile -ml-2 inline-flex items-center gap-1 rounded-lg px-2 text-gris transition"
            >
              <span aria-hidden>←</span> Retour
            </button>
          ) : (
            <span />
          )}

          {accueil ? (
            <button
              type="button"
              onClick={accueil}
              className="-mr-2 inline-flex items-center gap-1.5 rounded-lg px-2 text-gris transition"
            >
              <IconeMaison />
              Maisonnée
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-center gap-3">
          {marque ? (
            // Décorative : le titre juste à côté dit déjà le nom, un lecteur
            // d'écran n'a pas à l'entendre deux fois.
            //
            // La maison est détourée, sans plaque derrière elle : il n'y a donc
            // ni marge ni coin à arrondir, et son remplissage crème ressort
            // aussi bien sur le papier clair que sur le fond sombre.
            //
            // Les dimensions posées sont celles du fichier : le navigateur en
            // tire le rapport et réserve la place avant même de l'avoir chargé,
            // pendant que la hauteur CSS commande la taille réelle.
            <img
              src={dessinMarque}
              alt=""
              aria-hidden
              width={245}
              height={256}
              className="h-16 w-auto shrink-0"
            />
          ) : null}
          <div>
            <h1 className="m-0 text-3xl font-bold">{titre}</h1>
            {sousTitre ? <p className="mt-1 mb-0 text-gris">{sousTitre}</p> : null}
          </div>
        </div>
        {actions}
      </div>
    </header>
  )
}

export function Ecran({
  children,
  barre = false,
}: {
  children: ReactNode
  /** Réserve la hauteur de `BarreActions`. Sans cela, le contenu passe dessous. */
  barre?: boolean
}) {
  // `id` et `tabIndex` servent au lien d'évitement et au déplacement du focus
  // à chaque changement d'écran : sans cela, un lecteur d'écran reste sur le
  // lien qu'on vient d'activer et ne dit rien de la page qui s'est ouverte.
  return (
    <main
      id="contenu"
      tabIndex={-1}
      className={`mx-auto max-w-2xl px-5 pt-6 focus:outline-none ${barre ? 'pb-32' : 'pb-8'}`}
    >
      {children}
    </main>
  )
}

/**
 * Barre d'actions fixée en bas d'écran.
 *
 * Le fond est **opaque**, pas un simple flottement : le contenu défilait
 * derrière les boutons et se lisait au travers. L'écran qui la porte réserve sa
 * hauteur avec `<Ecran barre>`, pour que la dernière ligne reste atteignable.
 */
export function BarreActions({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-encre/10 bg-papier">
      <div className="mx-auto flex w-full max-w-2xl gap-3 px-5 py-4">{children}</div>
    </div>
  )
}

export function Carte({
  children,
  couleur,
  onClick,
  etiquette,
}: {
  children: ReactNode
  /** Bande latérale : l'intercalaire de classeur (§7). */
  couleur?: string
  onClick?: () => void
  etiquette?: string
}) {
  return (
    <div
      className="relative w-full rounded-lg bg-carte/60 p-4 text-left transition"
      style={couleur ? { borderLeft: `6px solid ${couleur}` } : undefined}
    >
      {children}
      {onClick ? (
        // Le bouton recouvre la carte au lieu de l'envelopper : un titre placé
        // dans un bouton perd sa qualité de titre pour un lecteur d'écran, qui
        // ne peut alors plus naviguer de prénom en prénom.
        <button
          type="button"
          onClick={onClick}
          className="absolute inset-0 h-full w-full rounded-lg p-0"
        >
          <span className="sr-only">{etiquette}</span>
        </button>
      ) : null}
    </div>
  )
}
