/** Pedidos da página Dúvidas. Sem servidor, o assistente responde a partir do próprio aparelho. */
import { useEffect, useState } from "react";
import { responder, type Licao, type Resposta } from "./assistente";

export type Mensagem = { id: string; de: "pessoa" | "admin"; texto: string; antes?: string[]; em: number };
export type Fio = { id: string; nome: string; estado: "aberta" | "respondida" | "fechada"; novoAdmin: boolean; ultima: string; em: number };
export type MinhaConversa = { fio: { estado: Fio["estado"] } | null; mensagens: Mensagem[] };
export type Falta = { id: string; pergunta: string; vezes: number; em: number };
export type Caixa = { fios: Fio[]; licoes: Licao[]; faltas?: Falta[] };
export type Pedido<T> = { ok: true; data: T } | { ok: false; texto: string };

const ERRORS: Record<string, string> = { empty_message: "Escreve um pouco mais.", too_many_requests: "Já enviaste muitas mensagens. Tenta outra vez mais tarde.", too_many_lessons: "O assistente já tem 300 respostas tuas. Apaga algumas.", conversation_not_found: "Esta conversa já não existe." };
async function ask<T>(url: string, body?: object): Promise<Pedido<T>> {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000), ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }), data = (await response.json().catch(() => ({}))) as T & { error?: string };
    return response.ok ? { ok: true, data } : { ok: false, texto: ERRORS[data.error ?? ""] ?? (response.status === 401 ? "A tua sessão acabou. Entra outra vez." : "O servidor não está a responder. Tenta outra vez daqui a pouco.") };
  } catch { return { ok: false, texto: "Sem ligação ao servidor. Confirma a internet e tenta outra vez." }; }
}
export async function askAssistant(texto: string): Promise<Resposta> {
  const reply = await ask<{ resposta?: Resposta }>("/api/duvidas", { acao: "perguntar", texto });
  return reply.ok && reply.data.resposta?.texto ? reply.data.resposta : responder(texto);
}
export const loadMine = () => ask<MinhaConversa>("/api/duvidas");
export const loadBox = () => ask<Caixa>("/api/duvidas");
export const loadThread = (id: string) => ask<{ fio: Fio; mensagens: Mensagem[] }>(`/api/duvidas?fio=${encodeURIComponent(id)}`);
export const sendDuvida = (body: object) => ask<{ ok: true; avisada?: boolean }>("/api/duvidas", body);

const SEEN = "marb0ro-duvidas-lidas";
export const markSeen = (): void => { window.dispatchEvent(new Event(SEEN)); };
/** Há mensagens por ler. Pergunta ao abrir, ao voltar à app e de 3 em 3 minutos. */
export function useDuvidasNovas(on: boolean): boolean {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!on) return;
    let last = 0;
    const look = () => { if (document.visibilityState !== "visible" || Date.now() - last < 30_000) return; last = Date.now(); void ask<{ novas: boolean }>("/api/duvidas?novas=1").then((r) => { if (r.ok) setFresh(r.data.novas === true); }); }, seen = () => setFresh(false);
    look();
    const timer = window.setInterval(look, 180_000);
    document.addEventListener("visibilitychange", look); window.addEventListener(SEEN, seen);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", look); window.removeEventListener(SEEN, seen); };
  }, [on]);
  return fresh;
}
