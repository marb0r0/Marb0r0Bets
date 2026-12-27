/**
 * Andebol português: os resultados da época vêm da página da federação, que a recolha já lê por causa da classificação.
 * Em 68 jogos que o modelo não conhecia (setembro a dezembro de 2026) acertou quem ganhava em 9 de cada 10.
 */
import { buildSportTiers } from "../src/lib/apostas-modalidades.ts";
import { normalCdf, teamView } from "../src/lib/distribuicoes.ts";
import { eloKey } from "../src/lib/elo.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { deviations, HANDBALL_PT, learnGame, MIN_TEAM_GAMES, newPointsModel, publishModel, type PointsFile } from "../src/lib/pontos.ts";
import { countBets, shares, type Tally } from "./pontos-modalidades.ts";
import type { SportRow } from "./recolher-modalidades.ts";
import { findPlace, type Row } from "./tabelas-pavilhao.ts";

const FILE = "modalidades/andebol-pt.json", DAY = 86_400_000;
/** O ritmo que menos errou numa época em que as equipas ainda se estavam a conhecer. */
const K = 0.12, CARRY = 0.6, MIN_GAMES = 60;

const MONTHS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
/** Os jogos acabados, dos textos da página: data, hora, número, visitada, resultado e visitante. */
export function handballGames(list: readonly string[], club: (raw: string) => string): SportRow[] {
  const out = new Map<string, SportRow>();
  for (let i = 0; i + 6 < list.length; i++) {
    const date = /^(\d{2})-([A-Z]{3})-(\d{2})$/.exec(list[i]), time = /^(\d{2}):(\d{2})$/.exec(list[i + 1]), score = /^(\d{1,2}) - (\d{1,2})$/.exec(list[i + 4]), month = date ? MONTHS.indexOf(date[2]) : -1;
    if (!date || !time || !score || month < 0) continue;
    const hs = Number(score[1]), as = Number(score[2]), home = club(list[i + 3]), away = club(list[i + 5]), year = 2000 + Number(date[3]);
    // 0-0 e 10-0 são marcadores por preencher e faltas de comparência.
    if (Math.min(hs, as) < 8 || home === away) continue;
    const id = `fpa-${date[0]}-${eloKey(home)}-${eloKey(away)}`.replace(/\s+/g, "-");
    out.set(id, [id, Date.UTC(year, month, Number(date[1]), Number(time[1]), Number(time[2])), home, away, hs, as, String(month < 6 ? year - 1 : year), 0]);
  }
  return [...out.values()];
}

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; log: (line: string) => void; events: readonly MultiSportEvent[] };
export function buildHandballPt(rows: readonly SportRow[], names: Record<string, string> = {}) {
  const model = newPointsModel(K, CARRY), tally: Tally = {}, sorted = [...rows].sort((a, b) => a[1] - b[1]);
  if (sorted.length < MIN_GAMES) return null;
  for (const [, at, home, away, hs, as, season] of sorted) {
    const sd = deviations(model), tested = model.erros.n, mean = (model.ligas[HANDBALL_PT]?.media ?? 0) * 2, seen = learnGame(model, { league: HANDBALL_PT, at, home, away, hs, as, season });
    if (!seen || seen.games < MIN_TEAM_GAMES || tested < 12) continue;
    const p = Math.min(0.97, Math.max(0.03, normalCdf((seen.home - seen.away) / sd.margem)));
    countBets(tally, buildSportTiers({ home, away, unit: "golos", pHome: p, over: seen.home + seen.away >= mean, view: teamView("handball", seen, p, sd) }), { home, away, hs, as });
  }
  const built = publishModel(model, shares(tally), sorted[sorted.length - 1][1] - 300 * DAY);
  // A mesma equipa com o nome que a app usa.
  for (const [app, official] of Object.entries(names)) if (built.equipas[official]) built.equipas[app] = built.equipas[official];
  return { ...built, nomes: names };
}
/** Junta os resultados novos, liga os nomes das duas fontes e publica o modelo ao lado dos outros. */
export function updateHandballPt({ read, write, log, events }: Tools, fresh: readonly SportRow[]): void {
  const saved = read<SportRow[]>(FILE, []), rows = new Map(saved.map((r) => [r[0], r]));
  for (const row of fresh) rows.set(row[0], row);
  if (rows.size !== saved.length) write(FILE, [...rows.values()].sort((a, b) => a[1] - b[1]));
  const file = read<PointsFile | null>("pontos.json", null), before = file?.ligas[HANDBALL_PT];
  if (!file || !rows.size) return;
  const teams = [...new Set([...rows.values()].flatMap((r) => [r[2], r[3]]))], table = teams.map((name, i): Row => [i + 1, name]), names = { ...before?.nomes };
  for (const e of events) if (e.sport === "handball" && /, Portugal$/.test(e.competition)) for (const name of [e.home, e.away]) {
    const at = / \(F\)$/.test(name) ? null : findPlace(name, table);
    if (at) names[eloKey(name)] = eloKey(teams[at - 1]);
  }
  if (before && rows.size === saved.length && Object.keys(names).length === Object.keys(before.nomes ?? {}).length) return;
  const built = buildHandballPt([...rows.values()], names);
  if (!built) return;
  write("pontos.json", { ...file, ligas: { ...file.ligas, [HANDBALL_PT]: built } });
  log(`andebol português: ${rows.size} jogos, desvio de ${built.desvio.margem} golos na margem, ${Object.keys(names).length} nomes ligados`);
}
