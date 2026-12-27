/**
 * Nomes de clubes, seleções e provas como se escrevem em Portugal.
 *
 * A ESPN dá-os em inglês e sem acentos. O nome original continua a ser a chave dos dados: isto só muda o que se vê.
 */
const CLUBS: Record<string, string> = {
  // Portugal
  "FC Famalicao": "FC Famalicão", Famalicao: "Famalicão", Maritimo: "Marítimo", Guimaraes: "Guimarães", Setubal: "Setúbal", "Vitoria Setubal": "Vitória de Setúbal", "Vitoria Sernache": "Vitória de Sernache",
  Leixoes: "Leixões", Fundao: "Fundão", "AD Macao": "AD Mação", "AD Marco 09": "AD Marco 09", "Associacao Naval": "Associação Naval", "Pacos de Brandao": "Paços de Brandão", "Clube Olimpico do Montijo": "Clube Olímpico do Montijo",
  "Juventude de Evora": "Juventude de Évora", "Santo Antonio": "Santo António", "Sao Roque": "São Roque", "Uniao Leiria": "União de Leiria", "Uniao Montemor": "União Montemor", "Uniao da Serra": "União da Serra",
  "Lusitania FC": "Lusitânia FC", "Oliveira Hospital": "Oliveira do Hospital", "1º Dezembro": "1.º de Dezembro", "1 Dezembro": "1.º de Dezembro", "Sociedade União 1º Dezembr": "1.º de Dezembro", "Leca": "Leça", Regua: "Régua",
  // Resto da Europa
  "Bayern Munich": "Bayern de Munique", Internazionale: "Inter de Milão", "Atlético Madrid": "Atlético de Madrid", "Atletico Madrid": "Atlético de Madrid", Sevilla: "Sevilha", Mallorca: "Maiorca", Zaragoza: "Saragoça", "Celta Vigo": "Celta de Vigo",
  Marseille: "Marselha", "AS Monaco": "AS Mónaco", Strasbourg: "Estrasburgo", "Stade Rennais": "Rennes", "VfB Stuttgart": "VfB Estugarda", "FC Cologne": "FC Colónia", "Hamburg SV": "Hamburgo SV", "SC Freiburg": "SC Friburgo", "FC Augsburg": "FC Augsburgo", "VfL Wolfsburg": "VfL Wolfsburgo",
  Napoli: "Nápoles", Venezia: "Veneza", Bologna: "Bolonha", "FC Basel": "FC Basileia", "RB Salzburg": "RB Salzburgo", "Austria Vienna": "Áustria de Viena", "Rapid Vienna": "Rapid de Viena", "Austria Lustenau": "Áustria Lustenau",
  Antwerp: "Antuérpia", "KAA Gent": "KAA Gante", "Standard Liege": "Standard de Liège", "F.C. København": "FC Copenhaga", "FC Copenhagen": "FC Copenhaga", "Dinamo Zagreb": "Dínamo de Zagreb", "Red Star Belgrade": "Estrela Vermelha", "Partizan Belgrade": "Partizan de Belgrado",
  "Slavia Prague": "Slavia de Praga", "Sparta Prague": "Sparta de Praga", "Viktoria Plzen": "Viktoria Plzeň", "AEK Athens": "AEK de Atenas", "OFI Crete": "OFI de Creta", "Dynamo Kyiv": "Dínamo de Kiev", "CSKA Moscow": "CSKA de Moscovo", "Dinamo Moscow": "Dínamo de Moscovo",
  "Lokomotiv Moscow": "Lokomotiv de Moscovo", "Spartak Moscow": "Spartak de Moscovo", "Rodina Moscow": "Rodina de Moscovo", "Zenit St Petersburg": "Zenit de São Petersburgo", "Omonia Nicosia": "Omonia de Nicósia", "Ajax Amsterdam": "Ajax", "Feyenoord Rotterdam": "Feyenoord", "Sparta Rotterdam": "Sparta de Roterdão",
  "Legia Warsaw": "Légia de Varsóvia", "Levski Sofia": "Levski de Sófia", "CSKA Sofia": "CSKA de Sófia", "Ferencvaros": "Ferencváros", "Grêmio": "Grêmio",
};
const NATIONS: Record<string, string> = {
  Spain: "Espanha", Germany: "Alemanha", France: "França", Italy: "Itália", England: "Inglaterra", Scotland: "Escócia", Wales: "País de Gales", Ireland: "Irlanda", "Republic of Ireland": "República da Irlanda", "Northern Ireland": "Irlanda do Norte",
  Netherlands: "Países Baixos", Belgium: "Bélgica", Switzerland: "Suíça", Austria: "Áustria", Denmark: "Dinamarca", Sweden: "Suécia", Norway: "Noruega", Finland: "Finlândia", Iceland: "Islândia", Poland: "Polónia", Czechia: "Chéquia", "Czech Republic": "Chéquia",
  Slovakia: "Eslováquia", Slovenia: "Eslovénia", Croatia: "Croácia", Serbia: "Sérvia", "Bosnia-Herzegovina": "Bósnia-Herzegovina", "Bosnia and Herzegovina": "Bósnia-Herzegovina", "North Macedonia": "Macedónia do Norte", Albania: "Albânia", Greece: "Grécia", Turkey: "Turquia", "Türkiye": "Turquia",
  Romania: "Roménia", Bulgaria: "Bulgária", Hungary: "Hungria", Ukraine: "Ucrânia", Russia: "Rússia", Estonia: "Estónia", Latvia: "Letónia", Lithuania: "Lituânia", Luxembourg: "Luxemburgo", Cyprus: "Chipre", "Faroe Islands": "Ilhas Faroé", Kazakhstan: "Cazaquistão", Azerbaijan: "Azerbaijão", Armenia: "Arménia",
  Brazil: "Brasil", Uruguay: "Uruguai", Paraguay: "Paraguai", Colombia: "Colômbia", Ecuador: "Equador", Bolivia: "Bolívia", "United States": "Estados Unidos", Mexico: "México", Canada: "Canadá", "Costa Rica": "Costa Rica", Panama: "Panamá", "Dominican Republic": "República Dominicana", "Trinidad and Tobago": "Trindade e Tobago", Haiti: "Haiti",
  Japan: "Japão", "South Korea": "Coreia do Sul", "North Korea": "Coreia do Norte", Australia: "Austrália", "New Zealand": "Nova Zelândia", "Saudi Arabia": "Arábia Saudita", Qatar: "Catar", Iran: "Irão", Iraq: "Iraque", "United Arab Emirates": "Emirados Árabes Unidos", Uzbekistan: "Usbequistão", India: "Índia", Indonesia: "Indonésia", Thailand: "Tailândia", Vietnam: "Vietname",
  Morocco: "Marrocos", Algeria: "Argélia", Tunisia: "Tunísia", Egypt: "Egito", Senegal: "Senegal", "Ivory Coast": "Costa do Marfim", Cameroon: "Camarões", Ghana: "Gana", Nigeria: "Nigéria", "South Africa": "África do Sul", "Cape Verde": "Cabo Verde", "Cape Verde Islands": "Cabo Verde", "Guinea-Bissau": "Guiné-Bissau", Mozambique: "Moçambique", "Congo DR": "RD Congo", "Equatorial Guinea": "Guiné Equatorial",
  Zambia: "Zâmbia", Kenya: "Quénia", Libya: "Líbia", Ethiopia: "Etiópia", "Burkina Faso": "Burquina Faso", Gabon: "Gabão", Tanzania: "Tanzânia",
};
/** Também são apelidos ou palavras de outras línguas: só mudam quando são o nome inteiro de uma equipa. */
const WHOLE: Record<string, string> = { Championship: "2.ª Liga Inglesa", Jordan: "Jordânia", Georgia: "Geórgia", Guinea: "Guiné", Valencia: "Valência", Lusitania: "Lusitânia", "Vitoria": "Vitória", Fatima: "Fátima", Lebanon: "Líbano", Kuwait: "Kuwait", Palestine: "Palestina", Syria: "Síria", Israel: "Israel", Bahrain: "Barém", Oman: "Omã" };

const COMPETITIONS: Record<string, string> = {
  "AFC Champions League Elite": "Liga dos Campeões da Ásia Elite", "AFC Champions League Two": "Liga dos Campeões da Ásia 2", "CAF Champions League": "Liga dos Campeões de África", "CONCACAF Champions Cup": "Taça dos Campeões da CONCACAF", "CAF Confederation Cup": "Taça das Confederações de África",
  "Women’s Champions League": "Liga dos Campeões Feminina", "Women's Champions League": "Liga dos Campeões Feminina", "UEFA Champions League": "Liga dos Campeões", "Champions League": "Liga dos Campeões", "UEFA Europa League": "Liga Europa", "Europa League": "Liga Europa",
  "UEFA Conference League": "Liga Conferência", "Conference League": "Liga Conferência", "UEFA Nations League": "Liga das Nações", "Nations League": "Liga das Nações", "FIFA Women’s World Cup": "Mundial Feminino", "FIFA Women's World Cup": "Mundial Feminino", "FIFA Club World Cup": "Mundial de Clubes",
  "FIFA U-20 World Cup": "Mundial Sub-20", "FIFA U-17 World Cup": "Mundial Sub-17", "FIFA World Cup": "Mundial", "Women’s Super League": "Liga Inglesa Feminina", "Women's Super League": "Liga Inglesa Feminina", "Première Ligue Feminina": "Liga Francesa Feminina", "Eredivisie Feminina": "Liga Neerlandesa Feminina", "Liga F": "Liga Espanhola Feminina",
  "FA Cup": "Taça de Inglaterra", "Carabao Cup": "Taça da Liga Inglesa", "Community Shield": "Supertaça de Inglaterra", "EFL Trophy": "Troféu EFL", "Copa del Rey": "Taça do Rei", "Coppa Italia": "Taça de Itália", "DFB-Pokal": "Taça da Alemanha", "Coupe de France": "Taça de França", "Copa do Brasil": "Taça do Brasil", "US Open Cup": "Taça dos Estados Unidos",
  "Leagues Cup": "Taça das Ligas (EUA e México)", "Gold Cup": "Taça de Ouro", "NWSL Challenge Cup": "Taça da Liga Feminina dos EUA", "Scottish Premiership": "Liga Escocesa", "Scottish Championship": "2.ª Liga Escocesa", "Belgian Pro League": "Liga Belga", "Super League Greece": "Liga Grega", "Super Lig": "Liga Turca", "Austrian Bundesliga": "Liga Austríaca", "Danish Superliga": "Liga Dinamarquesa",
  Eliteserien: "Liga Norueguesa", Allsvenskan: "Liga Sueca", Eredivisie: "Liga Neerlandesa", "Eerste Divisie": "2.ª Liga Neerlandesa", "J1 League": "Liga Japonesa", "A-League Women": "Liga Australiana Feminina", "A-League Men": "Liga Australiana", "Chinese Super League": "Liga Chinesa", "Indian Super League": "Liga Indiana", "Premier Soccer League África do Sul": "Liga da África do Sul",
  "Northern Super League Canadá": "Liga Feminina do Canadá", "Liga de Expansión MX": "2.ª Liga Mexicana", "Liga MX": "Liga Mexicana", NWSL: "Liga Feminina dos EUA", "MLS (Estados Unidos)": "MLS (Estados Unidos)", MLS: "MLS (Estados Unidos)", "USL Championship": "2.ª Liga dos EUA", "USL League One": "3.ª Liga dos EUA", "NCAA Soccer Masculino": "Futebol universitário dos EUA", "NCAA Soccer Feminino": "Futebol universitário feminino dos EUA",
  "Primera Nacional Argentina": "2.ª Liga Argentina", "Primera División Chile": "Liga do Chile", "Primera A Colômbia": "Liga da Colômbia", "LigaPro Equador": "Liga do Equador", "Primera División Uruguai": "Liga do Uruguai", "Primera División Paraguai": "Liga do Paraguai", "Primera División Venezuela": "Liga da Venezuela", "Primera División Costa Rica": "Liga da Costa Rica", "Liga 1 Peru": "Liga do Peru",
  "Primera Federación": "3.ª Liga Espanhola", "Segunda Federación": "4.ª Liga Espanhola", "Copa Libertadores": "Taça Libertadores", "Copa Sudamericana": "Taça Sul-Americana", "National League Norte": "6.ª Liga Inglesa, Norte", "National League Sul": "6.ª Liga Inglesa, Sul", "National League": "5.ª Liga Inglesa", "League One da Escócia": "3.ª Liga Escocesa", "League Two da Escócia": "4.ª Liga Escocesa", "League One": "3.ª Liga Inglesa", "League Two": "4.ª Liga Inglesa", 
  "LaLiga 2": "2.ª Liga Espanhola", "2. Bundesliga": "2.ª Liga Alemã", "3. Liga da Alemanha": "3.ª Liga Alemã", "Ligue 2": "2.ª Liga Francesa", "Ligue 3": "3.ª Liga Francesa", "Brasileirão Série A": "Brasileirão", "Brasileirão Série B": "Brasileirão, Série B",
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ALL: Record<string, string> = { ...CLUBS, ...NATIONS, ...COMPETITIONS };
/** "New England Patriots" e "New South Wales" são nomes de equipas, não países.
 *  Os nomes mais compridos primeiro: "AFC Champions League Elite" antes de "Champions League". */
const PATTERN = new RegExp(`(?<![\\wÀ-ÿ/@.-])(?<!\\b(?:New|New South) )(?:${Object.keys(ALL).sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\wÀ-ÿ-])`, "g");
const own = (record: Record<string, string>, key: string) => (Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined);

export function ptNames(text: string): string {
  const named = text.replace(PATTERN, (name) => own(ALL, name) ?? name);
  return named.split(/( – | - | vs\.? | x )/).map((part) => { const name = part.trim(); return own(WHOLE, name) ? part.replace(name, WHOLE[name]) : part; }).join("");
}
