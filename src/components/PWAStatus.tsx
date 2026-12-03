import { useEffect, useState } from "react";
import { Bell, BellOff, Download, Smartphone, WifiOff, X } from "lucide-react";
import { useOnlineStatus, usePWAInstall } from "../lib/usePWAInstall";
import {
  getNotifyPermission,
  isNotifyEnabled,
  requestNotifyPermission,
  setNotifyEnabled,
  type NotifyPermission,
} from "../lib/app-notifications";

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowIOSGuide(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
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
          type="button"
          className="secondary-btn pwa-install-btn"
          onClick={() => setShowIOSGuide(true)}
        >
          <Smartphone size={14} />
          <span>Instalar iOS</span>
        </button>

        {showIOSGuide && (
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
                  <span className="eyebrow">Aplicação Web Progressiva</span>
                  <h3>Instalar no iPhone / iPad</h3>
                </div>
                <button
                  type="button"
                  className="icon-ghost-btn"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                >
                  <X size={18} />
                </button>
              </div>
              <p className="muted-inline">
                1. Toca no ícone <strong>Partilhar</strong> na barra do Safari.
                <br />
                2. Desce e seleciona <strong>Adicionar ao ecrã principal</strong>.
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
          </div>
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
    setPermission(getNotifyPermission());
    setEnabled(isNotifyEnabled());
  }, []);

  if (permission === "unsupported") return null;

  const activate = async () => {
    const next = await requestNotifyPermission();
    setPermission(next);
    setEnabled(next === "granted" && isNotifyEnabled());
  };

  const toggle = () => {
    if (permission !== "granted") {
      void activate();
      return;
    }
    const next = !enabled;
    setNotifyEnabled(next);
    setEnabled(next);
  };

  const label =
    permission === "denied"
      ? "Alertas bloqueados"
      : enabled
        ? "Alertas ativos"
        : permission === "granted"
          ? "Alertas off"
          : "Ativar alertas";

  return (
    <button
      type="button"
      className={enabled ? "secondary-btn pwa-install-btn active" : "secondary-btn pwa-install-btn"}
      onClick={toggle}
      title="Notificações locais para tips A+/A e consensos fortes (sem push server)"
      disabled={permission === "denied"}
    >
      {enabled ? <Bell size={14} /> : <BellOff size={14} />}
      <span>{label}</span>
    </button>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="offline-toast" role="status" aria-live="polite">
      <WifiOff size={15} />
      <span>Modo offline — a mostrar dados em cache local.</span>
    </div>
  );
}
