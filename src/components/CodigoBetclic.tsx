import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, ExternalLink, QrCode, X } from "lucide-react";

const CODE = "MARB27FB", HOME = "https://www.betclic.pt/";
/** Leva ao registo já com o código posto: https://www.betclic.pt/register?af_sub5=MARB27FB */
const QR_SIZE = 33, QR = "M0 0h7v1H0zM8 0h3v1H8zM12 0h1v1H12zM14 0h4v1H14zM23 0h1v1H23zM26 0h7v1H26zM0 1h1v1H0zM6 1h1v1H6zM11 1h2v1H11zM17 1h1v1H17zM19 1h3v1H19zM24 1h1v1H24zM26 1h1v1H26zM32 1h1v1H32zM0 2h1v1H0zM2 2h3v1H2zM6 2h1v1H6zM9 2h1v1H9zM11 2h1v1H11zM13 2h1v1H13zM15 2h1v1H15zM21 2h2v1H21zM26 2h1v1H26zM28 2h3v1H28zM32 2h1v1H32zM0 3h1v1H0zM2 3h3v1H2zM6 3h1v1H6zM8 3h1v1H8zM10 3h3v1H10zM14 3h2v1H14zM17 3h2v1H17zM20 3h1v1H20zM22 3h3v1H22zM26 3h1v1H26zM28 3h3v1H28zM32 3h1v1H32zM0 4h1v1H0zM2 4h3v1H2zM6 4h1v1H6zM8 4h7v1H8zM18 4h3v1H18zM22 4h3v1H22zM26 4h1v1H26zM28 4h3v1H28zM32 4h1v1H32zM0 5h1v1H0zM6 5h1v1H6zM8 5h6v1H8zM16 5h1v1H16zM19 5h1v1H19zM22 5h1v1H22zM24 5h1v1H24zM26 5h1v1H26zM32 5h1v1H32zM0 6h7v1H0zM8 6h1v1H8zM10 6h1v1H10zM12 6h1v1H12zM14 6h1v1H14zM16 6h1v1H16zM18 6h1v1H18zM20 6h1v1H20zM22 6h1v1H22zM24 6h1v1H24zM26 6h7v1H26zM8 7h2v1H8zM11 7h2v1H11zM14 7h4v1H14zM21 7h1v1H21zM0 8h1v1H0zM4 8h1v1H4zM6 8h5v1H6zM12 8h1v1H12zM16 8h4v1H16zM21 8h2v1H21zM24 8h6v1H24zM32 8h1v1H32zM2 9h2v1H2zM8 9h2v1H8zM11 9h3v1H11zM15 9h2v1H15zM18 9h1v1H18zM22 9h2v1H22zM25 9h1v1H25zM29 9h3v1H29zM0 10h8v1H0zM11 10h2v1H11zM15 10h1v1H15zM17 10h1v1H17zM23 10h1v1H23zM25 10h1v1H25zM29 10h1v1H29zM31 10h1v1H31zM0 11h6v1H0zM11 11h1v1H11zM14 11h1v1H14zM16 11h6v1H16zM24 11h2v1H24zM31 11h1v1H31zM1 12h3v1H1zM6 12h1v1H6zM9 12h2v1H9zM12 12h3v1H12zM18 12h1v1H18zM20 12h1v1H20zM22 12h8v1H22zM31 12h2v1H31zM0 13h1v1H0zM2 13h2v1H2zM5 13h1v1H5zM7 13h3v1H7zM11 13h3v1H11zM16 13h2v1H16zM19 13h1v1H19zM29 13h2v1H29zM1 14h3v1H1zM6 14h1v1H6zM8 14h1v1H8zM11 14h3v1H11zM16 14h1v1H16zM18 14h2v1H18zM21 14h1v1H21zM23 14h1v1H23zM25 14h3v1H25zM29 14h3v1H29zM1 15h1v1H1zM3 15h1v1H3zM5 15h1v1H5zM9 15h3v1H9zM17 15h6v1H17zM25 15h4v1H25zM0 16h1v1H0zM4 16h3v1H4zM8 16h3v1H8zM12 16h1v1H12zM14 16h4v1H14zM20 16h3v1H20zM24 16h1v1H24zM26 16h1v1H26zM28 16h4v1H28zM0 17h2v1H0zM7 17h1v1H7zM11 17h2v1H11zM15 17h3v1H15zM20 17h1v1H20zM23 17h2v1H23zM29 17h3v1H29zM4 18h1v1H4zM6 18h1v1H6zM8 18h1v1H8zM13 18h1v1H13zM15 18h1v1H15zM18 18h1v1H18zM20 18h1v1H20zM23 18h5v1H23zM29 18h1v1H29zM31 18h1v1H31zM0 19h1v1H0zM2 19h1v1H2zM5 19h1v1H5zM7 19h1v1H7zM9 19h2v1H9zM15 19h2v1H15zM19 19h1v1H19zM21 19h2v1H21zM24 19h2v1H24zM27 19h1v1H27zM31 19h2v1H31zM3 20h2v1H3zM6 20h2v1H6zM9 20h2v1H9zM12 20h5v1H12zM19 20h1v1H19zM22 20h1v1H22zM26 20h1v1H26zM28 20h2v1H28zM0 21h1v1H0zM2 21h2v1H2zM5 21h1v1H5zM9 21h1v1H9zM11 21h1v1H11zM18 21h3v1H18zM25 21h3v1H25zM29 21h1v1H29zM31 21h1v1H31zM2 22h1v1H2zM4 22h1v1H4zM6 22h10v1H6zM20 22h1v1H20zM22 22h4v1H22zM28 22h1v1H28zM30 22h2v1H30zM2 23h2v1H2zM5 23h1v1H5zM10 23h1v1H10zM12 23h6v1H12zM21 23h1v1H21zM23 23h1v1H23zM25 23h2v1H25zM28 23h1v1H28zM0 24h3v1H0zM6 24h5v1H6zM17 24h1v1H17zM19 24h4v1H19zM24 24h6v1H24zM31 24h2v1H31zM8 25h6v1H8zM15 25h2v1H15zM18 25h1v1H18zM23 25h2v1H23zM28 25h1v1H28zM30 25h1v1H30zM0 26h7v1H0zM8 26h1v1H8zM13 26h1v1H13zM15 26h1v1H15zM17 26h1v1H17zM20 26h1v1H20zM22 26h1v1H22zM24 26h1v1H24zM26 26h1v1H26zM28 26h2v1H28zM0 27h1v1H0zM6 27h1v1H6zM12 27h1v1H12zM14 27h1v1H14zM17 27h2v1H17zM21 27h2v1H21zM24 27h1v1H24zM28 27h1v1H28zM32 27h1v1H32zM0 28h1v1H0zM2 28h3v1H2zM6 28h1v1H6zM8 28h2v1H8zM11 28h3v1H11zM18 28h1v1H18zM20 28h1v1H20zM24 28h6v1H24zM31 28h2v1H31zM0 29h1v1H0zM2 29h3v1H2zM6 29h1v1H6zM9 29h3v1H9zM13 29h2v1H13zM16 29h1v1H16zM19 29h1v1H19zM21 29h1v1H21zM23 29h1v1H23zM26 29h3v1H26zM30 29h1v1H30zM0 30h1v1H0zM2 30h3v1H2zM6 30h1v1H6zM11 30h3v1H11zM16 30h4v1H16zM21 30h1v1H21zM25 30h4v1H25zM30 30h1v1H30zM0 31h1v1H0zM6 31h1v1H6zM9 31h1v1H9zM12 31h3v1H12zM17 31h7v1H17zM25 31h2v1H25zM0 32h7v1H0zM8 32h1v1H8zM10 32h1v1H10zM12 32h1v1H12zM14 32h2v1H14zM17 32h1v1H17zM20 32h5v1H20zM26 32h1v1H26zM29 32h1v1H29zM32 32h1v1H32z";
const Qr = () => <svg className="promo-qr" viewBox={`-3 -3 ${QR_SIZE + 6} ${QR_SIZE + 6}`} role="img" aria-label="Código QR para abrir conta na Betclic com o código MARB27FB" shapeRendering="crispEdges"><path fill="#fff" d={`M-3 -3h${QR_SIZE + 6}v${QR_SIZE + 6}h-${QR_SIZE + 6}z`} /><path fill="#000" d={QR} /></svg>;
const Logo = () => <img src="/betclic.png" alt="Betclic" width={76} height={40} />;

function useCopy(): [state: "" | "copiado" | "falhou", copy: () => void] {
  const [state, setState] = useState<"" | "copiado" | "falhou">("");
  useEffect(() => { if (!state) return; const t = window.setTimeout(() => setState(""), 2500); return () => window.clearTimeout(t); }, [state]);
  return [state, () => { void Promise.resolve().then(() => navigator.clipboard.writeText(CODE)).then(() => setState("copiado"), () => setState("falhou")); }];
}
const Copiar = () => { const [state, copy] = useCopy(); return <button type="button" className="promo-btn" onClick={copy}><Copy size={16} aria-hidden="true" /><span aria-live="polite">{state === "copiado" ? "Copiado" : state === "falhou" ? "Copia à mão" : "Copiar"}</span></button>; };
const Abrir = () => <a className="promo-link" href={HOME} aria-label="Abrir a página inicial da Betclic" target="_blank" rel="noopener noreferrer sponsored"><span>Abrir <i>a Betclic</i></span><ExternalLink size={14} aria-hidden="true" /></a>;
const Legal = () => (
  <div className="promo-legal">
    <p><b>Publicidade. Só para maiores de 18 anos.</b></p>
    <p>10 € em freebets para quem abre conta pela primeira vez com este código e faz um depósito mínimo de 10 €. Uma freebet é uma aposta grátis, não é dinheiro. As condições são da Betclic e podem mudar: lê-as antes de te registares.</p>
    <p>O dono desta app também recebe 10 € em freebets por cada registo.</p>
    <p>Betclic: licença do SRIJ n.º 001 para apostas desportivas à cota. Podes confirmar em <a href="https://www.srij.turismodeportugal.pt/" target="_blank" rel="noopener noreferrer">srij.turismodeportugal.pt</a>, onde também te podes autoexcluir.</p>
    <p>Apostar pode causar dependência. Joga só o que podes perder. Ajuda gratuita: <a href="tel:1414">Linha Vida 1414</a>.</p>
  </div>
);

/** Tudo num só quadro, com o QR grande para outro telemóvel o conseguir ler. */
function Quadro({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    close.current?.focus();
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("keydown", key, true); before?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="promo-fundo" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="promo-quadro" role="dialog" aria-modal="true" aria-label="Código promocional da Betclic">
        <header><Logo /><button ref={close} type="button" className="icon-btn" aria-label="Fechar" onClick={onClose}><X size={20} /></button></header>
        <h2>10 € em freebets</h2>
        <p className="promo-codigo">{CODE}</p>
        <Qr />
        <div className="promo-acoes"><Copiar /><Abrir /></div>
        <Legal />
      </div>
    </div>, document.body);
}
/** Código promocional do dono da app, entre o menu e as preferências. */
export default function CodigoBetclic() {
  const [open, setOpen] = useState(false), close = useRef(() => setOpen(false)).current;
  return (
    <aside className="promo" aria-label="Publicidade: código promocional da Betclic">
      <button type="button" className="promo-mini" aria-label="Publicidade: ver o código promocional da Betclic" onClick={() => setOpen(true)}><Logo /><small>Código</small></button>
      <div className="promo-cartao">
        <div className="promo-topo"><Logo /><strong>10 € em freebets</strong></div>
        <div className="promo-linha"><p className="promo-codigo">{CODE}</p><Copiar /></div>
        <div className="promo-acoes"><button type="button" className="promo-btn" aria-haspopup="dialog" aria-label="Ver QR: Código QR da Betclic" onClick={() => setOpen(true)}><QrCode size={16} aria-hidden="true" /><span>Ver QR</span></button><Abrir /></div>
        <p className="promo-legal"><b>Publicidade. +18.</b> Só novos clientes, depósito mínimo de 10 €. Joga com responsabilidade. <button type="button" className="promo-mais" onClick={() => setOpen(true)}>Condições</button></p>
      </div>
      {open && <Quadro onClose={close} />}
    </aside>
  );
}
