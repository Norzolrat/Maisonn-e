import type { ReactNode } from 'react'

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
  actions,
  marque = false,
}: {
  titre: string
  sousTitre?: string
  /** Le filet de couleur en tête de fiche : on sait chez qui l'on est sans lire (§7). */
  couleur?: string
  retour?: () => void
  actions?: ReactNode
  /** Affiche la marque à gauche du titre. Réservé au tableau de bord. */
  marque?: boolean
}) {
  return (
    <header className="mb-6">
      {couleur ? (
        <div aria-hidden className="mb-4 h-1.5 w-16 rounded-full" style={{ backgroundColor: couleur }} />
      ) : null}

      {retour ? (
        <button
          type="button"
          onClick={retour}
          className="mb-2 -ml-2 inline-flex items-center gap-1 rounded-lg px-2 text-gris transition"
        >
          <span aria-hidden>←</span> Retour
        </button>
      ) : null}

      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-center gap-3">
          {marque ? (
            // Décorative : le titre juste à côté dit déjà le nom, un lecteur
            // d'écran n'a pas à l'entendre deux fois. Le fond clair du dessin
            // est assumé comme une pastille, lisible dans les deux thèmes.
            <img
              src="/logo.png"
              alt=""
              aria-hidden
              width={44}
              height={44}
              className="shrink-0 rounded-lg"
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

export function Ecran({ children }: { children: ReactNode }) {
  // `id` et `tabIndex` servent au lien d'évitement et au déplacement du focus
  // à chaque changement d'écran : sans cela, un lecteur d'écran reste sur le
  // lien qu'on vient d'activer et ne dit rien de la page qui s'est ouverte.
  // pb-28 laisse la place au bouton de capture rapide, qui flotte au-dessus (§5.1).
  return (
    <main id="contenu" tabIndex={-1} className="mx-auto max-w-2xl px-5 pt-8 pb-28 focus:outline-none">
      {children}
    </main>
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
