import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  // O texto do ecrã passa por src/pt antes de ser escrito: ver src/pt/texto.ts.
  resolve: { alias: { "@pt": fileURLToPath(new URL("./src/pt", import.meta.url)) } },
  // Em desenvolvimento, para as traduções novas aparecerem sem limpar a cache.
  optimizeDeps: { exclude: ["@pt/jsx-runtime", "@pt/jsx-dev-runtime"] },
  plugins: [
    react({ jsxImportSource: "@pt" }),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["icon.svg", "aviso-96.png", "apple-touch-icon.png", "pwa-192x192.png", "pwa-512x512.png"],
      manifest: {
        id: "/",
        lang: "pt-PT",
        name: "Marb0r0Bets — Inteligência Desportiva",
        short_name: "Marb0r0Bets",
        description:
          "Plataforma de inteligência desportiva com modelos Dixon-Coles, conselho de agentes e controlo da banca.",
        theme_color: "#231a13",
        background_color: "#ece4d6",
        display: "standalone",
        start_url: "/",
        scope: "/",
        shortcuts: [
          {
            name: "Prognósticos",
            short_name: "Prognósticos",
            url: "/?pagina=prognosticos",
            icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
          },
          {
            name: "Jogos de hoje",
            short_name: "Jogos",
            url: "/?pagina=jogos",
            icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
          },
          {
            name: "As minhas apostas",
            short_name: "Apostas",
            url: "/?pagina=apostas",
            icons: [{ src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" }],
          },
        ],
        icons: [
          {
            src: "/pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // Precache only core shell assets; lazy feature chunks and heavy charts cache on demand.
        globPatterns: ["**/*.{css,ico,svg,woff,woff2}"],
        globIgnores: ["**/CartesianChart*", "**/IntelligenceHub*", "**/SlotsBetclic*"],
        importScripts: ["/sw-avisos.js"],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // A página vem sempre da rede; se ela demorar ou faltar, abre a última que funcionou.
            urlPattern: ({ request, url, sameOrigin }) => sameOrigin && request.mode === "navigate" && !url.pathname.startsWith("/api/"),
            handler: "NetworkFirst",
            options: {
              cacheName: "app-pagina",
              networkTimeoutSeconds: 3,
              plugins: [{ cacheKeyWillBeUsed: async () => "/" }],
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Os ficheiros trazem o conteúdo no nome: uma vez guardados não mudam.
            urlPattern: /\/assets\/.*\.js$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "app-js-runtime-cache",
              expiration: {
                maxEntries: 120,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /\/(?:assets|emblemas)\/.*\.(?:png|jpg|jpeg|webp)$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "app-images-cache",
              expiration: {
                maxEntries: 400,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "gstatic-fonts-cache",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  build: {
    target: ["es2020", "safari14"],
    cssTarget: ["chrome90", "safari14"],
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react-dom") || id.includes("node_modules/react/")) {
            return "vendor-react";
          }
          if (id.includes("node_modules/lucide-react")) {
            return "vendor-icons";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
  },
});