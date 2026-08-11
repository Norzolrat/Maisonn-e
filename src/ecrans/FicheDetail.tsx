import { useEffect, useRef, useState } from 'react'
import { enregistrerEnfant } from '../db/depot'
import { LIBELLE_TYPE_ACCUEIL, TYPES_ACCUEIL, type Enfant } from '../db/types'
import { ChampChoix, ChampTexte } from '../ui/champs'

const OPTIONS_ACCUEIL = TYPES_ACCUEIL.map((valeur) => ({
  valeur,
  libelle: LIBELLE_TYPE_ACCUEIL[valeur],
}))

/**
 * §5.2 — la fiche, réduite à l'identité, en édition directe : pas de mode
 * « modifier » séparé, pas de bouton « enregistrer ». On tape, c'est écrit.
 *
 * Les blocs administratif, santé, liens familiaux et quotidien ont été retirés :
 * ils redemandaient par écrit ce que le journal raconte déjà, et une fiche qu'on
 * ne remplit qu'une fois vieillit mal. Seul le niveau scolaire est resté, parce
 * qu'il change la lecture d'une note et qu'il tient sur une ligne.
 */
export function FicheDetail({ enfant }: { enfant: Enfant }) {
  const [brouillon, setBrouillon] = useState<Enfant>(enfant)
  const [enregistre, setEnregistre] = useState(false)
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => { if (minuterie.current) clearTimeout(minuterie.current) }, [])

  function modifier<C extends keyof Enfant>(champ: C, valeur: Enfant[C]) {
    const suivant = { ...brouillon, [champ]: valeur }
    setBrouillon(suivant)
    setEnregistre(false)

    // Écriture différée : taper ne doit pas déclencher une écriture par caractère,
    // mais rien ne doit pouvoir se perdre non plus.
    if (minuterie.current) clearTimeout(minuterie.current)
    minuterie.current = setTimeout(() => {
      void enregistrerEnfant(suivant).then(() => setEnregistre(true))
    }, 400)
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 h-5 text-sm text-gris" aria-live="polite">
        {enregistre ? 'Enregistré' : ''}
      </p>

      <ChampTexte
        etiquette="Prénom"
        requis
        valeur={brouillon.prenom}
        onChange={(v) => modifier('prenom', v)}
      />
      <ChampTexte
        etiquette="Initiale du nom"
        requis
        indication="On ne stocke jamais le nom complet"
        valeur={brouillon.initialeNom}
        onChange={(v) => modifier('initialeNom', v.slice(0, 1).toUpperCase())}
      />
      <ChampTexte
        etiquette="Date de naissance"
        type="date"
        requis
        valeur={brouillon.dateNaissance}
        onChange={(v) => modifier('dateNaissance', v)}
      />
      <ChampTexte
        etiquette="Date d'arrivée"
        type="date"
        requis
        valeur={brouillon.dateArrivee}
        onChange={(v) => modifier('dateArrivee', v)}
      />
      <ChampTexte
        etiquette="Niveau scolaire"
        indication="CE2, 6e, Moyenne section…"
        valeur={brouillon.niveauScolaire ?? ''}
        onChange={(v) => modifier('niveauScolaire', v === '' ? undefined : v)}
      />
      <ChampChoix
        etiquette="Type d'accueil"
        requis
        valeur={brouillon.typeAccueil}
        options={OPTIONS_ACCUEIL}
        onChange={(v) => modifier('typeAccueil', v)}
      />
    </div>
  )
}
