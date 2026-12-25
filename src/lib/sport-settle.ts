import { betOutcome, innerTotals } from "./apostas-modalidades.ts";
import { settleTipBankrollOnServer } from "./bankroll-remote.ts";
import { WORLD_NAMES } from "./basquete-mundo.ts";
import { espnDateOf } from "./multi-sport-ledger.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { loadTipJournal, updateTipOutcome, type SimpleStorage, type TipJournalEntry } from "./tip-journal.ts";

type Outcome = "won" | "lost" | "void";
const number = (text: string) => Number(text.replace(",", "."));

/** Resultado de uma aposta de outra modalidade. `null` quando o jogo não acabou ou a aposta não se lê: fica por fechar à mão. */
export function sportTipOutcome(tip: Pick<TipJournalEntry, "market" | "selection">, event: Pick<MultiSportEvent, "home" | "away" | "phase" | "homeScore" | "awayScore"> & Partial<Pick<MultiSportEvent, "sport" | "linescores" | "detail">>): Outcome | null {
  if (event.phase !== "post" || event.homeScore === null || event.awayScore === null) return null;
  const home = Number(event.homeScore);
  const away = Number(event.awayScore);
  if (!Number.isFinite(home) || !Number.isFinite(away) || home + away === 0) return null;
  const compare = (value: number): Outcome => (value > 0 ? "won" : value < 0 ? "lost" : "void");

  if (/^(Pontos|Sets?|Vence e total|Parciais) /.test(tip.market)) {
    const won = betOutcome(tip, { home: event.home, away: event.away, hs: home, as: away, parciais: innerTotals(event) });
    return won === null ? null : won ? "won" : "lost";
  }
  const winner = tip.market === "1" ? event.home : tip.market === "2" ? event.away : /^Vencedor · (.+)$/.exec(tip.market)?.[1];
  if (winner) return winner === event.home ? compare(home - away) : winner === event.away ? compare(away - home) : null;

  const total = /^(Mais|Menos) de (\d+(?:[.,]\d+)?)(?: sets)?$/.exec(tip.market);
  if (total) return compare((home + away - number(total[2])) * (total[1] === "Mais" ? 1 : -1));

  const team = /^Handicap (.+)$/.exec(tip.market)?.[1];
  if (!team || (team !== event.home && team !== event.away) || !tip.selection.startsWith(team)) return null;
  const margin = team === event.home ? home - away : away - home;
  const title = tip.selection.slice(team.length).trim();
  if (title === "vence (empate devolve)") return compare(margin);
  if (title === "não perde") return margin >= 0 ? "won" : "lost";
  const line = /^(vence|não perde) por (\d+) ou mais /.exec(title);
  if (!line) return null;
  const by = Number(line[2]);
  const back = /\(por (\d+), devolvem\)$/.exec(title)?.[1];
  if (line[1] === "vence") return back && margin === Number(back) ? "void" : margin >= by ? "won" : "lost";
  return back && margin === -Number(back) ? "void" : margin > -by ? "won" : "lost";
}

const AFTER_START = 2 * 3_600_000;

/** Fecha as apostas de basquetebol, ténis, hóquei… cujos jogos já acabaram. Devolve quantas fechou. */
export async function settlePendingSportTips(
  storage: SimpleStorage,
  competitions: ReadonlySet<string>,
  load: (date: string, competitions: ReadonlySet<string>) => Promise<MultiSportEvent[]>,
  now = Date.now(),
): Promise<number> {
  const due = loadTipJournal(storage).filter((tip) =>
    (!tip.outcome || tip.outcome === "pending") && competitions.has(tip.league) && Date.parse(tip.kickoff) < now - AFTER_START);
  if (!due.length) return 0;
  const dates = [...new Set(due.flatMap((tip) => [espnDateOf(tip.kickoff), ...(WORLD_NAMES.has(tip.league) ? [tip.kickoff.slice(0, 10)] : [])]))].sort().slice(-4);
  const leagues = new Set(due.map((tip) => tip.league));
  const events = new Map((await Promise.all(dates.map((date) => load(date, leagues)))).flat().map((event) => [event.id, event]));
  let settled = 0;
  for (const tip of due) {
    const event = events.get(tip.matchId);
    const outcome = event ? sportTipOutcome(tip, event) : null;
    if (!outcome) continue;
    const server = await settleTipBankrollOnServer(storage, tip.id, outcome);
    if (!server.ok) continue;
    updateTipOutcome(storage, tip.id, outcome, { skipBankrollSettlement: server.hasBet });
    settled++;
  }
  return settled;
}
