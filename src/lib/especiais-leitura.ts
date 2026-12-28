/** Lê os resumos da ESPN: tabelas dos jogadores, onzes, totais das equipas e quem ficou de fora. Só contas, sem rede. */
import type { PlayerGame, PlayerLine, SpecialPick, Stat } from "./especiais.ts";
import type { MonthGame } from "./espn-month.ts";

type Team = { team?: { id?: string }; homeAway?: string };
type Box = { keys?: string[]; athletes?: Array<{ athlete?: { id?: string; displayName?: string }; starter?: boolean; didNotPlay?: boolean; stats?: string[] }> };
const made = (text: string | undefined) => Number(String(text ?? "").split(/[-/]/)[0]), clock = (text: string | undefined) => { const [m, s = "0"] = String(text ?? "").split(":"); return Number(m) + Number(s) / 60; };
const KEYS = { nba: { minutos: "minutes", stats: ["points", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "rebounds", "assists"] }, nhl: { minutos: "timeOnIce", stats: ["shotsTotal"] } } as const;

/** Basquetebol e hóquei: a tabela de cada jogador vem no resumo do jogo. */
export function readBox(sport: "nba" | "nhl", raw: unknown, at: number): PlayerGame | null {
  const box = (raw as { boxscore?: { teams?: Team[]; players?: Array<Team & { statistics?: Box[] }> } } | null)?.boxscore, want = KEYS[sport];
  const side = (which: "home" | "away") => {
    const eq = box?.teams?.find((t) => t.homeAway === which)?.team?.id, own = eq && box?.players?.find((p) => p.team?.id === eq);
    if (!eq || !own) return null;
    const j = (own.statistics ?? []).flatMap((g): PlayerLine[] => {
      const keys = g.keys ?? [], min = keys.indexOf(want.minutos), cols = want.stats.map((k) => keys.indexOf(k));
      if (min < 0 || cols.some((c) => c < 0)) return [];
      return (g.athletes ?? []).flatMap((a): PlayerLine[] => {
        const v = cols.map((c) => made(a.stats?.[c])), minutos = clock(a.stats?.[min]);
        return a.athlete?.id && a.athlete.displayName && !a.didNotPlay && a.stats?.length && v.every((x) => Number.isInteger(x) && x >= 0) && minutos > 0 ? [[a.athlete.id, a.athlete.displayName, sport === "nhl" || a.starter ? 1 : 0, Math.round(minutos), v]] : [];
      });
    });
    return j.length ? { eq, j } : null;
  };
  const home = side("home"), away = side("away");
  return home && away ? { at, liga: sport, lados: [home, away] } : null;
}
/** Futebol: remates e remates à baliza de quem entrou em campo. */
export function readRosters(raw: unknown, game: Pick<MonthGame, "homeId" | "awayId" | "leagueId">, at: number): PlayerGame | null {
  type Player = { starter?: boolean; subbedIn?: boolean | { didSub?: boolean }; athlete?: { id?: string; displayName?: string }; stats?: Array<{ name?: string; value?: number; displayValue?: string }> };
  const lists = (raw as { rosters?: Array<Team & { roster?: Player[] }> } | null)?.rosters ?? [];
  let numbers = false;
  const side = (eq: string) => ({ eq, j: (lists.find((r) => r.team?.id === eq)?.roster ?? []).flatMap((p): PlayerLine[] => {
    const get = (name: string) => { const s = p.stats?.find((x) => x.name === name); if (s) numbers = true; return Math.round(Number(s?.value ?? s?.displayValue ?? 0)) || 0; };
    const came = p.starter || p.subbedIn === true || (typeof p.subbedIn === "object" && p.subbedIn?.didSub === true);
    return came && p.athlete?.id && p.athlete.displayName ? [[p.athlete.id, p.athlete.displayName, p.starter ? 1 : 0, 1, [get("totalShots"), get("shotsOnTarget")]]] : [];
  }) });
  const lados: PlayerGame["lados"] = [side(game.homeId), side(game.awayId)];
  return numbers && lados.every((s) => s.j.length >= 11) ? { at, liga: game.leagueId, lados } : null;
}

type Status = { name?: string; state?: string; completed?: boolean };
/** O jogo acabou mesmo? `extra`: houve prolongamento, e os totais do futebol deixam de ser os dos 90 minutos. */
export function readStatus(raw: unknown): { fim: boolean; extra: boolean } {
  const s = (raw as { header?: { competitions?: Array<{ status?: { type?: Status } }> } } | null)?.header?.competitions?.[0]?.status?.type;
  return { fim: s?.completed === true && s.state === "post", extra: /AET|PEN|EXTRA|SHOOTOUT/.test(s?.name ?? "") };
}
const TOTAL: Partial<Record<Stat, string>> = { cantos: "wonCorners", remates: "totalShots", alvo: "shotsOnTarget", amarelos: "yellowCards" };
/** Cantos ou remates de uma equipa ou do jogo. Zero para os dois lados é falta de dados. */
export function readTotal(raw: unknown, estat: Stat, quem: string): number | null {
  const teams = (raw as { boxscore?: { teams?: Array<Team & { statistics?: Array<{ name?: string; displayValue?: string }> }> } } | null)?.boxscore?.teams;
  const of = (side: string) => { const v = teams?.find((t) => t.homeAway === side)?.statistics?.find((s) => s.name === TOTAL[estat])?.displayValue; return v !== undefined && /^\d{1,3}$/.test(v) ? Number(v) : null; };
  const h = of("home"), a = of("away");
  // Um jogo sem cartões existe; sem remates nem cantos, não.
  return h === null || a === null || (h + a === 0 && estat !== "amarelos") ? null : quem === "casa" ? h : quem === "fora" ? a : h + a;
}
const NFL: ReadonlyArray<[estat: Stat, table: string, column: string]> = [["passe", "passing", "passingYards"], ["corrida", "rushing", "rushingYards"], ["rececao", "receiving", "receivingYards"], ["rececoes", "receiving", "receptions"]];
/** NFL: aqui os jogadores vêm pelo nome, e quem não aparece fica por decidir até haver a lista de quem jogou. */
export function readNflStat(raw: unknown, name: string, estat: Stat, plain: (name: string) => string): number | null {
  const groups = ((raw as { boxscore?: { players?: Array<{ statistics?: Array<Box & { name?: string }> }> } } | null)?.boxscore?.players ?? []).flatMap((p) => p.statistics ?? []);
  const read = (table: string, column: string): number | null => {
    for (const g of groups) if (g.name === table) { const at = (g.keys ?? []).indexOf(column), line = g.athletes?.find((a) => plain(a.athlete?.displayName ?? "") === plain(name)); if (line && at >= 0) { const v = Number(line.stats?.[at]); return Number.isFinite(v) ? Math.max(0, v) : null; } }
    return null;
  };
  if (estat === "td") { const a = read("rushing", "rushingTouchdowns"), b = read("receiving", "receivingTouchdowns"); return a === null && b === null ? null : (a ?? 0) + (b ?? 0); }
  const row = NFL.find(([s]) => s === estat);
  return row ? read(row[1], row[2]) : null;
}
/**
 * Um jogador escolhido que não vai jogar de início (futebol, com os dois onzes já publicados) ou que está dado como ausente.
 * `null` enquanto não se sabe.
 */
export function readAbsent(raw: unknown, p: Pick<SpecialPick, "fonte" | "quem" | "title">, plain: (name: string) => string): boolean | null {
  const data = raw as { rosters?: Array<{ roster?: Array<{ starter?: boolean; athlete?: { id?: string } }> }>; injuries?: Array<{ injuries?: Array<{ status?: string; athlete?: { id?: string; displayName?: string } }> }> } | null;
  if (p.fonte === "futebol") {
    const lists = (data?.rosters ?? []).map((r) => (r.roster ?? []).filter((x) => x.starter));
    return lists.length === 2 && lists.every((l) => l.length === 11) ? !lists.some((l) => l.some((x) => x.athlete?.id === p.quem)) : null;
  }
  if (p.fonte === "equipas" || !data?.injuries) return null;
  const out = data.injuries.flatMap((t) => t.injuries ?? []).filter((i) => /^(out|injured reserve|suspension)$/i.test(i.status ?? ""));
  return out.some((i) => (p.fonte === "nfl" ? plain(i.athlete?.displayName ?? "") !== "" && plain(p.title.replace(/ (faz|marca) .*$/, "")) === plain(i.athlete?.displayName ?? "") : i.athlete?.id === p.quem));
}
