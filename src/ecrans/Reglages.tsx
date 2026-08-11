import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { supprimerEnfant } from '../db/depot'
import { formulerAnciennete } from '../lib/dates'
import { exporterSauvegarde, lireSauvegarde, restaurer } from '../lib/sauvegarde'
import { appliquerTheme, themeEnregistre, THEMES, type Theme } from '../lib/theme'
import { useNavigation } from '../etat/navigation'
import { useSession } from '../etat/session'
import { Bouton, Ecran, EnTete } from '../ui/elements'
import { BlocRepliable } from '../ui/champs'

/** §5.5 — phrase secrète, synchronisation, sauvegarde, suppression. */
export function Reglages() {
  const { aller, retour } = useNavigation()
  const enfants = useLiveQuery(() => bd.enfants.toArray())

  return (
    <Ecran>
      <EnTete titre="Réglages" retour={retour} accueil={() => aller({ nom: 'tableau' })} />

      <div className="flex flex-col gap-3">
        <Apparence />
        <Synchronisation />
        <Sauvegarde />
        <SuppressionEnfant enfants={enfants ?? []} />

        <BlocRepliable titre="Ce qui sort de cet appareil">
          {/* §2.1 : écrit en clair dans l'application, pas seulement dans le brief. */}
          <p className="m-0 text-sm text-gris">
            Vos notes vivent sur cet appareil. Deux choses seulement en sortent, et jamais sans
            votre geste :
          </p>
          <ul className="m-0 list-disc pl-5 text-sm text-gris">
            <li>
              <strong>La synchronisation</strong>, si vous l’activez : les notes partent
              <em> chiffrées</em> vers votre serveur, qui ne peut pas les lire.
            </li>
            <li>
              <strong>La génération d’un rapport</strong> : le texte des notes retenues part
              pseudonymisé vers le service d’intelligence artificielle, après l’écran d’aperçu qui
              vous montre exactement ce qui sera envoyé. Aucun prénom, aucun nom.
            </li>
            <li>
              <strong>La dictée</strong>, quand votre appareil ne sait pas reconnaître la parole
              lui-même : l’enregistrement est transcrit par votre serveur, puis effacé.
            </li>
          </ul>
          <p className="m-0 text-sm text-gris">
            Aucune statistique d’usage, aucune police ni aucun script chargé depuis un autre site.
          </p>
        </BlocRepliable>
      </div>
    </Ecran>
  )
}

function Apparence() {
  const [theme, setTheme] = useState<Theme>(() => themeEnregistre())

  return (
    <BlocRepliable titre="Apparence" resume={THEMES.find((t) => t.valeur === theme)?.libelle}>
      <p className="m-0 text-sm text-gris">
        Le thème sombre reprend la même palette, éclaircie pour rester lisible : chaque
        couleur d’enfant garde sa teinte et son rôle d’intercalaire.
      </p>
      <div role="radiogroup" aria-label="Thème" className="flex flex-wrap gap-2">
        {THEMES.map((option) => (
          <button
            key={option.valeur}
            type="button"
            role="radio"
            aria-checked={theme === option.valeur}
            onClick={() => {
              setTheme(option.valeur)
              appliquerTheme(option.valeur)
            }}
            className={`rounded-lg px-4 text-left ring-2 transition ${
              theme === option.valeur
                ? 'bg-encre text-papier font-bold ring-encre'
                : 'text-encre ring-encre/20'
            }`}
          >
            {option.libelle}
          </button>
        ))}
      </div>
      <p className="m-0 text-sm text-gris">
        {THEMES.find((t) => t.valeur === theme)?.description}
      </p>
    </BlocRepliable>
  )
}

function Synchronisation() {
  const session = useSession()
  const [phrase, setPhrase] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [memoriser, setMemoriser] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [occupe, setOccupe] = useState(false)

  const assezLongue = phrase.trim().length >= 12

  async function agir(action: () => Promise<void>) {
    setOccupe(true)
    setErreur(null)
    try {
      await action()
      setPhrase('')
      setConfirmation('')
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Opération impossible.')
    } finally {
      setOccupe(false)
    }
  }

  return (
    <BlocRepliable
      titre="Synchronisation"
      ouvertParDefaut
      resume={session.deverrouillee ? 'active' : session.configuree ? 'verrouillée' : 'inactive'}
    >
      {session.deverrouillee ? (
        <>
          <p className="m-0 text-sm text-gris">
            {session.enCours
              ? 'Synchronisation en cours…'
              : session.derniere
                ? `Dernière synchronisation ${formulerAnciennete(session.derniere)}.`
                : 'Jamais synchronisé pour le moment.'}
            {session.enAttente > 0
              ? ` ${session.enAttente} modification${session.enAttente > 1 ? 's' : ''} en attente.`
              : ''}
          </p>
          {session.erreur ? (
            <p className="m-0 rounded-lg bg-alerte/10 p-3 text-sm text-alerte" role="alert">
              {session.erreur}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Bouton onClick={() => void session.synchroniserMaintenant()} desactive={session.enCours}>
              Synchroniser maintenant
            </Bouton>
            <Bouton variante="discret" onClick={() => void session.verrouiller()}>
              Verrouiller sur cet appareil
            </Bouton>
          </div>
        </>
      ) : session.configuree ? (
        <>
          <p className="m-0 text-sm text-gris">
            Entrez votre phrase secrète pour reprendre la synchronisation.
          </p>
          <ChampSecret valeur={phrase} onChange={setPhrase} etiquette="Phrase secrète" />
          <CaseMemoriser valeur={memoriser} onChange={setMemoriser} />
          {erreur ? (
            <p className="m-0 text-sm text-alerte" role="alert">
              {erreur}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Bouton
              variante="principal"
              desactive={occupe || phrase.trim() === ''}
              onClick={() => void agir(() => session.deverrouiller(phrase, memoriser))}
            >
              Déverrouiller
            </Bouton>
            <Bouton variante="discret" onClick={() => void session.oublierSurCetAppareil()}>
              Oublier sur cet appareil
            </Bouton>
          </div>
        </>
      ) : (
        <>
          <p className="m-0 text-sm text-gris">
            Sans phrase secrète, l’application fonctionne entièrement sur cet appareil. En activer
            une permet de retrouver vos notes sur un autre appareil : elles partent alors
            <strong> chiffrées</strong> vers votre serveur, qui ne peut pas les lire.
          </p>
          {/* §6.1 : le dire au moment où la phrase est créée, pas ailleurs. */}
          <p className="m-0 rounded-lg bg-alerte/10 p-3 text-sm text-alerte">
            <strong>Cette phrase ne peut pas être réinitialisée.</strong> Personne, pas même vous,
            ne peut la retrouver : c’est ce qui garantit que le serveur ne lit rien. Si vous
            l’oubliez, les notes synchronisées sont définitivement illisibles. Notez-la quelque
            part, et exportez une sauvegarde juste après.
          </p>
          <ChampSecret valeur={phrase} onChange={setPhrase} etiquette="Phrase secrète" />
          <ChampSecret
            valeur={confirmation}
            onChange={setConfirmation}
            etiquette="Répétez la phrase secrète"
          />
          <p className="m-0 text-sm text-gris">
            Douze caractères au minimum. Une phrase entière dont vous vous souviendrez vaut mieux
            qu’un mot compliqué.
          </p>
          <CaseMemoriser valeur={memoriser} onChange={setMemoriser} />
          {erreur ? (
            <p className="m-0 text-sm text-alerte" role="alert">
              {erreur}
            </p>
          ) : null}
          <div>
            <Bouton
              variante="principal"
              desactive={occupe || !assezLongue || phrase !== confirmation}
              onClick={() => void agir(() => session.activer(phrase, memoriser))}
            >
              {occupe ? 'Activation…' : 'Activer la synchronisation'}
            </Bouton>
          </div>
        </>
      )}
    </BlocRepliable>
  )
}

function Sauvegarde() {
  const session = useSession()
  const fichier = useRef<HTMLInputElement>(null)
  const [phrase, setPhrase] = useState('')
  const [enAttenteDeFichier, setEnAttenteDeFichier] = useState<File | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [occupe, setOccupe] = useState(false)

  async function lancerRestauration() {
    if (!enAttenteDeFichier) return
    setOccupe(true)
    setErreur(null)
    try {
      const sauvegarde = lireSauvegarde(await enAttenteDeFichier.text())
      const resultat = await restaurer(sauvegarde, phrase)
      await session.adopter(resultat.cles, resultat.sel, true)
      setMessage(
        `${resultat.enfants} fiche${resultat.enfants > 1 ? 's' : ''} et ${resultat.notes} note${
          resultat.notes > 1 ? 's' : ''
        } restaurées.`,
      )
      setEnAttenteDeFichier(null)
      setPhrase('')
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Restauration impossible.')
    } finally {
      setOccupe(false)
    }
  }

  return (
    <BlocRepliable titre="Sauvegarde">
      <p className="m-0 text-sm text-gris">
        Le fichier de sauvegarde est chiffré : il peut être posé sur une clé USB sans que personne
        ne puisse le lire. Il contient tout ce qu’il faut pour repartir sur un appareil neuf.
      </p>

      {session.deverrouillee && session.sel ? (
        <div>
          <Bouton
            onClick={() =>
              void exporterSauvegarde(session.cles!.chiffrement, session.sel!)
            }
          >
            Exporter une sauvegarde
          </Bouton>
        </div>
      ) : (
        <p className="m-0 text-sm text-gris">
          Activez d’abord la synchronisation ci-dessus : c’est la phrase secrète qui chiffre la
          sauvegarde.
        </p>
      )}

      <hr className="border-encre/10" />

      <p className="m-0 text-sm text-gris">Restaurer depuis une sauvegarde :</p>
      <input
        ref={fichier}
        type="file"
        accept=".maisonnee-backup,.cahier-backup,application/json"
        onChange={(e) => {
          setEnAttenteDeFichier(e.target.files?.[0] ?? null)
          setMessage(null)
          setErreur(null)
        }}
        className="text-sm"
      />

      {enAttenteDeFichier ? (
        <>
          <ChampSecret
            valeur={phrase}
            onChange={setPhrase}
            etiquette="Phrase secrète de cette sauvegarde"
          />
          <div>
            <Bouton
              variante="principal"
              desactive={occupe || phrase.trim() === ''}
              onClick={() => void lancerRestauration()}
            >
              {occupe ? 'Restauration…' : 'Restaurer'}
            </Bouton>
          </div>
        </>
      ) : null}

      {message ? <p className="m-0 text-sm text-gris">{message}</p> : null}
      {erreur ? (
        <p className="m-0 text-sm text-alerte" role="alert">
          {erreur}
        </p>
      ) : null}
    </BlocRepliable>
  )
}

function SuppressionEnfant({ enfants }: { enfants: readonly { id: string; prenom: string; initialeNom: string }[] }) {
  const [confirme, setConfirme] = useState<string | null>(null)

  return (
    <BlocRepliable titre="Supprimer un enfant et ses données">
      <p className="m-0 text-sm text-gris">
        Supprime la fiche, toutes ses notes et ses rapports, sur cet appareil et sur le serveur à
        la prochaine synchronisation. Cette action ne peut pas être annulée — exportez une
        sauvegarde d’abord si vous hésitez.
      </p>
      {enfants.length === 0 ? (
        <p className="m-0 text-sm text-gris">Aucune fiche.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {enfants.map((enfant) => (
            <li key={enfant.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {enfant.prenom} {enfant.initialeNom}.
              </span>
              {confirme === enfant.id ? (
                <span className="flex gap-2">
                  <Bouton
                    variante="danger"
                    onClick={() => {
                      void supprimerEnfant(enfant.id)
                      setConfirme(null)
                    }}
                  >
                    Confirmer la suppression
                  </Bouton>
                  <Bouton variante="discret" onClick={() => setConfirme(null)}>
                    Annuler
                  </Bouton>
                </span>
              ) : (
                <Bouton variante="danger" onClick={() => setConfirme(enfant.id)}>
                  Supprimer
                </Bouton>
              )}
            </li>
          ))}
        </ul>
      )}
    </BlocRepliable>
  )
}

function ChampSecret({
  valeur,
  onChange,
  etiquette,
}: {
  valeur: string
  onChange: (v: string) => void
  etiquette: string
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-gris">{etiquette}</span>
      <input
        type="password"
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        className="w-full rounded-lg bg-carte/60 px-3 py-2 ring-2 ring-encre/10 focus:ring-encre/40"
      />
    </label>
  )
}

function CaseMemoriser({ valeur, onChange }: { valeur: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        checked={valeur}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 h-6 w-6 shrink-0"
      />
      <span className="text-sm text-gris">
        Rester connectée sur cet appareil. La clé y est alors conservée : ne cochez pas sur un
        appareil partagé.
      </span>
    </label>
  )
}
