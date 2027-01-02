import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/** Janela por cima da página. Fecha no X e na tecla Esc, e não ao tocar fora: perdia-se o que estava escrito. */
export default function Janela({ open, titleId, onClose, children }: { open: boolean; titleId: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const box = dialog.current; if (open && box && !box.open) box.showModal(); else if (!open && box?.open) box.close(); }, [open]);
  return (
    <dialog ref={dialog} className="conta-janela" aria-labelledby={titleId} onClose={onClose}>
      <button type="button" className="conta-fechar" aria-label="Fechar" onClick={onClose}><X size={22} aria-hidden="true" /></button>
      {children}
    </dialog>
  );
}
