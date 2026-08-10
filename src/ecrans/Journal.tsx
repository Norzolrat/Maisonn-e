import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { LIBELLE_CATEGORIE, type CategorieNote, type Enfant, type Note } from '../db/types'
import { formaterJour } from '../lib/dates'
import { apercu, filtrerParCategories, grouperParJour } from '../lib/notes'
import { useNavigation } from '../etat/navigation'
import { Bouton, EcranVide } from '../ui/elements'
import { FiltresCategorie } from '../ui/PastillesCategorie'

const PAS = 40

/** §5.2 — le journal : notes groupées par jour, du plus récent au plus ancien. */
export function Journal({ enfant }: { enfant: Enfant }) {
  const { aller } = useNavigation()
  const [filtres, setFiltres] = useState<CategorieNote[]>([])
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
  const visibles = filtrerParCategories(notes.slice(0, limite), filtres)
  const journees = grouperParJour(visibles)

  return (
    <div className="flex flex-col gap-5">
      <FiltresCategorie actives={filtres} onChange={setFiltres} />

      {journees.length === 0 ? (
        <EcranVide
          phrase={
            filtres.length > 0
              ? `Aucune note dans cette catégorie pour ${enfant.prenom}.`
              : `Aucune note pour ${enfant.prenom}.`
          }
          action={
            filtres.length > 0 ? (
              <Bouton onClick={() => setFiltres([])}>Voir toutes les notes</Bouton>
            ) : (
              <Bouton
                variante="principal"
                onClick={() => aller({ nom: 'note', enfantId: enfant.id, dicter: true })}
              >
                Dicter une note
              </Bouton>
            )
          }
        />
      ) : (
        <>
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
                      onClick={() =>
                        aller({ nom: 'note', enfantId: enfant.id, noteId: note.id })
                      }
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
      )}
    </div>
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
        className="rounded-lg bg-white/60 p-3 transition"
        style={{ borderLeft: `4px solid ${couleur}` }}
      >
        <p className="m-0 mb-1 flex items-center gap-2 text-sm text-gris">
          <span>{LIBELLE_CATEGORIE[note.categorie]}</span>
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
