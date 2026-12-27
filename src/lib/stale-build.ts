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
  if (allowed) { keepPlace(window.sessionStorage, Date.now()); window.location.reload(); }
  return allowed;
}

/** Onde a pessoa estava. Só se guarda quando a app se recarrega sozinha: abrir a app de novo começa sempre em Hoje. */
export type Place = { pagina: string; separador: string; desporto: string; apostas: string; dia: number; /** Que dia era hoje. */ hoje: string };
const PLACE_KEY = "marb0ro-lugar-recarga", PLACE_MS = 60_000;
let here: Place | null = null;
export const herePlace = (place: Place): void => { here = place; };
export function keepPlace(storage: Pick<Storage, "setItem">, now: number): void {
  try { if (here) storage.setItem(PLACE_KEY, JSON.stringify({ ...here, em: now })); } catch { /* sem espaço: abre em Hoje */ }
}
export function takePlace(storage: Pick<Storage, "getItem" | "removeItem">, today: string, now: number): Place | null {
  try {
    const raw = storage.getItem(PLACE_KEY);
    storage.removeItem(PLACE_KEY);
    const place = JSON.parse(raw ?? "null") as (Place & { em: number }) | null;
    if (!place || typeof place.pagina !== "string" || !(now - place.em < PLACE_MS)) return null;
    // Se entretanto passou da meia-noite, o dia escolhido já não é o mesmo.
    return { ...place, dia: place.hoje === today && Number.isInteger(place.dia) ? place.dia : 0 };
  } catch { return null; }
}
