/** O que o administrador decidiu mostrar a toda a gente. Chega com a sessão; quem protege os dados é o servidor. */
import { useSyncExternalStore } from "react";
import type { Page } from "../types.ts";
import { isAdmin } from "./role.ts";

export type PublicControls = { /** Entra-se também sem conta própria. Só interessa a quem ainda não entrou. */ geral?: boolean; /** Há o link para criar conta. */ registo?: boolean; /** A app envia emails: pede código ao criar conta e deixa recuperar a palavra-passe. */ recuperar?: boolean; aviso: string; lucro: boolean; publicidade: boolean; esconder: string[] };
export const NO_CONTROLS: PublicControls = { aviso: "", lucro: true, publicidade: true, esconder: [] };
/** Páginas que se podem esconder aos utilizadores. Resultados não está cá: é a prova do que a app vale. */
export const HIDEABLE: ReadonlyArray<{ id: string; page: Page }> = [{ id: "vivo", page: "Conversa ao vivo" }, { id: "multiplas", page: "Múltiplas" }, { id: "equipas", page: "Equipas e ligas" }, { id: "apostas", page: "As minhas apostas" }];

let current = NO_CONTROLS;
const listeners = new Set<() => void>();
export function setControls(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const r = raw as Partial<PublicControls>, next: PublicControls = { geral: r.geral === true, registo: r.registo === true, recuperar: r.recuperar === true, aviso: typeof r.aviso === "string" ? r.aviso : "", lucro: r.lucro !== false, publicidade: r.publicidade !== false, esconder: Array.isArray(r.esconder) ? r.esconder.filter((id) => typeof id === "string") : [] };
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const tell of listeners) tell();
}
const subscribe = (tell: () => void) => { listeners.add(tell); return () => void listeners.delete(tell); };
export const useControls = (): PublicControls => useSyncExternalStore(subscribe, () => current, () => current);
/** O administrador vê sempre tudo. */
export const pageHidden = (page: Page, controls: PublicControls, admin = isAdmin()): boolean =>
  page === "Modelos e auditoria" || page === "Administração" ? !admin : !admin && HIDEABLE.some((h) => h.page === page && controls.esconder.includes(h.id));
