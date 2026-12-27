/** As provas arrumadas por país, com as mais procuradas à frente. */
type League = { id: string; name: string };
const TOP = ["por.1", "eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "uefa.champions", "uefa.europa", "uefa.europa.conf", "bra.1"];
const COUNTRY: Record<string, string> = {
  por: "Portugal", eng: "Inglaterra", esp: "Espanha", ita: "Itália", ger: "Alemanha", fra: "França", ned: "Países Baixos", bel: "Bélgica", sco: "Escócia", tur: "Turquia", gre: "Grécia", aut: "Áustria", den: "Dinamarca", nor: "Noruega", swe: "Suécia", rus: "Rússia",
  bra: "Brasil", arg: "Argentina", chi: "Chile", col: "Colômbia", ecu: "Equador", uru: "Uruguai", par: "Paraguai", per: "Peru", bol: "Bolívia", ven: "Venezuela", mex: "México", usa: "Estados Unidos", can: "Canadá", crc: "Costa Rica", hon: "Honduras", gua: "Guatemala", slv: "El Salvador",
  jpn: "Japão", aus: "Austrália", ksa: "Arábia Saudita", ind: "Índia", chn: "China", rsa: "África do Sul", campeones: "México",
};
const OTHER: Record<string, string> = { uefa: "Provas europeias", fifa: "Seleções e Mundial", global: "Seleções e Mundial", conmebol: "Provas da América do Sul", concacaf: "Provas da América do Norte e Central", caf: "Provas de África", afc: "Provas da Ásia", aff: "Provas da Ásia", club: "Particulares" };
const has = (map: Record<string, string>, key: string) => Object.prototype.hasOwnProperty.call(map, key);
export function groupedCompetitions<T extends League>(leagues: readonly T[]): Array<[string, T[]]> {
  const top = TOP.flatMap((id) => leagues.filter((l) => l.id === id)), groups = new Map<string, T[]>();
  for (const league of leagues) {
    if (top.includes(league)) continue;
    const key = league.id.split(".")[0], name = has(COUNTRY, key) ? COUNTRY[key] : has(OTHER, key) ? OTHER[key] : "Outras";
    groups.set(name, [...(groups.get(name) ?? []), league]);
  }
  const order = (name: string) => { const at = Object.values(COUNTRY).indexOf(name); return at < 0 ? 100 + (name === "Outras" ? 50 : Object.values(OTHER).indexOf(name)) : at < 5 ? at : 50; };
  return [["Mais procuradas", top], ...[...groups].sort((a, b) => order(a[0]) - order(b[0]) || a[0].localeCompare(b[0], "pt-PT"))];
}
