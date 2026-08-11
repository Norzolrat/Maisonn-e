import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { enregistrerNote, modifierNote, supprimerNote } from '../db/depot'
import type { CategorieNote, Note } from '../db/types'
import {
  combinerJourEtHeure,
  heureCourante,
  heureDe,
  jourDe,
  jourDeSemaine,
  jourISO,
} from '../lib/dates'
import { useNavigation } from '../etat/navigation'
import { Bouton, Ecran, EnTete } from '../ui/elements'
import { BlocDictee } from '../ui/BlocDictee'

/**
 * `categorie` n'a plus de sélecteur : le §5.3 en demandait un, mais tout ce
 * qu'il annonçait se lit déjà dans le texte de la note. Le champ reste au
 * modèle, figé sur `observation`, plutôt que d'être retiré du §4 — les rapports
 * déjà écrits s'appuient dessus.
 */
type Saisie = {
  date: string
  categorie: CategorieNote
  contenu: string
}

const cleBrouillon = (enfantId: string) => `saisie:${enfantId}`

/**
 * §5.3 — un seul écran pour le clavier et la dictée, la différence tient à l'état
 * initial. Rien ne doit pouvoir se perdre si elle est interrompue : la saisie en
 * cours est écrite en local à chaque frappe.
 */
export function SaisieNote({
  enfantId,
  noteId,
  dicter = false,
  jour: jourDemande,
}: {
  enfantId: string
  noteId?: string
  dicter?: boolean
  /** Jour d'observation imposé à l'ouverture — le jour ouvert au calendrier (§5.2). */
  jour?: string
}) {
  const { aller, retour } = useNavigation()
  // `?? null` sépare les deux sens du `undefined` de useLiveQuery : ici il ne veut
  // plus dire que « chargement en cours », et `null` veut dire « introuvable ».
  const enfant = useLiveQuery(async () => (await bd.enfants.get(enfantId)) ?? null, [enfantId])
  const noteExistante = useLiveQuery(
    async () => (noteId ? ((await bd.notes.get(noteId)) ?? null) : null),
    [noteId],
  )

  const [saisie, setSaisie] = useState<Saisie | null>(null)
  const [enregistre, setEnregistre] = useState(false)
  const zone = useRef<HTMLTextAreaElement>(null)
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Une dictée a-t-elle réellement servi ? La note sera alors marquée « à relire ».
  const [aDicte, setADicte] = useState(false)

  // État initial : la note existante si on l'édite, sinon la saisie interrompue
  // qu'on retrouve, sinon une note vide datée d'aujourd'hui.
  useEffect(() => {
    if (saisie !== null) return
    let annule = false

    void (async () => {
      if (noteId) {
        const note = await bd.notes.get(noteId)
        if (!annule && note) {
          setSaisie({ date: note.date, categorie: note.categorie, contenu: note.contenu })
        }
        return
      }
      const reprise = await bd.reglages.get(cleBrouillon(enfantId))
      if (annule) return
      const valeur = reprise?.valeur as Saisie | undefined

      if (valeur) {
        // Une saisie interrompue reprend telle quelle (§5.3), mais le jour
        // demandé l'emporte : on vient de le désigner au calendrier, et rien
        // n'est perdu puisque le texte et l'heure sont conservés.
        setSaisie(
          jourDemande
            ? { ...valeur, date: combinerJourEtHeure(jourDemande, heureDe(valeur.date)) }
            : valeur,
        )
        return
      }

      setSaisie({
        // Le jour ouvert au calendrier s'il y en a un, sinon aujourd'hui.
        // L'heure reste celle de l'ouverture : c'est presque toujours la bonne,
        // et elle se corrige d'un geste pour une observation plus ancienne.
        date: combinerJourEtHeure(jourDemande ?? jourISO(), heureCourante()),
        categorie: 'observation',
        contenu: '',
      })
    })()

    return () => {
      annule = true
    }
  }, [enfantId, noteId, jourDemande, saisie])

  useEffect(() => {
    if (saisie && (dicter || noteId)) zone.current?.focus()
  }, [saisie, dicter, noteId])

  // La zone part basse pour que les boutons tiennent sous elle, et suit le texte
  // jusqu'au plafond posé en CSS, où le défilement interne prend le relais.
  useEffect(() => {
    const element = zone.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
  }, [saisie?.contenu])

  useEffect(
    () => () => {
      if (minuterie.current) clearTimeout(minuterie.current)
    },
    [],
  )


  if (enfant === undefined || saisie === null) return <Ecran>Chargement…</Ecran>
  if (enfant === null) {
    return (
      <Ecran>
        <EnTete titre="Enfant introuvable" retour={retour} accueil={() => aller({ nom: 'tableau' })} />
      </Ecran>
    )
  }

  // Capturé après les gardes ci-dessus : les fonctions qui suivent le referment
  // sans avoir à réaffirmer qu'il n'est pas nul.
  const courant: Saisie = saisie

  function modifier(suivant: Saisie) {
    setSaisie(suivant)
    setEnregistre(false)

    if (minuterie.current) clearTimeout(minuterie.current)
    minuterie.current = setTimeout(() => {
      void (async () => {
        // On teste `noteId` seul, pas la note chargée : sinon une frappe très
        // précoce, avant que la lecture ne réponde, écrirait un brouillon parasite
        // au lieu de modifier la note.
        if (noteId) {
          // Note existante : l'édition s'écrit directement, comme la fiche (§5.2).
          await modifierNote(noteId, {
            date: suivant.date,
            categorie: suivant.categorie,
            contenu: suivant.contenu,
          })
        } else {
          // Note en cours de rédaction : conservée à part, pour ne pas faire
          // apparaître une note à moitié écrite dans le journal.
          await bd.reglages.put({ cle: cleBrouillon(enfantId), valeur: suivant })
        }
        setEnregistre(true)
      })()
    }, 300)
  }

  async function enregistrer() {
    if (minuterie.current) clearTimeout(minuterie.current)
    const contenu = courant.contenu.trim()
    if (contenu === '') return

    if (noteId) {
      await modifierNote(noteId, { ...courant, contenu })
    } else {
      const note: Note = {
        id: crypto.randomUUID(),
        enfantId,
        date: courant.date,
        creeLe: new Date().toISOString(),
        categorie: courant.categorie,
        contenu,
        // `aDicte` compte la dictée réellement utilisée ; `dicter` couvre l'ouverture
        // par le bouton Dicter, où le micro du clavier a pu servir sans qu'on le sache.
        source: dicter || aDicte ? 'dictee' : 'clavier',
        // Une note dictée reste signalée « à relire » jusqu'à sa relecture (§6.2).
        brouillon: dicter || aDicte,
      }
      await enregistrerNote(note)
      await bd.reglages.delete(cleBrouillon(enfantId))
    }

    aller({ nom: 'enfant', id: enfantId, onglet: 'journal' }, { remplacer: true })
  }

  async function supprimer() {
    if (!noteId) return
    if (!window.confirm('Supprimer cette note ? Elle ne pourra pas être récupérée.')) return
    await supprimerNote(noteId)
    aller({ nom: 'enfant', id: enfantId, onglet: 'journal' }, { remplacer: true })
  }

  async function abandonner() {
    if (minuterie.current) clearTimeout(minuterie.current)
    if (!noteId) await bd.reglages.delete(cleBrouillon(enfantId))
    retour()
  }

  const aujourdhui = jourISO()
  const jour = jourDe(courant.date)
  const heure = heureDe(courant.date)
  // Changer de jour ne doit pas effacer l'heure déjà posée.
  const changerJour = (nouveau: string) =>
    modifier({ ...courant, date: combinerJourEtHeure(nouveau, heure) })

  return (
    <Ecran>
      <EnTete
        titre={noteId ? 'Modifier la note' : dicter ? 'Dicter une note' : 'Écrire une note'}
        sousTitre={`${enfant.prenom} ${enfant.initialeNom}.`}
        couleur={enfant.couleur}
        retour={retour}
        accueil={() => aller({ nom: 'tableau' })}
      />

      <div className="flex flex-col gap-4">
        {/* Quand : une seule ligne, et qui le reste. Les champs se partagent la
            largeur au lieu de passer à la ligne dès qu'elle manque — `min-w-0`
            est ce qui les autorise à rétrécir sous leur taille naturelle. Seul
            le jour de la semaine accompagne : le reste de la date est déjà lu
            dans le champ juste à côté. */}
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={jour}
            max={aujourdhui}
            onChange={(e) => changerJour(e.target.value)}
            className="min-w-0 flex-1 rounded-lg bg-carte/60 px-2 ring-2 ring-encre/10"
            aria-label="Date de l'observation"
          />
          <input
            type="time"
            value={heure}
            onChange={(e) => modifier({ ...courant, date: combinerJourEtHeure(jour, e.target.value) })}
            className="min-w-0 flex-1 rounded-lg bg-carte/60 px-2 ring-2 ring-encre/10"
            aria-label="Heure de l'observation"
          />
          <span className="shrink-0 text-sm text-gris first-letter:uppercase">
            {jourDeSemaine(jour)}
          </span>
        </div>

        <BlocDictee
          contenu={courant.contenu}
          onContenu={(contenu) => modifier({ ...courant, contenu })}
          onDicte={() => setADicte(true)}
        />

        {/* Basse par défaut pour que les boutons restent visibles sans défiler,
            et grandie à la frappe jusqu'à la moitié de l'écran (§5.3). */}
        <textarea
          ref={zone}
          value={courant.contenu}
          onChange={(e) => modifier({ ...courant, contenu: e.target.value })}
          placeholder="Ce que vous avez observé…"
          rows={5}
          className="max-h-[50vh] w-full resize-none overflow-y-auto rounded-lg bg-carte/60 p-4 text-lg ring-2 ring-encre/10 transition focus:ring-encre/40"
        />

        <p className="m-0 h-5 text-sm text-gris" aria-live="polite">
          {enregistre ? (noteId ? 'Modifications enregistrées' : 'Saisie conservée sur cet appareil') : ''}
        </p>

        <div className="flex flex-wrap gap-3">
          <Bouton
            variante="principal"
            principale
            onClick={() => void enregistrer()}
            desactive={courant.contenu.trim() === ''}
          >
            {noteId ? 'Terminer' : 'Enregistrer la note'}
          </Bouton>
          <Bouton variante="discret" onClick={() => void abandonner()}>
            {noteId ? 'Annuler' : 'Abandonner cette note'}
          </Bouton>
          {noteId ? (
            <Bouton variante="danger" onClick={() => void supprimer()}>
              Supprimer
            </Bouton>
          ) : null}
        </div>

        {noteId && noteExistante?.brouillon ? (
          <Bouton
            onClick={() => {
              void modifierNote(noteId, { brouillon: false })
            }}
          >
            Marquer comme relue
          </Bouton>
        ) : null}
      </div>
    </Ecran>
  )
}

