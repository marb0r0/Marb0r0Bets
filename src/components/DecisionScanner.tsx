/**
 * HOTFIX — o ficheiro completo foi corrompido nos PRs #124/#125.
 *
 * Restaurar a versao completa (recomendado):
 *   git checkout 2dced63b49061da5c49094b51f25663b9cbc287b -- src/components/DecisionScanner.tsx
 *   git commit -am "hotfix: restaurar DecisionScanner completo"
 *   git push
 */
import type { Board, MatchView } from "../lib/football";
import type { ForecastRecord, SlipPick } from "../types";
import type { ClosingLineItem } from "../lib/server-sync";
import type { LineAlert } from "../lib/line-alerts";
import type { MatchAgentContext } from "../lib/agent-engine";

type Props = {
  matches: MatchView[];
  records: ForecastRecord[];
  board: Board | null;
  consensusMap?: Record<string, number>;
  lineAlerts?: LineAlert[];
  agentContexts?: Record<string, MatchAgentContext | null>;
  closingLines?: Record<string, ClosingLineItem>;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  onInspectMatch?: (matchId: string) => void;
};

export default function DecisionScanner(_props: Props) {
  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Hotfix</span>
          <h2>Scanner temporariamente em restauro</h2>
          <p>
            O <code>DecisionScanner.tsx</code> foi corrompido. Para restaurar a versao completa,
            corre no terminal:
          </p>
          <pre
            style={{
              whiteSpace: "pre-wrap",
              fontSize: 12,
              background: "rgba(0,0,0,0.25)",
              padding: 12,
              borderRadius: 8,
            }}
          >
            {`git checkout 2dced63b49061da5c49094b51f25663b9cbc287b -- src/components/DecisionScanner.tsx
git commit -am "hotfix: restaurar DecisionScanner completo"
git push`}
          </pre>
        </div>
      </div>
    </section>
  );
}
