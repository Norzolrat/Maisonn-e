import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { LIBELLE_TYPE_ACCUEIL, estAccueilli, type Enfant } from '../db/types'
import { age, formulerAnciennete, ilYAJours, joursDepuis } from '../lib/dates'
import { useNavigation } from '../etat/navigation'
import { BarreActions, Bouton, Carte, Ecran, EcranVide, EnTete } from '../ui/elements'

/** §5.1 — la grille des enfants accueillis, et la capture rapide. */
export function TableauDeBord() {
  const { aller } = useNavigation()
  const [choixOuvert, setChoixOuvert] = useState(false)

  const enfants = useLiveQuery(() => bd.enfants.orderBy('prenom').toArray())

  if (enfants === undefined) return <Ecran>Chargement…</Ecran>

  const accueillis = enfants.filter(estAccueilli)
  const partis = enfants.filter((e) => !estAccueilli(e))

  return (
    <>
      <Ecran barre={accueillis.length > 0}>
        <EnTete
          marque
          titre="Maisonnée"
          sousTitre={
            accueillis.length > 0
              ? `${accueillis.length} enfant${accueillis.length > 1 ? 's' : ''} accueilli${accueillis.length > 1 ? 's' : ''}`
              : undefined
          }
          actions={
            <div className="flex gap-2">
              <Bouton onClick={() => aller({ nom: 'nouvelEnfant' })} variante="secondaire">
                Ajouter un enfant
              </Bouton>
              <Bouton onClick={() => aller({ nom: 'reglages' })} variante="discret">
                Réglages
              </Bouton>
            </div>
          }
        />

        {accueillis.length === 0 ? (
          <EcranVide
            phrase="Aucun enfant accueilli pour le moment."
            action={
              <Bouton variante="principal" onClick={() => aller({ nom: 'nouvelEnfant' })}>
                Ajouter un enfant
              </Bouton>
            }
          />
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {accueillis.map((enfant) => (
              <li key={enfant.id}>
                <CarteEnfant enfant={enfant} />
              </li>
            ))}
          </ul>
        )}

        {partis.length > 0 ? (
          <section className="mt-10">
            {/* Un enfant parti reste consultable (§4). */}
            <h2 className="m-0 mb-3 text-sm text-gris">Ne sont plus accueillis</h2>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {partis.map((enfant) => (
                <li key={enfant.id}>
                  <CarteEnfant enfant={enfant} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </Ecran>

      {accueillis.length > 0 ? (
        <CaptureRapide
          enfants={accueillis}
          ouvert={choixOuvert}
          onOuvrir={() => {
            // Un seul enfant : on saute le choix, la capture tient en un geste.
            const seul = accueillis.length === 1 ? accueillis[0] : undefined
            if (seul) aller({ nom: 'note', enfantId: seul.id, dicter: true })
            else setChoixOuvert(true)
          }}
          onFermer={() => setChoixOuvert(false)}
        />
      ) : null}
    </>
  )
}

function CarteEnfant({ enfant }: { enfant: Enfant }) {
  const { aller } = useNavigation()
  const debutSemaine = ilYAJours(7)

  const resume = useLiveQuery(async () => {
    const toutes = bd.notes
      .where('[enfantId+date]')
      .between([enfant.id, ''], [enfant.id, '￿'], true, true)

    const [cetteSemaine, derniere] = await Promise.all([
      bd.notes
        .where('[enfantId+date]')
        .between([enfant.id, debutSemaine], [enfant.id, '￿'], true, true)
        .count(),
      toutes.last(),
    ])

    return { cetteSemaine, derniereDate: derniere?.date }
  }, [enfant.id, debutSemaine])

  // Repère, pas reproche : on signale l'ancienneté sans compter les manquements.
  const silencieux =
    resume !== undefined &&
    (resume.derniereDate === undefined || joursDepuis(resume.derniereDate) > 7)

  return (
    <Carte
      couleur={enfant.couleur}
      onClick={() => aller({ nom: 'enfant', id: enfant.id, onglet: 'journal' })}
      etiquette={`Ouvrir le journal de ${enfant.prenom}`}
    >
      <h2 className="m-0 text-xl font-bold">
        {enfant.prenom} {enfant.initialeNom}.
      </h2>
      <p className="mt-0.5 mb-2 text-sm text-gris">
        {age(enfant.dateNaissance)} ans · {LIBELLE_TYPE_ACCUEIL[enfant.typeAccueil]}
      </p>

      {resume === undefined ? (
        <p className="m-0 text-sm text-gris">…</p>
      ) : resume.derniereDate === undefined ? (
        <p className="m-0 text-sm text-alerte">Aucune note pour l’instant</p>
      ) : (
        <p className={`m-0 text-sm ${silencieux ? 'text-alerte' : 'text-gris'}`}>
          {resume.cetteSemaine} note{resume.cetteSemaine > 1 ? 's' : ''} cette semaine · dernière{' '}
          {formulerAnciennete(resume.derniereDate)}
        </p>
      )}
    </Carte>
  )
}

/**
 * Le chemin le plus utilisé de toute l'application : il doit tenir en deux gestes (§5.1).
 * Bouton persistant, puis choix de l'enfant, puis la zone de saisie déjà ouverte.
 */
function CaptureRapide({
  enfants,
  ouvert,
  onOuvrir,
  onFermer,
}: {
  enfants: readonly Enfant[]
  ouvert: boolean
  onOuvrir: () => void
  onFermer: () => void
}) {
  const { aller } = useNavigation()

  return (
    <>
      <BarreActions>
        <Bouton variante="principal" principale pleineLargeur onClick={onOuvrir}>
          Dicter une note
        </Bouton>
      </BarreActions>

      {ouvert ? (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-voile/50 p-5">
          {/* Le voile ferme au doigt. Il est retiré de l'arbre d'accessibilité :
              nommé « Fermer » comme le bouton du même nom, il faisait annoncer
              deux fois la même action. Échap et ce bouton suffisent au clavier. */}
          <div
            aria-hidden
            className="absolute inset-0 h-full w-full cursor-default"
            onClick={onFermer}
          />
          <div className="relative w-full max-w-2xl rounded-lg bg-papier p-5">
            <h2 className="m-0 mb-4 text-xl font-bold">Pour qui ?</h2>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {enfants.map((enfant) => (
                <li key={enfant.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onFermer()
                      aller({ nom: 'note', enfantId: enfant.id, dicter: true })
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-3 text-left text-xl font-bold transition"
                  >
                    <span
                      aria-hidden
                      className="h-8 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: enfant.couleur }}
                    />
                    {enfant.prenom} {enfant.initialeNom}.
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <Bouton variante="discret" onClick={onFermer}>
                Annuler
              </Bouton>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}
