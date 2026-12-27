import { useSyncExternalStore } from "react";
import { currentFeed, feedFailed, subscribeConversa, unread } from "../lib/conversa-client";

const quiet = (tell: () => void) => subscribeConversa(tell), front = (tell: () => void) => subscribeConversa(tell, true);
/** Apostas ao vivo por ler, para o menu. */
export const usePorLer = (): number => useSyncExternalStore(quiet, unread, () => 0);
export const useConversa = () => useSyncExternalStore(front, currentFeed, currentFeed);
export const useConversaFalhou = (): boolean => useSyncExternalStore(quiet, feedFailed, () => false);
