// `defineConfig` vient de vitest/config (et non de vite) : c'est ce qui rend la
// section `test` ci-dessous typée, sans avoir à maintenir un second fichier de
// configuration où les plugins finiraient par diverger.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Les icônes vivent dans `public/` et gardent donc une URL fixe : le manifeste
 * et les balises de `index.html` les désignent par leur nom, elles ne peuvent
 * pas recevoir d'empreinte comme le reste du bundle.
 *
 * Un navigateur qui en tient une copie n'a alors aucune raison de la redemander,
 * et l'icône posée sur l'écran d'accueil reste celle de l'installation — Android
 * la capture une fois et ne la relit jamais. Changer le dessin ne changeait rien.
 *
 * On calcule donc une empreinte du contenu réel des icônes et on l'ajoute en
 * paramètre. Le dessin change, l'URL change, l'installation reprend la neuve.
 */
const ICONES = [
  'icone-192.png',
  'icone-512.png',
  'icone-maskable-512.png',
  'apple-touch-icon.png',
  'favicon-32.png',
  'favicon-16.png',
]

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url))

function empreinteDesIcones(): string {
  const empreinte = createHash('sha256')
  for (const nom of ICONES) {
    try {
      empreinte.update(readFileSync(PUBLIC + nom))
    } catch {
      // Icône pas encore générée : `npm run icones` ne doit pas être un
      // prérequis pour démarrer le serveur de développement.
      empreinte.update(nom)
    }
  }
  return empreinte.digest('hex').slice(0, 8)
}

const VERSION_ICONES = empreinteDesIcones()

/** Ajoute l'empreinte aux icônes déclarées dans `index.html`. */
function versionnerLesIcones(): Plugin {
  return {
    name: 'maisonnee:version-des-icones',
    transformIndexHtml(html) {
      return html.replace(
        /(href=")\/(favicon-16\.png|favicon-32\.png|apple-touch-icon\.png)(")/g,
        `$1/$2?v=${VERSION_ICONES}$3`,
      )
    },
  }
}

// Nom d'hôte public du tunnel (Cloudflare, ngrok…), s'il y en a un. Il ne sert plus
// qu'au rechargement à chaud : le websocket tenterait sinon ws://…:5173 alors que le
// tunnel parle wss sur 443, et le HMR resterait muet.
const hoteTunnel = process.env.HOTE_TUNNEL?.trim()

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    versionnerLesIcones(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon-32.png', 'favicon-16.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Maisonnée',
        short_name: 'Maisonnée',
        description: 'Suivi et écrits professionnels pour assistante familiale',
        lang: 'fr',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#FAF8F5',
        theme_color: '#FAF8F5',
        icons: [
          { src: `/icone-192.png?v=${VERSION_ICONES}`, sizes: '192x192', type: 'image/png' },
          { src: `/icone-512.png?v=${VERSION_ICONES}`, sizes: '512x512', type: 'image/png' },
          {
            src: `/icone-maskable-512.png?v=${VERSION_ICONES}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Tout le nécessaire au fonctionnement hors ligne (§2). Les polices sont
        // auto-hébergées, donc précachées comme le reste du bundle.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
        navigateFallback: '/index.html',
        // Sans cette exclusion, une requête vers la micro-API se verrait répondre
        // index.html par le service worker : la synchronisation et la génération
        // de rapport échoueraient avec un message incompréhensible.
        navigateFallbackDenylist: [/^\/api\//],
        // Le `?v=` posé sur les icônes ne doit pas les faire manquer le
        // précache : sans cela, hors ligne, elles partiraient sur le réseau.
        ignoreURLParametersMatching: [/^v$/],
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        // Activé pour que le manifeste existe aussi en développement : sans lui,
        // installer l'application depuis un tunnel donne une icône de repli, et
        // c'est en développement qu'on teste sur téléphone.
        // Le service worker de développement ne précache rien ; le rechargement
        // à chaud a été vérifié après l'avoir activé, pas supposé intact.
        enabled: true,
        type: 'module',
        navigateFallback: 'index.html',
        suppressWarnings: true,
      },
    }),
  ],

  server: {
    host: true,
    port: 5173,
    strictPort: true,
    // Aucune restriction de domaine : le serveur de développement accepte n'importe
    // quel `Host`, ce qui évite de rééditer la configuration à chaque changement
    // d'URL de tunnel. Le compromis est connu et assumé — un site malveillant que
    // l'on visiterait pourrait faire dialoguer le navigateur avec ce serveur (DNS
    // rebinding). Il n'expose que le code source et le jeu de démonstration, jamais
    // de notes réelles, et il ne tourne qu'en développement : l'image de production
    // est servie par Caddy, qui n'a pas ce mode.
    allowedHosts: true,
    // La micro-API est servie en même origine, sous /api : le front n'a donc
    // jamais d'URL externe à connaître, la CSP garde `connect-src 'self'` et il
    // n'y a aucune question de CORS. Le service `api` tourne sous le profil
    // `backend` ; sans lui, /api répond une erreur claire.
    proxy: {
      '/api': { target: 'http://api:8787', changeOrigin: true },
    },
    ...(hoteTunnel ? { hmr: { protocol: 'wss', host: hoteTunnel, clientPort: 443 } } : {}),
    // `usePolling` n'est PAS activé par défaut : il coûte du CPU en continu.
    // Si le rechargement à chaud ne passe pas à travers le volume monté sur votre
    // système de fichiers, décommenter et relancer (§3.1 — vérifier, pas supposer).
    // watch: { usePolling: true, interval: 300 },
  },

  build: {
    // Le rapport généré et les notes ne sont jamais volumineux : pas de découpage
    // manuel à prévoir. On garde des sourcemaps pour pouvoir diagnostiquer sur le
    // téléphone de l'utilisatrice sans deviner.
    sourcemap: true,
  },

  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/tests/setup.ts'],
  },
})
