import { accessRepo } from "../acessos.ts";
import { answer, strip, within } from "../assistente.ts";
import { readSession, requireSameOrigin, requireSession } from "../auth.ts";
import { pushNewQuestion } from "../avisos.ts";
import { accountById } from "../contas.ts";
import { ADMIN_BOX, answerPerson, askAdmin, cleanOld, cleanText, dropConversation, duvidasRepo, hasNew, loadLessons, noteGap, openGaps, setNew, teach, unteach, type Fio } from "../duvidas.ts";
import { sendMail } from "../email.ts";
import { applySecurityHeaders, checkRateLimit, parseJsonBody, readQueryString, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";
import { DAY, sharedStore } from "../memoria.ts";

const readThread = (raw: unknown): string => (typeof raw === "string" && /^[cs]-[\w-]{6,40}$/.test(raw) ? raw : "");
/** Uma pessoa manda no máximo 30 mensagens por dia ao administrador. */
const DAY_MAX = 30;

/** Página Dúvidas: o assistente, e a conversa com o administrador. Cada pessoa só chega à conversa dela. */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") return sendMethodNotAllowed(res, "GET, POST");
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  if (!requireSession(req, res, "user")) return;
  const me = readSession(req);
  if (!me) return res.status(401).json({ error: "unauthorized" });
  const admin = me.papel === "admin", own = me.conta ? `c-${me.conta}` : `s-${me.id}`, stop = (code: number, error: string) => res.status(code).json({ error });
  const slow = (name: string, max: number) => !checkRateLimit(`duvidas-${name}:${me.id}`, max, 10 * 60_000).allowed;

  if (req.method === "GET" && readQueryString(req, "novas") === "1") return res.status(200).json({ novas: await hasNew(admin ? ADMIN_BOX : own) });
  const body = req.method === "POST" ? parseJsonBody(req) : null, action = body?.acao;
  // O assistente fica fora da base de dados: responde mesmo com ela parada.
  if (action === "perguntar") {
    if (slow("perguntar", 40)) return stop(429, "too_many_requests");
    const question = cleanText(body?.texto, 500), resposta = await answer(question, Boolean(me.conta));
    // Aponta-se para o administrador o poder ensinar. Se não der, a resposta segue na mesma.
    if (!admin && (resposta.tema === "nao-sei" || resposta.ia)) await within(() => noteGap(strip(question)), 1_500);
    return res.status(200).json({ resposta });
  }

  try {
    const repo = duvidasRepo();
    if (req.method === "GET") {
      if (!admin) {
        const fio = await repo.fio(own), mensagens = fio ? await repo.mensagens(own) : [];
        if (fio?.novoPessoa) await repo.patchFio(own, { novoPessoa: false });
        await setNew(own, false);
        return res.status(200).json({ fio: fio && { estado: fio.estado }, mensagens: mensagens.map(({ id, de, texto, em }) => ({ id, de, texto, em })) });
      }
      const asked = readThread(readQueryString(req, "fio"));
      if (asked) {
        const fio = await repo.fio(asked);
        if (!fio) return stop(404, "conversation_not_found");
        if (fio.novoAdmin) await repo.patchFio(asked, { novoAdmin: false });
        if (!(await repo.fios()).some((f) => f.novoAdmin && f.id !== asked)) await setNew(ADMIN_BOX, false);
        return res.status(200).json({ fio: { ...fio, novoAdmin: false }, mensagens: await repo.mensagens(asked) });
      }
      await cleanOld();
      const fios = await repo.fios();
      await setNew(ADMIN_BOX, fios.some((f) => f.novoAdmin));
      const licoes = await loadLessons();
      return res.status(200).json({ fios, licoes, faltas: await openGaps(licoes) });
    }

    if (action === "administrador") {
      if (admin) return stop(400, "own_inbox");
      const texto = cleanText(body?.texto), antes = (Array.isArray(body?.antes) ? body.antes : []).slice(-5).map((t: unknown) => cleanText(t, 200)).filter(Boolean);
      if (texto.length < 3) return stop(400, "empty_message");
      const counts = sharedStore("duvidas-v1"), key = `dia:${own}:${new Date().toISOString().slice(0, 10)}`, sent = (await counts.get<number>(key).catch(() => null)) ?? 0;
      if (slow("administrador", 10) || sent >= DAY_MAX) return stop(429, "too_many_requests");
      const account = me.conta ? await accountById(me.conta) : null, nome = account?.nome ?? "Sem conta", { primeira } = await askAdmin({ id: own, nome, ...(account ? { conta: account.id } : {}) }, texto, antes);
      await counts.set(key, sent + 1, 2 * DAY).catch(() => undefined);
      if (primeira) await pushNewQuestion().catch(() => 0);
      return res.status(200).json({ ok: true });
    }
    if (action === "apagar" && !admin) { await dropConversation(own); return res.status(200).json({ ok: true }); }
    if (!admin) return stop(action ? 403 : 400, action ? "forbidden" : "invalid_payload");

    if (action === "ensinar") {
      const pergunta = cleanText(body?.pergunta, 160).replace(/\n/g, " "), resposta = cleanText(body?.texto);
      if (pergunta.length < 5 || resposta.length < 5) return stop(400, "empty_message");
      if (!(await teach(pergunta, resposta))) return stop(409, "too_many_lessons");
      if (typeof body?.falta === "string") await repo.dropFalta(body.falta);
      return res.status(200).json({ ok: true });
    }
    if (action === "ignorar") { await repo.dropFalta(typeof body?.id === "string" ? body.id : ""); return res.status(200).json({ ok: true }); }
    if (action === "esquecer") { await unteach(typeof body?.id === "string" ? body.id : ""); return res.status(200).json({ ok: true }); }
    const thread = readThread(body?.fio), fio: Fio | null = thread ? await repo.fio(thread) : null;
    if (!fio) return stop(404, "conversation_not_found");
    if (action === "responder") {
      const texto = cleanText(body?.texto);
      if (texto.length < 2) return stop(400, "empty_message");
      const done = await answerPerson(thread, texto), email = done?.primeira && fio.conta ? (await accessRepo().accounts()).find((a) => a.id === fio.conta)?.email : undefined;
      const avisada = email ? await sendMail({ para: email, assunto: "Tens uma resposta no Marb0r0Bets", linhas: ["O administrador respondeu à tua dúvida.", "Abre a app e entra em Dúvidas para a leres."] }) : false;
      return res.status(200).json({ ok: true, avisada });
    }
    if (action === "fechar") { await repo.patchFio(thread, { estado: "fechada", novoAdmin: false }); return res.status(200).json({ ok: true }); }
    if (action === "apagar") { await dropConversation(thread); return res.status(200).json({ ok: true }); }
    return stop(400, "invalid_payload");
  } catch (error) {
    console.error("duvidas:", error instanceof Error ? error.message : "erro");
    return res.status(503).json({ error: "database_unavailable" });
  }
}
