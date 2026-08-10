import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { enregistrerNote, modifierNote, supprimerNote } from '../db/depot'
import type { CategorieNote, Note } from '../db/types'
import {
  combinerJourEtHeure,
  formaterJour,
  heureCourante,
  heureDe,
  ilYAJours,
  jourDe,
  jourISO,
} from '../lib/dates'
import { useNavigation } from '../etat/navigation'
import { Bouton, Ecran, EnTete } from '../ui/elements'
import { PastillesCategorie } from '../ui/PastillesCategorie'
import { BlocDictee } from '../ui/BlocDictee'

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
}: {
  enfantId: string
  noteId?: string
  dicter?: boolean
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
      setSaisie(
        valeur ?? {
          // Horodatée à l'instant de l'ouverture : c'est presque toujours la bonne
          // heure, et elle reste modifiable pour une observation plus ancienne.
          date: combinerJourEtHeure(jourISO(), heureCourante()),
          categorie: 'observation',
          contenu: '',
        },
      )
    })()

    return () => {
      annule = true
    }
  }, [enfantId, noteId, saisie])

  useEffect(() => {
    if (saisie && (dicter || noteId)) zone.current?.focus()
  }, [saisie, dicter, noteId])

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
        <EnTete titre="Enfant introuvable" retour={retour} />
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
  const hier = ilYAJours(1)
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
      />

      <div className="flex flex-col gap-5">
        <div>
          <p className="m-0 mb-2 text-sm text-gris">Quand ?</p>
          <div className="flex flex-wrap items-center gap-2">
            <ChoixJour
              libelle="Aujourd'hui"
              actif={jour === aujourdhui}
              onClick={() => changerJour(aujourdhui)}
            />
            <ChoixJour libelle="Hier" actif={jour === hier} onClick={() => changerJour(hier)} />
            <input
              type="date"
              value={jour}
              max={aujourdhui}
              onChange={(e) => changerJour(e.target.value)}
              className="rounded-lg bg-carte/60 px-3 ring-2 ring-encre/10"
              aria-label="Autre date"
            />
            <input
              type="time"
              value={heure}
              onChange={(e) => modifier({ ...courant, date: combinerJourEtHeure(jour, e.target.value) })}
              className="rounded-lg bg-carte/60 px-3 ring-2 ring-encre/10"
              aria-label="Heure de l'observation"
            />
          </div>
          {jour !== aujourdhui && jour !== hier ? (
            <p className="mt-2 mb-0 text-sm text-gris first-letter:uppercase">
              {formaterJour(jour)}
            </p>
          ) : null}
        </div>

        <div>
          <p className="m-0 mb-2 text-sm text-gris">Quoi ?</p>
          <PastillesCategorie
            valeur={courant.categorie}
            onChange={(categorie) => modifier({ ...courant, categorie })}
          />
        </div>

        <BlocDictee
          contenu={courant.contenu}
          onContenu={(contenu) => modifier({ ...courant, contenu })}
          onDicte={() => setADicte(true)}
        />

        <textarea
          ref={zone}
          value={courant.contenu}
          onChange={(e) => modifier({ ...courant, contenu: e.target.value })}
          placeholder="Ce que vous avez observé…"
          rows={12}
          className="w-full rounded-lg bg-carte/60 p-4 text-lg ring-2 ring-encre/10 transition focus:ring-encre/40"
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

function ChoixJour({
  libelle,
  actif,
  onClick,
}: {
  libelle: string
  actif: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={actif}
      className={[
        'rounded-full px-4 text-sm ring-2 transition',
        actif ? 'bg-encre text-papier font-bold ring-encre' : 'text-encre ring-encre/20',
      ].join(' ')}
    >
      {libelle}
    </button>
  )
}
