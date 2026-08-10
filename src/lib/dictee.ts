/**
 * Dictée — voie 1 du §6.2 : reconnaissance **locale**.
 *
 * Ni l'audio ni la transcription ne quittent l'appareil. C'est la seule voie
 * implémentée ici : si le modèle français local n'est pas disponible, ce module
 * le dit et l'interface bascule sur le micro du clavier (voie 3). Il ne retombe
 * jamais sur la reconnaissance en ligne — ce serait envoyer l'audio d'un enfant
 * placé aux serveurs du navigateur, ce que le §2 interdit.
 */

const LANGUE = 'fr-FR'

// SpeechRecognition n'est pas dans le lib.dom de TypeScript : on décrit ici
// exactement ce dont on se sert, plutôt que de désactiver le typage.
type Alternative = { readonly transcript: string }
type Resultat = { readonly isFinal: boolean; readonly [index: number]: Alternative | undefined }
type Resultats = { readonly length: number; readonly [index: number]: Resultat | undefined }

export type EvenementResultat = { readonly resultIndex: number; readonly results: Resultats }
export type EvenementErreur = { readonly error: string }

type Reconnaissance = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  processLocally?: boolean
  start(): void
  stop(): void
  abort(): void
  onresult: ((e: EvenementResultat) => void) | null
  onerror: ((e: EvenementErreur) => void) | null
  onend: (() => void) | null
}

type Options = { langs: string[]; processLocally: boolean }

type Constructeur = {
  new (): Reconnaissance
  available?: (options: Options) => Promise<string>
  install?: (options: Options) => Promise<boolean>
}

type FenetreDictee = {
  SpeechRecognition?: Constructeur
  webkitSpeechRecognition?: Constructeur
}

export function constructeurDictee(): Constructeur | undefined {
  if (typeof window === 'undefined') return undefined
  const w = window as unknown as FenetreDictee
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export type EtatDictee =
  /** Pas d'API du tout — Safari iOS, notamment. */
  | 'absente'
  /** API présente, mais pas de reconnaissance locale en français sur cet appareil. */
  | 'indisponible'
  /** Le modèle français peut être téléchargé, une fois pour toutes. */
  | 'telechargeable'
  | 'telechargement'
  | 'prete'

/**
 * Cette sonde est le point de décision : elle ne répond `prete` que si la
 * reconnaissance **locale** en français est disponible. Tout le reste bascule
 * l'interface sur le micro du clavier.
 */
export async function sonderDicteeLocale(): Promise<EtatDictee> {
  const Constructeur = constructeurDictee()
  if (!Constructeur) return 'absente'

  // Un navigateur qui expose SpeechRecognition sans `available` ne sait faire que
  // de la reconnaissance en ligne : pour nous, c'est indisponible.
  if (typeof Constructeur.available !== 'function') return 'indisponible'

  try {
    const statut = await Constructeur.available({ langs: [LANGUE], processLocally: true })
    switch (statut) {
      case 'available':
        return 'prete'
      case 'downloadable':
        return 'telechargeable'
      case 'downloading':
        return 'telechargement'
      default:
        return 'indisponible'
    }
  } catch {
    return 'indisponible'
  }
}

/** Télécharge le modèle français. Une seule fois, puis la dictée marche hors ligne. */
export async function installerModeleLocal(): Promise<boolean> {
  const Constructeur = constructeurDictee()
  if (typeof Constructeur?.install !== 'function') return false
  try {
    return await Constructeur.install({ langs: [LANGUE], processLocally: true })
  } catch {
    return false
  }
}

export type Ecoute = { arreter: () => void }

export type RappelsDictee = {
  /** `finales` s'accumule sur toute la session ; `provisoire` est remplacé à chaque fois. */
  surTexte: (finales: string, provisoire: string) => void
  surErreur: (message: string) => void
  surFin: () => void
}

/**
 * Démarre l'écoute locale. Rend `null` si l'appareil ne peut pas garantir le
 * traitement local — dans ce cas on ne dicte pas du tout, plutôt que de dicter
 * en passant par le réseau.
 */
export function demarrerDicteeLocale(rappels: RappelsDictee): Ecoute | null {
  const Constructeur = constructeurDictee()
  if (!Constructeur) return null

  const reconnaissance = new Constructeur()
  reconnaissance.lang = LANGUE
  reconnaissance.continuous = true
  reconnaissance.interimResults = true
  reconnaissance.maxAlternatives = 1
  reconnaissance.processLocally = true

  // Garde-fou décisif. La spécification a hésité entre `processLocally` et un objet
  // `options`, et un navigateur qui ignore la consigne enverrait l'audio à ses
  // serveurs sans rien signaler. On relit donc la valeur : si elle n'a pas été
  // retenue, on renonce à écouter.
  if (reconnaissance.processLocally !== true) return null

  let finales = ''
  let arretDemande = false

  reconnaissance.onresult = (evenement) => {
    let provisoire = ''
    for (let i = evenement.resultIndex; i < evenement.results.length; i += 1) {
      const resultat = evenement.results[i]
      const alternative = resultat?.[0]
      if (!resultat || !alternative) continue
      if (resultat.isFinal) finales += alternative.transcript
      else provisoire += alternative.transcript
    }
    rappels.surTexte(finales, provisoire)
  }

  reconnaissance.onerror = (evenement) => {
    // `aborted` est ce que produit notre propre arrêt : ce n'est pas une erreur.
    if (evenement.error === 'aborted' && arretDemande) return
    rappels.surErreur(messageErreur(evenement.error))
  }

  reconnaissance.onend = () => rappels.surFin()

  try {
    reconnaissance.start()
  } catch {
    return null
  }

  return {
    arreter: () => {
      arretDemande = true
      try {
        reconnaissance.stop()
      } catch {
        /* déjà arrêtée */
      }
    },
  }
}

/** §7 : dire ce qui s'est passé et quoi faire. Jamais un code d'erreur brut. */
export function messageErreur(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return "Le micro n'est pas autorisé. Autorisez-le dans les réglages du navigateur, ou utilisez le micro de votre clavier."
    case 'audio-capture':
      return "Aucun micro détecté sur cet appareil. Vous pouvez écrire la note au clavier."
    case 'no-speech':
      return "Rien n'a été entendu. Réessayez en parlant plus près du micro."
    case 'language-not-supported':
      return "Le français n'est pas disponible pour la dictée locale sur cet appareil."
    case 'network':
      // Ne devrait pas arriver en mode local : si cela se produit, on préfère
      // s'arrêter et le dire plutôt que de laisser filer l'audio.
      return 'La dictée a tenté de passer par le réseau. Elle a été interrompue.'
    case 'aborted':
      return 'Dictée interrompue.'
    default:
      return "La dictée s'est arrêtée. Vous pouvez réessayer ou écrire au clavier."
  }
}

/** Recolle le texte dicté à celui déjà présent, sans coller les mots entre eux. */
export function joindreTexte(base: string, ajout: string): string {
  const propre = ajout.trimStart()
  if (propre === '') return base
  if (base === '') return propre
  return /\s$/.test(base) ? base + propre : `${base} ${propre}`
}
