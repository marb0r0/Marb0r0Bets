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

/** Os jogos acabados, dos dados que a página traz para se desenhar. */
export function handballGames(html: string, club: (raw: string) => string): SportRow[] {
  type Raw = { ID_PROVA_JOGO?: string; JOG_DATA?: string; JOG_HORA?: string; EQUIPA_CASA?: string; EQUIPA_FORA?: string; JOG_GOLOS_CASA?: string | null; JOG_GOLOS_FORA?: string | null; PRO_DESCRICAO?: string };
  const out = new Map<string, SportRow>();
  for (const [text] of html.matchAll(/\{"PJO_NUM_JORNADA"[^{}]*\}/g)) {
    let raw: Raw;
    try { raw = JSON.parse(text) as Raw; } catch { continue; }
    const at = Date.parse(`${raw.JOG_DATA}T${raw.JOG_HORA || "15:00"}:00Z`), hs = Number(raw.JOG_GOLOS_CASA ?? NaN), as = Number(raw.JOG_GOLOS_FORA ?? NaN), home = club(raw.EQUIPA_CASA ?? ""), away = club(raw.EQUIPA_FORA ?? "");
    // 0-0 é um jogo por disputar e 10-0 uma falta de comparência.
    if (!raw.ID_PROVA_JOGO || !/^PO01\b/.test(raw.PRO_DESCRICAO ?? "") || !Number.isFinite(at) || !Number.isInteger(hs) || !Number.isInteger(as) || Math.min(hs, as) < 8 || !home || !away || home === away) continue;
    const date = new Date(at);
    out.set(raw.ID_PROVA_JOGO, [`fpa-${raw.ID_PROVA_JOGO}`, at, home, away, hs, as, String(date.getUTCMonth() < 6 ? date.getUTCFullYear() - 1 : date.getUTCFullYear()), 0]);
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
