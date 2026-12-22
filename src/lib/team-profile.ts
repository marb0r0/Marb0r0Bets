/** Perfil recente de cada equipa: o que cria, o que permite e quem costuma jogar. */
export type PlayerRef = [id: string, name: string, position: string];
export type SideGame = {
  /** Golos esperados criados e sofridos, e fatia dos passes no último terço. */
  xgf: number | null; xga: number | null; dom: number | null;
  onze: PlayerRef[];
};
export type GameSheet = { inicio: string; liga: string; casa: string; fora: string; lados: [SideGame, SideGame] };
export type TeamProfile = {
  id: string;
  /** Jogos com jogadas publicadas. */
  jogos: number;
  xgf: number | null; xga: number | null; dom: number | null;
  /** Onzes conhecidos e quantas vezes cada jogador foi titular neles. */
  onzes: number;
  titulares: Array<[...PlayerRef, starts: number]>;
};

const RECENT = 5;
const average = (values: Array<number | null>): number | null => {
  const valid = values.filter((v): v is number => v !== null);
  return valid.length ? Number((valid.reduce((s, v) => s + v, 0) / valid.length).toFixed(3)) : null;
};

export function buildProfiles(sheets: GameSheet[]): Record<string, TeamProfile> {
  const byTeam = new Map<string, Array<{ at: string; side: SideGame }>>();
  for (const sheet of sheets) {
    for (const [id, side] of [[sheet.casa, sheet.lados[0]], [sheet.fora, sheet.lados[1]]] as const) {
      const list = byTeam.get(id) ?? [];
      list.push({ at: sheet.inicio, side });
      byTeam.set(id, list);
    }
  }
  const profiles: Record<string, TeamProfile> = {};
  for (const [id, list] of byTeam) {
    list.sort((a, b) => b.at.localeCompare(a.at));
    const played = list.filter((g) => g.side.xgf !== null).slice(0, RECENT).map((g) => g.side);
    const lineups = list.filter((g) => g.side.onze.length === 11).slice(0, RECENT).map((g) => g.side.onze);
    const starts = new Map<string, [...PlayerRef, number]>();
    for (const lineup of lineups) for (const [pid, name, position] of lineup) {
      const row = starts.get(pid);
      if (row) row[3] += 1; else starts.set(pid, [pid, name, position, 1]);
    }
    profiles[id] = {
      id, jogos: played.length,
      xgf: average(played.map((g) => g.xgf)), xga: average(played.map((g) => g.xga)), dom: average(played.map((g) => g.dom)),
      onzes: lineups.length,
      titulares: [...starts.values()].sort((a, b) => b[3] - a[3]).slice(0, 18),
    };
  }
  return profiles;
}

export type LineupSurprise = {
  /** Titulares habituais que ficam de fora. */
  fora: string[];
  /** Guarda-redes habitual substituído. */
  guardaRedes: string | null;
  texto: string;
};

const isKeeper = (position: string) => /^(?:g|gk|gr)$/i.test(position.trim());

/** Compara o onze oficial com o habitual. `null` quando não há surpresa ou faltam onzes para comparar. */
export function lineupSurprise(profile: TeamProfile | null | undefined, starters: Array<{ id: string; name: string }>): LineupSurprise | null {
  if (!profile || profile.onzes < 3 || starters.length !== 11) return null;
  const playing = new Set(starters.map((p) => p.id));
  const usual = profile.titulares.filter(([, , , starts]) => starts / profile.onzes >= 0.6);
  const missing = usual.filter(([id]) => !playing.has(id));
  const keeper = missing.find(([, , position, starts]) => isKeeper(position) && starts / profile.onzes >= 0.8);
  if (missing.length < 3 && !keeper) return null;
  const names = missing.map(([, name]) => name);
  const listed = names.length > 4 ? `${names.slice(0, 4).join(", ")} e mais ${names.length - 4}` : names.join(", ");
  return {
    fora: names, guardaRedes: keeper?.[1] ?? null,
    texto: `${missing.length === 1 ? "Fica de fora 1 titular habitual" : `Ficam de fora ${missing.length} titulares habituais`}: ${listed}${keeper ? `. Muda o guarda-redes (não joga ${keeper[1]})` : ""}`,
  };
}

/** Uma linha sobre o que a equipa tem feito, além dos resultados. */
export function describeProfile(profile: TeamProfile | null | undefined): string | null {
  if (!profile || profile.jogos < 3 || profile.xgf === null || profile.xga === null) return null;
  const n = (v: number) => v.toFixed(1).replace(".", ",");
  const field = profile.dom === null ? "" : ` Faz ${Math.round(profile.dom * 100)}% dos passes no último terço.`;
  return `Nos últimos ${profile.jogos} jogos cria ${n(profile.xgf)} e permite ${n(profile.xga)} golos esperados por jogo.${field}`;
}
