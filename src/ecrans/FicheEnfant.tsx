import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { LIBELLE_TYPE_ACCUEIL } from '../db/types'
import { age } from '../lib/dates'
import { useNavigation } from '../etat/navigation'
import { BarreActions, Bouton, Ecran, EcranVide, EnTete } from '../ui/elements'
import { Journal } from './Journal'
import { FicheDetail } from './FicheDetail'

/** §5.2 — deux onglets, et les actions du journal en barre basse. */
export function FicheEnfant({ id, onglet }: { id: string; onglet: 'journal' | 'fiche' }) {
  const { aller, retour } = useNavigation()
  // Le jour ouvert au calendrier, remonté par le journal : la barre d'actions
  // est ici, et une note écrite depuis elle doit porter ce jour-là.
  const [jourRetenu, setJourRetenu] = useState<string | null>(null)
  // `?? null` sépare les deux sens du `undefined` de useLiveQuery : chargement
  // en cours d'un côté, fiche introuvable de l'autre.
  const enfant = useLiveQuery(async () => (await bd.enfants.get(id)) ?? null, [id])

  if (enfant === undefined) return <Ecran>Chargement…</Ecran>

  if (enfant === null) {
    return (
      <Ecran>
        <EnTete titre="Enfant introuvable" retour={retour} />
        <EcranVide
          phrase="Cette fiche n'existe plus."
          action={<Bouton onClick={() => aller({ nom: 'tableau' })}>Retour au tableau de bord</Bouton>}
        />
      </Ecran>
    )
  }

  return (
    <>
      <Ecran barre={onglet === 'journal'}>
        <EnTete
          titre={`${enfant.prenom} ${enfant.initialeNom}.`}
          sousTitre={`${age(enfant.dateNaissance)} ans · ${LIBELLE_TYPE_ACCUEIL[enfant.typeAccueil]}`}
          couleur={enfant.couleur}
          retour={retour}
        />

        <nav className="mb-6 flex gap-2" aria-label="Onglets">
          <Onglet
            libelle="Journal"
            actif={onglet === 'journal'}
            onClick={() => aller({ nom: 'enfant', id, onglet: 'journal' })}
          />
          <Onglet
            libelle="Fiche"
            actif={onglet === 'fiche'}
            onClick={() => aller({ nom: 'enfant', id, onglet: 'fiche' })}
          />
        </nav>

        {onglet === 'journal' ? (
          <Journal enfant={enfant} onJourRetenu={setJourRetenu} />
        ) : (
          <FicheDetail enfant={enfant} />
        )}
      </Ecran>

      {/*
        Barre d'actions du journal seulement. Sur la fiche, elle recouvrirait des
        champs qu'on est en train de modifier pour proposer d'écrire ailleurs :
        les trois actions n'ont rien à y faire.

        « Écrire » et « Dicter » n'en font plus qu'une : les deux ouvraient le
        même écran, où la dictée est de toute façon à portée de pouce.
      */}
      {onglet === 'journal' ? (
        <BarreActions>
          <Bouton
            variante="principal"
            principale
            pleineLargeur
            onClick={() => aller({ nom: 'note', enfantId: id, jour: jourRetenu ?? undefined })}
          >
            Écrire ou dicter
          </Bouton>
          <Bouton
            variante="secondaire"
            principale
            pleineLargeur
            onClick={() => aller({ nom: 'rapport', enfantId: id })}
          >
            Générer un rapport
          </Bouton>
        </BarreActions>
      ) : null}
    </>
  )
}

function Onglet({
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
      aria-current={actif ? 'page' : undefined}
      className={[
        'rounded-lg px-4 transition',
        actif ? 'bg-encre text-papier font-bold' : 'text-gris ring-2 ring-encre/15',
      ].join(' ')}
    >
      {libelle}
    </button>
  )
}
