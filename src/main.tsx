import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import "./styles.css";
import "./styles-tipster.css";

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

type BoundaryState = {
  hasError: boolean;
  message: string;
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  BoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Erro inesperado ao iniciar a aplicação.";
    return { hasError: true, message };
  }

  override componentDidCatch(error: unknown): void {
    console.error("Marb0r0Bets boot/render error:", error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <main className="access-gate">
          <section className="access-card">
            <h1>Não foi possível abrir a página</h1>
            <p className="access-muted">
              Ocorreu um erro local neste dispositivo ({this.state.message || "erro de arranque"}).
            </p>
            <div className="access-form">
              <button
                type="button"
                className="primary-btn"
                onClick={() => void clearServiceWorkersAndReload()}
              >
                Limpar cache e recarregar
              </button>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById("root");
if (rootElement) {
  try {
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </React.StrictMode>
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha ao montar interface.";
    rootElement.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0a100d;color:#eef4ed;font-family:system-ui,sans-serif;"><div style="max-width:420px;padding:24px;border:1px solid rgba(154,194,146,0.34);border-radius:16px;background:#111914;"><h1 style="margin:0 0 10px;font-size:20px;">Erro ao abrir a aplicação</h1><p style="margin:0 0 16px;color:#9eb0a0;font-size:14px;">' +
      msg.replace(/[<>&"]/g, "") +
      '</p><button onclick="location.reload()" style="padding:10px 16px;border:0;border-radius:8px;background:#b8e994;color:#122014;font-weight:700;">Recarregar</button></div></div>';
  }
}
