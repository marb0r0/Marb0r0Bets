/** Ligação para ver o mesmo jogo fora da app. No futebol abre a página da ESPN; nos outros procura pelo nome e pela data. */
export function confirmUrl(g: { id: string; casa: string; fora: string; inicio: string; sport?: string }): string {
  if ((!g.sport || g.sport === "football") && /^\d+$/.test(g.id)) return `https://www.espn.com/soccer/match/_/gameId/${g.id}`;
  const at = new Date(g.inicio), day = Number.isFinite(at.getTime()) ? ` ${at.toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long", year: "numeric" })}` : "";
  return `https://www.google.com/search?q=${encodeURIComponent(`${g.casa} ${g.fora}${day}`)}`;
}
