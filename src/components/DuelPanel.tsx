import { useMemo, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { CLUB_COUNTRIES, duel, findClubs, type RankedClub } from "../lib/duelo";

const pct = (value: number) => `${Math.round(value * 100)}%`;
const one = (value: number) => value.toFixed(1).replace(".", ",");

function ClubPicker({ label, clubs, value, onPick }: { label: string; clubs: RankedClub[]; value: RankedClub | null; onPick: (club: RankedClub) => void }) {
  const [text, setText] = useState<string | null>(null);
  const found = useMemo(() => (text === null ? [] : findClubs(clubs, text).slice(0, 6)), [clubs, text]);
  const pick = (club: RankedClub) => { onPick(club); setText(null); };
  return (
    <div className="duel-picker">
      <label>{label}
        <input
          type="search" value={text ?? value?.name ?? ""} placeholder="Escrever um clube" autoComplete="off"
          onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={() => window.setTimeout(() => setText(null), 200)}
          onKeyDown={(e) => { if (e.key === "Enter" && found[0]) { e.preventDefault(); pick(found[0]); e.currentTarget.blur(); } }}
        />
      </label>
      {text !== null && text.trim().length > 1 && (
        <ul>
          {found.map((club) => <li key={`${club.code}|${club.name}`}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(club)}>{club.name}<small>{CLUB_COUNTRIES[club.code]}</small></button></li>)}
          {found.length === 0 && <li className="muted-inline">Nenhum clube com esse nome.</li>}
        </ul>
      )}
    </div>
  );
}

/** Dois clubes à escolha, mesmo de países diferentes. */
export function DuelPanel({ clubs }: { clubs: RankedClub[] }) {
  const [home, setHome] = useState<RankedClub | null>(() => clubs.find((c) => c.code === "por") ?? clubs[0] ?? null);
  const [away, setAway] = useState<RankedClub | null>(() => clubs.find((c) => c.code !== "por") ?? null);
  const [neutral, setNeutral] = useState(false);
  const result = home && away && home !== away ? duel(home, away, neutral) : null;
  return (
    <section className="duel" aria-labelledby="duel-title">
      <h3 id="duel-title">E se jogassem?</h3>
      <div className="duel-teams">
        <ClubPicker label={neutral ? "Equipa 1" : "Em casa"} clubs={clubs} value={home} onPick={setHome} />
        <button type="button" className="secondary-btn" aria-label="Trocar as equipas" onClick={() => { setHome(away); setAway(home); }}><ArrowLeftRight size={18} /></button>
        <ClubPicker label={neutral ? "Equipa 2" : "Fora"} clubs={clubs} value={away} onPick={setAway} />
      </div>
      <label className="duel-neutral"><input type="checkbox" checked={neutral} onChange={(e) => setNeutral(e.target.checked)} /> Campo neutro</label>
      {result && home && away ? (
        <div aria-live="polite">
          <div className="duel-bar" role="img" aria-label={`${home.name} vence ${pct(result.home)}, empate ${pct(result.draw)}, ${away.name} vence ${pct(result.away)}`}>
            <span className="is-home" style={{ flexGrow: result.home }}>{pct(result.home)}</span>
            <span className="is-draw" style={{ flexGrow: result.draw }}>{pct(result.draw)}</span>
            <span className="is-away" style={{ flexGrow: result.away }}>{pct(result.away)}</span>
          </div>
          <p className="duel-names"><b>{home.name}</b><span>Empate</span><b>{away.name}</b></p>
          <p className="muted-inline">
            Golos esperados: {one(result.golos[0])} – {one(result.golos[1])}. Resultados mais prováveis: {result.scores.map((s) => `${s.score} (${pct(s.p)})`).join(", ")}. Mais de 2,5 golos: {pct(result.over25)}.
          </p>
        </div>
      ) : <p className="muted-inline">Escolhe dois clubes diferentes.</p>}
      <p className="fine-print">Conta só a força geral de cada clube. Num jogo marcado, usa a previsão do próprio jogo: conhece melhor a forma e as odds.</p>
    </section>
  );
}
