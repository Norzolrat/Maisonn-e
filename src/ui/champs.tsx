import { useId, useState, type ReactNode } from 'react'
import { composerJour, joursDansLeMois } from '../lib/dates'

const CADRE =
  'w-full rounded-lg bg-carte/60 px-3 py-2 ring-2 ring-encre/10 transition focus:ring-encre/40'

function Etiquette({ pour, texte }: { pour: string; texte: string }) {
  return (
    <label htmlFor={pour} className="mb-1 block text-sm text-gris">
      {texte}
    </label>
  )
}

export function ChampTexte({
  etiquette,
  valeur,
  onChange,
  type = 'text',
  indication,
  requis = false,
}: {
  etiquette: string
  valeur: string
  onChange: (valeur: string) => void
  type?: 'text' | 'date' | 'tel'
  indication?: string
  requis?: boolean
}) {
  const id = useId()
  return (
    <div>
      <Etiquette pour={id} texte={requis ? `${etiquette} *` : etiquette} />
      <input
        id={id}
        type={type}
        value={valeur}
        required={requis}
        placeholder={indication}
        onChange={(e) => onChange(e.target.value)}
        className={CADRE}
      />
    </div>
  )
}

const MOIS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
] as const

/**
 * Une date en trois listes : jour, mois, année.
 *
 * Le sélecteur du navigateur ouvre un calendrier sur le mois courant, et une
 * date de naissance se trouve alors à cent mois en arrière — soit cent gestes.
 * Il est excellent pour une date proche, mauvais pour une date lointaine.
 *
 * D'où ce champ, réservé aux dates qu'on **connaît déjà** et qui peuvent être
 * loin : naissance, arrivée. La date d'une note ou les bornes d'un rapport
 * restent sur le sélecteur natif, où l'on cherche toujours autour d'aujourd'hui
 * et où trois listes coûteraient un geste de plus.
 *
 * Aucune des trois listes ne peut mener à une date impossible : le nombre de
 * jours suit le mois et l'année, et un 31 janvier passé à février retombe sur
 * le 28 ou le 29 plutôt que de déborder sur mars.
 */
export function ChampDate({
  etiquette,
  valeur,
  onChange,
  requis = false,
  anneesEnArriere = 30,
}: {
  etiquette: string
  /** Date ISO `AAAA-MM-JJ`, ou chaîne vide tant que rien n'est choisi. */
  valeur: string
  onChange: (valeur: string) => void
  requis?: boolean
  /** Profondeur de la liste des années. Trente ans couvrent large (§4). */
  anneesEnArriere?: number
}) {
  const id = useId()
  const anneeCourante = new Date().getFullYear()

  const [annee, mois, jour] = valeur
    ? valeur.split('-').map((n) => Number(n))
    : [undefined, undefined, undefined]

  const annees: number[] = []
  for (let a = anneeCourante; a >= anneeCourante - anneesEnArriere; a -= 1) annees.push(a)
  // Une date déjà enregistrée hors de la fenêtre doit rester sélectionnable,
  // sinon l'ouvrir la remplacerait en silence.
  if (annee !== undefined && !annees.includes(annee)) annees.push(annee)

  const dernierJour = joursDansLeMois(annee ?? anneeCourante, mois ?? 1)
  const jours: number[] = []
  for (let j = 1; j <= dernierJour; j += 1) jours.push(j)

  /** Une partie change : on recompose, en bornant le jour au mois retenu. */
  function poser(partie: 'jour' | 'mois' | 'annee', brut: string) {
    if (brut === '') return onChange('')
    const n = Number(brut)
    const a = partie === 'annee' ? n : (annee ?? anneeCourante)
    const m = partie === 'mois' ? n : (mois ?? 1)
    const j = partie === 'jour' ? n : (jour ?? 1)
    onChange(composerJour(a, m, j))
  }

  const cadre = 'min-w-0 rounded-lg bg-carte/60 px-2 ring-2 ring-encre/10 transition focus:ring-encre/40'

  return (
    <div role="group" aria-labelledby={id}>
      <span id={id} className="mb-1 block text-sm text-gris">
        {requis ? `${etiquette} *` : etiquette}
      </span>
      <div className="flex items-center gap-2">
        <select
          aria-label={`${etiquette} — jour`}
          value={jour ?? ''}
          onChange={(e) => poser('jour', e.target.value)}
          className={`${cadre} basis-20`}
        >
          <option value="">Jour</option>
          {jours.map((j) => (
            <option key={j} value={j}>
              {j}
            </option>
          ))}
        </select>
        <select
          aria-label={`${etiquette} — mois`}
          value={mois ?? ''}
          onChange={(e) => poser('mois', e.target.value)}
          className={`${cadre} flex-1`}
        >
          <option value="">Mois</option>
          {MOIS.map((nom, index) => (
            <option key={nom} value={index + 1}>
              {nom}
            </option>
          ))}
        </select>
        <select
          aria-label={`${etiquette} — année`}
          value={annee ?? ''}
          onChange={(e) => poser('annee', e.target.value)}
          className={`${cadre} basis-24`}
        >
          <option value="">Année</option>
          {annees.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}

export function ChampChoix<T extends string>({
  etiquette,
  valeur,
  options,
  onChange,
  requis = false,
}: {
  etiquette: string
  valeur: T
  options: ReadonlyArray<{ valeur: T; libelle: string }>
  onChange: (valeur: T) => void
  requis?: boolean
}) {
  const id = useId()
  return (
    <div>
      <Etiquette pour={id} texte={requis ? `${etiquette} *` : etiquette} />
      <select
        id={id}
        value={valeur}
        onChange={(e) => onChange(e.target.value as T)}
        className={CADRE}
      >
        {options.map((option) => (
          <option key={option.valeur} value={option.valeur}>
            {option.libelle}
          </option>
        ))}
      </select>
    </div>
  )
}

/** Les blocs de la fiche se replient (§5.2), pour qu'un écran de téléphone reste lisible. */
export function BlocRepliable({
  titre,
  children,
  ouvertParDefaut = false,
  resume,
}: {
  titre: string
  children: ReactNode
  ouvertParDefaut?: boolean
  resume?: string
}) {
  const [ouvert, setOuvert] = useState(ouvertParDefaut)

  return (
    <section className="rounded-lg bg-carte/40">
      <button
        type="button"
        onClick={() => setOuvert((o) => !o)}
        aria-expanded={ouvert}
        className="flex w-full items-center justify-between gap-3 px-4 text-left transition"
      >
        <span className="font-bold">{titre}</span>
        <span className="flex items-center gap-2 text-sm text-gris">
          {!ouvert && resume ? <span className="max-w-40 truncate">{resume}</span> : null}
          <span aria-hidden>{ouvert ? '−' : '+'}</span>
        </span>
      </button>
      {ouvert ? <div className="flex flex-col gap-4 px-4 pt-1 pb-4">{children}</div> : null}
    </section>
  )
}
