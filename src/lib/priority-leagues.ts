/** Competições seguidas pelo Telegram. */
export const PRIORITY_LEAGUE_IDS = [
  "por.1", "por.taca.portugal",
  "eng.1", "eng.2", "eng.3", "eng.fa",
  "esp.1", "esp.2", "esp.copa_del_rey",
  "ita.1", "ita.2", "ita.coppa_italia",
  "ger.1", "ger.2",
  "fra.1", "fra.2",
  "ned.1", "bel.1", "sco.1", "tur.1", "gre.1",
  "uefa.champions", "uefa.europa", "uefa.europa.conf",
  "bra.1", "arg.1", "usa.1", "aus.1", "ksa.1",
];

/** Competições com histórico recolhido: as do Telegram e outras com jogos o ano inteiro. Sem histórico não há prognóstico a sério. */
export const COLLECTED_LEAGUE_IDS = [
  ...PRIORITY_LEAGUE_IDS,
  "eng.4", "eng.5", "eng.league_cup", "ned.2", "sco.2", "ger.dfb_pokal", "fra.coupe_de_france",
  "aut.1", "den.1", "swe.1", "nor.1", "rus.1",
  "mex.1", "bra.2", "col.1", "chi.1", "uru.1", "per.1", "ecu.1", "par.1",
  "conmebol.libertadores", "conmebol.sudamericana",
  "jpn.1", "chn.1", "ind.1", "rsa.1",
];
