import { ownerDevices } from "../avisos.ts";
import { changeAccount, createAccount } from "../contas.ts";
import { emailReady, sendMail } from "../email.ts";
import { accessRepo, changeControls, cleanControls, deviceOf, endAll, endSession, pausedByEnv, refreshControls, seeSession, writeLog, type Controls } from "../acessos.ts";
import { adminEmail, createSessionToken, getSessionCookieName, isUserLoginConfigured, passwordIsHashed, readSession, requireSameOrigin, requireSession, sessionCookieOptions } from "../auth.ts";
import { secondStepKey, secondStepOn, validKey } from "../codigo.ts";
import { applySecurityHeaders, parseJsonBody, sendMethodNotAllowed, type ApiRequest, type ApiResponse } from "../http-utils.ts";

const CHOICES = ["fechado", "geral", "registo", "aprovar", "pausa", "aviso", "lucro", "publicidade", "esconder"] as const;
const NAMES: Record<(typeof CHOICES)[number], string> = { fechado: "entrada dos utilizadores", geral: "palavra-passe comum", registo: "criar conta", aprovar: "aprovar contas novas", pausa: "apostas novas", aviso: "aviso geral", lucro: "lucro à vista dos utilizadores", publicidade: "publicidade", esconder: "páginas dos utilizadores" };

const ACCOUNT_ACTIONS = { "conta-aprovar": ["aprovar", "conta aprovada"], "conta-senha": ["senha", "palavra-passe nova"], "conta-ligar": ["ligar", "conta ligada"], "conta-desligar": ["desligar", "conta desligada"], "conta-apagar": ["apagar", "conta apagada"] } as const;
/** Nestes, guardar "sim" quer dizer desligar. */
const INVERTED: readonly string[] = ["fechado", "pausa"];

/** Página de administração: quem está dentro, o que aconteceu e o que os utilizadores veem. Só com sessão de administrador. */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET" && req.method !== "POST") return sendMethodNotAllowed(res, "GET, POST");
  if (req.method === "POST" && !requireSameOrigin(req, res)) return;
  // O administrador decide sobre o estado verdadeiro, e não sobre uma cópia.
  await refreshControls(Date.now(), true);
  if (!requireSession(req, res)) return;
  const me = readSession(req);
  if (!me) return res.status(401).json({ error: "unauthorized" });

  try {
    if (req.method === "POST") {
      const body = parseJsonBody(req), action = body?.acao;
      if (action === "controlos") {
        const asked = (body?.controlos ?? {}) as Record<string, unknown>, clean = cleanControls(asked), keys = CHOICES.filter((k) => k in asked);
        if (!keys.length) return res.status(400).json({ error: "invalid_payload" });
        await changeControls(Object.fromEntries(keys.map((k) => [k, clean[k]])) as Partial<Controls>);
        await writeLog(req, "controlo", "admin", keys.map((k) => NAMES[k] + (typeof clean[k] === "boolean" ? ((INVERTED.includes(k) ? !clean[k] : clean[k]) ? ": ligado" : ": desligado") : "")).join("; "));
      } else if (action === "conta-criar" || (typeof action === "string" && Object.hasOwn(ACCOUNT_ACTIONS, action))) {
        const step = action === "conta-criar" ? null : ACCOUNT_ACTIONS[action as keyof typeof ACCOUNT_ACTIONS], done = step ? await changeAccount(step[0], body?.id) : await createAccount(body?.nome);
        if (!done.ok) return res.status(done.code).json({ error: done.error });
        await writeLog(req, "conta", "user", step ? step[1] : "conta criada", done.nome);
        const told = done.email ? await sendMail({ para: done.email, assunto: "Já podes entrar no Marb0r0Bets", linhas: [`A tua conta ${done.nome} foi aprovada. Entra com o teu username ou email e a palavra-passe que escolheste.`] }) : undefined;
        // A palavra-passe só se vê esta vez: o que fica guardado é o resumo dela.
        return res.status(200).json({ ok: true, nome: done.nome, ...(done.senha ? { senha: done.senha } : {}), ...(told === undefined ? {} : { avisada: told }) });
      } else if (action === "terminar") {
        const target = (await accessRepo().sessions(Date.now())).find((s) => s.id === body?.id);
        if (!target) return res.status(404).json({ error: "session_not_found" });
        if (target.id === me.id) return res.status(400).json({ error: "own_session" });
        await endSession(target);
        await writeLog(req, "terminou", target.papel, target.aparelho, target.conta ? (await accessRepo().accounts()).find((a) => a.id === target.conta)?.nome : undefined);
      } else if (action === "terminar-utilizadores") {
        await endAll("user");
        await writeLog(req, "terminou", "user", "todas as sessões");
      } else if (action === "terminar-outras") {
        await endAll("user"); await endAll("admin");
        // A sessão de quem carregou no botão troca-se por uma nova, e as outras ficam todas fechadas.
        const seconds = Math.max(60, Math.round((me.expira - Date.now()) / 1000)), token = createSessionToken("admin", seconds, Date.now() + 1), cookie = `${getSessionCookieName()}=${token}`;
        res.setHeader("Set-Cookie", `${cookie}; ${sessionCookieOptions(seconds)}`);
        const fresh = readSession({ headers: { cookie } });
        if (fresh) await seeSession({ ...fresh, ...deviceOf(req), visto: Date.now() }, true);
        await writeLog(req, "terminou", "admin", "todas as outras sessões");
        return res.status(200).json({ ok: true });
      } else return res.status(400).json({ error: "invalid_payload" });
      return res.status(200).json({ ok: true });
    }
    await seeSession({ ...me, ...deviceOf(req), visto: Date.now() });
    const [sessions, log, accounts, alertas] = await Promise.all([accessRepo().sessions(Date.now()), accessRepo().logs(200), accessRepo().accounts(), ownerDevices().catch(() => 0)]), names = new Map(accounts.map((a) => [a.id, a.nome]));
    const { desde: _since, fora: _out, contas: _own, ...controlos } = await refreshControls();
    return res.status(200).json({
      controlos, registo: log, sessoes: sessions.map((s) => ({ ...s, minha: s.id === me.id, ...(s.conta ? { nome: names.get(s.conta) } : {}) })),
      contas: accounts.map(({ id, nome, criada, ativa, pessoa, email, espera, porConfirmar }) => ({ id, nome, criada, ativa, ...(email ? { pessoa, email } : {}), ...(espera ? { espera } : {}), ...(porConfirmar ? { porConfirmar } : {}) })),
      seguranca: { codigo: secondStepOn() && validKey(secondStepKey()), cifrada: passwordIsHashed("admin"), base: Boolean(process.env.DATABASE_URL?.trim()), alertas, pausaFixa: pausedByEnv(), comum: isUserLoginConfigured(), email: emailReady(), dono: Boolean(adminEmail()) },
    });
  } catch (error) {
    console.error("admin:", error instanceof Error ? error.message : "erro");
    return res.status(503).json({ error: "database_unavailable" });
  }
}
