import { useEffect, useId, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import {
  CATEGORIES,
  type Enfant,
  type Note,
  type Rapport as RapportEnregistre,
} from '../db/types'
import { formaterJour, jourISO } from '../lib/dates'
import { exporterDocx, exporterPdf, MENTION_BROUILLON } from '../lib/export'
import { apercu } from '../lib/notes'
import {
  apercuEnvoi,
  apercuPrompt,
  ErreurGeneration,
  genererRapport,
  preparerEnvoi,
  restituer,
  type Envoi,
} from '../lib/rapport'
import { useNavigation } from '../etat/navigation'
import { BarreActions, Bouton, Ecran, EcranVide, EnTete } from '../ui/elements'
import { Markdown } from '../ui/Markdown'

type Etape = 'choix' | 'apercu' | 'relecture'

/**
 * §5.4 — de la période au document exporté.
 *
 * Un seul chemin : la rédaction par la passerelle OmniRoute, contrainte par le
 * §6.3. Les notes sont pseudonymisées, l'écran d'aperçu montre la charge utile
 * réelle avant tout envoi, l'envoi est refusé si une identité subsiste, et les
 * identités sont restituées **localement** sur la réponse. La clé d'API
 * n'existe que côté serveur.
 *
 * L'assemblage local sans IA a été retiré une fois la passerelle en service. Le
 * dernier rapport reste consultable hors ligne : c'est ce qui subsiste du repli
 * que le §2 demandait.
 */
export function Rapport({ enfantId }: { enfantId: string }) {
  const { aller, retour } = useNavigation()
  const enfant = useLiveQuery(async () => (await bd.enfants.get(enfantId)) ?? null, [enfantId])
  const rapports = useLiveQuery(
    () => bd.rapports.where('enfantId').equals(enfantId).sortBy('genereLe'),
    [enfantId],
  )
  // Du plus récent au plus ancien : c'est celui de tout à l'heure qu'on rouvre.
  const historique = [...(rapports ?? [])].reverse()

  // La journée en cours par défaut : le rapport se rédige sur ce qu'on vient
  // d'observer, et une période trop large fait relire des notes déjà reprises
  // dans un rapport précédent.
  const [debut, setDebut] = useState(() => jourISO())
  const [fin, setFin] = useState(() => jourISO())
  const [basculees, setBasculees] = useState<Set<string>>(new Set())

  const [etape, setEtape] = useState<Etape>('choix')
  const [contenu, setContenu] = useState('')
  /** Ce que la relecture affiche : période et notes sources du texte en cours. */
  const [relu, setRelu] = useState<{ debut: string; fin: string; notes: readonly Note[] } | null>(
    null,
  )
  const [historiqueOuvert, setHistoriqueOuvert] = useState(false)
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

  /** Notes déjà reprises dans un rapport précédent, toutes périodes confondues. */
  const dejaUtilisees = useMemo(
    () => new Set((rapports ?? []).flatMap((r) => r.notesIds)),
    [rapports],
  )

  /**
   * Une note déjà utilisée part décochée, les autres cochées. `basculees` ne
   * retient que les décisions contraires à ce défaut : sans quoi changer de
   * période remettrait à zéro un tri qu'on venait de faire.
   */
  const estRetenue = useMemo(() => {
    return (note: Note) => {
      const defaut = !dejaUtilisees.has(note.id)
      return basculees.has(note.id) ? !defaut : defaut
    }
  }, [dejaUtilisees, basculees])

  const retenues = useMemo(
    () => (notesPeriode ?? []).filter(estRetenue),
    [notesPeriode, estRetenue],
  )

  if (enfant === undefined || notesPeriode === undefined || rapports === undefined) {
    return <Ecran>Chargement…</Ecran>
  }
  if (enfant === null) {
    return (
      <Ecran>
        <EnTete titre="Enfant introuvable" retour={retour} accueil={() => aller({ nom: 'tableau' })} />
      </Ecran>
    )
  }

  // Capturé après la garde : la fonction de préparation le referme sans avoir à
  // réaffirmer qu'il n'est pas nul.
  const courant: Enfant = enfant

  async function conserver(texte: string) {
    await bd.rapports.add({
      id: crypto.randomUUID(),
      enfantId,
      debut,
      fin,
      // Les catégories ne se choisissent plus (§5.3) : le rapport porte celles
      // du modèle, sans quoi le champ mentirait sur ce qui a été retenu.
      categories: [...CATEGORIES],
      notesIds: retenues.map((n) => n.id),
      contenu: texte,
      genereLe: new Date().toISOString(),
    })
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
      setRelu({ debut, fin, notes: retenues })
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

  /**
   * Rouvre un rapport enregistré. Rien ne part sur le réseau : le texte et ses
   * notes sources sont sur l'appareil, et c'est le seul écran du §5.4 qui
   * fonctionne encore sans passerelle joignable.
   *
   * Les notes citées sont relues à l'ouverture, et non figées dans le rapport :
   * une note corrigée depuis se relit corrigée, en regard d'un texte qui, lui,
   * ne bouge plus. C'est ce qu'il faut pour vérifier une affirmation. Une note
   * supprimée depuis disparaît simplement de la colonne.
   */
  async function consulter(rapport: RapportEnregistre) {
    const sources = await bd.notes.bulkGet(rapport.notesIds)
    setContenu(rapport.contenu)
    setAvertissement(null)
    setRelu({
      debut: rapport.debut,
      fin: rapport.fin,
      notes: sources.filter((n): n is Note => n !== undefined),
    })
    setHistoriqueOuvert(false)
    setEtape('relecture')
  }

  const titre = `${enfant.prenom} ${enfant.initialeNom}.`

  if (etape === 'relecture' && relu) {
    return (
      <Relecture
        prenom={enfant.prenom}
        titre={titre}
        couleur={enfant.couleur}
        debut={relu.debut}
        fin={relu.fin}
        contenu={contenu}
        avertissement={avertissement}
        notes={relu.notes}
        onChange={setContenu}
        onRetour={() => aller({ nom: 'enfant', id: enfantId, onglet: 'journal' })}
        onAccueil={() => aller({ nom: 'tableau' })}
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
          accueil={() => aller({ nom: 'tableau' })}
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
    <>
      <Ecran barre>
        <EnTete
          titre="Générer un rapport"
          sousTitre={titre}
          couleur={enfant.couleur}
          retour={retour}
          accueil={() => aller({ nom: 'tableau' })}
          actions={
            historique.length > 0 ? (
              <Bouton variante="secondaire" onClick={() => setHistoriqueOuvert(true)}>
                {historique.length} rapport{historique.length > 1 ? 's' : ''} précédent
                {historique.length > 1 ? 's' : ''}
              </Bouton>
            ) : undefined
          }
        />

        <ChoixPeriode
          debut={debut}
          fin={fin}
          setDebut={setDebut}
          setFin={setFin}
          notes={notesPeriode}
          retenues={retenues}
          estRetenue={estRetenue}
          dejaUtilisees={dejaUtilisees}
          onBasculer={(id) => {
            const suivant = new Set(basculees)
            if (suivant.has(id)) suivant.delete(id)
            else suivant.add(id)
            setBasculees(suivant)
          }}
        />
      </Ecran>

      {historiqueOuvert ? (
        <ModaleHistorique
          rapports={historique}
          onOuvrir={(rapport) => void consulter(rapport)}
          onFermer={() => setHistoriqueOuvert(false)}
        />
      ) : null}

      <BarreActions>
        <Bouton
          variante="principal"
          principale
          pleineLargeur
          desactive={retenues.length === 0}
          onClick={preparer}
        >
          Rédiger avec l'IA
        </Bouton>
      </BarreActions>
    </>
  )
}

function ChoixPeriode(props: {
  debut: string
  fin: string
  setDebut: (v: string) => void
  setFin: (v: string) => void
  notes: readonly Note[]
  retenues: readonly Note[]
  estRetenue: (note: Note) => boolean
  dejaUtilisees: ReadonlySet<string>
  onBasculer: (id: string) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      {/* Une seule ligne, et qui le reste : les deux champs se partagent la
          largeur en parts égales — d'où `flex-1` sur les étiquettes, qui les
          aligne, et `min-w-0` qui les autorise à rétrécir plutôt qu'à passer à
          la ligne. Les raccourcis de période occupaient une ligne de plus pour
          trois valeurs que ces champs donnent directement. */}
      <div className="flex items-center gap-2">
        <label className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="shrink-0 text-sm text-gris">Du</span>
          <input
            type="date"
            value={props.debut}
            max={props.fin}
            onChange={(e) => props.setDebut(e.target.value)}
            className="w-full min-w-0 rounded-lg bg-carte/60 px-2 ring-2 ring-encre/10"
          />
        </label>
        <label className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className="shrink-0 text-sm text-gris">au</span>
          <input
            type="date"
            value={props.fin}
            min={props.debut}
            onChange={(e) => props.setFin(e.target.value)}
            className="w-full min-w-0 rounded-lg bg-carte/60 px-2 ring-2 ring-encre/10"
          />
        </label>
      </div>

      <section>
        <h2 className="m-0 mb-2 text-sm text-gris">
          {props.retenues.length} note{props.retenues.length > 1 ? 's' : ''} retenue
          {props.retenues.length > 1 ? 's' : ''}
        </h2>

        {props.notes.length === 0 ? (
          <EcranVide phrase="Aucune note sur cette période. Élargissez les dates." />
        ) : (
          <ul className="m-0 flex max-h-[45vh] list-none flex-col gap-2 overflow-y-auto p-0">
            {[...props.notes]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((note) => (
                <li key={note.id}>
                  <label className="flex items-start gap-3 rounded-lg bg-carte/60 p-3">
                    <input
                      type="checkbox"
                      checked={props.estRetenue(note)}
                      onChange={() => props.onBasculer(note.id)}
                      className="mt-1 h-5 w-5 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm text-gris">
                        {formaterJour(note.date)}
                        {/* Une note déjà reprise ailleurs se signale et part
                            décochée : c'est ce qui évite de la redire. */}
                        {props.dejaUtilisees.has(note.id) ? (
                          <span className="rounded-full bg-encre/10 px-2 text-encre">
                            déjà utilisée
                          </span>
                        ) : null}
                      </span>
                      <span className="block">{apercu(note.contenu, 160)}</span>
                    </span>
                  </label>
                </li>
              ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/**
 * Les rapports déjà rédigés pour cet enfant, du plus récent au plus ancien.
 *
 * Ils sont conservés depuis le début — chaque génération en écrit un — mais
 * seul le dernier était atteignable. Les précédents existaient sans que rien ne
 * permette d'y revenir.
 */
function ModaleHistorique({
  rapports,
  onOuvrir,
  onFermer,
}: {
  rapports: readonly RapportEnregistre[]
  onOuvrir: (rapport: RapportEnregistre) => void
  onFermer: () => void
}) {
  const titre = useId()

  useEffect(() => {
    const auClavier = (evenement: KeyboardEvent) => {
      if (evenement.key === 'Escape') onFermer()
    }
    window.addEventListener('keydown', auClavier)
    return () => window.removeEventListener('keydown', auClavier)
  }, [onFermer])

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-voile/50 p-5">
      {/* Le voile ferme au doigt, hors de l'arbre d'accessibilité : Échap et le
          bouton « Fermer » couvrent le clavier. */}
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
          <h2 id={titre} className="m-0 text-lg font-bold">
            Rapports précédents
          </h2>
          <Bouton variante="discret" onClick={onFermer}>
            Fermer
          </Bouton>
        </div>

        <ul className="m-0 flex min-h-0 list-none flex-col gap-2 overflow-y-auto p-0">
          {rapports.map((rapport) => (
            <li key={rapport.id}>
              <button
                type="button"
                onClick={() => onOuvrir(rapport)}
                className="block w-full rounded-lg bg-carte/60 p-3 text-left transition"
              >
                <span className="block font-bold first-letter:uppercase">
                  {rapport.debut === rapport.fin
                    ? formaterJour(rapport.debut)
                    : `Du ${formaterJour(rapport.debut)} au ${formaterJour(rapport.fin)}`}
                </span>
                <span className="block text-sm text-gris">
                  Rédigé le {formaterJour(rapport.genereLe)} · {rapport.notesIds.length} note
                  {rapport.notesIds.length > 1 ? 's' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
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
  const [detailOuvert, setDetailOuvert] = useState(false)

  return (
    <div className="flex flex-col gap-4">
      {/* L'avertissement est le bouton : la charge utile prenait tout l'écran
          alors qu'on ne la lit pas à chaque rapport. Elle reste à un geste, et
          le §6.3 tient tant qu'elle est consultable avant l'envoi. */}
      <button
        type="button"
        onClick={() => setDetailOuvert(true)}
        aria-haspopup="dialog"
        className="block w-full rounded-lg bg-carte/60 p-3 text-left text-sm text-gris ring-2 ring-transparent transition hover:ring-encre/20"
      >
        Les prénoms ont été remplacés par des jetons entre crochets. Les identités sont remises en
        place sur votre appareil, à la réception.{' '}
        <span className="font-bold text-encre underline">Voir ce qui sera envoyé</span>
      </button>

      {bloque && (
        <div role="alert" className="rounded-lg p-3 ring-2 ring-alerte">
          <p className="m-0 font-bold text-alerte">Envoi refusé : une identité subsiste.</p>
          <p className="m-0 mt-1 text-sm">
            Encore présent dans la charge utile : {fuites.join(', ')}. Corrigez les notes
            concernées, ou écartez-les de la sélection.
          </p>
        </div>
      )}

      {props.erreur !== null && (
        <div role="alert" className="rounded-lg p-3 ring-2 ring-alerte">
          <p className="m-0 text-alerte">{props.erreur}</p>
        </div>
      )}

      {detailOuvert ? (
        <ModaleEnvoi envoi={props.envoi} onFermer={() => setDetailOuvert(false)} />
      ) : null}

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

/**
 * Le détail de ce qui part : la charge utile **et** le prompt composé autour
 * d'elle. Le §6.3 ne demandait que la première ; sans la consigne à côté, on ne
 * voit pourtant pas ce que le modèle reçoit vraiment.
 *
 * Les deux textes viennent du module que le service `api` importe lui aussi :
 * ce qui est affiché ici ne peut pas diverger de ce qui sera transmis.
 */
function ModaleEnvoi({ envoi, onFermer }: { envoi: Envoi; onFermer: () => void }) {
  const titre = useId()
  const { consigne, message } = apercuPrompt(envoi.charge)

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
        className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg bg-papier p-5"
      >
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 id={titre} className="m-0 text-lg font-bold">
            Ce qui sera envoyé
          </h2>
          <Bouton variante="discret" onClick={onFermer}>
            Fermer
          </Bouton>
        </div>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          <section>
            <h3 className="m-0 mb-2 text-sm text-gris">Consigne donnée au modèle</h3>
            <pre className="m-0 overflow-x-auto rounded-lg bg-carte/60 p-4 text-sm whitespace-pre-wrap">
              {consigne}
            </pre>
          </section>

          <section>
            <h3 className="m-0 mb-2 text-sm text-gris">Message, composé depuis vos notes</h3>
            <pre className="m-0 overflow-x-auto rounded-lg bg-carte/60 p-4 text-sm whitespace-pre-wrap">
              {message}
            </pre>
          </section>

          <section>
            <h3 className="m-0 mb-2 text-sm text-gris">Charge utile transmise</h3>
            <pre className="m-0 overflow-x-auto rounded-lg bg-carte/60 p-4 text-sm whitespace-pre-wrap">
              {apercuEnvoi(envoi.charge)}
            </pre>
          </section>
        </div>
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
  avertissement: string | null
  notes: readonly Note[]
  onChange: (v: string) => void
  onRetour: () => void
  onAccueil: () => void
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
          accueil={props.onAccueil}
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
                  <p className="m-0 text-sm text-gris">{formaterJour(note.date)}</p>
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
