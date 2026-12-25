import assert from "node:assert/strict";
import test from "node:test";
import { playerStatView, positionName, teamStatView } from "./nomes-estatisticas.ts";

const TEAM = "wonCorners effectiveClearance effectiveTackles saves tacklePct totalClearance totalTackles foulsCommitted redCards yellowCards offsides accurateCrosses accurateLongBalls accuratePasses crossPct interceptions longballPct passPct penaltyKickGoals totalCrosses totalLongBalls totalPasses possessionPct blockedShots penaltyKickShots shotPct shotsOnTarget totalShots".split(" ");
test("as médias da equipa aparecem todas em português e as percentagens como percentagens", () => {
  const rows = teamStatView([...TEAM, "mysteryIndex"].map((name) => ({ name, category: "Outras", average: name === "possessionPct" ? 64.61 : name.endsWith("Pct") ? 0.65 : 5.5, unit: "", matches: 10 })));
  assert.equal(rows.length, TEAM.length);
  assert.equal(new Set(rows.map((r) => r.label)).size, TEAM.length);
  assert.ok(rows.every((r) => !/[a-z][A-Z]/.test(r.label)));
  const value = (key: string) => rows.find((r) => r.key === key)?.value;
  assert.deepEqual([value("possessionPct"), value("tacklePct"), value("totalShots")], ["65%", "65%", "5,5"]);
});
test("a ficha do jogador esconde dados internos e o quadro de guarda-redes vazio", () => {
  const stat = (code: string, raw: number) => ({ category: "General", name: code, value: String(raw), code, raw });
  const rows = playerStatView([stat("passPct", 0.756725), stat("avgRatingFromUser", 0), stat("timeStarted", 3608), stat("punches", 0), stat("inneffectiveTackles", 11), stat("totalPasses", 1855)]);
  assert.deepEqual(rows.map((r) => [r.label, r.value]), [["Acerto de passe", "76%"], ["Passes", "1855"], ["Desarmes perdidos", "11"]]);
  assert.ok(playerStatView([stat("saves", 4), stat("punches", 0)]).some((r) => r.label === "Bolas socadas"));
});
test("as posições do plantel aparecem em português", () => {
  assert.deepEqual(["Goalkeeper", "Defender", "Center Left Defender", "Left Back", "Attacking Midfielder", "Midfielder", "Right Winger", "Forward", "Por indicar"].map(positionName),
    ["Guarda-redes", "Defesa", "Defesa central", "Lateral esquerdo", "Médio ofensivo", "Médio", "Extremo direito", "Avançado", "Por indicar"]);
});
