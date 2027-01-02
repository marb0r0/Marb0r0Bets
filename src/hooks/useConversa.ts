import type { Multi } from "../lib/multiplas";
import { useSyncExternalStore } from "react";
import { currentFeed, feedFailed, subscribeConversa, unread } from "../lib/conversa-client";

const NONE: Multi[] = [], NOTHING: string[] = [];
const quiet = (tell: () => void) => subscribeConversa(tell), front = (tell: () => void) => subscribeConversa(tell, true);
/** Apostas ao vivo por ler, para o menu. */
export const usePorLer = (): number => useSyncExternalStore(quiet, unread, () => 0);
/** O mesmo que a página Ao vivo lê, sem pedir novidades tão depressa. */
export const useMultiplas = () => useSyncExternalStore(quiet, currentFeed, currentFeed)?.multiplas ?? NONE;
/** O que o administrador tirou de Ao vivo. */
export const useCanceladas = (): string[] => useSyncExternalStore(quiet, currentFeed, currentFeed)?.canceladas ?? NOTHING;
export const useConversa = () => useSyncExternalStore(front, currentFeed, currentFeed);
export const useConversaFalhou = (): boolean => useSyncExternalStore(quiet, feedFailed, () => false);
