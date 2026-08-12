/**
 * Chiffrement client — §2 et §6.1.
 *
 * Le serveur ne doit jamais pouvoir lire les données. Tout ce qui part sur le
 * réseau est chiffré ici, en AES-GCM, avec une clé dérivée d'une phrase secrète
 * qui, elle, ne quitte jamais l'appareil.
 *
 * **Une seule phrase, trois valeurs dérivées.** Le serveur a besoin d'un secret
 * pour authentifier, mais la phrase ne doit pas lui parvenir. On dérive donc un
 * secret maître par PBKDF2, puis trois valeurs distinctes par HKDF : une clé qui
 * chiffre et ne sort jamais, un secret qui authentifie, et un identifiant qui
 * désigne le compte parmi ceux du serveur. Ce dernier n'ouvre rien par lui-même :
 * il dit seulement à qui parler. Aucun des trois ne permet de remonter à la
 * phrase, ni de retrouver les deux autres.
 *
 * **Phrase oubliée : les données sont irrécupérables.** Il n'existe aucune
 * récupération, par construction — c'est le prix du serveur aveugle. L'interface
 * doit le dire au moment où la phrase est créée, et proposer une sauvegarde.
 */

/** Le §6.1 impose au moins 300 000 itérations. */
export const ITERATIONS = 300_000
const LONGUEUR_SEL = 16
const LONGUEUR_IV = 12

// Séparateurs de domaine HKDF. Ils portent l'ancien nom de l'application et
// doivent le garder : les changer changerait toutes les clés dérivées, donc
// rendrait illisible chaque note déjà chiffrée et invaliderait le compte.
const INFO_CHIFFREMENT = 'cahier:chiffrement:v1'
const INFO_AUTHENTIFICATION = 'cahier:authentification:v1'
const INFO_IDENTIFIANT = 'cahier:identifiant:v1'

export type Cles = {
  /** Ne quitte jamais l'appareil. */
  chiffrement: CryptoKey
  /** Seul secret transmis au serveur. Ne permet pas de remonter à la phrase. */
  motDePasseAuth: string
  /**
   * Désigne le compte sur le serveur — plusieurs cohabitent, chacun avec sa
   * phrase (§6.1).
   *
   * Il faut bien que le serveur sache **de quel compte** il s'agit avant de
   * pouvoir vérifier quoi que ce soit : rehacher le secret d'authentification
   * contre chaque compte de la base coûterait deux cent mille itérations par
   * ligne. Cet identifiant sert donc de clé de recherche, et rien d'autre.
   *
   * Le connaître ne donne aucun accès : c'est le secret d'authentification, dont
   * il est indépendant, qui ouvre la session. Ni l'un ni l'autre ne permet de
   * remonter à la phrase.
   */
  identifiant: string
}

export type Enveloppe = {
  ciphertext: string
  iv: string
}

export function nouveauSel(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(LONGUEUR_SEL))
}

/** Séparateur de domaine du sel. Le changer rendrait tout compte inaccessible. */
const INFO_SEL = 'maisonnee:sel:v1'

/**
 * Le sel, dérivé de la phrase elle-même.
 *
 * Il était tiré au sort et gardé sur l'appareil, ce qui rendait la phrase
 * inutilisable ailleurs : un second appareil n'avait aucun moyen de retrouver le
 * sel du premier, donc aucun moyen de dériver la même clé. La phrase seule ne
 * ramenait rien.
 *
 * Un sel sert à empêcher qu'une table précalculée attaque d'un coup toutes les
 * phrases faibles d'un service. Ici, la phrase est **tirée au sort sur 63 bits**
 * (§6.1) et personne ne peut en choisir une faible : précalculer ne mène nulle
 * part, et le sel n'a plus à être secret. Le rendre déterministe est ce qui fait
 * de la phrase l'identité du compte, but recherché.
 *
 * Les 300 000 itérations de PBKDF2 restent, elles : elles n'ont plus grand-chose
 * à protéger, mais ne coûtent qu'une fraction de seconde une fois par appareil.
 */
export async function selDepuisPhrase(phrase: string): Promise<Uint8Array> {
  const graine = new TextEncoder().encode(`${INFO_SEL}:${phrase.normalize('NFKC')}`)
  const empreinte = await crypto.subtle.digest('SHA-256', graine)
  return new Uint8Array(empreinte).slice(0, LONGUEUR_SEL)
}

export function versBase64(octets: Uint8Array): string {
  let binaire = ''
  for (const octet of octets) binaire += String.fromCharCode(octet)
  return btoa(binaire)
}

export function depuisBase64(texte: string): Uint8Array {
  const binaire = atob(texte)
  const octets = new Uint8Array(binaire.length)
  for (let i = 0; i < binaire.length; i += 1) octets[i] = binaire.charCodeAt(i)
  return octets
}

function versHexa(octets: Uint8Array): string {
  return [...octets].map((o) => o.toString(16).padStart(2, '0')).join('')
}

/**
 * Dérivation complète. Coûteuse par construction : c'est elle qui rend une
 * phrase secrète faible chère à attaquer. Mesurée à 44 ms sous Node ici ; un
 * navigateur de téléphone d'entrée de gamme est bien plus lent, d'où le Web
 * Worker par précaution — voir `derivierCles`.
 */
export async function derivierClesDirectement(phrase: string, sel: Uint8Array): Promise<Cles> {
  const encodeur = new TextEncoder()

  const materiel = await crypto.subtle.importKey(
    'raw',
    encodeur.encode(phrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  )

  const maitre = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: sel as BufferSource, iterations: ITERATIONS, hash: 'SHA-256' },
    materiel,
    256,
  )

  const materielHkdf = await crypto.subtle.importKey('raw', maitre, 'HKDF', false, ['deriveBits', 'deriveKey'])

  const chiffrement = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: sel as BufferSource,
      info: encodeur.encode(INFO_CHIFFREMENT),
    },
    materielHkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )

  const auth = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: sel as BufferSource,
      info: encodeur.encode(INFO_AUTHENTIFICATION),
    },
    materielHkdf,
    256,
  )

  const identifiant = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: sel as BufferSource,
      info: encodeur.encode(INFO_IDENTIFIANT),
    },
    materielHkdf,
    256,
  )

  return {
    chiffrement,
    motDePasseAuth: versHexa(new Uint8Array(auth)),
    identifiant: versHexa(new Uint8Array(identifiant)),
  }
}

/**
 * Même dérivation, hors du thread principal quand c'est possible. Le coût réel
 * dépend beaucoup de l'appareil : quelques dizaines de millisecondes sur une
 * machine de bureau, potentiellement un ordre de grandeur de plus sur un
 * téléphone modeste. Le worker ne coûte rien et évite d'avoir à le parier.
 */
export async function derivierCles(phrase: string, sel: Uint8Array): Promise<Cles> {
  if (typeof Worker === 'undefined') return derivierClesDirectement(phrase, sel)

  try {
    const ouvrier = new Worker(new URL('./crypto.worker.ts', import.meta.url), { type: 'module' })
    try {
      const maitre = await new Promise<ArrayBuffer>((resoudre, rejeter) => {
        ouvrier.onmessage = (evenement: MessageEvent<{ maitre?: ArrayBuffer; erreur?: string }>) => {
          if (evenement.data.maitre) resoudre(evenement.data.maitre)
          else rejeter(new Error(evenement.data.erreur ?? 'dérivation impossible'))
        }
        ouvrier.onerror = () => rejeter(new Error('dérivation impossible'))
        ouvrier.postMessage({ phrase, sel, iterations: ITERATIONS })
      })
      return await clesDepuisMaitre(maitre, sel)
    } finally {
      ouvrier.terminate()
    }
  } catch {
    // Un navigateur sans module worker ne doit pas empêcher de se connecter.
    return derivierClesDirectement(phrase, sel)
  }
}

/** Seconde moitié de la dérivation : rapide, elle reste sur le thread principal. */
export async function clesDepuisMaitre(maitre: ArrayBuffer, sel: Uint8Array): Promise<Cles> {
  const encodeur = new TextEncoder()
  const materielHkdf = await crypto.subtle.importKey('raw', maitre, 'HKDF', false, ['deriveBits', 'deriveKey'])

  const chiffrement = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: sel as BufferSource, info: encodeur.encode(INFO_CHIFFREMENT) },
    materielHkdf,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )

  const auth = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: sel as BufferSource, info: encodeur.encode(INFO_AUTHENTIFICATION) },
    materielHkdf,
    256,
  )

  const identifiant = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: sel as BufferSource, info: encodeur.encode(INFO_IDENTIFIANT) },
    materielHkdf,
    256,
  )

  return {
    chiffrement,
    motDePasseAuth: versHexa(new Uint8Array(auth)),
    identifiant: versHexa(new Uint8Array(identifiant)),
  }
}

/** Chiffre un objet métier. Un IV neuf à chaque fois : ne jamais le réutiliser. */
export async function chiffrer(cle: CryptoKey, valeur: unknown): Promise<Enveloppe> {
  const iv = crypto.getRandomValues(new Uint8Array(LONGUEUR_IV))
  const clair = new TextEncoder().encode(JSON.stringify(valeur))
  const chiffre = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, clair)
  return { ciphertext: versBase64(new Uint8Array(chiffre)), iv: versBase64(iv) }
}

export class ErreurDechiffrement extends Error {}

export async function dechiffrer<T>(cle: CryptoKey, enveloppe: Enveloppe): Promise<T> {
  try {
    const clair = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: depuisBase64(enveloppe.iv) as BufferSource },
      cle,
      depuisBase64(enveloppe.ciphertext) as BufferSource,
    )
    return JSON.parse(new TextDecoder().decode(clair)) as T
  } catch {
    // AES-GCM est authentifié : un échec signifie mauvaise clé ou données
    // altérées. Dans les deux cas, on ne devine pas — on refuse.
    throw new ErreurDechiffrement(
      "Ces données ne correspondent pas à cette phrase secrète, ou ont été altérées.",
    )
  }
}
