import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

type Props = {
  children: ReactNode;
  resetKey?: string;
  sectionLabel?: string;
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

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Kept quiet in production; recovery UI lets the user retry cleanly.
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: "" });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (this.state.hasError) {
      return (
        <section className="panel error-boundary-panel" role="alert">
          <div className="empty-box">
            <AlertTriangle size={26} className="text-warning" />
            <h4>
              Não foi possível carregar {this.props.sectionLabel ?? "esta secção"}
            </h4>
            <p className="muted-inline">
              {this.state.message} Podes tentar novamente sem perder os dados guardados.
            </p>
            <button type="button" className="primary-btn" onClick={this.handleReset}>
              <RefreshCw size={14} />
              Tentar novamente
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
