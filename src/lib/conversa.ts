/**
 * Conversa das apostas ao vivo: escolhe-as com o modelo ao vivo, segue-as ao minuto e fecha-as com o resultado.
 * Só contas, sem rede: `server/conversa.ts` trata do relógio e da memória, `scripts/vivo.ts` guarda-as para sempre.
 */
import { betNow, isExtraTime } from "./aposta-agora.ts";
import { betOutcome, betTest } from "./apostas-modalidades.ts";
import { MARKET_TITLES, tierOf } from "./bet-tiers.ts";
import { dayOf, hasSolidData, settlePick, type SavedPick } from "./day-picks.ts";
import { calculateLiveForecast, type LiveForecast, type MatchView } from "./football.ts";
import type { OwnerMessage } from "./mensagens.ts";
import { isOpenMulti, type Multi, type MultiCount } from "./multiplas.ts";
import type { OtherSport } from "./multi-sport-types.ts";
import type { TypeState } from "./tipos.ts";
import type { Experience } from "./experiencia.ts";
import { allowed, edgeOf, isMeasuredCell, type LiveMeasure } from "./vivo-medida.ts";
import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";

export type Side = { nome: string; logo: string | null };
/** `odds` é a odd mínima, ou a de uma casa quando `casa` está presente. */
export type LiveTip = SavedPick & {
  vivo: true;
  /** Quando foi enviada. */
  em: string;
  /** Minuto e resultado nesse momento. */
  minuto: string; ao: [number, number];
  liga: string; casa_: Side; fora_: Side;
  porque: string;
  /** Quando ficou decidida, e como estava o jogo. */
  fim?: string; fimMinuto?: string;
  /** Não conta: o jogo foi a prolongamento ou não acabou. */
  nula?: true;
  /** Enviada pelo bot do Telegram. */
  bot?: true;
  /** Só nas outras modalidades. */
  sport?: OtherSport; selection?: string;
  /** Hipótese que a casa dava nesse momento, sem a margem dela: serve para medir quem acerta mais. */
  mercado?: number;
  /** A nossa conta antes de a juntar à da casa, quando se juntaram. */
  nossa?: number;
  ligaId?: string;
  /** Odd mais alta do que o habitual: acerta menos vezes e mede-se à parte. */
  alta?: true;
};
/** Golos e expulsões nos jogos com apostas, e avisos do que está quase a começar. */
export type FeedEvent =
  | { id: string; em: string; tipo: "golo" | "vermelho"; jogo: string; equipa: string; texto: string; minuto: string; ao: [number, number] }
  | { id: string; em: string; tipo: "antes"; escolhas: SavedPick[] };
export type GameState = { h: number; a: number; f: "pre" | "in" | "post"; d: string; v: [number, number]; /** Quando mudou o resultado. */ g: number; /** Decisão vista uma vez, à espera de confirmação. */ x?: Record<string, [won: 0 | 1, at: number]> };
export type Feed = { em: string; apostas: LiveTip[]; eventos: FeedEvent[]; jogos: Record<string, GameState>; /** Jogos com previsão ao vivo neste momento. */ seguidos: number; /** Acerto por tipo de aposta e o que está em pausa. */ tipos?: TypeState[]; /** As múltiplas dos últimos dias e o que já acertaram. */ multiplas?: Multi[]; multiplasConta?: MultiCount | null; /** O que o administrador escreveu. */ mensagens?: OwnerMessage[] };
export const EMPTY_FEED: Feed = { em: "", apostas: [], eventos: [], jogos: {}, seguidos: 0 };

const MINUTE = 60_000, HOUR = 60 * MINUTE;
/** Quanto a conversa guarda; o resto está no registo. */
export const FEED_HOURS = 60;
const FIRST_MINUTE = 15, LAST_MINUTE = 76, MIN_P = 0.68, MAX_P = 0.88, IDEAL = 0.8;
/** Depois da prova. Em 5 534 jogos de julho de 2026 em diante, com 0,80 no centro acertam 82%; com 0,77 eram 79%. */
const USUAL_MIN_P = 0.74;
/** Enquanto não houver resultados que cheguem, envia-se pouco e só o mais seguro. */
const TRIAL_MIN_P = 0.76, TRIAL_PER_HOUR = 5, TRIAL_PER_DAY = 16, HALF_TIME_PER_HOUR = 2;
/** No teste em segredo não há limites por hora: quantos mais jogos, mais depressa se sabe. */
const TEST_PER_TURN = 3;
/** Entre duas apostas de futebol: saem uma a uma, começando pela mais forte, e não todas ao intervalo. */
export const TIP_GAP = 6 * MINUTE;
const PER_GAME = 2, GAME_GAP = 20 * MINUTE, PER_HOUR = 8, PER_DAY = 30;
/** Um golo muda tudo e pode ser anulado: espera-se antes de propor ou de dar uma aposta como decidida. */
const CALM = 3 * MINUTE, CONFIRM = 80_000;

/** Os grupos com "+" são os de odd mais alta. */
export type LiveChoice = { market: string; group: "golos" | "dupla" | "equipa" | "poucos" | "golos+" | "equipa+" | "poucos+" | "ambas+" | "vence+"; probability: number; nossa?: number };
/** Odd mínima das apostas de odd alta: abaixo de 60,6% a odd justa já passa de 1,65. */
export const HIGH_ODD = 1.65, HIGH_MIN_P = 0.5, HIGH_MAX_P = 1 / HIGH_ODD;
const HIGH_IDEALS = [0.59, 0.57, 0.54], HIGH_PER_HOUR = 4, HIGH_PER_DAY = 14, HIGH_EVERY = 25 * MINUTE;
export type LivePrice = (match: MatchView, market: string) => number | null;
/** Odd de agora numa casa: a que se foi buscar ou, nalgumas linhas de golos, a que vem com o jogo. */
function bookNow(match: MatchView, market: string, price?: LivePrice): number | null {
  const asked = price?.(match, market);
  if (asked) return asked;
  const total = match.marketTotal;
  if (match.phase !== "in" || !total) return null;
  const line = `${total.line.toFixed(1).replace(".", ",")}`;
  return market === `Over ${line}` ? total.over : market === `Under ${line}` ? total.under : null;
}
/**
 * Só os tipos que bateram certo ao intervalo em 5909 jogos posteriores ao ajuste: mais um golo, um golo de uma equipa,
 * não perder e poucos golos até ao fim. "Vence" e "não há empate" prometiam 3 a 5 pontos a mais e ficam de fora.
 */
export function liveChoices(forecast: Pick<LiveForecast, "markets" | "score" | "probabilities">, may: (group: LiveChoice["group"]) => boolean = () => true, most = MAX_P): LiveChoice[] {
  const { home, away } = forecast.score, total = home + away, of = new Map(forecast.markets.map((m) => [m.name, m.probability]));
  const wanted: Array<[string, LiveChoice["group"]]> = [
    [`Over ${total},5`, "golos"], [`Over ${total + 1},5`, "golos"], [`Casa over ${home},5`, "equipa"], [`Fora over ${away},5`, "equipa"],
    // Contra a equipa mais provável seria desmentir o prognóstico.
    [forecast.probabilities.home >= forecast.probabilities.away ? "1X" : "X2", "dupla"],
    [`Under ${total + 2},5`, "poucos"], [`Under ${total + 3},5`, "poucos"],
  ];
  return wanted.flatMap(([market, group]) => { const probability = of.get(market); return probability !== undefined && MARKET_TITLES[market] && may(group) && probability >= MIN_P && probability <= most ? [{ market, group, probability }] : []; })
    .sort((a, b) => Math.abs(a.probability - IDEAL) - Math.abs(b.probability - IDEAL));
}

/** As de odd mais alta que o jogo permite, da mais perto da hipótese pedida para a mais longe. */
export function highChoices(forecast: Pick<LiveForecast, "markets" | "score" | "probabilities">, may: (group: LiveChoice["group"]) => boolean = () => true, ideal = HIGH_IDEALS[1]): LiveChoice[] {
  const { home, away } = forecast.score, total = home + away, of = new Map(forecast.markets.map((m) => [m.name, m.probability])), first = forecast.probabilities.home >= forecast.probabilities.away;
  const wanted: Array<[string, LiveChoice["group"]]> = [
    [`Over ${total + 1},5`, "golos+"], [`Over ${total + 2},5`, "golos+"], [`Casa over ${home},5`, "equipa+"], [`Fora over ${away},5`, "equipa+"],
    ["BTTS — Sim", "ambas+"], [first ? "1" : "2", "vence+"], [`Under ${total},5`, "poucos+"], [`Under ${total + 1},5`, "poucos+"],
  ];
  return wanted.flatMap(([market, group]) => {
    // "Ambas marcam" com uma delas já a marcar é o mesmo que o golo da outra; com as duas, está decidida.
    if (group === "ambas+" && total > 0) return [];
    const probability = of.get(market);
    return probability !== undefined && MARKET_TITLES[market] && may(group) && probability >= HIGH_MIN_P && probability <= HIGH_MAX_P ? [{ market, group, probability }] : [];
  }).sort((a, b) => Math.abs(a.probability - ideal) - Math.abs(b.probability - ideal));
}

const comma = (v: number, digits = 1) => v.toFixed(digits).replace(".", ",");
function reason(match: MatchView, f: LiveForecast, choice: LiveChoice): string {
  const more = f.remainingXg.home + f.remainingXg.away, [hr, ar] = match.vermelhos ?? [0, 0];
  const text = choice.group === "vence+" ? `Vence em ${Math.round(choice.probability * 100)}% e empata em ${Math.round(f.probabilities.draw * 100)}% das vezes.`
    : choice.group === "ambas+" ? `Esperamos mais ${comma(f.remainingXg.home)} golos de uma equipa e ${comma(f.remainingXg.away)} da outra.`
    : choice.group === "equipa" || choice.group === "equipa+"
    ? `Esperamos mais ${comma(choice.market.startsWith("Casa") ? f.remainingXg.home : f.remainingXg.away)} golos desta equipa até ao fim.`
    : choice.group === "dupla" ? `Vence em ${Math.round(Math.max(f.probabilities.home, f.probabilities.away) * 100)}% e empata em ${Math.round(f.probabilities.draw * 100)}% das vezes.`
      : `Esperamos mais ${comma(more)} golos até ao fim.`;
  return hr !== ar ? `${text} ${hr > ar ? match.home : match.away} joga com menos um.` : text;
}
const side = (nome: string, team: MatchView["homeTeam"]): Side => ({ nome, logo: team?.logo ?? null });

export function makeTip(match: MatchView, market: string, probability: number, porque: string, now: number, bot = false, price?: LivePrice, alta = false): LiveTip {
  const title = MARKET_TITLES[market](match.home, match.away), house = price ? bookChance(match, market, price) : null, minimum = Math.ceil(100 / probability - 1e-6) / 100, book = bookNow(match, market, price), odds = book ?? minimum;
  return {
    day: dayOf(new Date(now).toISOString()), tier: tierOf(odds), matchId: match.id, match: `${match.home} – ${match.away}`, kickoff: match.kickoff, market, title,
    probability: Number(probability.toFixed(4)), odds: Number(odds.toFixed(2)), ...(book ? { casa: true as const } : {}), ...(house ? { mercado: Number(house.toFixed(4)) } : {}), ligaId: match.leagueId, vivo: true, em: new Date(now).toISOString(), minuto: match.detail, ao: [match.homeScore ?? 0, match.awayScore ?? 0],
    liga: match.league, casa_: side(match.home, match.homeTeam), fora_: side(match.away, match.awayTeam), porque, ...(alta ? { alta: true as const } : {}), ...(bot ? { bot: true as const } : {}),
  };
}
export const tipKey = (p: Pick<LiveTip, "matchId" | "market">): string => `${p.matchId}|${p.market}`;

const settled = (tip: LiveTip) => tip.won !== undefined || tip.nula === true;
const gameOf = (m: MatchView) => ({ sport: "football" as const, phase: m.phase, home: { name: m.home, score: m.homeScore }, away: { name: m.away, score: m.awayScore }, ...(isExtraTime(m.detail) ? { extra: true } : {}) });

/** Fecha uma aposta com o jogo acabado. Prolongamento não conta: não se sabe o resultado aos 90. */
export function closeTip(tip: LiveTip, match: MatchView, now: number): LiveTip {
  if (settled(tip) || match.phase !== "post") return tip;
  const done = settlePick(tip, match), fim = new Date(now).toISOString();
  if (done.won !== undefined) return { ...done, fim };
  return isExtraTime(match.detail) ? { ...tip, nula: true, fim } : tip;
}

export type Turn = { matches: readonly MatchView[]; /** Escolhas de antes dos jogos, para avisar que vão começar. */ picks?: readonly SavedPick[]; now: number; /** Em pausa segue o que já foi enviado, mas não propõe nada. */ paused?: boolean; /** Preços ao vivo das casas, quando os há. */ price?: LivePrice; /** O que já se mediu em cada altura do jogo. */ measure?: LiveMeasure | null; /** Como correram as já enviadas. */ experience?: Experience | null; /** Só estes tipos se propõem. */ tipos?: (group: string, small?: boolean) => boolean; /** Teste em segredo dos tipos em pausa, sem limites por hora. */ teste?: boolean; /** Apostas que o preço das casas recusou há pouco. */ recusadas?: ReadonlySet<string> };
export function advance(before: Feed, { matches, picks = [], now, paused, price, measure = null, experience = null, tipos = () => true, teste = false, recusadas }: Turn): Feed {
  const em = new Date(now).toISOString(), recent = (iso: string) => now - Date.parse(iso) < FEED_HOURS * HOUR;
  let apostas = before.apostas.filter((t) => recent(t.em) || !settled(t));
  const eventos = before.eventos.filter((e) => recent(e.em)), jogos: Feed["jogos"] = {}, ready: Array<{ match: MatchView; forecast: LiveForecast }> = [];
  let seguidos = 0;

  for (const m of matches) {
    const mine = apostas.filter((t) => t.matchId === m.id && !settled(t)), old = before.jogos[m.id];
    if (m.phase === "pre" || m.homeScore === null || m.awayScore === null) { if (old && mine.length) jogos[m.id] = old; continue; }
    if (m.phase === "post" && !mine.length) continue;
    const state: GameState = { h: m.homeScore, a: m.awayScore, f: m.phase, d: m.detail, v: m.vermelhos ?? old?.v ?? [0, 0], g: old && (old.h !== m.homeScore || old.a !== m.awayScore) ? now : old?.g ?? 0 };
    if (old && mine.length && !isExtraTime(m.detail)) {
      const at = { em, jogo: m.id, minuto: m.phase === "post" ? "Fim" : m.detail, ao: [state.h, state.a] as [number, number] };
      for (const [equipa, gained] of [[m.home, state.h - old.h], [m.away, state.a - old.a]] as const) if (gained > 0) eventos.push({ id: `g:${m.id}:${state.h}-${state.a}:${equipa}`, tipo: "golo", equipa, texto: `Golo: ${equipa}`, ...at });
      for (const [equipa, gained] of [[m.home, state.v[0] - old.v[0]], [m.away, state.v[1] - old.v[1]]] as const) if (gained > 0) eventos.push({ id: `v:${m.id}:${state.v.join("-")}:${equipa}`, tipo: "vermelho", equipa, texto: `Expulsão: ${equipa}`, ...at });
    }
    if (mine.length) {
      const seen: NonNullable<GameState["x"]> = {};
      apostas = apostas.map((t) => {
        if (t.matchId !== m.id || settled(t)) return t;
        if (m.phase === "post") return closeTip(t, m, now);
        const now_ = betNow({ mercado: t.market, selecao: t.title }, gameOf(m)), was = old?.x?.[t.market];
        if (now_ === null) return t;
        const first = was && was[0] === Number(now_) ? was[1] : now;
        // Um golo pode ser anulado pelo VAR: só conta se ainda lá estiver na leitura seguinte.
        if (now - first < CONFIRM) { seen[t.market] = [now_ ? 1 : 0, first]; return t; }
        return { ...t, won: now_, score: `${m.homeScore}–${m.awayScore}`, fim: em, fimMinuto: m.detail };
      });
      if (Object.keys(seen).length) state.x = seen;
    }
    if (m.phase === "in") {
      jogos[m.id] = state;
      const forecast = !isExtraTime(m.detail) && (m.priorSource === "odds" || hasSolidData(m)) ? calculateLiveForecast(m) : null;
      if (forecast) { seguidos += 1; if (old && now - state.g >= CALM) ready.push({ match: m, forecast }); }
    } else if (apostas.some((t) => t.matchId === m.id && !settled(t))) jogos[m.id] = state;
  }
  // Um jogo que desaparece do quadro por um momento não perde o que já se sabia dele.
  for (const [id, state] of Object.entries(before.jogos)) if (!jogos[id] && apostas.some((t) => t.matchId === id && !settled(t))) jogos[id] = state;

  if (!paused) {
    const spoke = (list: readonly LiveTip[]) => !teste && list.some((t) => !t.bot && !t.sport && now - Date.parse(t.em) < TIP_GAP);
    const known = new Set([...apostas.map(tipKey), ...(recusadas ?? [])]), today = dayOf(em), auto = apostas.filter((t) => !t.bot && !t.sport && !t.alta), lastHour = auto.filter((t) => now - Date.parse(t.em) < HOUR).length, day = auto.filter((t) => t.day === today).length;
    const trial = experience?.trial === true, least = trial ? TRIAL_MIN_P : USUAL_MIN_P;
    const room = teste ? TEST_PER_TURN : Math.min(spoke(apostas) ? 0 : 1, (trial ? TRIAL_PER_HOUR : PER_HOUR) - lastHour, (trial ? TRIAL_PER_DAY : PER_DAY) - day);
    // Ao intervalo há muitos jogos parados ao mesmo tempo: sem isto quase todas as apostas saíam nessa altura.
    const breaks = teste ? 0 : auto.filter((t) => isBreak(t.minuto) && now - Date.parse(t.em) < HOUR).length;
    const options = ready.flatMap(({ match, forecast }) => {
      if (forecast.minute < FIRST_MINUTE || forecast.minute > LAST_MINUTE || forecast.varFreezeAlert) return [];
      const mine = apostas.filter((t) => t.matchId === match.id && !t.alta);
      if (mine.length >= PER_GAME || mine.some((t) => now - Date.parse(t.em) < GAME_GAP)) return [];
      const known_ = isKnown(match);
      if ((trial && !teste && !known_ && !price) || (isBreak(match.detail) && breaks >= HALF_TIME_PER_HOUR)) return [];
      const choices = learnt(careful(match, liveChoices(forecast, (group) => tipos(group, isSmall(match.id)) && allowed(measure, "football", forecast.minute, group), experience ? CEILING : MAX_P), price, experience?.casa), experience, least);
      const choice = choices.find((c) => !known.has(`${match.id}|${c.market}`) && !mine.some((t) => sameIdea(t.market, c.market)) && pays(match, c, price) && (!trial || !price || bookNow(match, c.market, price) !== null));
      if (!choice) return [];
      const data = (match.priorSource === "odds" ? 0.06 : 0) + (known_ ? 0.08 : 0) + (isBreak(match.detail) ? -0.03 : 0) + Math.max(-0.04, Math.min(0.04, edgeOf(measure, "football", forecast.minute, choice.group)));
      return [{ match, forecast, choice, rank: data - Math.abs(choice.probability - IDEAL) }];
    }).sort((a, b) => b.rank - a.rank);
    // Com jogos para as duas, as de odd alta também têm a sua vez: sem isto as habituais ocupavam sempre o lugar.
    const highDue = !apostas.some((t) => t.alta && !t.sport && now - Date.parse(t.em) < HIGH_EVERY) && apostas.some((t) => !t.alta && !t.sport && now - Date.parse(t.em) < HIGH_EVERY);
    const sendHigh = () => {
      // Odds mais altas, à parte: uma por jogo, só com tipos já medidos nessa altura do jogo.
      const high = apostas.filter((t) => t.alta && !t.sport), highDay = high.filter((t) => t.day === today).length, highHour = high.filter((t) => now - Date.parse(t.em) < HOUR);
      if (teste || (highDay < HIGH_PER_DAY && highHour.length < HIGH_PER_HOUR && !spoke(apostas))) {
        // Vai variando a odd entre 1,65 e 1,85: mais acima falha mais de metade.
        const ideal = HIGH_IDEALS[highDay % HIGH_IDEALS.length], sure = (minute: number, small: boolean) => (group: LiveChoice["group"]) => tipos(group, small) && isMeasuredCell(measure, "football", minute, group) && allowed(measure, "football", minute, group);
        const found = ready.flatMap(({ match, forecast }) => {
          if (forecast.minute < FIRST_MINUTE || forecast.minute > LAST_MINUTE || forecast.varFreezeAlert || (!teste && !price && (!isKnown(match) || blind(match)))) return [];
          const mine = apostas.filter((t) => t.matchId === match.id);
          if (mine.some((t) => t.alta || now - Date.parse(t.em) < GAME_GAP / 2)) return [];
          const choice = highChoices(forecast, sure(forecast.minute, isSmall(match.id)), ideal).map((c) => ({ ...c, probability: c.probability - (experience?.cut(c.group) ?? 0) }))
            .find((c) => c.probability >= HIGH_MIN_P && !known.has(`${match.id}|${c.market}`) && !mine.some((t) => sameIdea(t.market, c.market) || opposite(t.market, c.market)) && pays(match, c, price));
          return choice ? [{ match, forecast, choice, rank: (isKnown(match) ? 0.05 : 0) + (match.priorSource === "odds" ? 0.05 : 0) - Math.abs(choice.probability - ideal) }] : [];
        }).sort((a, b) => b.rank - a.rank)[0];
        if (found) apostas.push(makeTip(found.match, found.choice.market, found.choice.probability, reason(found.match, found.forecast, found.choice), now, false, price, true));
      }
    };
    if (highDue) sendHigh();
    if (!spoke(apostas)) for (const { match, forecast, choice } of options.slice(0, Math.max(0, room))) apostas.push({ ...makeTip(match, choice.market, choice.probability, reason(match, forecast, choice), now, false, price), ...(choice.nossa ? { nossa: choice.nossa } : {}) });

    if (!highDue) sendHigh();

    const told = new Set(eventos.flatMap((e) => (e.tipo === "antes" ? e.escolhas.map((p) => `${p.tier}|${tipKey(p)}`) : [])));
    const soon = picks.filter((p) => { const left = Date.parse(p.kickoff) - now; return p.won === undefined && left > 0 && left <= HOUR && !told.has(`${p.tier}|${tipKey(p)}`); }).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
    // De meia em meia hora, para não encher a conversa.
    const lastSoon = eventos.reduce((at, e) => (e.tipo === "antes" ? Math.max(at, Date.parse(e.em)) : at), 0);
    if (soon.length && now - lastSoon >= 25 * MINUTE) eventos.push({ id: `a:${em}`, em, tipo: "antes", escolhas: soon.slice(0, 12) });
  }
  return { em, apostas, eventos, jogos, seguidos };
}
/** Quando se conhece o preço de agora e ele não chega ao mínimo, a aposta não se envia. */
/** Uma casa a pagar muito acima da nossa conta sabe alguma coisa que nós não sabemos, ou tem a odd atrasada: não se envia. */
const TOO_GOOD = 1.15;
/** Sem odds antes do jogo, as contas partem só do histórico das equipas: é o caso dos campeonatos mais pequenos. */
const blind = (match: MatchView): boolean => match.priorSource !== "odds";
const OPPOSITE: Array<[RegExp, (m: RegExpExecArray) => string]> = [[/^(Casa |Fora )?(over|under) (.+)$/i, (m) => `${m[1] ?? ""}${m[2][0] === m[2][0].toUpperCase() ? (/^over$/i.test(m[2]) ? "Under" : "Over") : /^over$/i.test(m[2]) ? "under" : "over"} ${m[3]}`], [/^1X$/, () => "2"], [/^X2$/, () => "1"], [/^12$/, () => "X"]];
/** A hipótese que a casa dá, já sem a margem. Sem o outro lado do mercado tira-se uma margem normal. */
export function bookChance(match: MatchView, market: string, price: LivePrice): number | null {
  const odd = price(match, market);
  if (!odd) return null;
  const rule = OPPOSITE.find(([re]) => re.test(market)), other = rule ? price(match, rule[1](rule[0].exec(market)!)) : null;
  const sum = other ? 1 / odd + 1 / other : 0;
  return sum > 1 && sum < 1.25 ? 1 / odd / sum : 1 / odd / 1.06;
}
/**
 * Nos campeonatos sem odds antes do jogo: com a casa à vista, metade da conta é dela; sem ela, desconta-se o que os
 * testes mostraram a mais quando não se conhece bem a força das equipas.
 */
const SHY = 0.02;
function careful(match: MatchView, choices: LiveChoice[], price?: LivePrice, trust = 0): LiveChoice[] {
  if (!blind(match) && !(trust && price)) return choices;
  return choices.map((c) => {
    const house = price ? bookChance(match, c.market, price) : null, less = blind(match) && (c.group === "dupla" || c.group === "equipa") ? SHY : 0, weight = blind(match) ? 0.5 : trust;
    return { ...c, ...(house ? { nossa: Number(c.probability.toFixed(4)) } : {}), probability: house ? c.probability * (1 - weight) + house * weight : c.probability - less };
  }).filter((c) => c.probability >= MIN_P).sort((a, b) => Math.abs(a.probability - IDEAL) - Math.abs(b.probability - IDEAL));
}
const isBreak = (detail: string) => /^(HT|Intervalo)/i.test(detail);
/** Campeonatos que quase todas as casas têm à vista. */
const isKnown = (match: MatchView) => PRIORITY_LEAGUE_IDS.includes(match.leagueId) || match.leagueId.startsWith("por.");
/** Antes de descontar o que as apostas enviadas falharam a mais, aceita-se um pouco acima do habitual. */
const CEILING = 0.93;
function learnt(choices: LiveChoice[], experience: Experience | null, least: number): LiveChoice[] {
  return choices.map((c) => ({ ...c, probability: c.probability - (experience?.cut(c.group) ?? 0) })).filter((c) => c.probability >= least && c.probability <= MAX_P)
    .sort((a, b) => Math.abs(a.probability - IDEAL) - Math.abs(b.probability - IDEAL));
}
/**
 * Campeonatos que chegam pela fonte aberta. O ao vivo só foi medido nos outros: contam também à parte, e param e voltam
 * como qualquer tipo de aposta.
 */
export const SMALL = "pequenos";
export const isSmall = (matchId: string): boolean => matchId.startsWith("om-");
/** A que família pertence uma aposta já enviada. */
export const liveGroupOf = (t: Pick<LiveTip, "market" | "sport" | "alta">): string => (t.alta ? `${familyOf(t)}+` : familyOf(t));
const familyOf = (t: Pick<LiveTip, "market" | "sport">): string => (t.market === "1" || t.market === "2" ? "vence" : /^BTTS/.test(t.market) ? "ambas" : t.sport ? `${t.sport}` : /^Over/.test(t.market) ? "golos" : /^Under/.test(t.market) ? "poucos" : /over/.test(t.market) ? "equipa" : "dupla");
const pays = (match: MatchView, c: LiveChoice, price?: LivePrice) => { const book = bookNow(match, c.market, price); return book === null || (book * c.probability >= 1 && book * c.probability <= TOO_GOOD); };
const idea = (market: string) => (/^Over/.test(market) ? "golos" : /^Under/.test(market) ? "poucos" : /over/.test(market) ? market.slice(0, 4) : market);
const sameIdea = (a: string, b: string) => idea(a) === idea(b);
/** Mais golos e menos golos no mesmo jogo contradizem-se. */
const opposite = (a: string, b: string) => /^Under/.test(a) !== /^Under/.test(b) && [a, b].every((m) => /over|under|BTTS/i.test(m));

/** Fecha uma aposta das outras modalidades com os pontos finais. */
export function closeSportTip(tip: LiveTip, hs: number, as: number, now: number): LiveTip {
  if (settled(tip) || !tip.sport) return tip;
  const [home, away] = sidesOf(tip.match), won = betOutcome({ market: tip.market, selection: tip.selection ?? tip.title }, { home, away, hs, as });
  return won === null ? tip : { ...tip, won, score: `${hs}–${as}`, fim: new Date(now).toISOString() };
}
/** Junta duas cópias do registo: o que já foi enviado não muda, só se acrescenta o fecho. */
export function mergeTips(saved: readonly LiveTip[], fresh: readonly LiveTip[]): LiveTip[] {
  const out = new Map(saved.map((t) => [tipKey(t), t]));
  for (const t of fresh) {
    const own = out.get(tipKey(t));
    if (!own) out.set(tipKey(t), t);
    else if (!settled(own) && settled(t)) out.set(tipKey(t), { ...own, ...(t.won === undefined ? {} : { won: t.won }), ...(t.score ? { score: t.score } : {}), ...(t.nula ? { nula: true as const } : {}), ...(t.fim ? { fim: t.fim } : {}), ...(t.fimMinuto ? { fimMinuto: t.fimMinuto } : {}) });
  }
  return [...out.values()].sort((a, b) => a.em.localeCompare(b.em));
}
/** Só isto conta: as anuladas não são certas nem erradas. */
export const counted = (tips: readonly LiveTip[]): LiveTip[] => tips.filter((t) => !t.nula);
export type LiveFile = { em: string; apostas: LiveTip[] };

const text = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const sidesOf = (match: unknown): [string, string] => { const [home = "", away = ""] = String(match).split(" – "); return [home, away]; };
/** O registo público só recebe o que tem a forma certa. */
export const isTip = (raw: unknown): raw is LiveTip => {
  const t = raw as Partial<LiveTip> | null;
  return Boolean(t && t.vivo === true && text(t.matchId) && text(t.market, 120) && (t.sport ? text(t.selection) && betTest({ market: t.market!, selection: t.selection! }, ...sidesOf(t.match)) !== null : Object.prototype.hasOwnProperty.call(MARKET_TITLES, t.market!)) && text(t.title) && text(t.match) && Number.isFinite(Date.parse(t.em ?? "")) && Number.isFinite(Date.parse(t.kickoff ?? ""))
    && Date.parse(t.em!) >= Date.parse(t.kickoff!) - 5 * MINUTE && typeof t.probability === "number" && t.probability > 0 && t.probability < 1 && Array.isArray(t.ao) && ["cautelosas", "normais", "arriscadas"].includes(t.tier ?? ""));
};

/** Uma linha da conversa, da mais antiga para a mais recente. */
export type Line = { id: string; em: string; dia: string } & ({ tipo: "aposta"; aposta: LiveTip } | { tipo: "fecho"; aposta: LiveTip } | { tipo: "evento"; evento: FeedEvent } | { tipo: "resumo"; resumo: DaySummary } | { tipo: "mensagem"; mensagem: OwnerMessage } | { tipo: "multipla"; multipla: Multi } | { tipo: "fecho-multipla"; multipla: Multi });
export type DaySummary = { certas: number; erradas: number; previstas: number; /** A certa com a odd mais alta. */ melhor: LiveTip | null; altas?: { certas: number; total: number } };
/** Uma linha a fechar cada dia, quando já não falta decidir nada desse dia. `quiet`: hoje já não há jogos a decorrer. */
const tallyOf = (list: readonly LiveTip[]) => ({ certas: list.filter((t) => t.won).length, total: list.length });
/** As de odd alta acertam menos vezes por natureza: juntas às habituais escondiam as duas coisas. */
export const splitTips = (closed: readonly LiveTip[]) => ({ habituais: tallyOf(closed.filter((t) => !t.alta)), altas: tallyOf(closed.filter((t) => t.alta)) });
export function summaryNote(r: DaySummary): string {
  const total = r.certas + r.erradas;
  if (!r.altas) return `Contávamos com ${Math.round(r.previstas)}.`;
  const usual = total - r.altas.total;
  return `${usual ? `Habituais: ${r.certas - r.altas.certas} em ${usual}. ` : ""}Odd alta: ${r.altas.certas} em ${r.altas.total}.`;
}
export function summaryLines(tips: readonly LiveTip[], today: string, quiet: boolean): Line[] {
  const days = new Map<string, LiveTip[]>();
  for (const t of counted(tips)) days.set(t.day, [...(days.get(t.day) ?? []), t]);
  return [...days].flatMap(([dia, list]): Line[] => {
    if (list.some((t) => t.won === undefined) || (dia >= today && !quiet)) return [];
    const won = list.filter((t) => t.won), em = list.reduce((at, t) => ((t.fim ?? t.em) > at ? t.fim ?? t.em : at), "");
    return [{ id: `r:${dia}`, em, dia, tipo: "resumo", resumo: { certas: won.length, erradas: list.length - won.length, previstas: list.reduce((s, t) => s + t.probability, 0), ...(list.some((t) => t.alta) ? { altas: tallyOf(list.filter((t) => t.alta)) } : {}), melhor: [...won].sort((a, b) => b.odds - a.odds)[0] ?? null } }];
  });
}
/** Quantas estavam certas nesse dia quando esta se decidiu, contando com ela. */
export function dayTally(tips: readonly LiveTip[], tip: LiveTip): { certas: number; total: number } {
  const done = counted(tips).filter((t) => t.day === tip.day && t.won !== undefined && (t.fim ?? "") <= (tip.fim ?? "9"));
  return { certas: done.filter((t) => t.won).length, total: done.length };
}
export const messageLines = (list: readonly OwnerMessage[]): Line[] => list.map((mensagem) => ({ id: `w:${mensagem.id}`, em: mensagem.em, dia: dayOf(mensagem.em), tipo: "mensagem", mensagem }));
export function multiLines(list: readonly Multi[]): Line[] {
  return list.flatMap((multipla): Line[] => [
    { id: `m:${multipla.id}`, em: multipla.em, dia: dayOf(multipla.em), tipo: "multipla", multipla },
    ...(!isOpenMulti(multipla) && multipla.fim ? [{ id: `n:${multipla.id}`, em: multipla.fim, dia: dayOf(multipla.fim), tipo: "fecho-multipla" as const, multipla }] : []),
  ]);
}
export function linesOf(tips: readonly LiveTip[], events: readonly FeedEvent[]): Line[] {
  const line = (id: string, em: string) => ({ id, em, dia: dayOf(em) });
  return [
    ...tips.map((aposta): Line => ({ ...line(`t:${tipKey(aposta)}`, aposta.em), tipo: "aposta", aposta })),
    ...tips.flatMap((aposta): Line[] => (settled(aposta) && aposta.fim ? [{ ...line(`f:${tipKey(aposta)}`, aposta.fim), tipo: "fecho", aposta }] : [])),
    ...events.map((evento): Line => ({ ...line(evento.id, evento.em), tipo: "evento", evento })),
  ].sort((a, b) => a.em.localeCompare(b.em) || order(a) - order(b));
}
const order = (l: Line) => (l.tipo === "resumo" ? 2 : l.tipo === "fecho" || l.tipo === "fecho-multipla" ? 1 : 0);
export const sortLines = (lines: Line[]): Line[] => lines.sort((a, b) => a.dia.localeCompare(b.dia) || a.em.localeCompare(b.em) || order(a) - order(b));
