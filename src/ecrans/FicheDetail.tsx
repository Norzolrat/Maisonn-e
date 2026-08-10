import { useEffect, useRef, useState } from 'react'
import { enregistrerEnfant } from '../db/depot'
import { LIBELLE_TYPE_ACCUEIL, type Enfant, type TypeAccueil } from '../db/types'
import { BlocRepliable, ChampChoix, ChampTexte, ChampZone } from '../ui/champs'

const TYPES_ACCUEIL = (Object.keys(LIBELLE_TYPE_ACCUEIL) as TypeAccueil[]).map((valeur) => ({
  valeur,
  libelle: LIBELLE_TYPE_ACCUEIL[valeur],
}))

/**
 * §5.2 — la fiche, en édition directe : pas de mode « modifier » séparé, pas de
 * bouton « enregistrer ». On tape, c'est écrit. Tous les champs sont facultatifs
 * sauf l'identité et le type d'accueil.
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

  const texte =
    <C extends keyof Enfant>(champ: C) =>
    (valeur: string) =>
      modifier(champ, (valeur === '' ? undefined : valeur) as Enfant[C])

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 h-5 text-sm text-gris" aria-live="polite">
        {enregistre ? 'Enregistré' : ''}
      </p>

      <BlocRepliable titre="Identité" ouvertParDefaut>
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
        <ChampChoix
          etiquette="Type d'accueil"
          requis
          valeur={brouillon.typeAccueil}
          options={TYPES_ACCUEIL}
          onChange={(v) => modifier('typeAccueil', v)}
        />
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={brouillon.actif}
            onChange={(e) => modifier('actif', e.target.checked)}
            className="h-6 w-6"
          />
          <span>Actuellement accueilli</span>
        </label>
      </BlocRepliable>

      <BlocRepliable titre="Cadre administratif" resume={brouillon.referentAse}>
        <ChampTexte
          etiquette="Service placeur"
          valeur={brouillon.servicePlaceur ?? ''}
          onChange={texte('servicePlaceur')}
        />
        <ChampTexte
          etiquette="Référent ASE"
          valeur={brouillon.referentAse ?? ''}
          onChange={texte('referentAse')}
        />
        <ChampTexte
          etiquette="Contact du référent"
          type="tel"
          valeur={brouillon.contactReferent ?? ''}
          onChange={texte('contactReferent')}
        />
        <ChampTexte
          etiquette="Échéance de la mesure"
          type="date"
          valeur={brouillon.echeanceMesure ?? ''}
          onChange={texte('echeanceMesure')}
        />
      </BlocRepliable>

      <BlocRepliable titre="Scolarité" resume={brouillon.classe}>
        <ChampTexte
          etiquette="Établissement"
          valeur={brouillon.etablissement ?? ''}
          onChange={texte('etablissement')}
        />
        <ChampTexte etiquette="Classe" valeur={brouillon.classe ?? ''} onChange={texte('classe')} />
        <ChampZone
          etiquette="Suivi scolaire"
          indication="PPS, AESH, PPRE…"
          valeur={brouillon.suiviScolaire ?? ''}
          onChange={texte('suiviScolaire')}
        />
      </BlocRepliable>

      <BlocRepliable titre="Santé" resume={brouillon.medecin}>
        <ChampTexte etiquette="Médecin" valeur={brouillon.medecin ?? ''} onChange={texte('medecin')} />
        <ChampZone
          etiquette="Allergies"
          valeur={brouillon.allergies ?? ''}
          onChange={texte('allergies')}
        />
        <ChampZone
          etiquette="Traitements"
          valeur={brouillon.traitements ?? ''}
          onChange={texte('traitements')}
        />
        <ChampZone
          etiquette="Suivis"
          indication="CMP, orthophonie, psychomotricité…"
          valeur={brouillon.suivisSante ?? ''}
          onChange={texte('suivisSante')}
        />
      </BlocRepliable>

      <BlocRepliable titre="Liens familiaux" resume={brouillon.rythmeVisites}>
        <ChampTexte
          etiquette="Rythme des visites"
          valeur={brouillon.rythmeVisites ?? ''}
          onChange={texte('rythmeVisites')}
        />
        <ChampZone
          etiquette="Modalités"
          indication="Médiatisées, libres, en lieu neutre…"
          valeur={brouillon.modalitesVisites ?? ''}
          onChange={texte('modalitesVisites')}
        />
        <ChampZone
          etiquette="Observations au retour"
          valeur={brouillon.observationsRetours ?? ''}
          onChange={texte('observationsRetours')}
        />
      </BlocRepliable>

      <BlocRepliable titre="Quotidien" resume={brouillon.interets}>
        <ChampZone etiquette="Sommeil" valeur={brouillon.sommeil ?? ''} onChange={texte('sommeil')} />
        <ChampZone
          etiquette="Alimentation"
          valeur={brouillon.alimentation ?? ''}
          onChange={texte('alimentation')}
        />
        <ChampZone etiquette="Intérêts" valeur={brouillon.interets ?? ''} onChange={texte('interets')} />
        <ChampZone
          etiquette="Points de vigilance"
          valeur={brouillon.pointsVigilance ?? ''}
          onChange={texte('pointsVigilance')}
        />
      </BlocRepliable>
    </div>
  )
}
