import { useEffect, useRef, useState } from 'react'
import {
  demarrerDicteeLocale,
  installerModeleLocal,
  joindreTexte,
  sonderDicteeLocale,
  type Ecoute,
  type EtatDictee,
} from '../lib/dictee'
import {
  demarrerEnregistrement,
  enregistrementDisponible,
  messageMicro,
  transcrire,
  type Enregistrement,
} from '../lib/enregistrement'
import { Bouton } from './elements'

/**
 * Les trois voies du §6.2, dans l'ordre de préférence.
 *
 * 1. Reconnaissance locale du navigateur : rien ne quitte l'appareil.
 * 2. Enregistrement transcrit par le serveur de l'utilisatrice : l'audio sort de
 *    l'appareil mais reste dans son infrastructure, et n'est conservé nulle part.
 *    C'est la seule voie qui fonctionne dans Firefox, qui n'a jamais livré la Web
 *    Speech API, et sur la plupart des Android.
 * 3. Micro du clavier, quand le navigateur ne sait rien faire d'autre.
 */
export function BlocDictee({
  contenu,
  onContenu,
  onDicte,
}: {
  contenu: string
  onContenu: (contenu: string) => void
  /** Signale qu'une dictée a réellement servi : la note sera marquée « à relire ». */
  onDicte: () => void
}) {
  const [etat, setEtat] = useState<EtatDictee | null>(null)
  const [installation, setInstallation] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)

  // Voie 1
  const [enEcoute, setEnEcoute] = useState(false)
  const [provisoire, setProvisoire] = useState('')
  const ecoute = useRef<Ecoute | null>(null)
  const base = useRef('')
  const contenuRef = useRef(contenu)
  contenuRef.current = contenu

  // Voie 2
  const [enEnregistrement, setEnEnregistrement] = useState(false)
  const [secondes, setSecondes] = useState(0)
  const [transcription, setTranscription] = useState(false)
  const enregistrement = useRef<Enregistrement | null>(null)

  useEffect(() => {
    let annule = false
    let minuteur: ReturnType<typeof setTimeout> | undefined

    const sonder = async () => {
      const resultat = await sonderDicteeLocale()
      if (annule) return
      setEtat(resultat)
      if (resultat === 'telechargement') minuteur = setTimeout(() => void sonder(), 3000)
    }
    void sonder()

    return () => {
      annule = true
      if (minuteur) clearTimeout(minuteur)
      ecoute.current?.arreter()
      enregistrement.current?.abandonner()
    }
  }, [])

  useEffect(() => {
    if (!enEnregistrement) return
    const tic = setInterval(() => setSecondes((s) => s + 1), 1000)
    return () => clearInterval(tic)
  }, [enEnregistrement])

  // ── Voie 1 ────────────────────────────────────────────────────────────────
  function arreterEcoute() {
    ecoute.current?.arreter()
    ecoute.current = null
    setEnEcoute(false)
    setProvisoire('')
  }

  function demarrerEcoute() {
    setErreur(null)
    base.current = contenuRef.current

    const session = demarrerDicteeLocale({
      surTexte: (finales, enCours) => {
        setProvisoire(enCours)
        if (finales === '') return
        onDicte()
        onContenu(joindreTexte(base.current, finales))
      },
      surErreur: (message) => {
        setErreur(message)
        arreterEcoute()
      },
      surFin: () => {
        ecoute.current = null
        setEnEcoute(false)
        setProvisoire('')
      },
    })

    if (!session) {
      // Le traitement local n'est pas garanti : on n'écoute pas du tout par cette
      // voie, plutôt que de laisser l'audio partir chez l'éditeur du navigateur.
      setErreur("La dictée locale n'a pas pu démarrer. La transcription passe par votre serveur.")
      setEtat('indisponible')
      return
    }

    ecoute.current = session
    setEnEcoute(true)
  }

  async function telechargerModele() {
    setInstallation(true)
    setErreur(null)
    const pose = await installerModeleLocal()
    setInstallation(false)
    setEtat(pose ? 'prete' : await sonderDicteeLocale())
    if (!pose) setErreur("Le modèle n'a pas pu être installé. Réessayez plus tard.")
  }

  // ── Voie 2 ────────────────────────────────────────────────────────────────
  async function demarrerCapture() {
    setErreur(null)
    setSecondes(0)
    try {
      enregistrement.current = await demarrerEnregistrement()
      setEnEnregistrement(true)
    } catch (e) {
      setErreur(messageMicro(e))
    }
  }

  async function arreterCapture() {
    const session = enregistrement.current
    enregistrement.current = null
    setEnEnregistrement(false)
    if (!session) return

    const audio = await session.arreter()
    if (audio.size === 0) {
      setErreur("Rien n'a été enregistré. Réessayez en parlant plus près du micro.")
      return
    }

    setTranscription(true)
    try {
      const texte = await transcrire(audio)
      if (texte !== '') {
        onDicte()
        onContenu(joindreTexte(contenuRef.current, texte))
      } else {
        setErreur("Rien n'a été compris. Réessayez en parlant plus distinctement.")
      }
    } catch (e) {
      setErreur(e instanceof Error ? e.message : 'La transcription a échoué.')
    } finally {
      setTranscription(false)
    }
  }

  function annulerCapture() {
    enregistrement.current?.abandonner()
    enregistrement.current = null
    setEnEnregistrement(false)
  }

  if (etat === null) return null

  const voieServeur = etat !== 'prete' && enregistrementDisponible()

  return (
    <div className="flex flex-col gap-3">
      {/* ── Voie 1 : reconnaissance locale ── */}
      {etat === 'prete' ? (
        <>
          <Bouton
            variante={enEcoute ? 'danger' : 'secondaire'}
            principale
            onClick={() => (enEcoute ? arreterEcoute() : demarrerEcoute())}
          >
            {enEcoute ? '● Arrêter la dictée' : 'Dicter'}
          </Bouton>
          <p className="m-0 text-sm text-gris">
            {enEcoute
              ? 'Écoute en cours. Parlez normalement.'
              : "La reconnaissance se fait sur cet appareil : aucun son n'est envoyé."}
          </p>
          {provisoire !== '' ? (
            <p className="m-0 px-1 text-lg text-gris italic" aria-live="polite">
              {provisoire}
            </p>
          ) : null}
        </>
      ) : null}

      {/* ── Voie 2 : transcription par votre serveur ── */}
      {voieServeur ? (
        <>
          {transcription ? (
            <p className="m-0 rounded-lg bg-white/60 p-3 text-sm text-gris" aria-live="polite">
              Transcription en cours…
            </p>
          ) : enEnregistrement ? (
            <div className="flex flex-wrap items-center gap-3">
              <Bouton variante="danger" principale onClick={() => void arreterCapture()}>
                ● Arrêter ({minuteSeconde(secondes)})
              </Bouton>
              <Bouton variante="discret" onClick={annulerCapture}>
                Annuler
              </Bouton>
            </div>
          ) : (
            <Bouton variante="secondaire" principale onClick={() => void demarrerCapture()}>
              Dicter
            </Bouton>
          )}

          {!enEnregistrement && !transcription ? (
            <p className="m-0 text-sm text-gris">
              L’enregistrement est transcrit par votre serveur, puis effacé. Il ne passe par aucun
              service extérieur.
            </p>
          ) : null}
        </>
      ) : null}

      {/* Proposition d'installer le modèle local, quand elle a du sens. */}
      {etat === 'telechargeable' ? (
        <div className="flex flex-col gap-2 rounded-lg bg-white/60 p-3">
          <p className="m-0 text-sm text-gris">
            Cet appareil peut aussi reconnaître le français sans réseau, une fois la voix
            téléchargée. Le téléchargement n’a lieu qu’une seule fois, et ensuite plus aucun son
            ne sort de l’appareil.
          </p>
          <div>
            <Bouton onClick={() => void telechargerModele()} desactive={installation}>
              {installation ? 'Téléchargement…' : 'Télécharger la voix française'}
            </Bouton>
          </div>
        </div>
      ) : null}

      {etat === 'telechargement' ? (
        <p className="m-0 rounded-lg bg-white/60 p-3 text-sm text-gris">
          Téléchargement de la voix française en cours. Elle prendra le relais dès qu’elle sera
          prête.
        </p>
      ) : null}

      {/* ── Voie 3 : micro du clavier ── */}
      {etat !== 'prete' && !voieServeur ? (
        <p className="m-0 rounded-lg bg-white/60 p-3 text-sm text-gris">
          Appuyez sur le micro de votre clavier pour dicter. Le texte reste sur cet appareil.
        </p>
      ) : null}

      {erreur ? (
        <p className="m-0 rounded-lg bg-alerte/10 p-3 text-sm text-alerte" role="alert">
          {erreur}
        </p>
      ) : null}
    </div>
  )
}

function minuteSeconde(secondes: number): string {
  const m = Math.floor(secondes / 60)
  const s = secondes % 60
  return `${m}:${String(s).padStart(2, '0')}`
}
