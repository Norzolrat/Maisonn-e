// Génère les icônes de la PWA sans aucune dépendance : zlib suffit à écrire un PNG.
// Ajouter sharp ou canvas pour six rectangles serait payer une chaîne de dépendances
// entière pour rien, et le §2 nous invite à garder la surface aussi petite que possible.
//
//   docker compose exec web npm run icones

import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..')
const SORTIE = join(RACINE, 'public')

// §7 : fond papier, et les six couleurs d'enfant.
const PAPIER = [0xfa, 0xf8, 0xf5]
const COULEURS = [
  [0x2e, 0x6b, 0x5e],
  [0x7a, 0x4a, 0x7c],
  [0xb5, 0x56, 0x3f],
  [0x3b, 0x5f, 0xa8],
  [0x8a, 0x72, 0x20],
  [0x4a, 0x65, 0x72],
]

// L'intercalaire de classeur : six languettes de longueurs inégales.
const LONGUEURS = [1, 0.72, 0.9, 0.62, 0.97, 0.78]

// ── Écriture PNG ──────────────────────────────────────────────────────────────

const TABLE_CRC = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const octet of buf) c = TABLE_CRC[(c ^ octet) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, donnees) {
  const longueur = Buffer.alloc(4)
  longueur.writeUInt32BE(donnees.length)
  const corps = Buffer.concat([Buffer.from(type, 'ascii'), donnees])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(corps))
  return Buffer.concat([longueur, corps, crc])
}

/** `pixels` : Buffer RGB de taille cote * cote * 3. */
function encoderPNG(cote, pixels) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(cote, 0)
  ihdr.writeUInt32BE(cote, 4)
  ihdr[8] = 8 // 8 bits par canal
  ihdr[9] = 2 // couleur vraie, sans alpha
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filtrage
  ihdr[12] = 0 // pas d'entrelacement

  // Chaque ligne est préfixée de son octet de filtre (0 = aucun).
  const brut = Buffer.alloc(cote * (cote * 3 + 1))
  for (let y = 0; y < cote; y++) {
    const depuis = y * cote * 3
    brut[y * (cote * 3 + 1)] = 0
    pixels.copy(brut, y * (cote * 3 + 1) + 1, depuis, depuis + cote * 3)
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(brut, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ── Dessin ────────────────────────────────────────────────────────────────────

function dessiner(cote, marge) {
  const pixels = Buffer.alloc(cote * cote * 3)
  for (let i = 0; i < cote * cote; i++) {
    pixels[i * 3] = PAPIER[0]
    pixels[i * 3 + 1] = PAPIER[1]
    pixels[i * 3 + 2] = PAPIER[2]
  }

  const bord = Math.round(cote * marge)
  const largeur = cote - bord * 2
  const hauteur = cote - bord * 2
  const ecart = Math.max(1, Math.round(hauteur * 0.045))
  const epaisseur = Math.round((hauteur - ecart * 5) / 6)

  COULEURS.forEach((couleur, index) => {
    const y0 = bord + index * (epaisseur + ecart)
    const x1 = bord + Math.round(largeur * LONGUEURS[index])
    for (let y = y0; y < y0 + epaisseur && y < cote; y++) {
      for (let x = bord; x < x1 && x < cote; x++) {
        const p = (y * cote + x) * 3
        pixels[p] = couleur[0]
        pixels[p + 1] = couleur[1]
        pixels[p + 2] = couleur[2]
      }
    }
  })

  return encoderPNG(cote, pixels)
}

function svg() {
  const barres = COULEURS.map((c, i) => {
    const y = 18 + i * 11.5
    const l = 64 * LONGUEURS[i]
    const hex = `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`
    return `  <rect x="18" y="${y}" width="${l.toFixed(1)}" height="8" rx="1.5" fill="${hex}"/>`
  }).join('\n')

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Maisonnée">
  <rect width="100" height="100" rx="18" fill="#FAF8F5"/>
${barres}
</svg>
`
}

// ── Sortie ────────────────────────────────────────────────────────────────────

mkdirSync(SORTIE, { recursive: true })

const fichiers = [
  // Les icônes maskable gardent leur contenu dans la zone sûre centrale (80 %),
  // sans quoi Android rogne le motif.
  ['icone-maskable-512.png', dessiner(512, 0.2)],
  ['icone-512.png', dessiner(512, 0.11)],
  ['icone-192.png', dessiner(192, 0.11)],
  ['apple-touch-icon.png', dessiner(180, 0.11)],
  ['favicon.svg', Buffer.from(svg(), 'utf8')],
]

for (const [nom, contenu] of fichiers) {
  writeFileSync(join(SORTIE, nom), contenu)
  console.log(`public/${nom}  (${contenu.length} octets)`)
}
