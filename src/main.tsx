import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import AppErrorBoundary from "./components/AppErrorBoundary";
import { reloadForNewBuild } from "./lib/stale-build";
import { installStorageGuard } from "./lib/storage-space";
import { installSheetGestures } from "./lib/touch-gestures";
import "@fontsource/schibsted-grotesk/latin-400.css";
import "@fontsource/schibsted-grotesk/latin-500.css";
import "@fontsource/schibsted-grotesk/latin-600.css";
import "@fontsource/schibsted-grotesk/latin-700.css";
import "@fontsource/schibsted-grotesk/latin-800.css";
// A ordem importa: cada ficheiro pode corrigir os anteriores.
import "./estilos/01-base.css";
import "./estilos/02-paineis.css";
import "./estilos/03-jogos.css";
import "./estilos/04-agentes.css";
import "./estilos/05-apostas.css";
import "./estilos/06-responsivo.css";
import "./estilos/07-raio-x.css";
import "./estilos/08-utilitarios.css";
import "./estilos/09-conselho.css";
import "./estilos/10-vistas.css";
import "./estilos/11-desafio.css";
import "./estilos/12-simulador.css";
import "./estilos/13-acabamentos.css";
import "./styles-tipster.css";
import "./styles-boletim.css";
import "./styles-jogo.css";
import "./styles-preferencias.css";
import "./styles-marca.css";
import "./styles-conversa.css";
import "./styles-iphone.css";
import "./styles-alinhamento.css";
import "./styles-paginas.css";
import "./styles-codigo.css";
import "./styles-telemovel.css";

installStorageGuard();
installSheetGestures();

// Uma versão nova apagou os ficheiros desta: recarrega em vez de falhar.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadForNewBuild()) event.preventDefault();
});

// Polyfill AbortSignal.timeout for iOS Safari < 16.4
if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout !== "function") {
  Object.defineProperty(AbortSignal, "timeout", {
    configurable: true,
    writable: true,
    value(ms: number) {
      const controller = new AbortController();
      window.setTimeout(() => controller.abort(), ms);
      return controller.signal;
    },
  });
}

async function clearServiceWorkersAndReload(): Promise<void> {
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // Ignore cleanup failures
  }
  window.location.reload();
}

function renderFatalFallback(container: HTMLElement, message: string): void {
  container.textContent = "";
  const wrap = document.createElement("div");
  wrap.className = "access-gate";
  const card = document.createElement("div");
  card.className = "access-card";
  const heading = document.createElement("h1");
  heading.textContent = "Erro ao abrir a aplicação";
  const body = document.createElement("p");
  body.className = "access-muted";
  body.textContent = message;
  const actions = document.createElement("div");
  actions.className = "access-form";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "primary-btn";
  button.textContent = "Recarregar";
  button.addEventListener("click", () => window.location.reload());
  actions.appendChild(button);
  card.append(heading, body, actions);
  wrap.appendChild(card);
  container.appendChild(wrap);
}

// Recover any iPhone/browser stuck on an older dev/precache Service Worker holding stale HTML
if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  if (import.meta.env.DEV) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
    if ("caches" in window) {
      void window.caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => k.includes("workbox-precache"))
              .map((k) => window.caches.delete(k))
          )
        )
        .catch(() => undefined);
    }
  } else {
    try {
      registerSW({
        immediate: false,
        onRegisterError: () => {
          // Non-fatal in private browsing or restricted WebViews
        },
      });
    } catch {
      // Ignore SW registration errors on restricted iOS WebViews
    }
  }
}

const rootElement = document.getElementById("root");
if (rootElement) {
  try {
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>
        <AppErrorBoundary fullscreen onResetApp={() => void clearServiceWorkersAndReload()}>
          <App />
        </AppErrorBoundary>
      </React.StrictMode>
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha ao montar interface.";
    renderFatalFallback(rootElement, msg);
  }
}
