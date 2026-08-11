import { MOTS } from './mots'

/**
 * La phrase secrète — §6.1.
 *
 * Elle n'est plus choisie mais **tirée au sort**, au moment où les données
 * partent en ligne pour la première fois. Une phrase inventée par un humain est
 * ce qui casse en pratique la promesse du §2 : le serveur ne peut rien lire, à
 * condition que la clé ne soit pas devinable. On ne laisse donc plus le choix.
 *
 * Elle est aussi **l'identité du compte** : à elle seule, sur un appareil qui ne
 * sait rien, elle redonne accès au miroir chiffré. C'est ce qui rend la
 * récupération possible sans que le serveur détienne quoi que ce soit — mais
 * c'est aussi pourquoi elle ne peut pas être réinitialisée.
 */

/** Sept mots de la liste de 512 : 9 bits chacun, 63 bits en tout. */
export const NOMBRE_DE_MOTS = 7

/**
 * Tire un entier dans `[0, borne[` sans biais.
 *
 * Un simple modulo favoriserait les premiers indices, la plage d'un octet
 * n'étant pas un multiple de la taille de la liste. On rejette donc les valeurs
 * de la queue incomplète plutôt que de les replier.
 */
function indexAleatoire(borne: number, hasard = crypto): number {
  const plafond = Math.floor(65536 / borne) * borne
  const tampon = new Uint16Array(1)
  let tirage = 0
  do {
    hasard.getRandomValues(tampon)
    tirage = tampon[0] ?? 0
  } while (tirage >= plafond)
  return tirage % borne
}

/**
 * Une phrase neuve. Les répétitions ne sont pas évitées : les interdire
 * retirerait de l'entropie au lieu d'en ajouter, et « galet galet » est aussi
 * légitime qu'un autre tirage.
 */
export function genererPhrase(hasard = crypto): string {
  const mots: string[] = []
  for (let i = 0; i < NOMBRE_DE_MOTS; i += 1) {
    mots.push(MOTS[indexAleatoire(MOTS.length, hasard)] ?? '')
  }
  return mots.join(' ')
}

/**
 * Forme comparable d'une phrase saisie à la main.
 *
 * Elle est recopiée depuis un bout de papier, souvent sur le clavier d'un
 * téléphone : on absorbe la casse, les espaces en trop, les retours à la ligne
 * et les accents ajoutés par une correction automatique. Sans cela, une phrase
 * juste échouerait sur un détail que rien à l'écran n'expliquerait.
 */
export function normaliserPhrase(saisie: string): string {
  return saisie
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((mot) => mot !== '')
    .join(' ')
}

/**
 * La phrase a-t-elle la forme attendue ? Ce n'est pas une vérification du
 * secret — seul le déchiffrement peut trancher — mais de quoi dire « il manque
 * un mot » avant de lancer une dérivation de trois cent mille itérations.
 */
export function formeValide(saisie: string): boolean {
  const mots = normaliserPhrase(saisie).split(' ').filter((mot) => mot !== '')
  return mots.length === NOMBRE_DE_MOTS && mots.every((mot) => MOTS.includes(mot))
}
