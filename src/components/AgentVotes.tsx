import type { AgentConsensusVote } from "../lib/agent-engine";
import { followsFavourite, isEcho, voiceOf } from "../lib/agent-evidence";

const OUTCOME = { "1": 0, X: 1, "2": 2 } as const;

function Row({ vote }: { vote: AgentConsensusVote }) {
  return (
    <div className="agent-vote-row">
      <span className="agent-vote-name">{vote.agent}</span>
      <span className={`agent-vote-tag vote-${vote.vote}`}>{vote.status === "waiting" ? "Espera" : vote.vote}</span>
      <span className="agent-vote-reason">{vote.reason}</span>
    </div>
  );
}

/** Votos com informação própria à vista; os que repetem o favorito e os que não têm opinião ficam recolhidos. */
export function AgentVotes({ votes: every }: { votes: AgentConsensusVote[] }) {
  // Quem dá sempre o voto de outro não é mais uma opinião.
  const votes = every.filter((v) => !isEcho(v.id));
  const decided = votes.filter((v) => v.status === "executed" && v.vote in OUTCOME);
  const own = decided.filter((v) => !followsFavourite(v.id));
  const repeat = decided.filter((v) => followsFavourite(v.id));
  const silent = votes.filter((v) => !decided.includes(v));
  // Os que leem os mesmos dados falam por uma só voz: a da maioria deles.
  const voices = new Map<string, AgentConsensusVote[]>();
  for (const v of own) { const name = voiceOf(v.id) ?? v.agent; voices.set(name, [...(voices.get(name) ?? []), v]); }
  const says = (list: AgentConsensusVote[]) => ["1", "X", "2"].map((code) => ({ code, n: list.filter((v) => v.vote === code).length })).sort((a, b) => b.n - a.n)[0].code;
  const count = (code: string) => [...voices.values()].filter((list) => says(list) === code).length;
  return (
    <div className="stack-sm">
      <p className="muted-inline">
        {own.length > 0
          ? `Opiniões independentes: ${count("1")} pela casa, ${count("X")} pelo empate, ${count("2")} pela equipa de fora. O acordo entre eles não altera a percentagem.`
          : "Nenhum agente com informação própria tem opinião neste jogo."}
      </p>
      {own.length > 0 && <div className="agent-vote-list">{own.map((v) => <Row key={v.id} vote={v} />)}</div>}
      {repeat.length > 0 && (
        <details className="coupon-why">
          <summary>{repeat.length} agentes que quase sempre repetem o favorito (contam como um)</summary>
          <div className="agent-vote-list">{repeat.map((v) => <Row key={v.id} vote={v} />)}</div>
        </details>
      )}
      {silent.length > 0 && (
        <details className="coupon-why">
          <summary>{silent.length} agentes sem opinião neste jogo</summary>
          <div className="agent-vote-list">{silent.map((v) => <Row key={v.id} vote={v} />)}</div>
        </details>
      )}
    </div>
  );
}
