/** Quem está a usar a app. O servidor é que decide e protege os dados; aqui só se escolhe o que mostrar. */
export type Role = "admin" | "user";

let current: Role = "admin";
export const isAdmin = (): boolean => current === "admin";

const PROFILE_KEY = "marb0ro-perfil";
const PREFIX = "marb0ro-bets:";
/** Jogos, histórico público e avisos servem os dois acessos. */
const SHARED = /^marb0ro-bets:(historical-results|history-bootstrap|espn-cache|ms-board|board-snapshot|notify-)/;

/**
 * Cada acesso tem a sua banca, boletim e apostas, mesmo no mesmo browser: sem isto as apostas de um utilizador
 * iam parar à conta do admin. Devolve `true` quando trocou os dados e a página tem de recarregar.
 */
export function applyRole(role: Role, storage: Storage): boolean {
  current = role;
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
