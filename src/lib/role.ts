/** Quem está a usar a app. O servidor é que decide e protege os dados; aqui só se escolhe o que mostrar. */
export type Role = "admin" | "user";

let current: Role = "admin";
export const isAdmin = (): boolean => current === "admin";

const PROFILE_KEY = "marb0ro-perfil";
const PREFIX = "marb0ro-bets:";
/** Jogos, histórico público, avisos, equipas seguidas e gostos do aparelho servem os dois acessos. */
const SHARED = /^marb0ro-bets:(favoritos|preferencias|historical-results|history-bootstrap|espn-cache|ms-board|board-snapshot|notify-)/;

/** As equipas seguidas já estiveram separadas por acesso: quem as escolheu num deles volta a tê-las nos dois. */
function rescueShared(storage: Storage): void {
  for (const name of ["favoritos:v1", "preferencias:v1"]) for (const side of ["admin", "user"]) {
    const kept = `perfil:${side}:${PREFIX}${name}`, value = storage.getItem(kept);
    if (value === null) continue;
    const now = storage.getItem(PREFIX + name);
    if (now === null || now === "[]") storage.setItem(PREFIX + name, value);
    storage.removeItem(kept);
  }
}

/**
 * Cada acesso tem a sua banca, boletim e apostas, mesmo no mesmo browser: sem isto as apostas de um utilizador
 * iam parar à conta do admin. Devolve `true` quando trocou os dados e a página tem de recarregar.
 */
export function applyRole(role: Role, storage: Storage): boolean {
  current = role;
  try { rescueShared(storage); } catch { /* sem espaço: fica como estava */ }
  try {
    const previous: Role = storage.getItem(PROFILE_KEY) === "user" ? "user" : "admin";
    if (previous === role) return false;
    storage.setItem(PROFILE_KEY, role);
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? "");
    const move = (from: string, to: string) => {
      const value = storage.getItem(from);
      if (value === null) return;
      storage.removeItem(from);
      try { storage.setItem(to, value); } catch (error) { storage.setItem(from, value); throw error; }
    };
    for (const key of keys) if (key.startsWith(PREFIX) && !SHARED.test(key)) move(key, `perfil:${previous}:${key}`);
    for (const key of keys) if (key.startsWith(`perfil:${role}:`)) move(key, key.slice(`perfil:${role}:`.length));
    return true;
  } catch {
    return false;
  }
}

const SESSION_KEY = "marb0ro-sessao", SESSION_DAYS = 7;
/** Última entrada confirmada pelo servidor neste aparelho. Só serve para mostrar o que já cá está. */
export function rememberSession(storage: Pick<Storage, "setItem" | "removeItem">, role: Role | null, now = Date.now()): void {
  try { if (role) storage.setItem(SESSION_KEY, JSON.stringify({ role, em: now })); else storage.removeItem(SESSION_KEY); } catch { /* sem espaço */ }
}
export function lastSession(storage: Pick<Storage, "getItem">, now = Date.now()): Role | null {
  try {
    const row = JSON.parse(storage.getItem(SESSION_KEY) ?? "null") as { role?: unknown; em?: unknown } | null;
    return (row?.role === "admin" || row?.role === "user") && typeof row.em === "number" && now - row.em < SESSION_DAYS * 86_400_000 ? row.role : null;
  } catch { return null; }
}
