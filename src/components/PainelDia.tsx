import type { ReactNode } from "react";

const AROUND = 2 * Math.PI * 50;
/** Painel verde do topo: o dia, o acerto no anel da marca e os números que interessam. */
export default function PainelDia({ day, certas, erradas, factos, children }: { /** AAAA-MM-DD */ day: string; certas: number; erradas: number; factos: ReadonlyArray<{ nome: string; valor: number; vivo?: boolean }>; children?: ReactNode }) {
  const date = new Date(`${day}T12:00:00Z`), text = (o: Intl.DateTimeFormatOptions) => date.toLocaleDateString("pt-PT", { timeZone: "UTC", ...o }), week = text({ weekday: "long" }), done = certas + erradas, share = done ? certas / done : 0;
  return (
    <section className="painel-dia" aria-label={`${week}, ${text({ day: "numeric", month: "long" })}`}>
      <div className="painel-anel" role="img" aria-label={done ? `${certas} certas em ${done}` : "Ainda sem resultados"}>
        <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="50" />{done > 0 && <circle className="is-fill" cx="60" cy="60" r="50" strokeDasharray={`${AROUND * share} ${AROUND}`} transform="rotate(-90 60 60)" />}</svg>
        <span aria-hidden="true">{done ? <><b>{Math.round(share * 100)}%</b><small>{certas} em {done}</small></> : <i />}</span>
      </div>
      <div className="painel-texto">
        <p><b>{week[0].toUpperCase() + week.slice(1)}</b> {text({ day: "numeric", month: "long" })}</p>
        <dl>{factos.map((f) => <div key={f.nome} className={f.vivo && f.valor > 0 ? "is-vivo" : undefined}><dt>{f.nome}</dt><dd>{f.valor}</dd></div>)}</dl>
      </div>
      {children}
    </section>
  );
}
