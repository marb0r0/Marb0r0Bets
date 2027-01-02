/** Ligação entre as páginas da app e o histórico do navegador: o gesto de voltar do iPhone e o botão do Android. */
import { useEffect, useRef } from "react";
import { PAGE_LABELS, type Page } from "../types.ts";

const SHORT: Record<string, Page> = { hoje: "Visão geral", jogos: "Jogos e mercados", prognosticos: "Scanner e simulador", vivo: "Conversa ao vivo", apostas: "As minhas apostas", equipas: "Equipas e ligas", resultados: "Resultados", multiplas: "Múltiplas", duvidas: "Dúvidas", admin: "Administração", /** Endereço antigo: as outras modalidades passaram para Jogos. */ modalidades: "Jogos e mercados" };
/** Atalhos das instalações antigas. */
const OLD: Record<string, string> = { intelligence: "prognosticos", matches: "jogos", performance: "apostas" };
/** Página pedida no endereço, como em `/?pagina=jogos`. */
export function pageFromUrl(search: string): Page | null {
  const params = new URLSearchParams(search), asked = params.get("pagina") ?? OLD[params.get("tab") ?? ""] ?? "";
  return Object.prototype.hasOwnProperty.call(SHORT, asked) ? SHORT[asked] : null;
}

/**
 * Voltar fecha primeiro a janela aberta e só depois muda de página.
 * Cada página e cada janela aberta ocupam uma entrada no histórico.
 */
export function useBackButton(page: Page, open: boolean, goTo: (page: Page) => void, close: () => void): void {
  const before = useRef({ page, open }), latest = useRef({ page, open, goTo, close }), ours = useRef(0);
  latest.current = { page, open, goTo, close };
  useEffect(() => {
    window.history.replaceState({ pagina: page }, "");
    const back = (event: PopStateEvent) => {
      if (ours.current > 0) { ours.current -= 1; return; }
      const now = latest.current, target = (event.state as { pagina?: Page } | null)?.pagina;
      if (now.open) { before.current = { page: now.page, open: false }; now.close(); return; }
      if (target && target !== now.page && target in PAGE_LABELS) { before.current = { page: target, open: false }; now.goTo(target); }
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    const was = before.current;
    before.current = { page, open };
    if (was.page === page && was.open === open) return;
    if (was.page !== page) {
      // A janela que se fecha ao mudar de página dá o lugar dela à página nova.
      if (was.open) window.history.replaceState({ pagina: page }, ""); else window.history.pushState({ pagina: page }, "");
      if (open) window.history.pushState({ pagina: page, janela: true }, "");
    } else if (open) window.history.pushState({ pagina: page, janela: true }, "");
    else { ours.current += 1; window.history.back(); }
  }, [page, open]);
}
