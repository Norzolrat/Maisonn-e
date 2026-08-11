// Génère les icônes de l'application à partir de `assets/logo.png`.
//
//   docker compose exec web npm run icones
//
// L'original porte près de 70 % de marge vide : posé tel quel sur un écran
// d'accueil, le dessin serait minuscule. On recadre donc sur la boîte englobante
// mesurée, puis on recompose une marge choisie selon l'usage — nettement plus
// large pour l'icône maskable, qu'Android rogne en cercle.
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

/** Couleur de fond du logo d'origine. Réutilisée telle quelle : recomposer sur
 *  le `--papier` de l'application laisserait une couture visible. */
const FOND = { r: 0xf9, g: 0xf6, b: 0xf1 }

/** Boîte du dessin dans l'original, mesurée, avec un léger débord. */
const CADRE = { left: 295, top: 231, width: 666, height: 766 }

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

mkdirSync(SORTIE, { recursive: true })

const fichiers = [
  // Icônes maskable : Android rogne jusqu'à un cercle inscrit. Le dessin reste
  // dans la zone sûre centrale (80 %), avec de la marge pour ne pas frôler.
  ['icone-maskable-512.png', 512, 0.6],
  ['icone-512.png', 512, 0.82],
  ['icone-192.png', 192, 0.82],
  ['apple-touch-icon.png', 180, 0.82],
  // Favicon : deux tailles fixes, car les navigateurs les affichent tel quel.
  ['favicon-32.png', 32, 0.94],
  ['favicon-16.png', 16, 0.94],
  // Marque affichée dans l'interface.
  ['logo.png', 128, 0.94],
]

for (const [nom, cote, occupation] of fichiers) {
  const donnees = await composer(cote, occupation)
  await sharp(donnees).toFile(join(SORTIE, nom))
  console.log(`public/${nom}  ${cote}×${cote}  (${donnees.length} octets)`)
}
