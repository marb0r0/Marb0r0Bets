/** Nomes portugueses das médias das equipas e das fichas dos jogadores, para a página Equipas. */
import { translateFootballStatName } from "./football.ts";
import type { PlayerStatistic, TeamSeasonMetric } from "./team-data.ts";

type Group = "Ataque" | "Remates" | "Passe" | "Cantos" | "Defesa" | "Disciplina" | "Guarda-redes" | "Geral";
const ORDER: Group[] = ["Geral", "Ataque", "Remates", "Passe", "Cantos", "Defesa", "Disciplina", "Guarda-redes"];
const NAMES: Record<string, readonly [name: string, group: Group]> = {
  appearances: ["Jogos", "Geral"], subins: ["Jogos como suplente", "Geral"], subouts: ["Vezes substituído", "Geral"], dnp: ["Jogos sem ser utilizado", "Geral"], minutes: ["Minutos", "Geral"], starts: ["Jogos a titular", "Geral"],
  possessionpct: ["Posse de bola", "Geral"], wins: ["Vitórias", "Geral"], losses: ["Derrotas", "Geral"], draws: ["Empates", "Geral"],
  totalgoals: ["Golos", "Ataque"], goals: ["Golos", "Ataque"], goalassists: ["Assistências", "Ataque"], assists: ["Assistências", "Ataque"], secondassists: ["Penúltimos passes para golo", "Ataque"], shotassists: ["Passes para remate", "Ataque"],
  gamewinninggoals: ["Golos decisivos", "Ataque"], gamewinningassists: ["Assistências decisivas", "Ataque"], freekickgoals: ["Golos de livre", "Ataque"], freekickpct: ["Livres convertidos", "Ataque"], freekickshots: ["Remates de livre", "Remates"],
  penaltykickgoals: ["Penáltis marcados", "Ataque"], penaltykickshots: ["Penáltis batidos", "Ataque"], penaltykicksmissed: ["Penáltis falhados", "Ataque"], penaltykickpct: ["Penáltis convertidos", "Ataque"], offsides: ["Foras de jogo", "Ataque"],
  bigchancecreated: ["Grandes oportunidades criadas", "Ataque"], bigchancemissed: ["Grandes oportunidades falhadas", "Ataque"], headedgoals: ["Golos de cabeça", "Ataque"], expectedgoals: ["Golos esperados (xG)", "Ataque"],
  totalshots: ["Remates", "Remates"], shotsontarget: ["Remates à baliza", "Remates"], shotsofftarget: ["Remates para fora", "Remates"], blockedshots: ["Remates bloqueados", "Remates"], shotpct: ["Remates que vão à baliza", "Remates"],
  attemptsinbox: ["Remates dentro da área", "Remates"], attemptsoutbox: ["Remates de fora da área", "Remates"], leftfootedshots: ["Remates com o pé esquerdo", "Remates"], rightfootedshots: ["Remates com o pé direito", "Remates"], shotsheaded: ["Remates de cabeça", "Remates"], shotsonpost: ["Remates ao poste", "Remates"],
  totalpasses: ["Passes", "Passe"], accuratepasses: ["Passes certos", "Passe"], inaccuratepasses: ["Passes falhados", "Passe"], passpct: ["Acerto de passe", "Passe"],
  totalcrosses: ["Cruzamentos", "Passe"], accuratecrosses: ["Cruzamentos certos", "Passe"], inaccuratecrosses: ["Cruzamentos falhados", "Passe"], crosspct: ["Acerto nos cruzamentos", "Passe"],
  totallongballs: ["Bolas longas", "Passe"], accuratelongballs: ["Bolas longas certas", "Passe"], inaccuratelongballs: ["Bolas longas falhadas", "Passe"], longballpct: ["Acerto nas bolas longas", "Passe"],
  totalthroughballs: ["Passes em profundidade", "Passe"], accuratethroughballs: ["Passes em profundidade certos", "Passe"], inaccuratethroughballs: ["Passes em profundidade falhados", "Passe"], throughballpct: ["Acerto em profundidade", "Passe"],
  woncorners: ["Cantos", "Cantos"],
  totaltackles: ["Desarmes tentados", "Defesa"], effectivetackles: ["Desarmes ganhos", "Defesa"], inneffectivetackles: ["Desarmes perdidos", "Defesa"], ineffectivetackles: ["Desarmes perdidos", "Defesa"], tacklepct: ["Acerto nos desarmes", "Defesa"],
  totalclearance: ["Alívios", "Defesa"], effectiveclearance: ["Alívios eficazes", "Defesa"], interceptions: ["Interceções", "Defesa"], owngoals: ["Autogolos", "Defesa"],
  foulscommitted: ["Faltas cometidas", "Disciplina"], foulssuffered: ["Faltas sofridas", "Disciplina"], yellowcards: ["Cartões amarelos", "Disciplina"], redcards: ["Cartões vermelhos", "Disciplina"], handballs: ["Mãos na bola", "Disciplina"], suspensions: ["Suspensões", "Disciplina"],
  saves: ["Defesas", "Guarda-redes"], shotsfaced: ["Remates sofridos", "Guarda-redes"], goalsconceded: ["Golos sofridos", "Guarda-redes"], cleansheet: ["Jogos sem sofrer golos", "Guarda-redes"], savepct: ["Remates defendidos", "Guarda-redes"],
  partialcleensheet: ["Jogos incompletos sem sofrer", "Guarda-redes"], partialcleansheet: ["Jogos incompletos sem sofrer", "Guarda-redes"], crossescaught: ["Cruzamentos agarrados", "Guarda-redes"], unclaimedcrosses: ["Cruzamentos não agarrados", "Guarda-redes"], punches: ["Bolas socadas", "Guarda-redes"], smothers: ["Saídas aos pés do avançado", "Guarda-redes"],
  penaltykicksfaced: ["Penáltis enfrentados", "Guarda-redes"], penaltykickssaved: ["Penáltis defendidos", "Guarda-redes"], penaltykickconceded: ["Golos sofridos de penálti", "Guarda-redes"], penaltykicksavepct: ["Penáltis defendidos (%)", "Guarda-redes"],
};
const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
/** `null` para o que não tem nome em português: mais vale não mostrar do que mostrar o código da fonte. */
function named(code: string): readonly [string, Group] | null {
  const key = keyOf(code);
  if (Object.prototype.hasOwnProperty.call(NAMES, key)) return NAMES[key];
  const label = translateFootballStatName(code);
  return label === code ? null : [label, "Geral"];
}
const number = (value: number, digits: number) => value.toLocaleString("pt-PT", { minimumFractionDigits: 0, maximumFractionDigits: digits, useGrouping: false });
/** A fonte escreve 0,65 para 65%. A posse já vem de 0 a 100. */
const shown = (code: string, value: number, unit = "") => {
  if (!/pct$/i.test(code) && unit !== "%") return number(value, 1);
  return `${number(value <= 1 && !/possession/i.test(code) && unit !== "%" ? value * 100 : value, 0)}%`;
};
export type StatView = { key: string; label: string; group: Group; value: string };
const sorted = <T extends StatView>(rows: T[]): T[] =>
  rows.sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.label.localeCompare(b.label, "pt"));

export const teamStatView = (metrics: TeamSeasonMetric[]): Array<StatView & { matches: number }> =>
  sorted(metrics.flatMap((m) => {
    const name = named(m.name);
    return name ? [{ key: m.name, label: name[0], group: name[1], value: shown(m.name, m.average, m.unit), matches: m.matches }] : [];
  }));

export function playerStatView(stats: PlayerStatistic[]): StatView[] {
  const seen = new Set<string>();
  const rows = stats.flatMap((s): StatView[] => {
    const code = s.code ?? s.name, name = named(code);
    if (!name || seen.has(name[0])) return [];
    seen.add(name[0]);
    return [{ key: code, label: name[0], group: name[1], value: typeof s.raw === "number" ? shown(code, s.raw) : s.value }];
  });
  // Um jogador de campo não precisa de um quadro de guarda-redes a zeros.
  const keeper = rows.some((r) => r.group === "Guarda-redes" && !/^0%?$/.test(r.value));
  return sorted(keeper ? rows : rows.filter((r) => r.group !== "Guarda-redes"));
}

/** Posição de um jogador, tal como a fonte a escreve ("Center Left Defender", "Goalkeeper"). */
export function positionName(raw: string): string {
  const text = raw.toLowerCase(), side = /left/.test(text) ? " esquerdo" : /right/.test(text) ? " direito" : "";
  if (/goal ?keeper/.test(text)) return "Guarda-redes";
  if (/back|wing.?back/.test(text) && !/cent/.test(text)) return side ? `Lateral${side}` : "Defesa";
  if (/defender|cent.*back|sweeper/.test(text)) return /cent/.test(text) ? "Defesa central" : `Defesa${side}`;
  if (/attacking mid/.test(text)) return "Médio ofensivo";
  if (/defensive mid/.test(text)) return "Médio defensivo";
  if (/midfield/.test(text)) return `Médio${side}`;
  if (/wing/.test(text)) return side ? `Extremo${side}` : "Extremo";
  if (/forward|striker|attacker/.test(text)) return "Avançado";
  if (/substitute/.test(text)) return "Suplente";
  return /unknown/.test(text) ? "Por indicar" : raw;
}
