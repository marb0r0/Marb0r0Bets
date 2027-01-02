import { ODD_CHOICES, oddName, parseOdd } from "./odd-vivo.ts";
import { lisbonTime, plays } from "./hora.ts";
/** Respostas do bot com as mesmas escolhas, o mesmo registo e as mesmas contas que a app mostra. */
import { LIVE_SOURCE } from "./ao-vivo.ts";
import { TIERS, type BetTiers, type TierId } from "./bet-tiers.ts";
import { periods, SPANS, type CountFile, type CountSport, type Span } from "./contagem.ts";
import type { OtherSport } from "./multi-sport-types.ts";
import { SPORT_NAME } from "./sport-names.ts";
import { hitRange, tally, type PublicPicks, type SavedPick } from "./day-picks.ts";
import type { PublicSportPicks } from "./escolhas-modalidades.ts";
import { duel, findClubs, plainName, type RankedClub } from "./duelo.ts";
import { SEASON_LEAGUES, type SeasonFile } from "./epoca.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";
import type { SealHead } from "./selo.ts";
import { escapeTelegramMarkdownV2 as e, type TelegramSubscriberPrefs } from "./telegram-alerts.ts";

const ICON: Record<TierId, string> = { cautelosas: "🟢", normais: "🟡", arriscadas: "🔴" };
const PER_TIER = 8;
const percent = (value: number) => `${Math.round(value * 100)}%`;
const two = (value: number) => value.toFixed(2).replace(".", ",");
const time = (iso: string) => lisbonTime(iso);
const day = (iso: string) => new Date(iso).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long" });
const link = (appUrl?: string | null) => (appUrl ? [`🔗 ${e(appUrl)}`] : []);
const RULE = "Só compensa se a tua casa pagar mais do que a odd mínima.";

const line = (p: SavedPick) => {
  const mark = p.won === undefined ? "" : p.won ? "✅ " : "❌ ";
  return `${mark}${e(time(p.kickoff))} ${e(p.match)}\n     *${e(p.title)}* · ${e(percent(p.probability))} · ${e(`mín. ${two(1 / p.probability)}`)}`;
};

/** A aposta do dia em três linhas; vazio se não houver. */
const dayBetLines = (file: PublicPicks | null, dayKey: string): string[] => {
  const bet = file?.destaques?.find((p) => p.day === dayKey);
  return bet ? [`⭐ *${e("Aposta do dia")}*`, line(bet), `     ${e(`${bet.livro} paga ${two(bet.odds)}`)}`] : [];
};

/** Uma mensagem com as três categorias do dia; `null` se não houver escolhas nesse dia. */
export function formatDayPicks(file: PublicPicks | null, dayKey: string, options: { appUrl?: string | null; tomorrow?: boolean; tier?: TierId } = {}): string | null {
  const picks = (file?.escolhas ?? []).filter((p) => p.day === dayKey);
  const star = dayBetLines(file, dayKey);
  if (!picks.length) return null;
  const blocks = TIERS.filter(({ id }) => !options.tier || id === options.tier).flatMap(({ id, name, range }) => {
    const list = picks.filter((p) => p.tier === id && !p.grande && !p.mais).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).slice(0, PER_TIER);
    return list.length ? [`${ICON[id]} *${e(name)}* _${e(range)}_\n${list.map(line).join("\n")}`] : [];
  });
  const long = !options.tier || options.tier === "arriscadas" ? picks.filter((p) => p.grande).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)) : [];
  const wide = options.tier ? [] : picks.filter((p) => p.mais).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  if (wide.length) blocks.push(`➕ *${e("Mais jogos")}* _${e("odd de 1,50 para cima")}_\n${wide.slice(0, 12).map(line).join("\n")}${wide.length > 12 ? `\n${e(`E mais ${wide.length - 12} na app.`)}` : ""}`);
  if (long.length) blocks.push(`🚀 *${e("Odds de 2 a 4")}* _${e("acertam menos vezes")}_\n${long.map(line).join("\n")}`);
  return [
    `🎯 *${e(options.tomorrow ? "Escolhas de amanhã" : "Escolhas do dia")}* · ${e(day(`${dayKey}T12:00:00Z`))}`, "",
    ...(star.length && !options.tier ? [...star, ""] : []), blocks.length ? blocks.join("\n\n") : e("Não há escolhas nesta categoria."), "", `_${e(RULE)}_`, ...link(options.appUrl),
  ].join("\n");
}

const SPORT_EMOJI: Record<OtherSport, string> = {
  basketball: "🏀", tennis: "🎾", hockey: "🏒", baseball: "⚾", "american-football": "🏈", mma: "🥊", rugby: "🏉", volleyball: "🏐",
  "australian-football": "🏉", lacrosse: "🥍", handball: "🤾", futsal: "⚽", cs2: "🎮",
};
/** Barra de dez quadrados: a mesma leitura do anel da app, em texto. */
const bar = (part: number) => "🟩".repeat(Math.round(part * 10)) + "⬜".repeat(10 - Math.round(part * 10));

/** Quantas foram lançadas, acertadas e falhadas hoje, nesta semana, neste mês e neste ano. */
export function countLines(file: CountFile | null, today: string, spans: Span[] = ["dia", "semana", "mes", "ano"], sport: CountSport = "tudo"): string[] {
  return SPANS.filter((s) => spans.includes(s.id)).flatMap(({ id }) => {
    const now = periods(file, id, sport, today).find((p) => p.launched > 0 && p.label.match(/^(Hoje|Est[ae] )/));
    if (!now) return [];
    const done = now.won + now.lost;
    return [`*${e(now.label)}*: ${e(`${now.launched} ${now.launched === 1 ? "lançada" : "lançadas"}, ${now.won} ${now.won === 1 ? "certa" : "certas"}, ${now.lost} ${now.lost === 1 ? "errada" : "erradas"}${now.open ? `, ${now.open} por decidir` : ""}`)}${done ? `\n${bar(now.won / done)} *${e(percent(now.won / done))}*` : ""}`];
  });
}
export function formatCounts(file: CountFile | null, today: string, appUrl?: string | null, sport: CountSport = "tudo"): string {
  const lines = countLines(file, today, undefined, sport);
  return [`🧮 *${e("Contagem de apostas")}*`, "", lines.length ? lines.join("\n\n") : e("Ainda não há apostas contadas."), "", `_${e({ tudo: "Tudo: antes do jogo, ao vivo, jogadores, cantos e múltiplas.", f: "Só futebol.", m: "Só as outras modalidades.", x: "Só as múltiplas.", e: "Só jogadores e cantos.", v: "Só as apostas ao vivo." }[sport])}_`, ...link(appUrl)].join("\n");
}

const plainSport = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** As escolhas de hoje das outras modalidades, com o que já acertaram. Com um desporto a seguir ao comando, só as dele. */
export function formatSportPicks(file: PublicSportPicks | null, dayKey: string, appUrl?: string | null, asked = "", tier?: TierId): string {
  const wanted = plainSport(asked), only = wanted.length >= 3 ? (Object.keys(SPORT_NAME) as OtherSport[]).find((id) => plainSport(SPORT_NAME[id]).includes(wanted)) : undefined;
  const mine = (file?.escolhas ?? []).filter((p) => !only || p.sport === only), picks = mine.filter((p) => plays(p, dayKey)), done = tally(mine);
  const blocks = TIERS.filter(({ id }) => !tier || id === tier).flatMap(({ id, name, range }) => {
    const list = picks.filter((p) => p.tier === id).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    return list.length ? [`${ICON[id]} *${e(name)}* _${e(range)}_\n${list.map((p) => `${SPORT_EMOJI[p.sport] ?? "🏅"} ${line(p)} · ${e(p.liga)}`).join("\n")}`] : [];
  });
  return [
    `${only ? SPORT_EMOJI[only] : "🏅"} *${e(only ? SPORT_NAME[only] : "Outras modalidades")}* · ${e(day(`${dayKey}T12:00:00Z`))}`, "",
    blocks.length ? blocks.join("\n\n") : tier && picks.length ? e("Hoje não há escolhas nesta categoria.") : e("Ainda não há escolhas para hoje. São feitas a partir das 8 da manhã, quando há jogos com dados que cheguem."), "",
    ...(done.done ? [e(`Até agora: ${done.won} ${done.won === 1 ? "certa" : "certas"} em ${done.done}.`)] : []), ...(blocks.length ? [`_${e(RULE)}_`] : []),
    ...(picks.some((p) => p.matchId.startsWith("bm-")) ? [`[Powered by SportScore](${LIVE_SOURCE.url})`] : []), ...link(appUrl),
  ].join("\n");
}

/** Três linhas para pôr no topo da lista diária, uma por categoria. */
export const dayPicksHeader = (file: PublicPicks | null, dayKey: string): string[] => {
  const best = TIERS.flatMap(({ id, name }) => { const pick = file?.escolhas.find((p) => p.day === dayKey && p.tier === id && !p.grande && !p.mais && p.won === undefined); return pick ? [{ id, name, pick }] : []; });
  const star = file?.destaques?.some((p) => p.day === dayKey && p.won === undefined) ? ["", ...dayBetLines(file, dayKey)] : [];
  return best.length ? [...star, "", `🎯 *${e("Escolhas do dia")}* _${e("(todas em /picks)")}_`, ...best.map(({ id, pick }) => `${ICON[id]} ${e(time(pick.kickoff))} *${e(pick.title)}* · ${e(percent(pick.probability))}\n     ${e(pick.match)}`)] : [];
};

export function formatPublicRecord(file: PublicPicks | null, seal: SealHead | null, appUrl?: string | null, sports?: PublicSportPicks | null): string {
  const picks = file?.escolhas ?? [], all = tally(picks);
  const rows = TIERS.flatMap(({ id, name }) => {
    const t = tally(picks.filter((p) => p.tier === id && !p.grande && !p.mais));
    return t.done ? [`${ICON[id]} *${e(name)}*: ${e(`${t.won} ${t.won === 1 ? "certa" : "certas"} em ${t.done} (${percent(t.won / t.done)}); previsto ${percent(t.expected / t.done)}`)}`] : [];
  });
  const wide = tally(picks.filter((p) => p.mais)), long = tally(picks.filter((p) => p.grande));
  if (wide.done) rows.push(`➕ *${e("Mais jogos, desde 1,50")}*: ${e(`${wide.won} ${wide.won === 1 ? "certa" : "certas"} em ${wide.done} (${percent(wide.won / wide.done)}); previsto ${percent(wide.expected / wide.done)}`)}`);
  if (long.done) rows.push(`🚀 *${e("Odds de 2 a 4")}*: ${e(`${long.won} ${long.won === 1 ? "certa" : "certas"} em ${long.done} (${percent(long.won / long.done)}); previsto ${percent(long.expected / long.done)}`)}`);
  const [low, high] = hitRange(all.won, all.done), other = tally(sports?.escolhas ?? []);
  return [
    `📊 *${e("Como têm corrido as escolhas")}*`, "",
    ...(rows.length ? rows : [e("Ainda não há resultados. Os primeiros aparecem quando acabarem os jogos já gravados.")]),
    ...(all.done ? ["", e(all.done < 50 ? "Ainda são poucas para tirar conclusões." : `Com ${all.done} apostas, a taxa de acerto real anda entre ${percent(low)} e ${percent(high)}.`)] : []),
    ...(other.done ? ["", `🏅 *${e("Outras modalidades")}*: ${e(`${other.won} ${other.won === 1 ? "certa" : "certas"} em ${other.done} (${percent(other.won / other.done)}); previsto ${percent(other.expected / other.done)}`)}`] : []),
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
    ...(live ? [e(match.aoVivo ? "O jogo já começou." : "O jogo já começou. Usa /live para ver as apostas ao vivo abertas.")] : [
      `${e(match.home)} *${e(percent(p.home))}* · ${e("Empate")} *${e(percent(p.draw))}* · ${e(match.away)} *${e(percent(p.away))}*`,
      e(`Golos esperados: ${match.homeXg.toFixed(1).replace(".", ",")} – ${match.awayXg.toFixed(1).replace(".", ",")}`),
      ...(bets.length ? ["", ...bets, "", `_${e(RULE)}_`] : []),
      ...(!match.odds && match.modelSource !== "historical-strength" ? [`_${e("Poucos dados sobre estas equipas: leva estas percentagens com cautela.")}_`] : []),
    ]),
    ...(live && match.aoVivo ? [`[Powered by SportScore](${LIVE_SOURCE.url})`] : []),
    ...link(appUrl),
  ].join("\n");
}

const SEASON_NAMES: Record<string, { liga: string; nomes: string }> = {
  "por.1": { liga: "Liga Portugal", nomes: "portugal liga portuguesa" }, "eng.1": { liga: "Premier League", nomes: "inglaterra inglesa premier league" }, "esp.1": { liga: "La Liga", nomes: "espanha espanhola la liga" },
  "ita.1": { liga: "Serie A", nomes: "italia italiana serie a" }, "ger.1": { liga: "Bundesliga", nomes: "alemanha alema bundesliga" }, "fra.1": { liga: "Ligue 1", nomes: "franca francesa ligue 1" },
  "ned.1": { liga: "Eredivisie", nomes: "holanda paises baixos holandesa eredivisie" }, "tur.1": { liga: "Superliga da Turquia", nomes: "turquia turca" },
};
const chance = (value: number) => (value < 0.01 ? "<1%" : value > 0.99 ? ">99%" : percent(value));

/** Como pode acabar um campeonato. Sem nome dá a Liga Portugal. */
export function formatSeason(file: SeasonFile | null, query: string, appUrl?: string | null): string {
  const wanted = plainName(query), id = wanted ? Object.keys(SEASON_NAMES).find((key) => plainName(SEASON_NAMES[key].nomes).includes(wanted) || plainName(SEASON_NAMES[key].liga).includes(wanted)) : "por.1";
  const options = Object.values(SEASON_NAMES).map((x) => x.liga).join(", ");
  if (!id) return e(`Não tenho esse campeonato. Podes pedir: ${options}. Exemplo: /epoca Espanha`);
  const rows = file?.ligas[id];
  if (!rows?.length) return e("Ainda não há contas para este campeonato. Aparecem depois das primeiras jornadas.");
  const list = (zone: string, min: number) => rows.filter((r) => (r.zonas[zone] ?? 0) >= min).sort((a, b) => b.zonas[zone] - a.zonas[zone]).slice(0, 5).map((r) => `${e(r.equipa)} *${e(chance(r.zonas[zone]))}*`);
  return [
    `🏆 *${e(`Como pode acabar: ${SEASON_NAMES[id].liga}`)}*`, "",
    `*${e("Campeão")}*`, ...list("titulo", 0.01), "", `*${e(SEASON_LEAGUES[id].zonas.find((z) => z.id === "descida")!.nome)}*`, ...list("descida", 0.05), "",
    `_${e("Jogámos 5000 vezes os jogos que faltam.")}_`, ...(wanted ? [] : [`_${e("Outros: /epoca Espanha, /epoca Inglaterra…")}_`]), ...link(appUrl),
  ].join("\n");
}

/** "Benfica Real Madrid" ou "Benfica - Real Madrid": tenta todos os sítios onde os nomes se podem separar. */
export function splitClubs(clubs: RankedClub[], text: string): [RankedClub, RankedClub] | null {
  const marked = text.split(/\s+(?:-|–|x|vs\.?|contra)\s+/i);
  const tries = marked.length === 2 ? [marked] : text.trim().split(/\s+/).map((_, i, words) => [words.slice(0, i).join(" "), words.slice(i).join(" ")]).slice(1);
  let best: { pair: [RankedClub, RankedClub]; score: number } | null = null;
  for (const [a, b] of tries) {
    const home = findClubs(clubs, a)[0], away = findClubs(clubs, b)[0];
    if (!home || !away || home === away) continue;
    const exact = (club: RankedClub, query: string) => (plainName(club.name) === plainName(query) ? 2 : ` ${plainName(club.name)} `.includes(` ${plainName(query)} `) ? 1 : 0);
    const score = exact(home, a) + exact(away, b);
    if (!best || score > best.score) best = { pair: [home, away], score };
  }
  return best?.pair ?? null;
}

export function formatDuel(clubs: RankedClub[], text: string, appUrl?: string | null): string {
  if (!text.trim()) return e("Escreve dois clubes, por exemplo: /duelo Benfica - Real Madrid");
  const pair = splitClubs(clubs, text);
  if (!pair) return e("Não reconheci os dois clubes. Separa-os com um traço, por exemplo: /duelo Benfica - Real Madrid");
  const [home, away] = pair, r = duel(home, away, false);
  return [
    `⚔️ *${e(`${home.name} – ${away.name}`)}*`, e(`Se ${home.name} jogasse em casa:`), "",
    `${e(home.name)} *${e(percent(r.home))}* · ${e("Empate")} *${e(percent(r.draw))}* · ${e(away.name)} *${e(percent(r.away))}*`,
    e(`Golos esperados: ${r.golos.map((x) => x.toFixed(1).replace(".", ",")).join(" – ")}`),
    e(`Resultado mais provável: ${r.scores[0].score} (${percent(r.scores[0].p)})`),
    e(`No ranking: ${home.place}.º e ${away.place}.º`), "", `_${e("Conta só a força geral de cada clube. Para um jogo marcado usa /jogo.")}_`, ...link(appUrl),
  ].join("\n");
}

/** Botões dentro da mensagem: `p` escolhas de futebol, `m` das outras modalidades, `c` contagem. Carregar muda a própria mensagem. */
export type View = { kind: "p" | "m"; tier?: TierId } | { kind: "c"; sport: CountSport };
export function parseView(data: string): View | null {
  const [kind, value = ""] = data.split(":");
  if (kind === "c") return value === "tudo" || value === "f" || value === "m" || value === "v" || value === "x" || value === "e" ? { kind, sport: value } : null;
  if (kind !== "p" && kind !== "m") return null;
  if (value === "") return { kind };
  return TIERS.some((t) => t.id === value) ? { kind, tier: value as TierId } : null;
}
export function viewButtons(view: View): { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> } {
  const button = (text: string, data: string, on: boolean) => ({ text: on ? `• ${text}` : text, callback_data: data });
  if (view.kind === "c") return { inline_keyboard: [[button("Tudo", "c:tudo", view.sport === "tudo"), button("⚽ Futebol", "c:f", view.sport === "f"), button("🏅 Outras", "c:m", view.sport === "m"), button("🔴 Ao vivo", "c:v", view.sport === "v")], [button("🎯 Jogadores e cantos", "c:e", view.sport === "e"), button("🎟 Múltiplas", "c:x", view.sport === "x")]] };
  return { inline_keyboard: [
    TIERS.map(({ id, name }) => button(`${ICON[id]} ${name}`, `${view.kind}:${id}`, view.tier === id)),
    [button("Todas", view.kind, !view.tier), view.kind === "p" ? button("🏅 Outras modalidades", "m", false) : button("⚽ Futebol", "p", false)],
  ] };
}

/** O que uma conversa quer receber ao vivo. */
export type LiveChoiceOf = Pick<TelegramSubscriberPrefs, "active" | "live" | "semDesportos" | "ligas" | "resumo" | "eventos" | "multiplas" | "equipas" | "odd">;
const LIVE_CHOICES = [["football", "⚽ Futebol"], ["basketball", "🏀 Basquetebol"], ["hockey", "🏒 Hóquei no gelo"], ["american-football", "🏈 Futebol americano"]] as const;
const LIVE_LEAGUES = [["todas", "Todos os campeonatos"], ["grandes", "Só os grandes"], ["portugal", "Só Portugal"]] as const;
export const alertsText = (prefs: LiveChoiceOf): string => [
  `⚙️ *${e("O que recebes ao vivo")}*`, "",
  e(!prefs.active ? "Os alertas estão silenciados. Envia /start para voltares a receber." : "Carrega para ligar ou desligar. O que escolhes aqui só muda as apostas ao vivo desta conversa."),
  e(`Futebol: ${LIVE_LEAGUES.find(([id]) => id === (prefs.ligas ?? "todas"))![1].toLowerCase()}.`),
  e(`Odd: ${prefs.odd ? oddName(prefs.odd).toLowerCase() : "todas"}. Quanto mais alta, menos vezes acerta.`),
  e(prefs.equipas?.length ? `Só destas equipas: ${prefs.equipas.join(", ")}. Para receberes de todas: /equipas todas` : "Queres só as tuas equipas? Escreve, por exemplo: /equipas Benfica, Lakers"),
].join("\n");
export const alertsButtons = (prefs: LiveChoiceOf) => {
  const off = prefs.semDesportos ?? [], mark = (on: boolean) => (on ? "✅" : "⬜"), sports = LIVE_CHOICES.map(([id, name]) => ({ text: `${mark(!off.includes(id))} ${name}`, callback_data: `a:d:${id}` }));
  return { inline_keyboard: [
    sports.slice(0, 2), sports.slice(2),
    ...LIVE_LEAGUES.map(([id, name]) => [{ text: `${(prefs.ligas ?? "todas") === id ? "🔘" : "⚪"} ${name}`, callback_data: `a:l:${id}` }]),
    ODD_CHOICES.map((v) => ({ text: `${(prefs.odd ?? 0) === v ? "🔘" : "⚪"} ${v ? v.toFixed(2).replace(".", ",") : "Todas"}`, callback_data: `a:o:${v}` })),
    [{ text: `${mark(prefs.eventos !== false)} Golos, expulsões e o que vai começar`, callback_data: "a:g" }],
    [{ text: `${mark(prefs.multiplas !== false)} Múltiplas do dia`, callback_data: "a:m" }, { text: `${mark(prefs.resumo !== false)} Resumo do dia`, callback_data: "a:r" }],
  ] };
};
const MAX_TEAMS = 15;
/** `/equipas Benfica, Porto` escolhe; `/equipas todas` volta a receber tudo; sem nada só mostra. */
export function chooseTeams(prefs: TelegramSubscriberPrefs, text: string, now: string): TelegramSubscriberPrefs {
  const names = [...new Set(text.split(/[,;\n]/).map((n) => n.trim().slice(0, 40)).filter((n) => n.length >= 3))].slice(0, MAX_TEAMS);
  if (!names.length) return prefs;
  const { equipas: _old, ...rest } = prefs;
  return /^(todas|todos|limpar)$/i.test(names[0]) ? { ...rest, updatedAt: now } : { ...rest, equipas: names, updatedAt: now };
}
/** Aplica um toque num botão; `null` se não for um botão dos alertas. */
export function toggleAlert(prefs: TelegramSubscriberPrefs, data: string, now: string): TelegramSubscriberPrefs | null {
  const [kind, what, value] = data.split(":");
  if (kind !== "a") return null;
  if (what === "r") return { ...prefs, resumo: prefs.resumo === false, updatedAt: now };
  if (what === "g") return { ...prefs, eventos: prefs.eventos === false, updatedAt: now };
  if (what === "m") return { ...prefs, multiplas: prefs.multiplas === false, updatedAt: now };
  if (what === "l") { const found = LIVE_LEAGUES.find(([id]) => id === value); return found ? { ...prefs, ligas: found[0], updatedAt: now } : null; }
  if (what === "o") return { ...prefs, odd: parseOdd(value), updatedAt: now };
  if (what !== "d" || !LIVE_CHOICES.some(([id]) => id === value)) return null;
  const off = prefs.semDesportos ?? [];
  return { ...prefs, semDesportos: off.includes(value) ? off.filter((s) => s !== value) : [...off, value], updatedAt: now };
}

/** Botões por baixo da caixa de texto: escrevem o comando por ti. */
export const BUTTONS: Record<string, string> = { "🎯 Escolhas do dia": "/picks", "🔴 Ao vivo": "/live", "🏅 Modalidades": "/modalidades", "🗓 Jogos de hoje": "/hoje", "🧮 Contagem": "/contagem", "📊 Registo": "/registo", "⚙️ Alertas": "/alertas" };
export const KEYBOARD = { keyboard: [0, 2, 4, 6].map((at) => Object.keys(BUTTONS).slice(at, at + 2)).map((row) => row.map((text) => ({ text }))), resize_keyboard: true, is_persistent: true };
export const BOT_MENU = [
  { command: "picks", description: "Escolhas do dia, as mesmas da app" },
  { command: "jogo", description: "Prognóstico de uma equipa: /jogo Benfica" },
  { command: "multiplas", description: "As múltiplas de hoje, as de maior confiança" },
  { command: "live", description: "Apostas ao vivo abertas" },
  { command: "alertas", description: "Escolher os desportos e campeonatos ao vivo" },
  { command: "equipas", description: "Receber só as tuas equipas: /equipas Benfica, Lakers" },
  { command: "hoje", description: "Todos os jogos de hoje" },
  { command: "modalidades", description: "Basquetebol, hóquei, ténis e outras: /modalidades ténis" },
  { command: "contagem", description: "Lançadas, certas e erradas por dia, semana, mês e ano" },
  { command: "epoca", description: "Quem pode ser campeão: /epoca Espanha" },
  { command: "duelo", description: "Dois clubes quaisquer: /duelo Benfica - Real Madrid" },
  { command: "registo", description: "O que acertámos e falhámos" },
  { command: "resumo", description: "Resultados de hoje" },
  { command: "ajuda", description: "O que o bot sabe fazer" },
  { command: "stop", description: "Silenciar os alertas" },
];
export const helpText = (): string => [
  `*${e("O que podes pedir")}*`, "",
  ...["🎯 /picks: as escolhas do dia, iguais às da app", "🏅 /modalidades: as escolhas dos outros desportos. Só de um: /modalidades basquetebol", "🔎 /jogo Benfica: o prognóstico do próximo jogo de uma equipa", "🎟 /multiplas: as múltiplas de hoje, das mais seguras às de 7 a 10 jogos", "🔴 /live: as apostas ao vivo abertas", "⚙️ /alertas: escolher os desportos e campeonatos que recebes ao vivo", "🗓 /hoje: todos os jogos de hoje", "🏆 /epoca Espanha: quem pode ser campeão ou descer", "⚔️ /duelo Benfica - Real Madrid: e se jogassem?", "🧮 /contagem: apostas lançadas, certas e erradas", "📊 /registo: o que acertámos e o que falhámos", "🌙 /resumo: resultados de hoje", "🔕 /stop: silenciar · /start: voltar a ligar"].map((text) => e(text)), "",
  `_${e("A percentagem é a hipótese de acertar. Com 80%, falha 1 em cada 5.")}_`,
].join("\n");
