import { useEffect, useId, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import type { Enfant, Note } from '../db/types'
import {
  bornesDuMois,
  compterParJour,
  decalerMois,
  estDansLeMois,
  formaterMois,
  moisDe,
  semainesDuMois,
} from '../lib/calendrier'
import { formaterJour, heureDe, jourISO } from '../lib/dates'
import { apercu, grouperParJour } from '../lib/notes'
import type { VueJournal } from '../lib/vueJournal'
import { useNavigation } from '../etat/navigation'
import { Bouton, EcranVide } from '../ui/elements'
import { IconeCalendrier, IconeListe } from '../ui/icones'

const PAS = 40

/**
 * §5.2 — le journal, en liste chronologique ou en calendrier.
 *
 * Les filtres par catégorie ont été retirés : la catégorie ne se choisit plus à
 * la saisie, filtrer dessus n'aurait plus trié que du vide.
 */
export function Journal({
  enfant,
  vue,
  onJourRetenu,
}: {
  enfant: Enfant
  vue: VueJournal
  /**
   * Remonte le dernier jour ouvert au calendrier. La barre d'actions vit chez
   * `FicheEnfant`, hors de ce composant : sans cela, « Écrire ou dicter »
   * daterait d'aujourd'hui une note qu'on vient de demander pour un autre jour.
   */
  onJourRetenu?: (jour: string | null) => void
}) {
  return vue === 'liste' ? (
    <VueListe enfant={enfant} />
  ) : (
    <VueCalendrier enfant={enfant} onJourRetenu={onJourRetenu} />
  )
}

/**
 * Le choix liste / calendrier, rendu par `FicheEnfant` : il partage la rangée
 * des onglets Journal et Fiche, pour ne pas prendre une deuxième ligne en haut
 * de chaque écran. D'où les icônes — deux libellés de plus n'y tenaient pas.
 */
export function SelecteurVue({
  vue,
  onChanger,
}: {
  vue: VueJournal
  onChanger: (vue: VueJournal) => void
}) {
  return (
    <div role="radiogroup" aria-label="Affichage du journal" className="flex gap-2">
      <BoutonVue libelle="Liste" actif={vue === 'liste'} onClick={() => onChanger('liste')}>
        <IconeListe />
      </BoutonVue>
      <BoutonVue
        libelle="Calendrier"
        actif={vue === 'calendrier'}
        onClick={() => onChanger('calendrier')}
      >
        <IconeCalendrier />
      </BoutonVue>
    </div>
  )
}

function BoutonVue({
  libelle,
  actif,
  onClick,
  children,
}: {
  libelle: string
  actif: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={actif}
      onClick={onClick}
      className={`inline-flex w-12 items-center justify-center rounded-lg ring-2 transition ${
        actif ? 'bg-encre text-papier ring-encre' : 'text-encre ring-encre/20'
      }`}
    >
      {children}
      {/* L'icône est décorative : c'est ce libellé qui nomme le bouton (§7). */}
      <span className="sr-only">{libelle}</span>
    </button>
  )
}

/** Rien n'indiquait qu'une note se touche : la phrase le dit, sobrement (§7). */
function Indication() {
  return (
    <p className="m-0 text-sm text-gris">
      Touchez une note pour la modifier ou la supprimer.
    </p>
  )
}

// ── Vue liste ───────────────────────────────────────────────────────────────

function VueListe({ enfant }: { enfant: Enfant }) {
  const { aller } = useNavigation()
  const [limite, setLimite] = useState(PAS)

  // Chargement progressif : on ne remonte que ce qui est affiché, plus une note
  // témoin qui sert à savoir s'il en reste.
  const notes = useLiveQuery(
    () =>
      bd.notes
        .where('[enfantId+date]')
        .between([enfant.id, ''], [enfant.id, '￿'], true, true)
        .reverse()
        .limit(limite + 1)
        .toArray(),
    [enfant.id, limite],
  )

  if (notes === undefined) return <p className="text-gris">Chargement…</p>

  const resteAVenir = notes.length > limite
  const journees = grouperParJour(notes.slice(0, limite))

  if (journees.length === 0) return <JournalVide enfant={enfant} />

  return (
    <>
      <Indication />
      {journees.map((journee) => (
        <section key={journee.date}>
          <h3 className="m-0 mb-2 text-sm text-gris first-letter:uppercase">
            {formaterJour(journee.date)}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {journee.notes.map((note) => (
              <li key={note.id}>
                <LigneNote
                  note={note}
                  couleur={enfant.couleur}
                  onClick={() => aller({ nom: 'note', enfantId: enfant.id, noteId: note.id })}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {resteAVenir ? (
        <Bouton onClick={() => setLimite((l) => l + PAS)}>Afficher les notes plus anciennes</Bouton>
      ) : null}
    </>
  )
}

// ── Vue calendrier ──────────────────────────────────────────────────────────

const INITIALES = [
  { lettre: 'L', nom: 'lundi' },
  { lettre: 'M', nom: 'mardi' },
  { lettre: 'M', nom: 'mercredi' },
  { lettre: 'J', nom: 'jeudi' },
  { lettre: 'V', nom: 'vendredi' },
  { lettre: 'S', nom: 'samedi' },
  { lettre: 'D', nom: 'dimanche' },
] as const

function VueCalendrier({
  enfant,
  onJourRetenu,
}: {
  enfant: Enfant
  onJourRetenu?: (jour: string | null) => void
}) {
  const [mois, setMois] = useState(() => moisDe(jourISO()))
  // Deux états et non un : le jour reste désigné après la fermeture de la
  // modale, sinon écrire une note depuis la barre d'actions retomberait sur
  // aujourd'hui alors qu'on vient d'en désigner un autre.
  const [jourChoisi, setJourChoisi] = useState<string | null>(null)
  const [modaleOuverte, setModaleOuverte] = useState(false)

  const choisir = (jour: string) => {
    setJourChoisi(jour)
    setModaleOuverte(true)
    onJourRetenu?.(jour)
  }

  const semaines = semainesDuMois(mois)
  // La grille déborde sur les mois voisins : on charge de la première à la
  // dernière case, sinon les jours de bordure paraîtraient toujours vides.
  const premier = semaines[0]?.[0] ?? bornesDuMois(mois).debut
  const dernier = semaines.at(-1)?.at(-1) ?? bornesDuMois(mois).fin

  const notes = useLiveQuery(
    () =>
      bd.notes
        .where('[enfantId+date]')
        .between([enfant.id, premier], [enfant.id, `${dernier}￿`], true, true)
        .toArray(),
    [enfant.id, premier, dernier],
  )

  if (notes === undefined) return <p className="text-gris">Chargement…</p>

  const compte = compterParJour(notes)
  const aujourdhui = jourISO()
  const duJour = jourChoisi
    ? notes
        .filter((n) => n.date.slice(0, 10) === jourChoisi)
        .sort((a, b) => b.date.localeCompare(a.date) || b.creeLe.localeCompare(a.creeLe))
    : []

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <Bouton
          variante="discret"
          onClick={() => {
            setMois(decalerMois(mois, -1))
            setModaleOuverte(false)
          }}
        >
          <span aria-hidden>←</span>
          <span className="sr-only">Mois précédent</span>
        </Bouton>
        <h3 className="m-0 text-lg font-bold first-letter:uppercase" aria-live="polite">
          {formaterMois(mois)}
        </h3>
        <Bouton
          variante="discret"
          onClick={() => {
            setMois(decalerMois(mois, 1))
            setModaleOuverte(false)
          }}
        >
          <span aria-hidden>→</span>
          <span className="sr-only">Mois suivant</span>
        </Bouton>
      </div>

      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">
          Nombre de notes par jour pour {enfant.prenom}, en {formaterMois(mois)}
        </caption>
        <thead>
          <tr>
            {INITIALES.map((jour, index) => (
              <th key={index} scope="col" className="pb-1 text-sm font-normal text-gris">
                <abbr title={jour.nom} className="no-underline">
                  {jour.lettre}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {semaines.map((semaine) => (
            <tr key={semaine[0]}>
              {semaine.map((jour) => (
                <td key={jour} className="p-0.5 text-center align-top">
                  <CaseJour
                    jour={jour}
                    couleur={enfant.couleur}
                    nombre={compte.get(jour) ?? 0}
                    dansLeMois={estDansLeMois(jour, mois)}
                    aujourdhui={jour === aujourdhui}
                    choisi={jour === jourChoisi}
                    onClick={() => choisir(jour)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <p className="m-0 text-sm text-gris">
        Touchez un jour pour voir ses notes.
        {compte.size === 0 ? ` Aucune note en ${formaterMois(mois)}.` : ''}
      </p>

      {/* Le détail d'un jour s'ouvre par-dessus plutôt qu'en dessous : déplié
          sous la grille, il repoussait le calendrier hors de l'écran et obligeait
          à défiler pour revenir au jour suivant. */}
      {modaleOuverte && jourChoisi !== null ? (
        <ModaleJour
          enfant={enfant}
          jour={jourChoisi}
          notes={duJour}
          onFermer={() => setModaleOuverte(false)}
        />
      ) : null}
    </div>
  )
}

function ModaleJour({
  enfant,
  jour,
  notes,
  onFermer,
}: {
  enfant: Enfant
  jour: string
  notes: readonly Note[]
  onFermer: () => void
}) {
  const { aller } = useNavigation()
  const titre = useId()

  // Échap ferme, comme partout ailleurs : une modale qui ne se ferme qu'au
  // pouce est inutilisable au clavier.
  useEffect(() => {
    const auClavier = (evenement: KeyboardEvent) => {
      if (evenement.key === 'Escape') onFermer()
    }
    window.addEventListener('keydown', auClavier)
    return () => window.removeEventListener('keydown', auClavier)
  }, [onFermer])

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-voile/50 p-5">
      {/* Le voile ferme au doigt. Il est retiré de l'arbre d'accessibilité :
          nommé « Fermer » comme le bouton du même nom, il faisait annoncer deux
          fois la même action. Échap et ce bouton suffisent au clavier. */}
      <div
        aria-hidden
        className="absolute inset-0 h-full w-full cursor-default"
        onClick={onFermer}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titre}
        className="relative flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg bg-papier p-5"
      >
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h3 id={titre} className="m-0 text-lg font-bold first-letter:uppercase">
            {formaterJour(jour)}
          </h3>
          <Bouton variante="discret" onClick={onFermer}>
            Fermer
          </Bouton>
        </div>

        <div className="min-h-0 overflow-y-auto">
          {notes.length === 0 ? (
            // Un jour vide n'affiche rien de décoratif (§5.2) : une phrase et une action.
            <EcranVide
              phrase={`Aucune note ce jour-là pour ${enfant.prenom}.`}
              action={
                <Bouton
                  variante="principal"
                  onClick={() => aller({ nom: 'note', enfantId: enfant.id, jour })}
                >
                  Écrire une note
                </Bouton>
              }
            />
          ) : (
            <>
              <Indication />
              <ul className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
                {notes.map((note) => (
                  <li key={note.id}>
                    <LigneNote
                      note={note}
                      couleur={enfant.couleur}
                      onClick={() => aller({ nom: 'note', enfantId: enfant.id, noteId: note.id })}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function CaseJour({
  jour,
  couleur,
  nombre,
  dansLeMois,
  aujourdhui,
  choisi,
  onClick,
}: {
  jour: string
  couleur: string
  nombre: number
  dansLeMois: boolean
  aujourdhui: boolean
  choisi: boolean
  onClick: () => void
}) {
  const numero = Number(jour.slice(8))
  const etiquette = `${formaterJour(jour)}${
    nombre === 0 ? ', aucune note' : `, ${nombre} note${nombre > 1 ? 's' : ''}`
  }`

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={choisi}
      aria-label={etiquette}
      className={[
        'flex h-12 w-full flex-col items-center justify-center gap-1 rounded-lg transition',
        choisi ? 'bg-encre text-papier font-bold' : dansLeMois ? 'text-encre' : 'text-gris/50',
        aujourdhui && !choisi ? 'ring-2 ring-encre/30' : '',
      ].join(' ')}
    >
      <span aria-hidden className="text-sm leading-none">
        {numero}
      </span>
      {/* La couleur de l'enfant marque les jours occupés : le même repère que
          partout ailleurs (§7). Le nombre reste dit à voix haute par l'étiquette. */}
      <span
        aria-hidden
        className="h-1.5 rounded-full transition"
        style={{
          width: nombre === 0 ? 0 : `${Math.min(nombre, 3) * 5 + 3}px`,
          backgroundColor: choisi ? 'var(--color-papier)' : couleur,
        }}
      />
    </button>
  )
}

// ── Commun ──────────────────────────────────────────────────────────────────

function JournalVide({ enfant }: { enfant: Enfant }) {
  const { aller } = useNavigation()
  return (
    <EcranVide
      phrase={`Aucune note pour ${enfant.prenom}.`}
      action={
        <Bouton
          variante="principal"
          onClick={() => aller({ nom: 'note', enfantId: enfant.id, dicter: true })}
        >
          Dicter une note
        </Bouton>
      }
    />
  )
}

function LigneNote({
  note,
  couleur,
  onClick,
}: {
  note: Note
  couleur: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full p-0 text-left"
      aria-label={`Ouvrir la note : ${apercu(note.contenu, 60)}`}
    >
      <div
        className="rounded-lg bg-carte/60 p-3 transition"
        style={{ borderLeft: `4px solid ${couleur}` }}
      >
        <p className="m-0 mb-1 flex items-center gap-2 text-sm text-gris">
          {/* Les notes antérieures à l'ajout de l'heure n'en portent pas : on
              n'invente pas un minuit qui laisserait croire à une observation
              nocturne. */}
          {heureDe(note.date) ? (
            <span className="font-bold text-encre">{heureDe(note.date)}</span>
          ) : null}
          {note.brouillon ? (
            // Une note dictée reste marquée jusqu'à relecture (§6.2).
            <span className="rounded-full bg-alerte/15 px-2 text-alerte">à relire</span>
          ) : null}
        </p>
        <p className="m-0 whitespace-pre-wrap">{apercu(note.contenu, 240)}</p>
      </div>
    </button>
  )
}
