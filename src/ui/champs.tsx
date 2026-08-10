import { useId, useState, type ReactNode } from 'react'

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

export function ChampZone({
  etiquette,
  valeur,
  onChange,
  lignes = 3,
  indication,
}: {
  etiquette: string
  valeur: string
  onChange: (valeur: string) => void
  lignes?: number
  indication?: string
}) {
  const id = useId()
  return (
    <div>
      <Etiquette pour={id} texte={etiquette} />
      <textarea
        id={id}
        value={valeur}
        rows={lignes}
        placeholder={indication}
        onChange={(e) => onChange(e.target.value)}
        className={CADRE}
      />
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
