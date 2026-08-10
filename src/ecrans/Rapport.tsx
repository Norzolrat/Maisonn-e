import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { CATEGORIES, LIBELLE_CATEGORIE, type CategorieNote, type Note } from '../db/types'
import { formaterJour, ilYAJours, jourISO } from '../lib/dates'
import { exporterDocx, exporterPdf, MENTION_BROUILLON } from '../lib/export'
import { apercu } from '../lib/notes'
import {
  apercuEnvoi,
  ErreurGeneration,
  genererRapport,
  preparerEnvoi,
  restituer,
} from '../lib/rapport'
import { useNavigation } from '../etat/navigation'
import { Bouton, Ecran, EcranVide, EnTete } from '../ui/elements'
import { ChampZone } from '../ui/champs'
import { Markdown } from '../ui/Markdown'

type Etape = 'choix' | 'apercu' | 'generation' | 'relecture'

/** §5.4 — de la période au document exporté, sans jamais envoyer une identité. */
export function Rapport({ enfantId }: { enfantId: string }) {
  const { aller, retour } = useNavigation()
  const enfant = useLiveQuery(async () => (await bd.enfants.get(enfantId)) ?? null, [enfantId])
  const dernier = useLiveQuery(
    async () =>
      (await bd.rapports.where('enfantId').equals(enfantId).sortBy('genereLe')).at(-1) ?? null,
    [enfantId],
  )

  const [debut, setDebut] = useState(() => ilYAJours(30))
  const [fin, setFin] = useState(() => jourISO())
  const [categories, setCategories] = useState<CategorieNote[]>([])
  const [ecartees, setEcartees] = useState<Set<string>>(new Set())
  const [termes, setTermes] = useState('')

  const [etape, setEtape] = useState<Etape>('choix')
  const [contenu, setContenu] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const abandon = useRef<AbortController | null>(null)

  const notesPeriode = useLiveQuery(
    () =>
      bd.notes
        .where('[enfantId+date]')
        .between([enfantId, debut], [enfantId, `${fin}￿`], true, true)
        .toArray(),
    [enfantId, debut, fin],
  )

  const termesLibres = useMemo(
    () =>
      termes
        .split(/[\n,;]/)
        .map((t) => t.trim())
        .filter((t) => t.length > 1),
    [termes],
  )

  const retenues = useMemo(() => {
    const dansCategorie = (note: Note) =>
      categories.length === 0 || categories.includes(note.categorie)
    return (notesPeriode ?? []).filter((n) => dansCategorie(n) && !ecartees.has(n.id))
  }, [notesPeriode, categories, ecartees])

  const envoi = useMemo(
    () =>
      enfant && retenues.length > 0
        ? preparerEnvoi({ enfant, notes: retenues, debut, fin, termesLibres })
        : null,
    [enfant, retenues, debut, fin, termesLibres],
  )

  if (enfant === undefined || notesPeriode === undefined) return <Ecran>Chargement…</Ecran>
  if (enfant === null) {
    return (
      <Ecran>
        <EnTete titre="Enfant introuvable" retour={retour} />
      </Ecran>
    )
  }

  async function lancerGeneration() {
    if (!envoi || envoi.fuites.length > 0) return
    setErreur(null)
    setEtape('generation')
    abandon.current = new AbortController()

    try {
      const brut = await genererRapport(envoi.charge, { signal: abandon.current.signal })
      // Le démasquage se fait ici, localement (§6.3).
      const restitue = restituer(brut, envoi.table)
      setContenu(restitue)
      setEtape('relecture')

      await bd.rapports.add({
        id: crypto.randomUUID(),
        enfantId,
        debut,
        fin,
        categories: categories.length > 0 ? categories : [...CATEGORIES],
        notesIds: retenues.map((n) => n.id),
        contenu: restitue,
        genereLe: new Date().toISOString(),
      })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        setEtape('apercu')
        return
      }
      setErreur(e instanceof ErreurGeneration ? e.message : 'La génération a échoué.')
      setEtape('apercu')
    }
  }

  const titre = `${enfant.prenom} ${enfant.initialeNom}.`

  if (etape === 'relecture') {
    return (
      <Relecture
        prenom={enfant.prenom}
        titre={titre}
        couleur={enfant.couleur}
        debut={debut}
        fin={fin}
        contenu={contenu}
        notes={retenues}
        onChange={setContenu}
        onRetour={() => aller({ nom: 'enfant', id: enfantId, onglet: 'journal' })}
      />
    )
  }

  return (
    <Ecran>
      <EnTete titre="Générer un rapport" sousTitre={titre} couleur={enfant.couleur} retour={retour} />

      {etape === 'generation' ? (
        <div className="flex flex-col gap-4 py-10">
          <p className="m-0 text-lg">Rédaction du brouillon en cours…</p>
          <p className="m-0 text-sm text-gris">
            {retenues.length} note{retenues.length > 1 ? 's' : ''} envoyée
            {retenues.length > 1 ? 's' : ''}, sans aucune identité. Cela prend en général moins
            d’une minute.
          </p>
          <div>
            <Bouton variante="discret" onClick={() => abandon.current?.abort()}>
              Annuler
            </Bouton>
          </div>
        </div>
      ) : etape === 'apercu' ? (
        <ApercuEnvoi
          envoi={envoi}
          termes={termes}
          onTermes={setTermes}
          erreur={erreur}
          onRetour={() => setEtape('choix')}
          onGenerer={() => void lancerGeneration()}
        />
      ) : (
        <ChoixPeriode
          debut={debut}
          fin={fin}
          setDebut={setDebut}
          setFin={setFin}
          categories={categories}
          setCategories={setCategories}
          notes={notesPeriode}
          retenues={retenues}
          ecartees={ecartees}
          setEcartees={setEcartees}
          finDernier={dernier?.fin}
          onSuite={() => setEtape('apercu')}
        />
      )}
    </Ecran>
  )
}

function ChoixPeriode(props: {
  debut: string
  fin: string
  setDebut: (v: string) => void
  setFin: (v: string) => void
  categories: CategorieNote[]
  setCategories: (v: CategorieNote[]) => void
  notes: readonly Note[]
  retenues: readonly Note[]
  ecartees: Set<string>
  setEcartees: (v: Set<string>) => void
  finDernier: string | undefined
  onSuite: () => void
}) {
  const raccourcis: Array<{ libelle: string; debut: string }> = [
    { libelle: 'Mois écoulé', debut: ilYAJours(30) },
    { libelle: 'Trimestre', debut: ilYAJours(91) },
    ...(props.finDernier ? [{ libelle: 'Depuis le dernier rapport', debut: props.finDernier }] : []),
  ]

  const basculer = (categorie: CategorieNote) =>
    props.setCategories(
      props.categories.includes(categorie)
        ? props.categories.filter((c) => c !== categorie)
        : [...props.categories, categorie],
    )

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="m-0 mb-2 text-sm text-gris">Période</h2>
        <div className="mb-3 flex flex-wrap gap-2">
          {raccourcis.map((r) => (
            <button
              key={r.libelle}
              type="button"
              onClick={() => {
                props.setDebut(r.debut)
                props.setFin(jourISO())
              }}
              aria-pressed={props.debut === r.debut}
              className={`rounded-full px-4 text-sm ring-2 transition ${
                props.debut === r.debut
                  ? 'bg-encre text-papier font-bold ring-encre'
                  : 'text-encre ring-encre/20'
              }`}
            >
              {r.libelle}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-gris">
            Du
            <input
              type="date"
              value={props.debut}
              max={props.fin}
              onChange={(e) => props.setDebut(e.target.value)}
              className="rounded-lg bg-white/60 px-3 ring-2 ring-encre/10"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-gris">
            au
            <input
              type="date"
              value={props.fin}
              min={props.debut}
              max={jourISO()}
              onChange={(e) => props.setFin(e.target.value)}
              className="rounded-lg bg-white/60 px-3 ring-2 ring-encre/10"
            />
          </label>
        </div>
      </section>

      <section>
        <h2 className="m-0 mb-2 text-sm text-gris">Catégories à inclure</h2>
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1">
          <button
            type="button"
            onClick={() => props.setCategories([])}
            aria-pressed={props.categories.length === 0}
            className={`shrink-0 rounded-full px-4 text-sm ring-2 transition ${
              props.categories.length === 0
                ? 'bg-encre text-papier font-bold ring-encre'
                : 'text-encre ring-encre/20'
            }`}
          >
            Toutes
          </button>
          {CATEGORIES.map((categorie) => (
            <button
              key={categorie}
              type="button"
              onClick={() => basculer(categorie)}
              aria-pressed={props.categories.includes(categorie)}
              className={`shrink-0 rounded-full px-4 text-sm ring-2 transition ${
                props.categories.includes(categorie)
                  ? 'bg-encre text-papier font-bold ring-encre'
                  : 'text-encre ring-encre/20'
              }`}
            >
              {LIBELLE_CATEGORIE[categorie]}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="m-0 mb-2 text-sm text-gris">
          {props.retenues.length} note{props.retenues.length > 1 ? 's' : ''} retenue
          {props.retenues.length > 1 ? 's' : ''}
        </h2>

        {props.notes.length === 0 ? (
          <EcranVide phrase="Aucune note sur cette période. Élargissez les dates." />
        ) : (
          <ul className="m-0 flex max-h-80 list-none flex-col gap-2 overflow-y-auto p-0">
            {[...props.notes]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((note) => {
                const horsCategorie =
                  props.categories.length > 0 && !props.categories.includes(note.categorie)
                const cochee = !props.ecartees.has(note.id) && !horsCategorie
                return (
                  <li key={note.id}>
                    <label
                      className={`flex items-start gap-3 rounded-lg bg-white/60 p-3 ${
                        horsCategorie ? 'opacity-40' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={cochee}
                        disabled={horsCategorie}
                        onChange={(e) => {
                          const suivant = new Set(props.ecartees)
                          if (e.target.checked) suivant.delete(note.id)
                          else suivant.add(note.id)
                          props.setEcartees(suivant)
                        }}
                        className="mt-1 h-5 w-5 shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm text-gris">
                          {formaterJour(note.date)} · {LIBELLE_CATEGORIE[note.categorie]}
                        </span>
                        <span className="block">{apercu(note.contenu, 160)}</span>
                      </span>
                    </label>
                  </li>
                )
              })}
          </ul>
        )}
      </section>

      <div>
        <Bouton
          variante="principal"
          principale
          desactive={props.retenues.length === 0}
          onClick={props.onSuite}
        >
          Voir ce qui sera envoyé
        </Bouton>
      </div>
    </div>
  )
}

function ApercuEnvoi(props: {
  envoi: ReturnType<typeof preparerEnvoi> | null
  termes: string
  onTermes: (v: string) => void
  erreur: string | null
  onRetour: () => void
  onGenerer: () => void
}) {
  const { envoi } = props
  if (!envoi) {
    return <EcranVide phrase="Aucune note à envoyer." />
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-lg bg-white/60 p-4">
        <h2 className="m-0 mb-1 text-lg font-bold">Ce qui va être envoyé</h2>
        <p className="m-0 text-sm text-gris">
          Les identités ont été remplacées par des jetons. Rien d’autre ne sort de cet appareil,
          et les prénoms sont remis en place ici, à la réception.
        </p>
      </div>

      {/* Le module ne masque que ce qu'il connaît (§6.3) : cet écran est le
          garde-fou contre un prénom de frère ou un nom de voisin en texte libre. */}
      <ChampZone
        etiquette="Autres mots à masquer (prénoms de frères et sœurs, voisins, lieux…)"
        indication="Un par ligne, ou séparés par des virgules"
        valeur={props.termes}
        onChange={props.onTermes}
        lignes={2}
      />

      {envoi.fuites.length > 0 ? (
        <p className="m-0 rounded-lg bg-alerte/10 p-3 text-alerte" role="alert">
          Envoi bloqué : {envoi.fuites.join(', ')} apparaît encore en clair. Ajoutez le terme
          ci-dessus, ou retirez la note concernée.
        </p>
      ) : null}

      <pre className="m-0 max-h-96 overflow-auto rounded-lg bg-white/60 p-4 text-xs whitespace-pre-wrap">
        {apercuEnvoi(envoi.charge)}
      </pre>

      {props.erreur ? (
        <p className="m-0 rounded-lg bg-alerte/10 p-3 text-alerte" role="alert">
          {props.erreur}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Bouton
          variante="principal"
          principale
          desactive={envoi.fuites.length > 0}
          onClick={props.onGenerer}
        >
          Générer le brouillon
        </Bouton>
        <Bouton variante="discret" onClick={props.onRetour}>
          Revenir aux notes
        </Bouton>
      </div>
    </div>
  )
}

function Relecture(props: {
  prenom: string
  titre: string
  couleur: string
  debut: string
  fin: string
  contenu: string
  notes: readonly Note[]
  onChange: (v: string) => void
  onRetour: () => void
}) {
  const [mode, setMode] = useState<'lecture' | 'edition'>('lecture')

  return (
    <Ecran>
      <div className="sans-impression">
        <EnTete
          titre="Relire le brouillon"
          sousTitre={props.titre}
          couleur={props.couleur}
          retour={props.onRetour}
        />
        <p className="mb-4 rounded-lg bg-white/60 p-3 text-sm text-gris">
          Vérifiez chaque affirmation contre les notes de droite. Ce texte est une base de travail :
          le rapport reste votre écrit.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <div className="sans-impression mb-2 flex gap-2">
            <Bouton
              variante={mode === 'lecture' ? 'principal' : 'secondaire'}
              onClick={() => setMode('lecture')}
            >
              Aperçu
            </Bouton>
            <Bouton
              variante={mode === 'edition' ? 'principal' : 'secondaire'}
              onClick={() => setMode('edition')}
            >
              Corriger
            </Bouton>
          </div>

          {mode === 'edition' ? (
            <textarea
              value={props.contenu}
              onChange={(e) => props.onChange(e.target.value)}
              rows={28}
              className="sans-impression w-full rounded-lg bg-white/60 p-4 ring-2 ring-encre/10 focus:ring-encre/40"
            />
          ) : (
            <article className="zone-impression rounded-lg bg-white/60 p-6">
              <p className="m-0 mb-4 font-bold text-alerte">{MENTION_BROUILLON}</p>
              <h2 className="m-0 text-2xl font-bold" style={{ fontFamily: 'var(--font-document)' }}>
                Rapport de situation — {props.prenom}
              </h2>
              <p className="mt-1 mb-4 text-sm text-gris">
                Période du {props.debut} au {props.fin}
              </p>
              <Markdown source={props.contenu} />
            </article>
          )}
        </section>

        <section className="sans-impression">
          <h2 className="m-0 mb-2 text-sm text-gris">
            Notes sources ({props.notes.length})
          </h2>
          <ul className="m-0 flex max-h-[36rem] list-none flex-col gap-2 overflow-y-auto p-0">
            {[...props.notes]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((note) => (
                <li key={note.id} className="rounded-lg bg-white/60 p-3">
                  <p className="m-0 text-sm text-gris">
                    {formaterJour(note.date)} · {LIBELLE_CATEGORIE[note.categorie]}
                  </p>
                  <p className="m-0 whitespace-pre-wrap">{note.contenu}</p>
                </li>
              ))}
          </ul>
        </section>
      </div>

      <div className="sans-impression mt-6 flex flex-wrap gap-3">
        <Bouton
          variante="principal"
          principale
          onClick={() =>
            void exporterDocx({
              contenu: props.contenu,
              prenom: props.prenom,
              debut: props.debut,
              fin: props.fin,
            })
          }
        >
          Exporter en Word
        </Bouton>
        <Bouton onClick={() => exporterPdf(props.prenom, props.debut)}>Exporter en PDF</Bouton>
        <Bouton variante="discret" onClick={props.onRetour}>
          Terminer
        </Bouton>
      </div>
    </Ecran>
  )
}
