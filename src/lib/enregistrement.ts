/**
 * Enregistrement audio pour la transcription serveur — voie 2 du §6.2, révisée.
 *
 * Firefox n'a jamais livré la Web Speech API : elle est restée derrière
 * `dom.webspeech.recognition.enable` depuis Firefox 22. Aucun code ne rend donc
 * la reconnaissance navigateur disponible là-bas, ni sur la plupart des Android.
 *
 * Cette voie enregistre l'audio et l'envoie à **la micro-API de l'utilisatrice**,
 * jamais à un tiers. L'audio n'est écrit sur aucun disque, ni ici ni là-bas : il
 * traverse le serveur, est transcrit, et disparaît. Le §6.2 interdit de conserver
 * un fichier audio — c'est ce qui est respecté ; il n'interdit pas de le
 * transcrire au passage.
 */

/** Au-delà, on arrête : une note dictée d'une minute est déjà très longue. */
export const DUREE_MAXIMALE_MS = 5 * 60_000

/** Les formats que les navigateurs produisent, par ordre de préférence. */
const FORMATS = [
  'audio/webm;codecs=opus', // Chrome, Edge, Firefox
  'audio/ogg;codecs=opus', // Firefox plus ancien
  'audio/webm',
  'audio/mp4', // Safari
  'audio/aac',
]

export function enregistrementDisponible(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    navigator.mediaDevices?.getUserMedia !== undefined
  )
}

export function formatRetenu(): string | undefined {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return undefined
  return FORMATS.find((format) => MediaRecorder.isTypeSupported(format))
}

export type Enregistrement = {
  /** Rend l'audio capté. Le micro est relâché dans tous les cas. */
  arreter: () => Promise<Blob>
  /** Abandonne sans rien produire. */
  abandonner: () => void
}

export class ErreurMicro extends Error {}

/** §7 : dire ce qui s'est passé et quoi faire. */
export function messageMicro(erreur: unknown): string {
  const nom = erreur instanceof DOMException ? erreur.name : ''
  switch (nom) {
    case 'NotAllowedError':
    case 'SecurityError':
      return "Le micro n'est pas autorisé. Autorisez-le dans les réglages du navigateur, puis réessayez."
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Aucun micro détecté sur cet appareil. Vous pouvez écrire la note au clavier.'
    case 'NotReadableError':
      return "Le micro est déjà utilisé par une autre application. Fermez-la, puis réessayez."
    default:
      return "Le micro n'a pas pu démarrer. Vous pouvez écrire la note au clavier."
  }
}

export async function demarrerEnregistrement(): Promise<Enregistrement> {
  if (!enregistrementDisponible()) {
    throw new ErreurMicro("Cet appareil ne sait pas enregistrer depuis le navigateur.")
  }

  const flux = await navigator.mediaDevices.getUserMedia({
    audio: {
      // Whisper travaille en 16 kHz mono : inutile d'envoyer davantage, et cela
      // divise d'autant la taille transmise.
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  })

  const format = formatRetenu()
  const enregistreur = new MediaRecorder(flux, format ? { mimeType: format } : undefined)
  const morceaux: Blob[] = []
  enregistreur.ondataavailable = (evenement) => {
    if (evenement.data.size > 0) morceaux.push(evenement.data)
  }

  const relacher = () => {
    for (const piste of flux.getTracks()) piste.stop()
  }

  const butoir = setTimeout(() => {
    if (enregistreur.state === 'recording') enregistreur.stop()
  }, DUREE_MAXIMALE_MS)

  enregistreur.start()

  return {
    arreter: () =>
      new Promise<Blob>((resoudre) => {
        clearTimeout(butoir)
        enregistreur.onstop = () => {
          relacher()
          resoudre(new Blob(morceaux, { type: enregistreur.mimeType || format || 'audio/webm' }))
        }
        if (enregistreur.state === 'inactive') enregistreur.onstop?.(new Event('stop'))
        else enregistreur.stop()
      }),
    abandonner: () => {
      clearTimeout(butoir)
      enregistreur.onstop = () => relacher()
      if (enregistreur.state !== 'inactive') enregistreur.stop()
      else relacher()
    },
  }
}

export class ErreurTranscription extends Error {}

/**
 * Envoie l'audio à la micro-API, en même origine. Il n'atteint aucun tiers, et
 * n'est écrit nulle part : le serveur le transcrit et le jette.
 */
export async function transcrire(audio: Blob, signal?: AbortSignal): Promise<string> {
  const formulaire = new FormData()
  formulaire.append('audio', audio, 'note.webm')

  let reponse: Response
  try {
    reponse = await fetch('/api/transcription', { method: 'POST', body: formulaire, signal })
  } catch (erreur) {
    if (erreur instanceof DOMException && erreur.name === 'AbortError') throw erreur
    throw new ErreurTranscription(
      "Le service de transcription est injoignable. Votre note n'est pas perdue : écrivez-la au clavier, ou réessayez.",
    )
  }

  const corps = (await reponse.json().catch(() => null)) as { texte?: unknown; erreur?: unknown } | null

  if (!reponse.ok) {
    throw new ErreurTranscription(
      typeof corps?.erreur === 'string'
        ? corps.erreur
        : "La transcription a échoué. Vous pouvez écrire la note au clavier.",
    )
  }

  if (typeof corps?.texte !== 'string') {
    throw new ErreurTranscription('La transcription est revenue vide. Réessayez.')
  }

  return corps.texte.trim()
}
