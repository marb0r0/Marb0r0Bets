/**
 * Depois de publicar uma versão nova, uma página que ficou aberta pede ficheiros da versão antiga, que já não
 * existem. O browser guarda a falha, por isso repetir o pedido não resolve: é preciso recarregar a página.
 */
const RELOAD_KEY = "marb0ro-recarga-versao";
const MIN_GAP_MS = 60_000;

export function isStaleBuildError(message: string): boolean {
  return /dynamically imported module|importing a module script failed|unable to preload css|error loading .*module/i.test(message);
}

/** No máximo uma recarga automática por minuto, para nunca entrar em ciclo. */
export function mayReload(storage: Pick<Storage, "getItem" | "setItem">, now: number): boolean {
  try {
    const last = Number(storage.getItem(RELOAD_KEY) ?? 0);
    if (now - last < MIN_GAP_MS) return false;
    storage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

/** Devolve `true` se a página vai recarregar. */
export function reloadForNewBuild(): boolean {
  if (typeof window === "undefined" || navigator.onLine === false) return false;
  let allowed = false;
  try {
    allowed = mayReload(window.sessionStorage, Date.now());
  } catch {
    return false;
  }
  if (allowed) window.location.reload();
  return allowed;
}
