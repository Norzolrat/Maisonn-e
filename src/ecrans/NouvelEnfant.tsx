import { useState } from 'react'
import { bd } from '../db/schema'
import { enregistrerEnfant } from '../db/depot'
import {
  LIBELLE_TYPE_ACCUEIL,
  TYPES_ACCUEIL,
  estAccueilli,
  type Enfant,
  type TypeAccueil,
} from '../db/types'
import { couleurLibre } from '../lib/couleurs'
import { jourISO } from '../lib/dates'
import { useNavigation } from '../etat/navigation'
import { Bouton, Ecran, EnTete } from '../ui/elements'
import { ChampChoix, ChampTexte } from '../ui/champs'

const OPTIONS_ACCUEIL = TYPES_ACCUEIL.map((valeur) => ({
  valeur,
  libelle: LIBELLE_TYPE_ACCUEIL[valeur],
}))

/**
 * Création d'un enfant. La fiche tenant désormais en une identité (§5.2), le
 * formulaire la reprend en entier ; seul le niveau scolaire est facultatif, il
 * se remplit ensuite si l'information n'est pas encore là.
 */
export function NouvelEnfant() {
  const { aller, retour } = useNavigation()
  const [prenom, setPrenom] = useState('')
  const [initialeNom, setInitialeNom] = useState('')
  const [dateNaissance, setDateNaissance] = useState('')
  const [dateArrivee, setDateArrivee] = useState(jourISO())
  const [niveauScolaire, setNiveauScolaire] = useState('')
  const [typeAccueil, setTypeAccueil] = useState<TypeAccueil>('permanent')

  const complet = prenom.trim() !== '' && initialeNom.trim() !== '' && dateNaissance !== ''

  async function creer() {
    if (!complet) return

    // Les couleurs déjà prises sont relues ici, et non issues d'une requête
    // observée : sinon un clic rapide, avant que celle-ci n'ait répondu, ne
    // faisait rien du tout — sans le moindre message.
    const existants = await bd.enfants.toArray()

    const enfant: Enfant = {
      id: crypto.randomUUID(),
      prenom: prenom.trim(),
      initialeNom: initialeNom.trim().slice(0, 1).toUpperCase(),
      dateNaissance,
      dateArrivee,
      typeAccueil,
      ...(niveauScolaire.trim() === '' ? {} : { niveauScolaire: niveauScolaire.trim() }),
      // La couleur est attribuée, pas choisie : c'est un repère visuel, et deux
      // teintes proches se confondraient sur les cartes (§7).
      couleur: couleurLibre(existants.filter(estAccueilli).map((e) => e.couleur)),
    }

    await enregistrerEnfant(enfant)
    aller({ nom: 'enfant', id: enfant.id, onglet: 'fiche' }, { remplacer: true })
  }

  return (
    <Ecran>
      <EnTete titre="Ajouter un enfant" retour={retour} accueil={() => aller({ nom: 'tableau' })} />

      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void creer()
        }}
      >
        <ChampTexte etiquette="Prénom" requis valeur={prenom} onChange={setPrenom} />
        <ChampTexte
          etiquette="Initiale du nom"
          requis
          indication="On ne stocke jamais le nom complet"
          valeur={initialeNom}
          onChange={(v) => setInitialeNom(v.slice(0, 1).toUpperCase())}
        />
        <ChampTexte
          etiquette="Date de naissance"
          type="date"
          requis
          valeur={dateNaissance}
          onChange={setDateNaissance}
        />
        <ChampTexte
          etiquette="Date d'arrivée"
          type="date"
          requis
          valeur={dateArrivee}
          onChange={setDateArrivee}
        />
        <ChampTexte
          etiquette="Niveau scolaire"
          indication="CE2, 6e, Moyenne section…"
          valeur={niveauScolaire}
          onChange={setNiveauScolaire}
        />
        <ChampChoix
          etiquette="Type d'accueil"
          requis
          valeur={typeAccueil}
          options={OPTIONS_ACCUEIL}
          onChange={setTypeAccueil}
        />

        <div className="mt-2 flex gap-3">
          <Bouton type="submit" variante="principal" principale desactive={!complet}>
            Créer la fiche
          </Bouton>
          <Bouton variante="discret" onClick={retour}>
            Annuler
          </Bouton>
        </div>
      </form>
    </Ecran>
  )
}
