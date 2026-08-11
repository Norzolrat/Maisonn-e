import type { Enfant } from '../db/types'

/**
 * Pseudonymisation — §6.3. Module critique.
 *
 * Appelé sans exception avant tout appel réseau vers l'IA. Rien ne doit pouvoir
 * atteindre le réseau sans être passé par `masquer`, et le remplacement inverse
 * s'applique **localement**, sur la réponse reçue.
 *
 * Ce module est un filet, pas une garantie : il ne masque que les valeurs qu'il
 * connaît. Un prénom de frère ou un nom de voisin écrits en texte libre dans une
 * note passeront. D'où la liste de termes libres par enfant, et surtout l'écran
 * d'aperçu du §5.4 qui montre la charge utile réelle avant l'envoi.
 *
 * Le filet s'est resserré avec la fiche : tant qu'elle portait le référent ASE,
 * le service placeur, l'établissement, le médecin et le contact, ces cinq
 * valeurs alimentaient le masquage sans que personne ait à les saisir deux fois.
 * La fiche réduite à l'identité (§5.2) ne les connaît plus, et la seule valeur
 * que le modèle fournit encore est le prénom. Tout le reste passe désormais par
 * `termesLibres` — qui devient le mécanisme principal, et non plus l'appoint.
 */

export type Table = Map<string, string>

export type Masquage = {
  texte: string
  table: Table
}

/** Longueur en dessous de laquelle on refuse de masquer. */
const LONGUEUR_MINIMALE = 2

type Aiguille = {
  /** La valeur telle qu'elle sera cherchée : pliée, en minuscules. */
  pliee: string
  /** La valeur d'origine, pour signaler une fuite en clair. */
  origine: string
  /**
   * Ce que le démasquage remet à la place du jeton. Volontairement distinct de
   * `origine` : « Lucas », « Lucas B » et « Lucas B. » partagent le jeton
   * `[ENFANT]`, et le rapport doit toujours dire « Lucas » — sinon l'initiale se
   * retrouverait à chaque phrase, selon la variante rencontrée en premier.
   */
  restitution: string
  jeton: string
}

/**
 * Réduit un caractère à sa forme comparable : minuscule, sans accent, et
 * toujours **un seul caractère**, pour que les indices restent alignés sur le
 * texte d'origine et que le remplacement retombe au bon endroit.
 */
function plierCaractere(caractere: string): string {
  const sansAccent = caractere.normalize('NFD').replace(/[̀-ͯ]/g, '')
  const base = sansAccent.length > 0 ? sansAccent[0] : caractere
  return (base ?? caractere).toLowerCase()
}

export function plier(texte: string): string[] {
  return [...texte].map(plierCaractere)
}

const ALPHANUMERIQUE = /[\p{L}\p{N}]/u

function estFrontiere(caractere: string | undefined): boolean {
  return caractere === undefined || !ALPHANUMERIQUE.test(caractere)
}

/**
 * Construit la liste des valeurs à masquer pour un enfant.
 *
 * L'initiale du nom n'est **pas** masquée seule : une lettre isolée se retrouve
 * partout dans un texte français, et la masquer détruirait la note au lieu de la
 * protéger. Elle l'est en revanche accolée au prénom, la forme sous laquelle elle
 * apparaît réellement (« Lucas B. »).
 */
export function aiguillesPour(enfant: Enfant, termesLibres: readonly string[] = []): Aiguille[] {
  const brutes: Array<{ valeur: string | undefined; jeton: string; restitution?: string }> = [
    { valeur: `${enfant.prenom} ${enfant.initialeNom}.`, jeton: '[ENFANT]', restitution: enfant.prenom },
    { valeur: `${enfant.prenom} ${enfant.initialeNom}`, jeton: '[ENFANT]', restitution: enfant.prenom },
    { valeur: enfant.prenom, jeton: '[ENFANT]', restitution: enfant.prenom },
    ...termesLibres.map((valeur, index) => ({ valeur, jeton: `[AUTRE_${index + 1}]` })),
  ]

  const aiguilles: Aiguille[] = []
  const dejaVues = new Set<string>()

  for (const { valeur, jeton, restitution } of brutes) {
    if (!valeur) continue
    const origine = valeur.trim()
    const pliee = plier(origine).join('')
    if (pliee.length < LONGUEUR_MINIMALE || dejaVues.has(pliee)) continue
    dejaVues.add(pliee)
    aiguilles.push({ pliee, origine, restitution: restitution ?? origine, jeton })
  }

  // Les plus longues d'abord : sans quoi « Lucas » masquerait le début de
  // « Lucas B. » et laisserait l'initiale en clair.
  return aiguilles.sort((a, b) => b.pliee.length - a.pliee.length)
}

/**
 * Masque en une seule passe. Deux passes successives rouvriraient une faille :
 * un enfant prénommé « Sante » verrait son jeton `[ENFANT]` re-parcouru et
 * re-remplacé par la passe suivante.
 */
export function masquerAvec(texte: string, aiguilles: readonly Aiguille[]): Masquage {
  const points = [...texte]
  const plie = points.map(plierCaractere)
  const morceaux: string[] = []
  const table: Table = new Map()

  let i = 0
  while (i < points.length) {
    let trouvee: Aiguille | undefined

    for (const aiguille of aiguilles) {
      const fin = i + aiguille.pliee.length
      if (fin > plie.length) continue
      if (plie.slice(i, fin).join('') !== aiguille.pliee) continue
      // Frontières de mot : « Léa » ne doit pas masquer le début de « Léandre ».
      if (!estFrontiere(plie[i - 1]) || !estFrontiere(plie[fin])) continue
      trouvee = aiguille
      break
    }

    if (trouvee) {
      morceaux.push(trouvee.jeton)
      table.set(trouvee.jeton, trouvee.restitution)
      i += trouvee.pliee.length
    } else {
      morceaux.push(points[i] ?? '')
      i += 1
    }
  }

  return { texte: morceaux.join(''), table }
}

export function masquer(
  texte: string,
  enfant: Enfant,
  termesLibres: readonly string[] = [],
): Masquage {
  return masquerAvec(texte, aiguillesPour(enfant, termesLibres))
}

/** Remplacement inverse. S'applique **localement**, sur la réponse reçue (§6.3). */
export function demasquer(texte: string, table: Table): string {
  let resultat = texte
  // Les jetons les plus longs d'abord : `[AUTRE_1]` ne doit pas être entamé par
  // un hypothétique `[AUTRE_11]`.
  const jetons = [...table.keys()].sort((a, b) => b.length - a.length)
  for (const jeton of jetons) {
    const valeur = table.get(jeton)
    if (valeur === undefined) continue
    resultat = resultat.split(jeton).join(valeur)
  }
  return resultat
}

/**
 * Table complète des jetons d'un enfant, indépendamment de ce que les notes
 * contiennent.
 *
 * Indispensable : la consigne donnée au modèle l'invite à écrire `[ENFANT]` pour
 * désigner l'enfant, y compris quand aucune note ne le nomme — ce qui est le cas
 * courant, une assistante familiale n'écrivant pas le prénom à chaque ligne. Sans
 * cette table, le rapport rendu afficherait « [ENFANT] » en toutes lettres.
 */
export function tableDe(enfant: Enfant, termesLibres: readonly string[] = []): Table {
  const table: Table = new Map()
  for (const aiguille of aiguillesPour(enfant, termesLibres)) {
    if (!table.has(aiguille.jeton)) table.set(aiguille.jeton, aiguille.restitution)
  }
  return table
}

/** Fusionne les tables de plusieurs masquages en une seule. */
export function fusionnerTables(tables: readonly Table[]): Table {
  const fusion: Table = new Map()
  for (const table of tables) {
    for (const [jeton, valeur] of table) fusion.set(jeton, valeur)
  }
  return fusion
}

/**
 * Dernier verrou avant l'envoi. Rend la liste des valeurs identifiantes encore
 * présentes dans la charge utile. Doit toujours être vide : c'est ce que vérifie
 * le test du §6.3.
 */
export function fuitesRestantes(
  charge: string,
  enfant: Enfant,
  termesLibres: readonly string[] = [],
): string[] {
  const plieCharge = plier(charge).join('')
  return aiguillesPour(enfant, termesLibres)
    .filter((aiguille) => plieCharge.includes(aiguille.pliee))
    .map((aiguille) => aiguille.origine)
}
