/** Gestos de telemóvel: arrastar uma folha para baixo fecha-a; puxar a página atualiza. */

/** Decide se o arrasto chega para fechar: distância grande ou gesto rápido. */
export function shouldCloseSheet(distance: number, elapsedMs: number, sheetHeight: number): boolean {
  if (distance < 40) return false;
  return distance > Math.min(160, sheetHeight * 0.3) || distance / Math.max(1, elapsedMs) > 0.6;
}

export const PULL_THRESHOLD = 90;

/** O gesto é vertical para baixo, e não um deslize lateral num separador. */
export function isDownwardPull(dx: number, dy: number): boolean {
  return dy > 0 && dy > Math.abs(dx) * 1.5;
}

/** Deslize lateral claro: 1 para a esquerda (seguinte), -1 para a direita (anterior), 0 se não foi deslize. */
export function swipeStep(dx: number, dy: number, elapsedMs: number): -1 | 0 | 1 {
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2 || elapsedMs > 700) return 0;
  return dx < 0 ? 1 : -1;
}

const SHEETS = ".xray-modal, .slip-drawer, .sidebar.open";
const SHEET_CLOSERS = ".xray-backdrop, .drawer-backdrop, .sidebar-backdrop";
const OVERLAYS = ".xray-overlay, .drawer-overlay, .cmdk-overlay, .sidebar.open";
const PHONE = "(max-width: 820px)";

/** Só arrasta a folha quando nada por baixo do dedo ainda tem conteúdo acima. */
function atTop(target: Element, sheet: Element): boolean {
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node.scrollTop > 0) return false;
    if (node === sheet) return true;
  }
  return true;
}

export function installSheetGestures(): () => void {
  const onStart = (event: TouchEvent) => {
    if (event.touches.length !== 1 || !window.matchMedia(PHONE).matches) return;
    const target = event.target instanceof Element ? event.target : null;
    const sheet = target?.closest<HTMLElement>(SHEETS);
    if (!target || !sheet || target.closest("input, textarea, select") || !atTop(target, sheet)) return;
    const { clientX: startX, clientY: startY } = event.touches[0];
    const startedAt = Date.now();
    let distance = 0;
    let dragging = false;

    const onMove = (move: TouchEvent) => {
      const dx = move.touches[0].clientX - startX;
      const dy = move.touches[0].clientY - startY;
      if (!dragging) {
        if (Math.hypot(dx, dy) < 8) return;
        if (!isDownwardPull(dx, dy)) {
          stop();
          return;
        }
        dragging = true;
        sheet.style.transition = "none";
      }
      if (move.cancelable) move.preventDefault();
      distance = Math.max(0, dy);
      sheet.style.transform = `translateY(${distance}px)`;
    };
    const onEnd = (end: TouchEvent) => {
      stop();
      if (!dragging) return;
      sheet.style.transition = "";
      sheet.style.transform = "";
      if (end.type !== "touchcancel" && shouldCloseSheet(distance, Date.now() - startedAt, sheet.offsetHeight)) {
        const overlay = sheet.closest(".xray-overlay, .drawer-overlay") ?? document;
        overlay.querySelector<HTMLElement>(SHEET_CLOSERS)?.click();
      }
    };
    const stop = () => {
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", onEnd);
      sheet.removeEventListener("touchcancel", onEnd);
    };
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", onEnd);
    sheet.addEventListener("touchcancel", onEnd);
  };
  document.addEventListener("touchstart", onStart, { passive: true });
  return () => document.removeEventListener("touchstart", onStart);
}

/** App instalada no ecrã principal, onde o Safari não tem o gesto de recarregar. */
export function isInstalledApp(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** `onPull` recebe o progresso de 0 a 1 enquanto se puxa. */
export function installPullToRefresh(onPull: (progress: number) => void, onRefresh: () => void): () => void {
  let startX = 0;
  let startY = 0;
  let distance = 0;
  let tracking = false;
  const onStart = (event: TouchEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    tracking = event.touches.length === 1 && window.scrollY <= 0 && !document.querySelector(OVERLAYS) && !target?.closest(".mobile-bottom-nav");
    distance = 0;
    startX = event.touches[0].clientX;
    startY = event.touches[0].clientY;
  };
  const onMove = (event: TouchEvent) => {
    if (!tracking) return;
    const dx = event.touches[0].clientX - startX;
    const dy = event.touches[0].clientY - startY;
    if (distance === 0 && Math.hypot(dx, dy) >= 8 && !isDownwardPull(dx, dy)) {
      tracking = false;
      return;
    }
    distance = Math.max(0, dy);
    onPull(Math.min(1, distance / PULL_THRESHOLD));
  };
  const onEnd = (event: TouchEvent) => {
    if (!tracking) return;
    tracking = false;
    onPull(0);
    if (event.type !== "touchcancel" && distance >= PULL_THRESHOLD) onRefresh();
  };
  document.addEventListener("touchstart", onStart, { passive: true });
  document.addEventListener("touchmove", onMove, { passive: true });
  document.addEventListener("touchend", onEnd);
  document.addEventListener("touchcancel", onEnd);
  return () => {
    document.removeEventListener("touchstart", onStart);
    document.removeEventListener("touchmove", onMove);
    document.removeEventListener("touchend", onEnd);
    document.removeEventListener("touchcancel", onEnd);
  };
}
