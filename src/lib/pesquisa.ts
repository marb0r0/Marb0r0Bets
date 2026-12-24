/** Pesquisa por frases: "jogo do Benfica amanhã", "Porto sábado", "liga portugal 2 dia 27". */
import { dayOffset } from "./calendar-month.ts";
import { plain } from "./slug.ts";

export type Search = { terms: string; day: number | null; phase: "in" | "post" | null };
const WEEKDAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const FILLER = new Set("o a os as do da dos das de no na nos nas ao em jogo jogos partida partidas vs v x contra e com quando joga jogam que horas qual ver odds prognostico prognosticos proximo proximos este esta".split(" "));

const words = (text: string) => plain(text).split(/[^a-z0-9]+/).filter(Boolean);
const content = (text: string) => { const all = words(text), kept = all.filter((w) => !FILLER.has(w)); return kept.length ? kept : all; };

/** `today` em AAAAMMDD. O dia sai como distância a hoje. */
export function parseSearch(text: string, today: string): Search {
  let rest = ` ${words(text.replace(/\//g, " barra ")).join(" ")} `;
  let day: number | null = null;
  let phase: Search["phase"] = null;
  const take = (pattern: RegExp, use: (match: RegExpExecArray) => number | null) => {
    if (day !== null) return;
    const match = pattern.exec(rest);
    if (!match) return;
    const value = use(match);
    if (value === null) return;
    day = value;
    rest = rest.replace(match[0], " ");
  };
  const year = Number(today.slice(0, 4)), month = Number(today.slice(4, 6));
  const onDate = (d: number, m: number, moveMonth: boolean): number | null => {
    const key = (y: number, mm: number) => {
      const date = new Date(Date.UTC(y, mm - 1, d));
      return date.getUTCDate() === d ? date.toISOString().slice(0, 10).replace(/-/g, "") : null;
    };
    if (d < 1 || d > 31 || m < 1 || m > 12) return null;
    const first = key(year, m);
    const offset = first === null ? null : dayOffset(first, today);
    if (offset !== null && offset >= (moveMonth ? 0 : -60)) return offset;
    const next = moveMonth ? key(m === 12 ? year + 1 : year, (m % 12) + 1) : key(year + 1, m);
    return next === null ? offset : dayOffset(next, today);
  };

  take(/ depois de amanha /, () => 2);
  take(/ amanha /, () => 1);
  take(/ hoje /, () => 0);
  take(/ ontem /, () => -1);
  take(new RegExp(` (?:dia )?(\\d{1,2}) de (${MONTHS.join("|")}) `), (m) => onDate(Number(m[1]), MONTHS.indexOf(m[2]) + 1, false));
  take(/ (?:dia )?(\d{1,2}) barra (\d{1,2}) /, (m) => onDate(Number(m[1]), Number(m[2]), false));
  take(/ dia (\d{1,2}) /, (m) => onDate(Number(m[1]), month, true));
  // "segunda liga" é um campeonato, não um dia.
  take(new RegExp(` (${WEEKDAYS.join("|")})(?: feira)?(?! (?:liga|divisao)) `), (m) => {
    const now = new Date(Date.UTC(year, month - 1, Number(today.slice(6, 8)))).getUTCDay();
    return (WEEKDAYS.indexOf(m[1]) - now + 7) % 7;
  });
  rest = rest.replace(/ (ao vivo|em direto|live) /, () => { phase = "in"; day ??= 0; return " "; });
  rest = rest.replace(/ (terminados?|resultados?) /, () => { phase ??= "post"; return " "; });
  return { terms: words(rest).filter((w) => !FILLER.has(w) && w !== "barra").join(" "), day, phase };
}

/** Todas as palavras têm de aparecer, sem ligar a acentos nem à ordem. */
export function matchesTerms(game: { home: string; away: string; league: string }, terms: string): boolean {
  const wanted = content(terms);
  if (!wanted.length) return true;
  const text = plain(`${game.home} ${game.away} ${game.league}`);
  return wanted.every((word) => text.includes(word));
}
