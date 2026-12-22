import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { isStaleBuildError, reloadForNewBuild } from "../lib/stale-build";

type Props = {
  children: ReactNode;
  resetKey?: string;
  sectionLabel?: string;
  onResetApp?: () => void;
  fullscreen?: boolean;
};

type State = {
  hasError: boolean;
  message: string;
};

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "Erro inesperado ao apresentar este módulo.",
    };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    if (isStaleBuildError(error?.message ?? "") && reloadForNewBuild()) return;
    console.error("Marb0r0Bets error boundary:", error);
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: "" });
    }
  }

  private handleReset = () => {
    // O browser guarda a falha do ficheiro: só uma recarga o volta a pedir.
    if (isStaleBuildError(this.state.message)) {
      window.location.reload();
      return;
    }
    if (this.props.onResetApp) {
      this.props.onResetApp();
      return;
    }
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fullscreen) {
        return (
          <main className="access-gate" role="alert" aria-live="assertive">
            <section className="access-card">
              <h1>Não foi possível abrir a página</h1>
              <p className="access-muted">
                Ocorreu um erro local neste dispositivo ({this.state.message || "erro de arranque"}).
              </p>
              <div className="access-form">
                <button type="button" className="primary-btn" onClick={this.handleReset}>
                  Limpar cache e recarregar
                </button>
              </div>
            </section>
          </main>
        );
      }
      const stale = isStaleBuildError(this.state.message);
      return (
        <section className="panel error-boundary-panel" role="alert" aria-live="assertive">
          <div className="empty-box">
            <AlertTriangle size={26} className="text-warning" />
            <h4>
              {stale ? "Há uma versão nova da aplicação" : `Não foi possível carregar ${this.props.sectionLabel ?? "esta secção"}`}
            </h4>
            <p className="muted-inline">
              {stale
                ? "Recarrega a página para continuar. Os dados guardados mantêm-se."
                : `${this.state.message} Podes tentar novamente sem perder os dados guardados.`}
            </p>
            <button type="button" className="primary-btn" onClick={this.handleReset}>
              <RefreshCw size={14} />
              {stale ? "Recarregar" : "Tentar novamente"}
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}

export function PanelSkeleton({ label }: { label: string }) {
  return (
    <section className="panel panel-skeleton-wrap" aria-busy="true" aria-label={label}>
      <div className="panel-skeleton-caption muted-inline">{label}</div>
      <div className="skeleton-grid">
        {[0, 1].map((idx) => (
          <div className="skeleton-card" key={idx}>
            <div className="skeleton-line w-40" />
            <div className="skeleton-line w-85" />
            <div className="skeleton-line w-65" />
          </div>
        ))}
      </div>
    </section>
  );
}
