/** Uma passagem completa: avisos no telemóvel, conversa ao vivo com o Telegram, aposta do dia e preços das casas. */
import { dayOf } from "../src/lib/day-picks.ts";
import { pushDayBet, runAlerts } from "./avisos.ts";
import { conversaTurn, lastPulse, type Pulse } from "./conversa.ts";
import { isOpenLeg, isOpenMulti } from "../src/lib/multiplas.ts";
import { recommendationsPaused } from "./acessos.ts";
import { loadLiveTips, loadMultis, loadPublicPicks, loadSportPicks } from "./dados.ts";
import { apiFootballKey } from "./env.ts";

/** A aposta de hoje, quando a recolha já a escolheu. */
async function dayBet(): Promise<number> {
  if (await recommendationsPaused()) return 0;
  const today = dayOf(new Date().toISOString()), file = await loadPublicPicks();
  return pushDayBet(file?.destaques?.find((p) => p.day === today) ?? null);
}
/** O relógio também lê as odds das escolhas, para haver preço de casa e odd de fecho sem ninguém ter a app aberta. */
const bookPrices = async () => apiFootballKey() && (await import("./handlers/casas.ts")).bestPrices({ key: apiFootballKey() }, undefined, 2);

/** O que a fonte habitual não fechou procura-se noutra. */
async function secondSource(): Promise<number> {
  if (!apiFootballKey()) return 0;
  const [football, sports, live, multis] = await Promise.all([loadPublicPicks(), loadSportPicks(), loadLiveTips(), loadMultis()]);
  const legs = (multis?.lista ?? []).filter(isOpenMulti).flatMap((m) => m.pernas.filter((l) => isOpenLeg(l) && !l.esp));
  return (await (await import("./resultados.ts")).searchMissing([...(football?.escolhas ?? []), ...(football?.destaques ?? []), ...(sports?.escolhas ?? []), ...(live?.apostas ?? []).filter((t) => !/^(LC|JG|2P) /.test(t.market)), ...legs], { key: apiFootballKey() })).length;
}
export async function pass() {
  const [report] = await Promise.all([runAlerts(), conversaTurn().catch(() => null), dayBet().catch(() => 0), bookPrices().catch(() => null), secondSource().catch(() => 0)]);
  return report;
}
/** A mesma passagem, para o relógio: diz se há jogos a decorrer e quando começa o próximo. */
export async function passTurn(): Promise<Pulse | null> {
  await pass().catch(() => null);
  return lastPulse();
}
