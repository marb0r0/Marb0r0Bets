/**
 * STUB TEMPORÁRIO — o ficheiro completo foi corrompido no PR #124.
 * Restaurar com:
 *   git checkout 2dced63b49061da5c49094b51f25663b9cbc287b -- src/components/DecisionScanner.tsx
 * ou:
 *   node scripts/restore-decision-scanner.mjs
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
          <h2>Scanner temporariamente indisponível</h2>
          <p>
            O <code>DecisionScanner.tsx</code> foi corrompido no PR #124. Restaura com:
          </p>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
            {`git checkout 2dced63b49061da5c49094b51f25663b9cbc287b -- src/components/DecisionScanner.tsx
git commit -am "hotfix: restaurar DecisionScanner"
git push`}
          </pre>
        </div>
      </div>
    </section>
  );
}
