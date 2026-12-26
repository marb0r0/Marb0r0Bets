import { useId, type ReactNode } from "react";
import type { OtherSport } from "../lib/multi-sport-types";

export type AnySport = OtherSport | "football";
/** `corpo` é a forma cheia; `corte` são as costuras, abertas na forma para deixarem ver o fundo; `traco` são hastes e linhas grossas. */
type Drawing = { corpo?: ReactNode; corte?: string[]; traco?: string[] };
const BOLA = <circle cx="12" cy="12" r="10" />;
const OVAL = <path d="M2.900 21.100C.4 13.200 7.200 2.100 21.100 2.900 21.900 16.800 10.800 23.600 2.900 21.100z" />;
const DRAWINGS: Record<AnySport, Drawing> = {
  football: { corpo: BOLA, corte: ["M12 7.400l4.400 3.200-1.700 5.100H9.300l-1.700-5.100z", "M12 7.400V2M16.400 10.600l5.200-1.700M14.700 15.700l3.200 4.500M9.300 15.700l-3.200 4.500M7.600 10.600L2.400 8.900"] },
  basketball: { corpo: BOLA, corte: ["M2 12h20M12 2v20", "M4.700 4.700c4.200 4 4.200 10.600 0 14.600M19.300 4.700c-4.200 4-4.200 10.600 0 14.600"] },
  tennis: { corpo: BOLA, corte: ["M5.600 3.600c5 4.400 5 12.400 0 16.800M18.400 3.600c-5 4.400-5 12.400 0 16.800"] },
  baseball: { corpo: BOLA, corte: ["M5.200 3.800c3.200 5 3.200 11.400 0 16.400M18.800 3.800c-3.200 5-3.200 11.400 0 16.400", "M5.600 9l3.800-1M5.900 12h3.900M5.600 15l3.800 1M18.400 9l-3.800-1M18.100 12h-3.900M18.400 15l-3.800 1"] },
  volleyball: { corpo: BOLA, corte: ["M12 12C11.300 7.500 13 3.900 16.600 2.600M12 12c4.200 1.900 8.200 1 10.500-2M12 12c-3.600 2.700-4.700 6.600-2.900 10", "M6.500 3.200c-1 4.400 1 8.700 5.500 8.800M22 15.600c-4 2-8.200.8-10-3.600M2.600 16.600c4.700.4 8.300-1 9.400-4.600"] },
  hockey: { corpo: <path d="M13 17.300c0-1.500 2.200-2.500 4.800-2.500s4.700 1 4.700 2.500v2.200c0 1.500-2.100 2.500-4.700 2.500S13 21 13 19.500z" />, corte: ["M13 17.700c.6 1.300 2.500 1.900 4.800 1.900s4.100-.6 4.700-1.900"], traco: ["M17.800 2.500l-6.600 14.200c-.7 1.500-1.700 2.300-3.300 2.300H3.200"] },
  "american-football": { corpo: OVAL, corte: ["M7.800 16.200l8.400-8.400", "M8.900 11.900l3.200 3.200M11.900 8.900l3.200 3.200"] },
  rugby: { corpo: OVAL, corte: ["M2.800 13.700c3 .6 7 4.600 7.500 7.500M13.700 2.800c.6 3 4.600 7 7.500 7.500"] },
  "australian-football": { corpo: <path d="M12 1.500c8 5.600 8 15.400 0 21-8-5.600-8-15.400 0-21z" />, corte: ["M12 7v10", "M9.800 9.200h4.400M9.800 12h4.400M9.800 14.800h4.400"] },
  handball: { corpo: <circle cx="12" cy="16" r="5.200" />, corte: ["M7 14.700c3 .3 5.400 2 6.200 6.500M13.500 11c-.5 2.700.6 4.900 3.500 6"], traco: ["M3 21V4h18v17"] },
  futsal: { corpo: <circle cx="12" cy="10" r="8" />, corte: ["M12 6.500l3.400 2.500-1.300 4H9.900l-1.300-4z", "M12 6.500V2M15.400 9l4.200-1.300M14.100 13l2.500 3.500M9.900 13l-2.500 3.500M8.600 9L4.400 7.700"], traco: ["M3.500 21.300h17"] },
  mma: { corpo: <path d="M7.500 22a1 1 0 01-1-1v-3.600L4 14.200A3.500 3.500 0 013.300 12V8.300A5.300 5.300 0 018.600 3H15a5.700 5.700 0 015.700 5.700v4.600c0 .8-.3 1.500-.7 2.200l-1.500 2.300V21a1 1 0 01-1 1z" />, corte: ["M6.500 18h12", "M3.300 10.500h8.200a2.300 2.300 0 010 4.600H9.700"] },
  lacrosse: { corpo: <path d="M11.600 12.400C8.500 8 11.700 1.500 16.800 1.500c5.400 0 7.200 6.600 3.500 10.500-2.400 2.500-6.200 2.800-8.700.4z" />, corte: ["M13.300 4.500l7.800 5.200M11 8.200l6.600 5M20.200 3l-6.700 10.500M16.200 1.400L10.800 9.600"], traco: ["M3 21.500l8.300-8.800"] },
  cs2: { corpo: <circle cx="12" cy="12" r="2.200" />, traco: ["M12 4.500a7.500 7.500 0 100 15 7.500 7.500 0 000-15z", "M12 1.500v5.500M12 17v5.500M1.500 12H7M17 12h5.500"] },
};

/** Ícone de um desporto: forma cheia com as costuras abertas, com o mesmo peso do símbolo da app. */
export default function SportIcon({ sport, size = 17, className }: { sport: AnySport; size?: number; className?: string }) {
  const id = useId(), { corpo, corte, traco } = DRAWINGS[sport];
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {corte && <mask id={id}><rect width="24" height="24" fill="#fff" /><g fill="none" stroke="#000" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{corte.map((d) => <path key={d} d={d} />)}</g></mask>}
      {traco && <g fill="none" stroke="currentColor" strokeWidth="2.600" strokeLinecap="round" strokeLinejoin="round">{traco.map((d) => <path key={d} d={d} />)}</g>}
      <g fill="currentColor" mask={corte ? `url(#${id})` : undefined}>{corpo}</g>
    </svg>
  );
}
