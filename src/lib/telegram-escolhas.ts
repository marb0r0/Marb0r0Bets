/** Respostas do bot com as mesmas escolhas, o mesmo registo e as mesmas contas que a app mostra. */
import { TIERS, type BetTiers, type TierId } from "./bet-tiers.ts";
import { hitRange, tally, type PublicPicks, type SavedPick } from "./day-picks.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";
import type { SealHead } from "./selo.ts";
import { escapeTelegramMarkdownV2 as e } from "./telegram-alerts.ts";

const ICON: Record<TierId, string> = { cautelosas: "🟢", normais: "🟡", arriscadas: "🔴" };
const PER_TIER = 8;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const two = (value: number) => value.toFixed(2).replace(".", ",");
const time = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" });
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long" });
const link = (appUrl?: string | null) => (appUrl ? [`🔗 ${e(appUrl)}`] : []);
const RULE = "Só compensa se a tua casa pagar mais do que a odd mínima.";

const line = (p: SavedPick) => {
  const mark = p.won === undefined ? "" : p.won ? "✅ " : "❌ ";
  return `${mark}${e(time(p.kickoff))} ${e(p.match)}\n     *${e(p.title)}* · ${e(percent(p.probability))} · ${e(`mín. ${two(1 / p.probability)}`)}`;
};

/** Uma mensagem com as três categorias do dia; `null` se não houver escolhas nesse dia. */
export function formatDayPicks(file: PublicPicks | null, dayKey: string, options: { appUrl?: string | null; tomorrow?: boolean } = {}): string | null {
  const picks = (file?.escolhas ?? []).filter((p) => p.day === dayKey);
  if (!picks.length) return null;
  const blocks = TIERS.flatMap(({ id, name, range }) => {
    const list = picks.filter((p) => p.tier === id).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).slice(0, PER_TIER);
    return list.length ? [`${ICON[id]} *${e(name)}* _${e(range)}_\n${list.map(line).join("\n")}`] : [];
  });
  return [
    `🎯 *${e(options.tomorrow ? "Escolhas de amanhã" : "Escolhas do dia")}* · ${e(day(`${dayKey}T12:00:00Z`))}`, "",
    blocks.join("\n\n"), "", `_${e(RULE)}_`, ...link(options.appUrl),
  ].join("\n");
}

/** Três linhas para pôr no topo da lista diária, uma por categoria. */
export const dayPicksHeader = (file: PublicPicks | null, dayKey: string): string[] => {
  const best = TIERS.flatMap(({ id, name }) => { const pick = file?.escolhas.find((p) => p.day === dayKey && p.tier === id && p.won === undefined); return pick ? [{ id, name, pick }] : []; });
  return best.length ? ["", `🎯 *${e("Escolhas do dia")}* _${e("(as 15 em /picks)")}_`, ...best.map(({ id, pick }) => `${ICON[id]} ${e(time(pick.kickoff))} *${e(pick.title)}* · ${e(percent(pick.probability))}\n     ${e(pick.match)}`)] : [];
};

export function formatPublicRecord(file: PublicPicks | null, seal: SealHead | null, appUrl?: string | null): string {
  const picks = file?.escolhas ?? [], all = tally(picks);
  const rows = TIERS.flatMap(({ id, name }) => {
    const t = tally(picks.filter((p) => p.tier === id));
    return t.done ? [`${ICON[id]} *${e(name)}*: ${e(`${t.won} ${t.won === 1 ? "certa" : "certas"} em ${t.done} (${percent(t.won / t.done)}); previsto ${percent(t.expected / t.done)}`)}`] : [];
  });
  const [low, high] = hitRange(all.won, all.done);
  return [
    `📊 *${e("Como têm corrido as escolhas")}*`, "",
    ...(rows.length ? rows : [e("Ainda não há resultados. Os primeiros aparecem quando acabarem os jogos já gravados.")]),
    ...(all.done ? ["", e(all.done < 50 ? "Ainda são poucas para tirar conclusões." : `Com ${all.done} apostas, a taxa de acerto real anda entre ${percent(low)} e ${percent(high)}.`)] : []),
    ...(seal ? ["", e(seal.alterados.length ? "⚠️ O registo foi alterado: não confies nestes números até se saber porquê." : "🔒 Registo selado antes dos jogos, sem alterações.")] : []),
    ...link(appUrl),
  ].join("\n");
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** O próximo jogo da equipa procurada. Prefere o nome certo, depois uma equipa portuguesa, depois o jogo mais cedo. */
export function findTeamMatch(matches: MatchView[], query: string): MatchView | null {
  const wanted = plain(query);
  if (wanted.length < 2) return null;
  const rank = (name: string) => { const n = plain(name); return n === wanted ? 3 : n.startsWith(`${wanted} `) ? 2 : ` ${n} `.includes(` ${wanted} `) ? 2 : wanted.length >= 4 && n.includes(wanted) ? 1 : 0; };
  const found = matches.filter((m) => m.phase !== "post").map((m) => ({ m, score: Math.max(rank(m.home), rank(m.away)) + (m.leagueId.startsWith("por.") ? 0.5 : 0) })).filter((x) => x.score >= 1);
  return found.sort((a, b) => b.score - a.score || Date.parse(a.m.kickoff) - Date.parse(b.m.kickoff))[0]?.m ?? null;
}

export function formatTeamMatch(match: MatchView, tiers: BetTiers | null, appUrl?: string | null): string {
  const p = forecastProbabilities(match), live = match.phase === "in";
  const bets = TIERS.flatMap(({ id }) => (tiers?.[id] ?? []).slice(0, id === "cautelosas" ? 2 : 1).map((bet) =>
    `${ICON[id]} *${e(bet.title)}* · ${e(percent(bet.probability))} · ${e(`mín. ${two(bet.fairOdds)}`)}`));
  return [
    `⚽ *${e(`${match.home} – ${match.away}`)}*`,
    e(live ? `${match.league} · a decorrer: ${match.homeScore ?? 0}–${match.awayScore ?? 0} (${match.detail})` : `${match.league} · ${day(match.kickoff)} às ${time(match.kickoff)}`), "",
    ...(live ? [e("O jogo já começou. Usa /live para o prognóstico com o resultado atual.")] : [
      `${e(match.home)} *${e(percent(p.home))}* · ${e("Empate")} *${e(percent(p.draw))}* · ${e(match.away)} *${e(percent(p.away))}*`,
      e(`Golos esperados: ${match.homeXg.toFixed(1).replace(".", ",")} – ${match.awayXg.toFixed(1).replace(".", ",")}`),
      ...(bets.length ? ["", ...bets, "", `_${e(RULE)}_`] : []),
      ...(!match.odds && match.modelSource !== "historical-strength" ? [`_${e("Poucos dados sobre estas equipas: leva estas percentagens com cautela.")}_`] : []),
    ]),
    ...link(appUrl),
  ].join("\n");
}

/** Botões por baixo da caixa de texto: escrevem o comando por ti. */
export const BUTTONS: Record<string, string> = { "🎯 Escolhas do dia": "/picks", "🔴 Ao vivo": "/live", "🗓 Jogos de hoje": "/hoje", "📊 Registo": "/registo" };
export const KEYBOARD = { keyboard: [Object.keys(BUTTONS).slice(0, 2), Object.keys(BUTTONS).slice(2)].map((row) => row.map((text) => ({ text }))), resize_keyboard: true, is_persistent: true };
export const BOT_MENU = [
  { command: "picks", description: "Escolhas do dia, as mesmas da app" },
  { command: "jogo", description: "Prognóstico de uma equipa: /jogo Benfica" },
  { command: "live", description: "Jogos a decorrer" },
  { command: "hoje", description: "Todos os jogos de hoje" },
  { command: "registo", description: "O que acertámos e falhámos" },
  { command: "resumo", description: "Resultados de hoje" },
  { command: "ajuda", description: "O que o bot sabe fazer" },
  { command: "stop", description: "Silenciar os alertas" },
];
export const helpText = (): string => [
  `*${e("O que podes pedir")}*`, "",
  ...["🎯 /picks: as escolhas do dia, iguais às da app", "🔎 /jogo Benfica: o prognóstico do próximo jogo de uma equipa", "🔴 /live: jogos a decorrer", "🗓 /hoje: todos os jogos de hoje", "📊 /registo: o que acertámos e o que falhámos", "🌙 /resumo: resultados de hoje", "🔕 /stop: silenciar · /start: voltar a ligar"].map((text) => e(text)), "",
  `_${e("A percentagem é a hipótese de acertar. Com 80%, falha 1 em cada 5.")}_`,
].join("\n");
