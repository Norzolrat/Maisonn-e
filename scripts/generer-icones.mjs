// Génère les icônes de l'application à partir de `assets/logo.png`.
//
//   docker compose exec web npm run icones
//
// L'original est une maison sur **fond transparent**, au milieu d'une large
// marge vide : posé tel quel sur un écran d'accueil, le dessin serait minuscule.
// On recadre donc sur la boîte englobante mesurée, puis on recompose une marge
// choisie selon l'usage — nettement plus large pour l'icône maskable, qu'Android
// rogne en cercle.
//
// `sharp` est une dépendance de développement, jamais embarquée dans le bundle.
// Le générateur précédent écrivait les PNG à la main avec zlib, ce qui suffisait
// pour six rectangles ; recadrer et rééchantillonner un dessin ne se fait pas
// raisonnablement à la main.

import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = join(RACINE, 'assets', 'logo.png')
const SORTIE = join(RACINE, 'public')

/**
 * La marque ne va **pas** dans `public/`, contrairement aux icônes.
 *
 * Un fichier de `public/` est servi tel quel, à une URL fixe : le navigateur qui
 * en tient une copie continue de l'afficher, et changer le dessin ne change rien
 * à l'écran. Importée depuis le code, elle reçoit une empreinte dans son nom à
 * chaque build — une autre image est une autre URL, qu'aucun cache ne peut avoir.
 *
 * Les icônes, elles, doivent garder une URL fixe : le manifeste et les balises
 * de `index.html` les désignent par leur nom.
 */
const SORTIE_MARQUE = join(RACINE, 'src', 'ui')

/**
 * Fond des icônes. Il vaut le crème dont la maison est remplie : l'icône se lit
 * alors comme une seule forme, son contour sombre et ses barres colorées posés
 * sur un aplat continu, plutôt que comme un dessin collé sur une plaque.
 *
 * Les icônes en ont besoin — iOS compose les siennes sur du noir, et Android
 * rogne la maskable en cercle : une transparence y ferait apparaître un fond
 * subi. La marque affichée dans l'application, elle, garde la sienne.
 */
const FOND = { r: 0xf9, g: 0xf6, b: 0xf1 }

/** Boîte opaque du dessin dans l'original, mesurée, contour sombre compris. */
const CADRE = { left: 325, top: 42, width: 887, height: 925 }

/**
 * @param {number} cote      côté de l'image finale, en pixels
 * @param {number} occupation part du côté qu'occupe le dessin (0–1)
 */
async function composer(cote, occupation) {
  const cible = Math.round(cote * occupation)
  const dessin = await sharp(SOURCE)
    .extract(CADRE)
    // `inside` conserve les proportions : le dessin est plus haut que large.
    .resize(cible, cible, { fit: 'inside' })
    .toBuffer()

  return sharp({
    create: { width: cote, height: cote, channels: 3, background: FOND },
  })
    .composite([{ input: dessin, gravity: 'centre' }])
    // Palette indexée : le dessin est à plat, une centaine de couleurs suffisent
    // et le fichier fond de plus de moitié. Le rendu est vérifié à l'œil.
    .png({ compressionLevel: 9, palette: true, colours: 128, dither: 0 })
    .toBuffer()
}

/**
 * La marque affichée dans l'interface : le dessin seul, **fond transparent**.
 *
 * Contrairement aux icônes, elle n'a aucune raison d'être posée sur une plaque :
 * la maison est déjà une forme fermée, et sa silhouette suffit. Sans plaque, il
 * n'y a plus ni marge ni coin à arrondir, et elle se pose aussi bien sur le
 * papier clair que sur le fond sombre — son remplissage crème ressort des deux.
 *
 * @param {number} hauteur hauteur de l'image finale, en pixels
 */
async function composerMarque(hauteur) {
  const largeur = Math.round(hauteur * (CADRE.width / CADRE.height))

  return {
    largeur,
    hauteur,
    donnees: await sharp(SOURCE)
      .extract(CADRE)
      .resize(largeur, hauteur, { fit: 'fill' })
      // Palette indexée comme les icônes : PNG8 sait porter la transparence, et
      // le dessin est à plat. Sans elle le fichier pesait vingt fois plus.
      .png({ compressionLevel: 9, palette: true, colours: 128, dither: 0 })
      .toBuffer(),
  }
}

mkdirSync(SORTIE, { recursive: true })

/**
 * La part du côté qu'occupe le dessin, par usage. Seule la première de ces
 * marges est imposée : les autres sont réglées au plus large.
 */
const fichiers = [
  // Maskable : Android la rogne selon le lanceur et ne garantit que le cercle
  // inscrit à 80 %. Un dessin centré n'y tient en entier que si son côté vaut
  // 0,8 / √2 ≈ 0,57 — la marge n'est donc pas un choix, ce qui dépasse est
  // coupé. On reste juste au-dessus, la maison ayant ses propres coins abattus
  // par la pente du toit.
  ['icone-maskable-512.png', 512, 0.6],
  // Affichées telles quelles : rien ne les rogne, le dessin va au bord. Ce qui
  // reste de crème dans les angles est la pente du toit, pas une marge.
  ['icone-512.png', 512, 0.98],
  ['icone-192.png', 192, 0.98],
  // iOS arrondit les angles de la sienne : de quoi ne pas y faire mordre le
  // dessin, sans plus.
  ['apple-touch-icon.png', 180, 0.9],
  // Favicon : quelques pixels de côté, chacun compte.
  ['favicon-32.png', 32, 1],
  ['favicon-16.png', 16, 1],
]

for (const [nom, cote, occupation] of fichiers) {
  const donnees = await composer(cote, occupation)
  await sharp(donnees).toFile(join(SORTIE, nom))
  console.log(`public/${nom}  ${cote}×${cote}  (${donnees.length} octets)`)
}

// La marque n'est pas une icône : elle n'a pas à tenir dans un carré. Rendue en
// 256 de haut pour rester nette sur un écran à forte densité, affichée bien plus
// petite — les dimensions à poser sur la balise sont celles annoncées ici.
const marque = await composerMarque(256)
await sharp(marque.donnees).toFile(join(SORTIE_MARQUE, 'logo.png'))
console.log(
  `src/ui/logo.png  ${marque.largeur}×${marque.hauteur}  (${marque.donnees.length} octets)` +
    `  — rapport ${(marque.largeur / marque.hauteur).toFixed(4)}`,
)
