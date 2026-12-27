import assert from "node:assert/strict";
import test from "node:test";
import { buildHandballPt, handballGames, updateHandballPt } from "./andebol-pt.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { HANDBALL_PT, setPoints, type PointsFile } from "../src/lib/pontos.ts";
import { leagueKeyOf, sportForecast, sportTiers } from "../src/lib/sport-card.ts";
import type { SportRow } from "./recolher-modalidades.ts";

const NAMES: Record<string, string> = { S: "SPORTING CP", G: "Ginásio Clube de Santo Tirso", C: "AD CARVALHOS", M: "MARÍTIMO MADEIRA ANDEBOL SAD", B: "CF OS BELENENSES", V: "VITÓRIA SC", A: "ABC DE BRAGA", P: "PÓVOA AC", N: "AVANCA", F: "FC PORTO", L: "SL BENFICA", W: "ÁGUAS SANTAS MILANEZA" };
/** Resultados reais da primeira volta de 2026/27: dia, mês, equipas, golos. */
const SEASON = "2608SN4623 2908SG3725 2908CM2131 2908BV2724 2908AP3231 2908NF2042 2908LW3423 0509GM2032 0509WB3128 0509VC3528 0509PL3037 1209NG3036 1209MV3837 1209CW2331 1209LF3337 1209BP2528 1309AS3243 1909GV2628 1909NA2627 1909SL3227 1909PC3326 1909WM2729 2009FB4025 2309AG3428 2309VW3329 2309MP3837 2309BS2743 2309LN3820 2309CF2440 2609GW3138 2609AL3439 2609NB3126 2609PV3027 2609SC4427 2709FM3527 3009FA3924 0310LG3821 0310WP3032 0310VF2147 0310BA2823 0510CN2625 0510SV5123 1010GP2829 1010LB3530 1010AC3026 1010NM2236 1710BG2721 1710VN2020 1810PF3343 1810WS2837 1910CL2635 2010MA3231 2410GF3047 2410NW2434 2510BC3631 2510LM2728 2510SP4331 2510AV3029 3110CG2428 3110PN2924 3110VL2537 3110WA2322 0111FS3432 0111MB2622 1211MS2741 1411GS2339 1411MC4327 1411VB3336 1411PA3329 1411FN4327 1411WL2726 2111AF2741 2111CV2529 2111LP3126 2211MG3024 2211NS2541 2711WC2626 2811GN2422 2811VM2729 2811FL3827 2811SA3926 2811PB3228 0512VG3320 0512AN2529 0512CP2736 0512BF2648 0612LS2633 0612MW3123 1212FW4424 1212PM3231 1512SB4429 1512FC4826 1612GA2728 1612WV2422 1612NL2627 1912WG2725 1912LA4328 1912BN3123 1912VP2833 1912CS2441 2012MF3043 2112SM4023 2312PW2623 2312NC2722"
  .split(" ").map((x): SportRow => [x, Date.UTC(2026, Number(x.slice(2, 4)) - 1, Number(x.slice(0, 2)), 17), NAMES[x[4]], NAMES[x[5]], Number(x.slice(6, 8)), Number(x.slice(8)), "2026", 0]);

test("andebol português: lê os jogos acabados e deixa os que faltam", () => {
  const game = (id: string, date: string, home: string, away: string, goals: [string | null, string | null], prova = "PO01 - Campeonato Betclic Masculino") => JSON.stringify({ PJO_NUM_JORNADA: "1", ID_PROVA_JOGO: id, JOG_DATA: date, JOG_HORA: "16:00", EQUIPA_CASA: home, JOG_GOLOS_CASA: goals[0], JOG_GOLOS_FORA: goals[1], EQUIPA_FORA: away, PRO_DESCRICAO: prova });
  const page = `<script>var x=[${[game("1", "2026-08-29", "SPORTING CP ", "ABC DE BRAGA /X", ["37", "25"]), game("2", "2027-01-30", "A", "B", [null, null]), game("3", "2027-02-06", "A", "B", ["10", "0"]), game("4", "2026-09-06", "A", "B", ["20", "21"], "PO09 - Feminino")].join(",")}]</script>`, rows = handballGames(page, (raw) => raw.split("/")[0].trim());
  assert.deepEqual(rows.map(([, , ...r]) => r), [["SPORTING CP", "ABC DE BRAGA", 37, 25, "2026", 0]]);
  assert.equal(new Date(rows[0][1]).toISOString(), "2026-08-29T16:00:00.000Z");
});

test("andebol português: prevê com os resultados da federação e com os nomes da app", () => {
  const built = buildHandballPt(SEASON)!;
  assert.ok(built.desvio.margem < 7 && built.desvio.margem > 4, String(built.desvio.margem));
  const event = { id: "as-handball-1", sport: "handball", leagueKey: "andebol", competition: "Campeonato, Portugal", home: "Avanca", away: "FC Porto", start: "2027-02-20T17:00:00.000Z", phase: "pre", detail: "", homeScore: null, awayScore: null, odds: null, analysis: null, linescores: null } as unknown as MultiSportEvent;
  const files = new Map<string, unknown>([["pontos.json", { em: "", ligas: {} } satisfies PointsFile]]), log: string[] = [];
  updateHandballPt({ read: <T,>(name: string, fallback: T) => (files.get(name) as T) ?? fallback, write: (name, value) => void files.set(name, value), log: (line) => void log.push(line), events: [event] }, SEASON);
  const file = files.get("pontos.json") as PointsFile;
  assert.equal(file.ligas[HANDBALL_PT].nomes?.avanca, "avanca");
  assert.match(log[0], /104 jogos/);
  setPoints(file);
  try {
    assert.equal(leagueKeyOf(event), HANDBALL_PT);
    assert.equal(leagueKeyOf({ ...event, home: "Benfica (F)" }), "andebol");
    const forecast = sportForecast(event)!, draw = 1 - forecast.home - forecast.away;
    assert.ok(forecast.away > 0.85, String(forecast.away));
    assert.ok(draw > 0 && draw < 0.08, String(draw));
    assert.ok((sportTiers(event)?.cautelosas.length ?? 0) >= 3);
  } finally { setPoints(null); }
});
