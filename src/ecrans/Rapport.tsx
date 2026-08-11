import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import {
  CATEGORIES,
  LIBELLE_CATEGORIE,
  type CategorieNote,
  type Enfant,
  type Note,
} from '../db/types'
import { formaterJour, ilYAJours, jourISO } from '../lib/dates'
import { assemblerBrouillon } from '../lib/brouillonRapport'
import { exporterDocx, exporterPdf, MENTION_BROUILLON } from '../lib/export'
import { apercu } from '../lib/notes'
import {
  apercuEnvoi,
  ErreurGeneration,
  genererRapport,
  preparerEnvoi,
  restituer,
  type Envoi,
} from '../lib/rapport'
import { useNavigation } from '../etat/navigation'
import { Bouton, Ecran, EcranVide, EnTete } from '../ui/elements'
import { Markdown } from '../ui/Markdown'

type Etape = 'choix' | 'apercu' | 'relecture'

/**
 * §5.4 — de la période au document exporté, par deux chemins.
 *
 * **Assembler sans IA** range les notes dans les rubriques du §6.4 et les cite
 * telles quelles. Rien ne sort de l'appareil, cela marche hors ligne, et
 * l'invention d'un fait est impossible par construction.
 *
 * **Rédiger avec l'IA** passe par la passerelle OmniRoute. Le chemin est
 * contraint par le §6.3 : les notes sont pseudonymisées, l'écran d'aperçu montre
 * la charge utile réelle avant tout envoi, l'envoi est refusé si une identité
 * subsiste, et les identités sont restituées **localement** sur la réponse. La
 * clé d'API n'existe que côté serveur.
 *
 * Les deux chemins restent offerts : la passerelle peut être injoignable, et le
 * §2 exige que l'application fonctionne sans réseau.
 */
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

  const [etape, setEtape] = useState<Etape>('choix')
  const [contenu, setContenu] = useState('')
  const [envoi, setEnvoi] = useState<Envoi | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [avertissement, setAvertissement] = useState<string | null>(null)

  const notesPeriode = useLiveQuery(
    () =>
      bd.notes
        .where('[enfantId+date]')
        .between([enfantId, debut], [enfantId, `${fin}￿`], true, true)
        .toArray(),
    [enfantId, debut, fin],
  )

  const retenues = useMemo(() => {
    const dansCategorie = (note: Note) =>
      categories.length === 0 || categories.includes(note.categorie)
    return (notesPeriode ?? []).filter((n) => dansCategorie(n) && !ecartees.has(n.id))
  }, [notesPeriode, categories, ecartees])

  if (enfant === undefined || notesPeriode === undefined) return <Ecran>Chargement…</Ecran>
  if (enfant === null) {
    return (
      <Ecran>
        <EnTete titre="Enfant introuvable" retour={retour} />
      </Ecran>
    )
  }

  // Capturé après la garde : la fonction d'assemblage le referme sans avoir à
  // réaffirmer qu'il n'est pas nul.
  const courant: Enfant = enfant

  async function conserver(texte: string) {
    await bd.rapports.add({
      id: crypto.randomUUID(),
      enfantId,
      debut,
      fin,
      categories: categories.length > 0 ? categories : [...CATEGORIES],
      notesIds: retenues.map((n) => n.id),
      contenu: texte,
      genereLe: new Date().toISOString(),
    })
  }

  /** Assemblage local : aucune requête, aucune attente, rien qui sorte. */
  async function assembler() {
    const brouillon = assemblerBrouillon({ enfant: courant, notes: retenues, debut, fin })
    setContenu(brouillon)
    setAvertissement(null)
    setEtape('relecture')
    await conserver(brouillon)
  }

  /**
   * Prépare l'envoi et s'arrête pour le montrer. Aucune requête ne part d'ici :
   * le §6.3 impose que l'aperçu précède l'envoi, pas qu'il l'accompagne.
   */
  function preparer() {
    const prepare = preparerEnvoi({ enfant: courant, notes: retenues, debut, fin })
    setEnvoi(prepare)
    setErreur(null)
    setEtape('apercu')
  }

  async function envoyer() {
    if (!envoi || envoi.fuites.length > 0) return

    setEnCours(true)
    setErreur(null)
    try {
      const generation = await genererRapport(envoi.charge)
      // Restitution locale : le serveur n'a jamais vu, ni à l'aller ni au
      // retour, autre chose que des jetons entre crochets.
      const texte = restituer(generation.contenu, envoi.table)
      setContenu(texte)
      setAvertissement(generation.avertissement ?? null)
      setEtape('relecture')
      await conserver(texte)
    } catch (e) {
      setErreur(
        e instanceof ErreurGeneration
          ? e.message
          : "La génération a échoué. Vos notes sont intactes sur cet appareil.",
      )
    } finally {
      setEnCours(false)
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
        avertissement={avertissement}
        notes={retenues}
        onChange={setContenu}
        onRetour={() => aller({ nom: 'enfant', id: enfantId, onglet: 'journal' })}
      />
    )
  }

  if (etape === 'apercu' && envoi) {
    return (
      <Ecran>
        <EnTete
          titre="Ce qui va être envoyé"
          sousTitre={titre}
          couleur={enfant.couleur}
          retour={() => setEtape('choix')}
        />
        <ApercuEnvoi
          envoi={envoi}
          enCours={enCours}
          erreur={erreur}
          onEnvoyer={() => void envoyer()}
          onRenoncer={() => setEtape('choix')}
        />
      </Ecran>
    )
  }

  return (
    <Ecran>
      <EnTete titre="Générer un rapport" sousTitre={titre} couleur={enfant.couleur} retour={retour} />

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
        onRediger={preparer}
        onAssembler={() => void assembler()}
      />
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
  onRediger: () => void
  onAssembler: () => void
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
              className="rounded-lg bg-carte/60 px-3 ring-2 ring-encre/10"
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
              className="rounded-lg bg-carte/60 px-3 ring-2 ring-encre/10"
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
                      className={`flex items-start gap-3 rounded-lg bg-carte/60 p-3 ${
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

      <div className="flex flex-col gap-2">
        <Bouton
          variante="principal"
          principale
          desactive={props.retenues.length === 0}
          onClick={props.onRediger}
        >
          Rédiger avec l'IA
        </Bouton>
        <Bouton
          variante="secondaire"
          desactive={props.retenues.length === 0}
          onClick={props.onAssembler}
        >
          Assembler sans IA
        </Bouton>
        <p className="m-0 text-sm text-gris">
          « Rédiger avec l'IA » vous montrera exactement ce qui part avant d'envoyer quoi que ce
          soit. « Assembler sans IA » range vos notes dans les rubriques, sur l'appareil, et
          fonctionne hors ligne.
        </p>
      </div>
    </div>
  )
}

/**
 * §6.3 — le passage obligé avant tout envoi.
 *
 * L'écran montre la charge utile **telle qu'elle partira**, sérialisée depuis
 * l'objet qui sera posté, et non une reconstitution à des fins d'affichage :
 * les deux ne pourraient pas diverger sans que cela se voie ici.
 */
function ApercuEnvoi(props: {
  envoi: Envoi
  enCours: boolean
  erreur: string | null
  onEnvoyer: () => void
  onRenoncer: () => void
}) {
  const { fuites } = props.envoi
  const bloque = fuites.length > 0

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 rounded-lg bg-carte/60 p-3 text-sm text-gris">
        Les prénoms, noms et établissements ont été remplacés par des jetons entre crochets. Le
        texte ci-dessous est <strong>exactement</strong> ce qui sera transmis. Les identités sont
        remises en place sur votre appareil, à la réception.
      </p>

      {bloque && (
        <div role="alert" className="rounded-lg p-3 ring-2 ring-alerte">
          <p className="m-0 font-bold text-alerte">Envoi refusé : une identité subsiste.</p>
          <p className="m-0 mt-1 text-sm">
            Encore présent dans la charge utile : {fuites.join(', ')}. Corrigez les notes concernées,
            ou assemblez le brouillon sans IA.
          </p>
        </div>
      )}

      {props.erreur !== null && (
        <div role="alert" className="rounded-lg p-3 ring-2 ring-alerte">
          <p className="m-0 text-alerte">{props.erreur}</p>
        </div>
      )}

      <section>
        <h2 className="m-0 mb-2 text-sm text-gris">Charge utile</h2>
        <pre className="m-0 max-h-96 overflow-auto rounded-lg bg-carte/60 p-4 text-sm whitespace-pre-wrap">
          {apercuEnvoi(props.envoi.charge)}
        </pre>
      </section>

      <div className="flex flex-wrap gap-3">
        <Bouton
          variante="principal"
          principale
          desactive={bloque || props.enCours}
          onClick={props.onEnvoyer}
        >
          {props.enCours ? 'Rédaction en cours…' : 'Envoyer et rédiger'}
        </Bouton>
        <Bouton variante="discret" desactive={props.enCours} onClick={props.onRenoncer}>
          Renoncer
        </Bouton>
      </div>

      {props.enCours && (
        <p role="status" className="m-0 text-sm text-gris">
          La rédaction demande une quinzaine de secondes. Ne fermez pas cet écran.
        </p>
      )}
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
  avertissement: string | null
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
        <p className="mb-4 rounded-lg bg-carte/60 p-3 text-sm text-gris">
          Vérifiez chaque affirmation contre les notes de droite. Ce texte est une base de travail :
          le rapport reste votre écrit.
        </p>
        {props.avertissement !== null && (
          <div role="alert" className="mb-4 rounded-lg p-3 ring-2 ring-alerte">
            <p className="m-0 text-alerte">{props.avertissement}</p>
          </div>
        )}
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
              className="sans-impression w-full rounded-lg bg-carte/60 p-4 ring-2 ring-encre/10 focus:ring-encre/40"
            />
          ) : (
            <article className="zone-impression rounded-lg bg-carte/60 p-6">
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
                <li key={note.id} className="rounded-lg bg-carte/60 p-3">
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
