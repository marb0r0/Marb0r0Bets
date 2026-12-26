import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, BellOff, Download, Smartphone, WifiOff, X } from "lucide-react";
import { useOnlineStatus, usePWAInstall } from "../lib/usePWAInstall";
import {
  getNotifyPermission,
  isNotifyEnabled,
  requestNotifyPermission,
  setNotifyEnabled,
  type NotifyPermission,
} from "../lib/app-notifications";
import { PUSH_CHANGED } from "../lib/push";

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!showIOSGuide) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowIOSGuide(false);
        return;
      }
      if (event.key === "Tab") {
        const modal = closeBtnRef.current?.closest(".ios-install-modal");
        if (!modal) return;
        const focusables = modal.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      triggerRef.current?.focus();
    };
  }, [showIOSGuide]);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button type="button" className="secondary-btn pwa-install-btn" onClick={() => void install()}>
        <Download size={14} />
        <span>Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          className="secondary-btn pwa-install-btn"
          onClick={() => setShowIOSGuide(true)}
        >
          <Smartphone size={14} />
          <span>Instalar no iPhone</span>
        </button>

        {showIOSGuide && createPortal(
          <div className="xray-overlay" role="dialog" aria-modal="true" aria-label="Instalar no iPhone ou iPad">
            <button
              type="button"
              className="xray-backdrop"
              aria-label="Fechar"
              onClick={() => setShowIOSGuide(false)}
            />
            <div className="xray-modal ios-install-modal">
              <div className="xray-head">
                <div>
                  <h3>Instalar no iPhone / iPad</h3>
                </div>
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="icon-ghost-btn"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                >
                  <X size={18} />
                </button>
              </div>
              <p className="muted-inline">
                1. Abre esta página no Safari e toca em <strong>Partilhar</strong>. Se não o vires, está dentro do botão{" "}
                <strong>•••</strong>.
                <br />
                2. Desce e escolhe <strong>Adicionar ao ecrã principal</strong>.
                <br />
                3. Abre a app pelo novo ícone: fica em ecrã inteiro e pode enviar-te alertas.
              </p>
              <div className="toolbar-actions mt-md">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => setShowIOSGuide(false)}
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      </>
    );
  }

  return null;
}

export function NotificationToggle() {
  const [permission, setPermission] = useState<NotifyPermission>("default");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const read = () => { setPermission(getNotifyPermission()); setEnabled(isNotifyEnabled()); };
    read();
    // O mesmo interruptor existe nas Preferências.
    window.addEventListener(PUSH_CHANGED, read);
    return () => window.removeEventListener(PUSH_CHANGED, read);
  }, []);

  if (permission === "unsupported") return null;

  const activate = async () => {
    const next = await requestNotifyPermission();
    setPermission(next);
    setEnabled(next === "granted" && isNotifyEnabled());
    if (next === "granted") window.dispatchEvent(new CustomEvent(PUSH_CHANGED, { detail: true }));
  };

  const toggle = () => {
    if (permission !== "granted") {
      void activate();
      return;
    }
    const next = !enabled;
    setNotifyEnabled(next);
    setEnabled(next);
    window.dispatchEvent(new CustomEvent(PUSH_CHANGED, { detail: next }));
  };

  const label =
    permission === "denied"
      ? "Alertas bloqueados"
      : enabled
        ? "Alertas ativos"
        : permission === "granted"
          ? "Ligar alertas"
          : "Ativar alertas";

  return (
    <button
      type="button"
      className={enabled ? "secondary-btn pwa-install-btn active" : "secondary-btn pwa-install-btn"}
      onClick={toggle}
      title="Avisos das equipas e dos jogos que segues"
      disabled={permission === "denied"}
    >
      {enabled ? <Bell size={14} /> : <BellOff size={14} />}
      <span>{label}</span>
    </button>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const [offlineSince, setOfflineSince] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (isOnline) {
      setOfflineSince(null);
      setElapsedSec(0);
      return;
    }
    const start = Date.now();
    setOfflineSince(start);
    const id = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOnline]);

  if (isOnline) return null;

  const ageLabel =
    offlineSince === null || elapsedSec < 5
      ? ""
      : elapsedSec < 60
        ? ` · sem rede há ${elapsedSec}s`
        : ` · sem rede há ${Math.floor(elapsedSec / 60)}m`;

  return (
    <div className="offline-toast" role="status" aria-live="polite">
      <WifiOff size={15} />
      <span>Modo offline — a mostrar dados em cache local{ageLabel} (não atualizados).</span>
    </div>
  );
}
