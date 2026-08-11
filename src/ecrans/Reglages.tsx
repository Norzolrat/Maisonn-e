import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bd } from '../db/schema'
import { supprimerEnfant } from '../db/depot'
import { formulerAnciennete } from '../lib/dates'
import { formeValide, NOMBRE_DE_MOTS } from '../lib/phraseSecrete'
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
        <SuppressionTotale />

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
  const [memoriser, setMemoriser] = useState(true)
  const [erreur, setErreur] = useState<string | null>(null)
  const [occupe, setOccupe] = useState(false)
  /** La phrase tirée au sort, le temps qu'elle soit notée. Jamais relue ensuite. */
  const [phraseNeuve, setPhraseNeuve] = useState<string | null>(null)
  const [saisieOuverte, setSaisieOuverte] = useState(false)

  async function agir(action: () => Promise<void>) {
    setOccupe(true)
    setErreur(null)
    try {
      await action()
      setPhrase('')
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Opération impossible.')
    } finally {
      setOccupe(false)
    }
  }

  // Fenêtre unique : la phrase n'est connue de l'application qu'ici, entre son
  // tirage et le moment où elle est notée. Rien ne la réaffichera.
  if (phraseNeuve !== null) {
    return (
      <BlocRepliable titre="Votre phrase secrète" ouvertParDefaut>
        <p className="m-0 rounded-lg bg-alerte/10 p-3 text-sm text-alerte">
          <strong>Notez-la maintenant.</strong> Elle ne sera plus jamais affichée, et personne — pas
          même vous — ne peut la retrouver : c’est ce qui garantit que le serveur ne lit rien. Sans
          elle, les notes synchronisées sont définitivement illisibles.
        </p>
        <p
          className="m-0 rounded-lg bg-carte/60 p-4 text-xl leading-relaxed font-bold tracking-wide"
          // Le lecteur d'écran doit épeler mot à mot, pas lire une phrase.
          aria-label={`Phrase secrète : ${phraseNeuve.split(' ').join(', ')}`}
        >
          {phraseNeuve}
        </p>
        <p className="m-0 text-sm text-gris">
          Sept mots, dans cet ordre. C’est elle, et elle seule, qui retrouvera vos notes sur un
          autre appareil : entrez-la là-bas, la synchronisation fera le reste.
        </p>
        <div>
          <Bouton variante="principal" onClick={() => setPhraseNeuve(null)}>
            Je l’ai notée
          </Bouton>
        </div>
      </BlocRepliable>
    )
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
          <ChampPhrase valeur={phrase} onChange={setPhrase} />
          <CaseMemoriser valeur={memoriser} onChange={setMemoriser} />
          {erreur ? (
            <p className="m-0 text-sm text-alerte" role="alert">
              {erreur}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Bouton
              variante="principal"
              desactive={occupe || !formeValide(phrase)}
              onClick={() => void agir(() => session.deverrouiller(phrase, memoriser))}
            >
              {occupe ? 'Vérification…' : 'Déverrouiller'}
            </Bouton>
            <Bouton variante="discret" onClick={() => void session.oublierSurCetAppareil()}>
              Oublier sur cet appareil
            </Bouton>
          </div>
        </>
      ) : saisieOuverte ? (
        <>
          <p className="m-0 text-sm text-gris">
            Entrez la phrase secrète affichée sur votre premier appareil. Vos notes y seront
            rapatriées, chiffrées de bout en bout.
          </p>
          <ChampPhrase valeur={phrase} onChange={setPhrase} />
          <CaseMemoriser valeur={memoriser} onChange={setMemoriser} />
          {erreur ? (
            <p className="m-0 text-sm text-alerte" role="alert">
              {erreur}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Bouton
              variante="principal"
              desactive={occupe || !formeValide(phrase)}
              onClick={() => void agir(() => session.rejoindre(phrase, memoriser))}
            >
              {occupe ? 'Connexion…' : 'Récupérer mes notes'}
            </Bouton>
            <Bouton
              variante="discret"
              onClick={() => {
                setSaisieOuverte(false)
                setErreur(null)
                setPhrase('')
              }}
            >
              Annuler
            </Bouton>
          </div>
        </>
      ) : (
        <>
          <p className="m-0 text-sm text-gris">
            Sans phrase secrète, l’application fonctionne entièrement sur cet appareil. En mettre
            une en ligne permet de retrouver vos notes sur vos autres appareils : elles partent
            alors <strong>chiffrées</strong> vers votre serveur, qui ne peut pas les lire.
          </p>
          <p className="m-0 text-sm text-gris">
            La phrase n’est pas à inventer : elle est <strong>tirée au sort</strong> et affichée
            une fois, pour que vous la notiez. C’est ce qui garantit qu’elle ne soit pas devinable,
            et donc que le serveur reste aveugle.
          </p>
          <CaseMemoriser valeur={memoriser} onChange={setMemoriser} />
          {erreur ? (
            <p className="m-0 text-sm text-alerte" role="alert">
              {erreur}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Bouton
              variante="principal"
              desactive={occupe}
              onClick={() =>
                void agir(async () => {
                  setPhraseNeuve(await session.activer(memoriser))
                })
              }
            >
              {occupe ? 'Mise en ligne…' : 'Mettre mes notes en ligne'}
            </Bouton>
            <Bouton variante="secondaire" onClick={() => setSaisieOuverte(true)}>
              J’ai déjà une phrase secrète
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
          {/* Même champ que partout : une sauvegarde est chiffrée avec la
              phrase du compte, pas avec un secret à part. */}
          <ChampPhrase valeur={phrase} onChange={setPhrase} />
          <div>
            <Bouton
              variante="principal"
              desactive={occupe || !formeValide(phrase)}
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

/**
 * Les sept mots, en clair et non masqués.
 *
 * Un champ `password` obligerait à recopier à l'aveugle une phrase lue sur un
 * papier — la faute de frappe serait invisible, et l'échec ne dirait rien. Elle
 * est visible le temps de la saisie, comme le code d'un ticket.
 */
/**
 * Tout effacer — §5.5.
 *
 * Deux gestes distincts et non un seul, parce qu'ils n'ont pas les mêmes
 * conséquences : vider un téléphone qu'on rend n'est pas renoncer au dossier.
 * Confondre les deux ferait perdre des écrits professionnels à qui voulait
 * seulement nettoyer un appareil.
 *
 * Chacun demande de retaper le mot attendu. Une case à cocher se coche par
 * réflexe ; recopier « EFFACER » suppose d'avoir lu.
 */
function SuppressionTotale() {
  const session = useSession()
  const [cible, setCible] = useState<'appareil' | 'partout' | null>(null)
  const [saisie, setSaisie] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const [occupe, setOccupe] = useState(false)

  const MOT = 'EFFACER'
  const confirme = saisie.trim().toUpperCase() === MOT

  function fermer() {
    setCible(null)
    setSaisie('')
    setErreur(null)
  }

  async function lancer() {
    if (!cible || !confirme) return
    setOccupe(true)
    setErreur(null)
    try {
      if (cible === 'partout') await session.effacerPartout()
      else await session.effacerCetAppareil()
      fermer()
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'Suppression impossible.')
    } finally {
      setOccupe(false)
    }
  }

  return (
    <BlocRepliable titre="Tout effacer">
      <p className="m-0 text-sm text-gris">
        Exportez une sauvegarde d’abord si vous hésitez : rien de ce qui suit ne peut être annulé.
      </p>

      {cible === null ? (
        <div className="flex flex-col gap-3">
          <div>
            <Bouton variante="danger" onClick={() => setCible('appareil')}>
              Effacer cet appareil
            </Bouton>
            <p className="mt-1 mb-0 text-sm text-gris">
              Fiches, notes, rapports et phrase secrète disparaissent d’ici.
              {session.configuree
                ? ' Vos données restent sur le serveur : la phrase les y retrouvera.'
                : ' Rien n’étant synchronisé, cette copie est la seule.'}
            </p>
          </div>

          {session.deverrouillee ? (
            <div>
              <Bouton variante="danger" onClick={() => setCible('partout')}>
                Tout effacer, partout
              </Bouton>
              <p className="mt-1 mb-0 text-sm text-gris">
                Efface aussi le miroir chiffré sur votre serveur. Plus rien nulle part, et la
                phrase secrète ne ramènera plus rien.
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <p className="m-0 rounded-lg bg-alerte/10 p-3 text-sm text-alerte" role="alert">
            {cible === 'partout'
              ? 'Vous allez effacer vos données sur cet appareil ET sur votre serveur. Rien ne sera récupérable, même avec la phrase secrète.'
              : 'Vous allez effacer vos données sur cet appareil.'}
          </p>
          <label className="block">
            <span className="mb-1 block text-sm text-gris">
              Écrivez {MOT} pour confirmer
            </span>
            <input
              type="text"
              value={saisie}
              onChange={(e) => setSaisie(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              className="w-full rounded-lg bg-carte/60 px-3 py-2 ring-2 ring-encre/10 focus:ring-encre/40"
            />
          </label>
          {erreur ? (
            <p className="m-0 text-sm text-alerte" role="alert">
              {erreur}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Bouton variante="danger" desactive={!confirme || occupe} onClick={() => void lancer()}>
              {occupe
                ? 'Suppression…'
                : cible === 'partout'
                  ? 'Tout effacer, partout'
                  : 'Effacer cet appareil'}
            </Bouton>
            <Bouton variante="discret" desactive={occupe} onClick={fermer}>
              Annuler
            </Bouton>
          </div>
        </>
      )}
    </BlocRepliable>
  )
}

function ChampPhrase({ valeur, onChange }: { valeur: string; onChange: (v: string) => void }) {
  const complete = formeValide(valeur)
  const commencee = valeur.trim() !== ''

  return (
    <label className="block">
      <span className="mb-1 block text-sm text-gris">Phrase secrète ({NOMBRE_DE_MOTS} mots)</span>
      <textarea
        value={valeur}
        onChange={(e) => onChange(e.target.value)}
        rows={2}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        placeholder="galet brume cerise…"
        className="w-full rounded-lg bg-carte/60 px-3 py-2 ring-2 ring-encre/10 focus:ring-encre/40"
      />
      <span className="mt-1 block text-sm text-gris" aria-live="polite">
        {!commencee
          ? 'Casse, accents et espaces en trop sont sans importance.'
          : complete
            ? 'Phrase complète.'
            : `Il manque un mot, ou l’un d’eux n’est pas de la liste.`}
      </span>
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
