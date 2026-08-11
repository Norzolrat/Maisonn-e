// `defineConfig` vient de vitest/config (et non de vite) : c'est ce qui rend la
// section `test` ci-dessous typée, sans avoir à maintenir un second fichier de
// configuration où les plugins finiraient par diverger.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Nom d'hôte public du tunnel (Cloudflare, ngrok…), s'il y en a un. Il ne sert plus
// qu'au rechargement à chaud : le websocket tenterait sinon ws://…:5173 alors que le
// tunnel parle wss sur 443, et le HMR resterait muet.
const hoteTunnel = process.env.HOTE_TUNNEL?.trim()

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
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
          { src: '/icone-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icone-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icone-maskable-512.png',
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
