/** Avisos dentro da app: golos, pontos, início e fim dos jogos que interessam a esta pessoa. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchSportPicks } from "../lib/dados-client";
import { getFavorites, useFavorites } from "../lib/favoritos";
import { redCards, type MatchView } from "../lib/football";
import { noteAlert } from "../lib/avisos-recentes";
import { betNews, isQuiet, gameNews, newsFor, type Seen, type WatchGame, type Watcher } from "../lib/avisos-regras";
import { isExtraTime, ownBets, type OwnBet } from "../lib/aposta-agora";
import { loadBetLedger } from "../lib/bet-ledger";
import { loadAlerts } from "../lib/avisos-prefs";
import { sendLocalNotification } from "../lib/app-notifications";
import { loadFollowedGames, type FollowedExtra } from "../lib/jogos-seguidos";
import { notifyScoreEvent } from "../lib/live-side-effects";
import { addAlert, isBusySport, scoreUrl, type ScoreAlert } from "../lib/marcador";
import type { OtherSport } from "../lib/multi-sport-types";
import { pushCovers, usePushSync } from "../lib/push";
import { pt } from "../pt/texto";

export const watchMatch = (m: MatchView): WatchGame => ({
  id: m.id, sport: "football", leagueId: m.leagueId, league: m.league, start: m.kickoff, phase: m.phase, when: m.phase === "in" ? pt(m.detail) : "", ...(isExtraTime(m.detail) ? { extra: true } : {}), ...(m.phase === "in" ? { vermelhos: redCards(m) } : {}),
  home: { name: m.home, logo: m.homeTeam?.logo ?? null, score: m.homeScore, ...(m.homeTeam?.id ? { id: m.homeTeam.id } : {}) },
  away: { name: m.away, logo: m.awayTeam?.logo ?? null, score: m.awayScore, ...(m.awayTeam?.id ? { id: m.awayTeam.id } : {}) },
});

type Slip = ReadonlyArray<{ matchId: string; market: string; selection: string; sport?: string; kickoff?: string }>;
const pendingBets = () => loadBetLedger(window.localStorage).filter((b) => b.status === "pending" && Date.parse(b.kickoff) > Date.now() - 2 * 86_400_000);
export function useAvisos(slip: Slip, ready: boolean) {
  const [alerts, setAlerts] = useState<ScoreAlert[]>([]);
  const seen = useRef(new Map<string, Seen>()), muted = useRef(new Set<string>()), said = useRef(new Set<string>()), slipRef = useRef(slip), picks = useRef(new Set<string>()), pickSports = useRef<FollowedExtra[]>([]);
  slipRef.current = slip;
  const favorites = useFavorites();
  const jogos = useMemo(() => [...new Set(slip.map((p) => p.matchId))].sort(), [slip]);
  const [bets, setBets] = useState<OwnBet[]>([]), betsRef = useRef(bets);
  betsRef.current = bets;
  useEffect(() => {
    const read = () => setBets((old) => { const next = ownBets(slip, pendingBets()); return JSON.stringify(old) === JSON.stringify(next) ? old : next; });
    read();
    for (const name of ["marb0ro:state-updated", "marb0ro:hydrated"]) window.addEventListener(name, read);
    return () => { for (const name of ["marb0ro:state-updated", "marb0ro:hydrated"]) window.removeEventListener(name, read); };
  }, [slip]);
  usePushSync(ready, jogos, bets, favorites);

  const watcher = useCallback((): Watcher => ({ prefs: loadAlerts(), favoritos: getFavorites(), jogos: slipRef.current.map((p) => p.matchId), apostas: betsRef.current }), []);
  const watchGames = useCallback((games: WatchGame[]) => {
    const now = Date.now(), own = watcher(), news = games.flatMap((game) => {
      const key = `${game.sport}:${game.id}`, before = seen.current.get(key), result = gameNews(before, game, now);
      seen.current.set(key, result.seen);
      return [...result.news, ...(own.prefs.aposta ? betNews(own.apostas ?? [], before, game) : [])];
    });
    if (!news.length) return;
    // Quem ainda não escolheu equipas vê os golos de todos os jogos de futebol dentro da app, mas sem avisos do sistema.
    const none = !own.favoritos.length, mine = new Set([...newsFor(own, news.filter((n) => n.kind !== "aposta"), picks.current), ...news.filter((n) => n.kind === "aposta")]);
    const loose = none && own.prefs.marcador && !own.prefs.semDesportos.includes("football") ? news.filter((n) => n.game.sport === "football" && n.kind === "marcador" && !mine.has(n)) : [];
    for (const item of [...mine, ...loose]) {
      // Duas leituras cruzadas podem trazer o mesmo golo duas vezes.
      const id = item.alert?.id ?? `inicio:${item.game.id}`;
      if ((muted.current.has(item.game.id) && item.kind !== "aposta") || said.current.has(id)) continue;
      said.current.add(id);
      if (item.alert) setAlerts((list) => addAlert(list, item.alert!));
      if (!mine.has(item)) continue;
      noteAlert(item);
      if (pushCovers() || isQuiet(own.prefs, now)) continue;
      if (item.alert) notifyScoreEvent(window.localStorage, item.alert);
      else {
        const minutes = Math.max(1, Math.ceil((Date.parse(item.game.start) - now) / 60_000));
        sendLocalNotification({ title: `${item.game.home.name} – ${item.game.away.name}`, body: `Começa daqui a ${minutes} ${minutes === 1 ? "minuto" : "minutos"}. ${item.game.league}`, tag: `marcador-${item.game.sport}-${item.game.id}`, dedupKey: `inicio:${item.game.id}`, url: scoreUrl({ sport: item.game.sport, matchId: item.game.id, start: item.game.start }), storage: window.localStorage });
      }
    }
  }, [watcher]);

  useEffect(() => {
    if (!ready) return;
    let active = true, timer = 0;
    const turn = async () => {
      let wait = 5 * 60_000;
      if (!document.hidden) {
        const file = await fetchSportPicks(), now = Date.now(), near = (iso?: string) => Math.abs(Date.parse(iso ?? "") - now) < 30 * 3_600_000;
        const today = (file?.escolhas ?? []).filter((p) => p.won === undefined && near(p.kickoff));
        picks.current = new Set(today.map((p) => p.matchId));
        pickSports.current = loadAlerts().escolhas ? today.map((p) => ({ id: p.matchId, sport: p.sport })) : [];
        const extra: FollowedExtra[] = [...pickSports.current, ...slipRef.current.filter((p) => p.sport && p.sport !== "football" && near(p.kickoff)).map((p) => ({ id: p.matchId, sport: p.sport as OtherSport })), ...betsRef.current.filter((b) => b.desporto !== "football").map((b) => ({ id: b.jogo, sport: b.desporto as OtherSport }))];
        const games = await loadFollowedGames(watcher(), extra).catch(() => []);
        if (!active) return;
        watchGames(games);
        const own = watcher(), wanted = games.filter((g) => newsFor({ ...own, prefs: { ...own.prefs, inicio: true } }, [{ game: g, kind: "inicio" }], picks.current).length);
        if (wanted.some((g) => g.phase === "in")) wait = 30_000;
        else if (wanted.some((g) => g.phase === "pre" && Date.parse(g.start) - now < 20 * 60_000)) wait = 60_000;
      }
      if (active) timer = window.setTimeout(() => void turn(), wait);
    };
    const back = () => { if (!document.hidden) { window.clearTimeout(timer); void turn(); } };
    timer = window.setTimeout(() => void turn(), 4000);
    document.addEventListener("visibilitychange", back);
    return () => { active = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [ready, favorites, jogos, watchGames, watcher]);

  const closeAlert = useCallback((alert: ScoreAlert, byHand: boolean) => {
    // Fechar à mão um jogo de muitos pontos cala-o até se voltar a abrir a app.
    if (byHand && isBusySport(alert.sport)) muted.current.add(alert.matchId);
    setAlerts((list) => list.filter((item) => item.id !== alert.id));
  }, []);
  return { alerts, watchGames, closeAlert };
}
