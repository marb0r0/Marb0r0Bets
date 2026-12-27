import { percentText } from "../lib/percentagem";

/** O zero do logótipo, preenchido como uma percentagem: é assim que a app mostra qualquer hipótese. */
export default function Anel({ value, tone = "aberta", size = 46, label, real = false }: { value: number; tone?: "aberta" | "ganha" | "perdida" | "espera"; size?: number; label?: string; /** Acerto já medido, e não uma previsão: aqui 100% é mesmo 100%. */ real?: boolean }) {
  const around = 2 * Math.PI * 26, share = tone === "aberta" ? Math.min(1, Math.max(0, value)) : tone === "espera" ? 0 : 1, percent = real ? `${Math.round(value * 100)}%` : percentText(value);
  const text = label ?? (tone === "ganha" ? "Certa" : tone === "perdida" ? "Errada" : tone === "espera" ? "À espera" : percent);
  return (
    <span className={`anel is-${tone}`} style={{ width: size, height: size }} role="img" aria-label={text}>
      <svg viewBox="0 0 62 62" aria-hidden="true">
        <circle className="anel-fundo" cx="31" cy="31" r="26" />
        <circle className="anel-valor" cx="31" cy="31" r="26" strokeDasharray={`${around * share} ${around}`} transform="rotate(-90 31 31)" />
        {tone === "ganha" && <path className="anel-sinal" d="M21 32l7 7 14-15" />}
        {tone === "perdida" && <path className="anel-sinal" d="M23 23l16 16M39 23L23 39" />}
      </svg>
      {(tone === "aberta" || tone === "espera") && <b aria-hidden="true">{tone === "espera" ? "–" : percent}</b>}
    </span>
  );
}
