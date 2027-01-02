import type { ReactNode } from "react";

/** O fundo da entrada: um relvado visto de cima, com o material dos desportos da app à volta do círculo central. */
const DRAWINGS: Record<string, ReactNode> = {
  futebol: <><circle cx="50" cy="50" r="46" /><path className="cheio" d="M50 33l16 12-6 19H40l-6-19z" /><path d="M50 33V15M66 45l17-6M60 64l11 15M40 64L29 79M34 45l-17-6M33 8l17 7 17-7M92 31l-9 8 4 21M76 88l-5-9H29M24 88l5-9M8 31l9 8-4 21" /></>,
  basquetebol: <><circle cx="50" cy="50" r="46" /><path d="M50 4v92M4 50h92M18 17c20 17 20 49 0 66M82 17c-20 17-20 49 0 66" /></>,
  tenis: <><ellipse cx="50" cy="33" rx="25" ry="31" /><path d="M39 5v56M50 2v62M61 5v56M27 21h46M25 33h50M27 45h46M42 62l5 11v24h6V73l5-11" /><circle className="cheio" cx="86" cy="78" r="9" /></>,
  hoquei: <><path d="M74 3L40 76c-2 5-5 7-10 7H12c-6 0-6 12 0 12h22c8 0 13-4 16-11L82 7z" /><path d="M20 83v12M28 83v12" /><ellipse className="cheio" cx="78" cy="84" rx="15" ry="6" /><path d="M63 84v6c0 8 30 8 30 0v-6" /></>,
  basebol: <><circle cx="50" cy="50" r="46" /><path d="M21 15c17 20 17 50 0 70M79 15c-17 20-17 50 0 70M27 26l8-4M32 38l9-2M33 50h9M32 62l9 2M27 74l8 4M73 26l-8-4M68 38l-9-2M67 50h-9M68 62l-9 2M73 74l-8 4" /></>,
  americano: <><path d="M4 50c18-34 74-34 92 0-18 34-74 34-92 0z" /><path d="M18 33c5 10 5 24 0 34M82 33c-5 10-5 24 0 34M34 50h32M40 44v12M50 44v12M60 44v12" /></>,
  mma: <><path d="M24 62c-8-8-10-20-6-31 4-14 20-22 38-19 17 3 28 13 28 27 0 11-6 18-14 23v10H28z" /><path className="cheio" d="M27 74h44v16c0 4-44 4-44 0z" /><path d="M34 15v22M48 11v25M62 13v24M20 37h62M70 62c-16 3-28-1-30-12-1-8 10-9 17-6" /></>,
  raguebi: <><path d="M4 50c14-40 78-40 92 0-14 40-78 40-92 0z" /><path d="M25 27c7 14 7 32 0 46M75 27c-7 14-7 32 0 46M4 50h21M75 50h21M40 50h20" /></>,
  voleibol: <><circle cx="50" cy="50" r="46" /><path d="M50 50C46 32 32 18 14 21M50 50c18-4 38 6 43 21M50 50C36 62 31 80 36 94M39 33C51 20 70 14 84 19M31 24C40 12 52 5 63 6M70 51c5 17 2 34-9 44M80 56c6 11 6 21 1 28M38 64c-17-2-30-14-34-27M34 76C21 76 12 69 7 61" /></>,
  australiano: <><path d="M12 34v62M36 6v90M64 6v90M88 34v62M4 96h92" /><path className="cheio" d="M41 52c3-9 15-9 18 0-3 9-15 9-18 0z" /></>,
  lacrosse: <><path d="M58 44C48 30 52 8 70 4c16-3 28 12 24 27-4 14-22 20-36 13z" /><path d="M58 44L8 94M63 49L13 99M8 94l5 5M60 33l24-27M64 42l30-30M57 22L82 42M63 11l29 24M73 5l21 18" /></>,
  andebol: <><path d="M8 92V12h84v80M16 92V20h68v72" /><path d="M8 28h8M8 44h8M8 60h8M8 76h8M84 28h8M84 44h8M84 60h8M84 76h8M28 12v8M44 12v8M60 12v8M76 12v8M33 20v72M50 20v72M67 20v72M16 38h68M16 56h68M16 74h68" /></>,
  futsal: <><path d="M8 30c8 6 18 6 24-2l9 2c8 16 20 23 38 25 11 1 15 8 14 19H10C5 62 4 46 8 30z" /><path className="cheio" d="M10 74h83v9H12z" /><path d="M42 42l9-7M49 50l9-8M57 56l8-9M68 55c-2 7 0 13 5 19M9 52c12 1 22 8 25 22" /></>,
  cs2: <><circle cx="50" cy="50" r="33" /><circle cx="50" cy="50" r="18" /><path d="M50 3v30M50 67v30M3 50h30M67 50h30" /><circle className="cheio" cx="50" cy="50" r="4" /></>,
};
export default function FundoDesportos() {
  return (
    <div className="fundo-desportos" aria-hidden="true">
      <svg className="fundo-campo" viewBox="0 0 680 1050" preserveAspectRatio="xMidYMid slice"><path d="M25 25h630v1000H25zM25 525h630M138 25v165h404V25M138 1025V860h404v165M248 25v55h184V25M248 1025v-55h184v55M268 190c35 42 109 42 144 0M268 860c35-42 109-42 144 0" /></svg>
      {Object.entries(DRAWINGS).map(([name, drawing]) => <svg key={name} className={`fundo-${name}`} viewBox="0 0 100 100">{drawing}</svg>)}
    </div>
  );
}
