/**
 * Campeonatos que a ESPN não publica. Os jogos, resultados e odds vêm do repositório aberto
 * https://github.com/oladeeayo/open-matchday (uso não comercial, com crédito), atualizado uma vez por dia.
 */
export const OPEN_SOURCE = { name: "open-matchday", url: "https://github.com/oladeeayo/open-matchday" };

export const OPEN_COMPETITIONS: ReadonlyArray<{ id: string; name: string; folder: string }> = [
  // Portugal
  { id: "por.2", name: "Liga Portugal 2", folder: "POR_2_liga-portugal-2" },
  { id: "por.3", name: "Liga 3", folder: "POR_3_liga-3" },
  { id: "por.4a", name: "Campeonato de Portugal, Série A", folder: "POR_3_campeonato-de-portugal-group-a" },
  { id: "por.4b", name: "Campeonato de Portugal, Série B", folder: "POR_3_campeonato-de-portugal-group-b" },
  { id: "por.4c", name: "Campeonato de Portugal, Série C", folder: "POR_3_campeonato-de-portugal-group-c" },
  { id: "por.4d", name: "Campeonato de Portugal, Série D", folder: "POR_3_campeonato-de-portugal-group-d" },
  // Espanha, Itália, França, Alemanha, Inglaterra, Escócia e Gales
  { id: "esp.3a", name: "Primera Federación, Grupo 1", folder: "ESP_3_primera-federacion-group-1" },
  { id: "esp.3b", name: "Primera Federación, Grupo 2", folder: "ESP_3_primera-federacion-group-2" },
  { id: "esp.4a", name: "Segunda Federación, Grupo 1", folder: "ESP_4_segunda-federacion-group-1" },
  { id: "esp.4b", name: "Segunda Federación, Grupo 2", folder: "ESP_4_segunda-federacion-group-2" },
  { id: "esp.4c", name: "Segunda Federación, Grupo 3", folder: "ESP_4_segunda-federacion-group-3" },
  { id: "esp.4d", name: "Segunda Federación, Grupo 4", folder: "ESP_4_segunda-federacion-group-4" },
  { id: "esp.4e", name: "Segunda Federación, Grupo 5", folder: "ESP_4_segunda-federacion-group-5" },
  { id: "ita.3a", name: "Serie C, Grupo A", folder: "ITA_3_serie-c-group-a" },
  { id: "ita.3b", name: "Serie C, Grupo B", folder: "ITA_3_serie-c-group-b" },
  { id: "ita.3c", name: "Serie C, Grupo C", folder: "ITA_3_serie-c-group-c" },
  { id: "fra.3", name: "Ligue 3", folder: "FRA_3_ligue-3" },
  { id: "ger.3", name: "3. Liga da Alemanha", folder: "GER_3_3-liga" },
  { id: "eng.6n", name: "National League Norte", folder: "ENG_6_national-league-north" },
  { id: "eng.6s", name: "National League Sul", folder: "ENG_6_national-league-south" },
  { id: "sco.3", name: "League One da Escócia", folder: "SCO_3_league-one" },
  { id: "sco.4", name: "League Two da Escócia", folder: "SCO_4_league-two" },
  { id: "eng.7n", name: "Northern Premier League", folder: "ENG_7_northern-premier-league" },
  { id: "eng.7s", name: "Southern League Sul", folder: "ENG_7_southern-league-premier-south" },
  { id: "eng.7c", name: "Southern League Centro", folder: "ENG_7_southern-league-premier-central" },
  { id: "eng.7i", name: "Isthmian League", folder: "ENG_7_isthmian-league-premier" },
  { id: "wal.1", name: "Liga de Gales", folder: "WAL_1_cymru-premier" },
  { id: "wal.2n", name: "2.ª Liga de Gales, Norte", folder: "WAL_2_cymru-north" },
  { id: "wal.2s", name: "2.ª Liga de Gales, Sul", folder: "WAL_3_cymru-south" },
  // Resto da Europa
  { id: "sui.1", name: "Liga da Suíça", folder: "SUI_1_super-league" }, { id: "sui.cup", name: "Taça da Suíça", folder: "SUI_CUP_swiss-cup" },
  { id: "aut.cup", name: "Taça da Áustria", folder: "AUT_CUP_ofb-cup" }, { id: "bel.2", name: "2.ª Liga da Bélgica", folder: "BEL_2_challenger-pro-league" },
  { id: "pol.1", name: "Liga da Polónia", folder: "POL_1_ekstraklasa" }, { id: "pol.2", name: "2.ª Liga da Polónia", folder: "POL_2_division-1" },
  { id: "pol.3", name: "3.ª Liga da Polónia", folder: "POL_3_division-2" }, { id: "cro.1", name: "Liga da Croácia", folder: "CRO_1_hnl" },
  { id: "cze.1", name: "Liga da Chéquia", folder: "CZE_1_chance-liga" }, { id: "svk.1", name: "Liga da Eslováquia", folder: "SVK_1_nike-liga" },
  { id: "svn.1", name: "Liga da Eslovénia", folder: "SVN_1_prva-liga" }, { id: "hun.1", name: "Liga da Hungria", folder: "HUN_1_nb-i" },
  { id: "rou.1", name: "Liga da Roménia", folder: "ROU_1_liga-1" }, { id: "bul.1", name: "Liga da Bulgária", folder: "BUL_1_efbet-liga" },
  { id: "ukr.1", name: "Liga da Ucrânia", folder: "UKR_1_premier-league" }, { id: "bih.1", name: "Liga da Bósnia", folder: "BIH_1_wwin-liga" },
  { id: "mkd.1", name: "Liga da Macedónia do Norte", folder: "MKD_1_1-mfl" }, { id: "alb.1", name: "Liga da Albânia", folder: "ALB_1_abissnet-superiore" },
  { id: "cyp.1", name: "Liga de Chipre", folder: "CYP_1_first-division" }, { id: "gre.2", name: "2.ª Liga da Grécia", folder: "GRE_2_super-league-2" },
  { id: "tur.2", name: "2.ª Liga da Turquia", folder: "TUR_2_1-lig" }, { id: "isr.1", name: "Liga de Israel", folder: "ISR_1_premier-league" },
  { id: "fin.1", name: "Liga da Finlândia", folder: "FIN_1_veikkausliiga" }, { id: "isl.1", name: "Liga da Islândia", folder: "ISL_1_besta-deild-karla" },
  { id: "irl.1", name: "Liga da Irlanda", folder: "IRE_1_premier-division" }, { id: "irl.2", name: "2.ª Liga da Irlanda", folder: "IRE_2_first-division" },
  { id: "kaz.1", name: "Liga do Cazaquistão", folder: "KAZ_1_premier-league" },
  // Ásia, África e Caraíbas
  { id: "kor.1", name: "Liga da Coreia do Sul", folder: "KOR_1_k-league-1" }, { id: "tha.1", name: "Liga da Tailândia", folder: "THA_1_thai-league-1" },
  { id: "idn.1", name: "Liga da Indonésia", folder: "IDN_1_liga-1" }, { id: "hkg.1", name: "Liga de Hong Kong", folder: "HKG_1_premier-league" },
  { id: "uae.1", name: "Liga dos Emirados", folder: "UAE_1_uae-league" }, { id: "irq.1", name: "Liga do Iraque", folder: "IRQ_1_stars-league" },
  { id: "kuw.1", name: "Liga do Kuwait", folder: "KUW_1_premier-league" }, { id: "jor.1", name: "Liga da Jordânia", folder: "JOR_1_premier-league" },
  { id: "bhr.1", name: "Liga do Barém", folder: "BHR_1_premier-league" }, { id: "egy.1", name: "Liga do Egito", folder: "EGY_1_premier-league" },
  { id: "mar.1", name: "Liga de Marrocos", folder: "MAR_1_botola-pro" }, { id: "alg.1", name: "Liga da Argélia", folder: "ALG_1_ligue-1" },
  { id: "gha.1", name: "Liga do Gana", folder: "GHA_1_premier-league" }, { id: "nga.1", name: "Liga da Nigéria", folder: "NGA_1_npfl" },
  { id: "tan.1", name: "Liga da Tanzânia", folder: "TAN_1_ligi-kuu-bara" }, { id: "jam.1", name: "Liga da Jamaica", folder: "JAM_1_premier-league" },
];
export const OPEN_LEAGUE_IDS: ReadonlySet<string> = new Set(OPEN_COMPETITIONS.map((c) => c.id));

/** Uma linha por jogo: forma dos últimos cinco, odds medianas e quantas casas, resultado quando já há. */
export type OpenGame = {
  id: string; liga: string; inicio: string; casa: string; fora: string; formaCasa: string; formaFora: string;
  odds?: [number, number, number]; casas?: number; resultado?: [number, number];
  /** Golos esperados pela época e jogos que os sustentam: liga, equipa da casa, equipa de fora. */
  xg?: [number, number]; base?: [number, number, number];
  /** Mediana de mais e menos de 2,5 golos. */
  golos?: [over: number, under: number];
};
/** Subir quando o conteúdo de cada jogo mudar, para o ficheiro ser refeito sem esperar pela fonte. */
export const OPEN_VERSION = 4;
export type OpenFile = { v?: number; em: string; gerado: string; credito: string; jogos: OpenGame[] };
