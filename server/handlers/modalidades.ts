import { eloKey } from "../../src/lib/elo.ts";
import { sourceTrouble } from "../ao-vivo.ts";
import { worldDay, worldForm, type FormGame, type FormReply } from "../basquete-mundo.ts";
import { loadSportRows } from "../dados.ts";
import { applySecurityHeaders, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

const DAY = 86_400_000;
/** Últimos jogos e confrontos numa liga americana ou no ténis, do histórico já recolhido. */
export function leagueForm(rows: ReadonlyArray<readonly [string, number, string, string, number, number, ...unknown[]]>, home: string, away: string, before: number): FormReply {
  const h = eloKey(home), a = eloKey(away), last: Record<string, FormGame[]> = { [h]: [], [a]: [] }, met: FormReply["confrontos"] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const [, at, x, y, hs, as] = rows[i], kx = eloKey(x), ky = eloKey(y);
    if (at >= before || (kx !== h && ky !== h && kx !== a && ky !== a)) continue;
    const em = new Date(at).toISOString();
    for (const key of [h, a]) if ((kx === key || ky === key) && last[key].length < 5) last[key].push({ em, contra: kx === key ? y : x, casa: kx === key, marcou: kx === key ? hs : as, sofreu: kx === key ? as : hs });
    if (met.length < 5 && ((kx === h && ky === a) || (kx === a && ky === h))) met.push({ em, casa: x, fora: y, pontos: [hs, as] });
    if (met.length >= 5 && last[h].length >= 5 && last[a].length >= 5) break;
  }
  return { casa: last[h], fora: last[a], confrontos: met };
}

export default async function modalidadesHandler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");
  // Uma cópia com poucos minutos aparece logo, e a seguinte já vem atualizada.
  const send = (body: unknown, seconds: number) => {
    res.setHeader("Cache-Control", `public, s-maxage=${seconds}, stale-while-revalidate=${Math.max(seconds, 900)}`);
    return res.status(200).json(body);
  };
  const invalid = () => { res.setHeader("Cache-Control", "no-store"); return res.status(400).json({ error: "invalid_parameters" }); };

  const dia = readQueryString(req, "dia"), now = Date.now();
  if (dia) {
    const age = now - Date.parse(`${dia}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !(age < 150 * DAY) || age < -10 * DAY) return invalid();
    const jogos = await worldDay(dia);
    if (!jogos) { res.setHeader("Cache-Control", "no-store"); return res.status(502).json({ error: "fonte_indisponivel", motivo: sourceTrouble("basketball"), jogos: [] }); }
    return send({ jogos }, age > 2 * DAY ? 43_200 : age < 0 ? 900 : 45);
  }
  const liga = readQueryString(req, "liga"), casa = readQueryString(req, "casa"), fora = readQueryString(req, "fora"), inicio = Date.parse(readQueryString(req, "inicio"));
  if (!liga || !casa || !fora || casa.length > 80 || fora.length > 80 || !Number.isFinite(inicio)) return invalid();
  if (liga === "mundo") {
    if (!/^[a-z0-9-]+$/.test(casa) || !/^[a-z0-9-]+$/.test(fora)) return invalid();
    return send({ forma: await worldForm(casa, fora, inicio) }, 1800);
  }
  const rows = await loadSportRows(liga);
  return send({ forma: rows ? leagueForm(rows, casa, fora, inicio) : null }, rows ? 1800 : 60);
}
