/**
 * Português de Portugal em todo o texto que se vê.
 *
 * Os mercados e as famílias de agentes têm códigos internos ("Over 2,5", "Ritmo live") gravados no histórico
 * e usados para liquidar e aprender. Mudá-los partia essas ligações, por isso são traduzidos só ao mostrar.
 */
import { ptNames } from "./nomes.ts";

type Rule = readonly [RegExp, string | ((match: string, ...groups: string[]) => string)];

const FEMININE: Record<string, string> = {
  insuficiente: "insuficiente", residual: "residual", superior: "superior", normal: "normal",
};
const toFeminine = (word: string) => FEMININE[word.toLowerCase()] ?? word.replace(/o$/, "a").replace(/os$/, "as");
const ordinal = (n: string) => `${n}.º`;

const RULES: Rule[] = [
  // Horas e estados que a ESPN escreve em inglês
  [/^\d{1,2}\/\d{1,2} - \d{1,2}:\d{2} [AP]M [A-Z]{2,4}$/, ""],
  [/\bHT\b|\bhalf-?time\b/g, "Intervalo"],
  [/\bFT\b/g, "Final"],
  [/^(?:Full-?time|Final)$/i, "Terminado"],
  [/^Final\/OT$/i, "Terminado (prolongamento)"],
  [/^Final\/SO$/i, "Terminado (penáltis)"],
  [/^(?:Postponed|PPD)$/i, "Adiado"],
  [/^Cancell?ed$/i, "Cancelado"],
  [/^Delayed$/i, "Atrasado"],
  [/\bEnd of (\d)(?:st|nd|rd|th)(?: (?:Quarter|Period|Half))?/i, (_m, n) => `Fim do ${ordinal(n)} período`],
  [/\b(\d)(?:st|nd|rd|th) (?:Quarter|Period|Half|Set)\b/gi, (_m, n) => `${ordinal(n)} período`],
  [/\b(\d{1,2}:\d{2}) - (\d)(?:st|nd|rd|th)\b/i, (_m, clock, n) => `${ordinal(n)} período, ${clock}`],
  [/^(\d)(?:st|nd|rd|th) (\d{1,2}:\d{2})$/i, (_m, n, clock) => `${ordinal(n)} período, ${clock}`],
  [/^Q(\d)$/, (_m, n) => `${ordinal(n)} período`],
  [/^Q(\d) (\d{1,2}:\d{2})$/, (_m, n, clock) => `${ordinal(n)} período, ${clock}`],

  [/\bNCAA Football\b/g, "NCAA futebol americano"],

  // Mercados
  [/\bBTTS\s*[—-]\s*(Sim|Não)/g, "Ambas marcam: $1"],
  [/\bBTTS\b/g, "Ambas marcam"],
  [/\bAmbas marcam: Sim/g, "Ambas marcam"],
  [/\bDNB\s*\/\s*1X\b/g, "empate anula ou 1X"],
  [/\b(Casa|Fora) (?:0[.,]0 )?\(?DNB\)?/g, "$1 (empate anula)"],
  [/\bDNB (Casa|Fora)\b/g, "$1 (empate anula)"],
  [/\b(?:DNB|Draw No Bet)\b/gi, "Empate anula"],
  [/\bAH (Casa|Fora)\b/g, "Handicap $1"],
  [/\(AH\)/g, "(handicap asiático)"],
  [/\bAH\b/g, "Handicap asiático"],
  [/\bRemates Enq\.(?=\s|$)/g, "Remates enquadrados"],
  [/\b(Casa|Fora|Cantos|Cartões|Remates enquadrados|Remates) Over (?=\d)/gi, "$1: mais de "],
  [/\b(Casa|Fora|Cantos|Cartões|Remates enquadrados|Remates) Under (?=\d)/gi, "$1: menos de "],
  [/\b(Casa|Fora) (Cantos|Cartões|Remates enquadrados): /g, (_m, side, what) => `${side}, ${what.toLowerCase()}: `],
  [/\b(Casa|Fora|Empate) & (?=Over|Under|Ambas)/g, "$1 e "],
  [/ e Over (?=\d)/g, " e mais de "],
  [/ e Under (?=\d)/g, " e menos de "],
  [/\bOver\/Under (?=\d)/gi, "Mais/menos de "],
  [/\bOver (\d+[.,]\d+)(?! golos)/gi, "Mais de $1"],
  [/\bUnder (\d+[.,]\d+)(?! golos)/gi, "Menos de $1"],
  [/\bOver(?= \d)/gi, "Mais de"],
  [/\bUnder(?= \d)/gi, "Menos de"],
  [/\b(?:Over\s*\/\s*Under|O\/U)\b/gi, "mais/menos"],
  [/\bincl\. empate\b/g, "inclui empate"],

  [/\brem\. enquadrados\b/gi, "remates à baliza"],

  // Slots: os nomes dos jogos ficam no original, a explicação não
  [/\bBonus Pick\b/g, "escolha de bónus"],
  [/\bJackpot Pick\b/g, "escolha de jackpot"],
  [/\bJackpot Bonus Game\b/g, "jogo de bónus com jackpot"],
  [/\bBonus Buy\b/gi, "compra de bónus"],
  [/\bFree Spins?\b/g, "rodadas grátis"],
  [/\bMoney Respin\b/g, "rodada extra de moedas"],
  [/\bRespins\b/gi, "rodadas extra"],
  [/\bRespin\b(?! of)/gi, "rodada extra"],
  [/ \(Max Win\)/g, ""],
  [/\bMax Win\b/g, "ganho máximo"],
  [/(?<![\wÀ-ÿ])(o|os|do|dos|no|nos|ao|aos|pelos|um|uns|os meus|os teus|meus|teus|todos os|muitos|poucos|primeiros|últimos) (spins?)\b(?: (registados|reais|acumulados|jogados|seguidos|grátis|restantes))?/g, (_m, a, w, adj) =>
    `${a.replace("os meus", "as minhas").replace("os teus", "as tuas").replace("meus", "minhas").replace("teus", "tuas").replace(/^todos os$/, "todas as").replace(/^ao(s?)$/, "à$1").replace(/^uns$/, "umas").replace(/^um$/, "uma").replace(/o(s?)$/, "a$1")} ${w === "spins" ? "rodadas" : "rodada"}${adj ? ` ${adj.replace(/ados$/, "adas").replace(/idos$/, "idas")}` : ""}`],
  [/\bMeus spins registados\b/g, "As minhas rodadas registadas"],
  [/\bteus spins reais\b/g, "tuas rodadas reais"],
  [/(?<![\w])spins\b/g, "rodadas"],
  [/(?<![\w])spin\b/g, "rodada"],
  [/(\d) sp\b/g, "$1 rodadas"],
  [/\bAmostra agregada de trackers\b/g, "Amostra recolhida por jogadores"],
  [/\bTrackers\b/gi, "registos de jogadores"],

  // Termos que sobravam em inglês
  [/\bconfirmed-lineups?\b/g, "onze confirmado"],
  [/\bplayer-availability\b/g, "jogadores disponíveis"],
  [/\btimestamped-forecasts\b/g, "previsões com hora"],
  [/\bfinal-results\b/g, "resultados finais"],
  [/\bsample-size\b/g, "tamanho da amostra"],
  [/\bclosing line(?! value)\b/gi, "odd de fecho"],
  [/\bclean sheets?\b/gi, "baliza inviolada"],
  [/ \(Win to Nil\)/g, ""],
  [/\bTeam (?=>)/g, "Equipa "],
  [/^Push$/, "Devolvida"],
  [/^Standard$/, "Normal"],
  [/\bReliability\b/g, "Fiabilidade"],
  [/\(Resolution ↑\)/g, "(resolução ↑)"],
  [/\bAll-in progressivo\b/g, "Tudo em cada etapa"],
  [/\bchecklist\b/gi, "lista"],
  [/\binjury report\b/gi, "boletim de lesões"],
  [/\bscoreboard\b/gi, "marcador"],
  [/\bbrowser\b/gi, "navegador"],
  [/\bBack-to-Back\b/g, "jogos em dias seguidos"],
  [/\bmap pool\b/gi, "conjunto de mapas"],
  [/\bwinrate\b/gi, "taxa de vitórias"],
  [/\bscorecards\b/gi, "fichas de desempenho"],
  [/\bscorecard\b/gi, "ficha de desempenho"],
  [/\bgame state\b/gi, "estado do jogo"],
  [/\b(?:Multi-)?Esports\b/g, "Desportos eletrónicos"],

  // Fontes de dados de cada agente
  [/\bfixtures\b/g, "jogos"],
  [/\brecent-form\b/g, "forma recente"],
  [/\bteam-context\b/g, "contexto da equipa"],
  [/\bexpected-goals-or-proxies\b/g, "golos esperados ou equivalente"],
  [/\bteam-statistics\b/g, "estatísticas da equipa"],
  [/\btimestamped-odds\b/g, "odds com hora"],
  [/\bmarket-rules\b/g, "regras do mercado"],
  [/\blive-clock\b/g, "relógio do jogo"],
  [/\blive-score\b/g, "resultado ao vivo"],
  [/\blive-statistics\b/g, "estatísticas ao vivo"],
  [/\bforecast-provenance\b/g, "origem da previsão"],
  [/\bmarket-prices\b/g, "odds do mercado"],
  [/\bdata-quality\b/g, "qualidade dos dados"],

  // Expressões que só ficam bem traduzidas por inteiro
  [/\bFeeds? parcial/g, "Dados parciais"],
  [/\bAtualizar feed ESPN\b/g, "Atualizar dados da ESPN"],
  [/\bfeed ESPN\b/g, "serviço de dados da ESPN"],
  [/\bfeeds\b/gi, "serviços de dados"],
  [/\bFeed\b/g, "Serviço de dados"],
  [/\bfeed\b/g, "serviço de dados"],
  [/\bviés favorito[–-](?:zebra|azarão)\b/gi, "excesso de confiança nos favoritos"],
  [/\banti-armadilha de zebra\b/gi, "contra resultados-surpresa"],
  [/\b(?:zebra|azarão)\b/gi, "surpresa"],
  [/(?<![\wÀ-ÿ])(o|do|no|ao|pelo) underdog\b/gi, (_m, a) => `${({ o: "a", do: "da", no: "na", ao: "à", pelo: "pela" } as Record<string, string>)[a.toLowerCase()]} equipa menos favorita`],
  [/\bunderdog\b/gi, "equipa menos favorita"],
  [/\bplacares\b/gi, "resultados"],
  [/\bplacar\b/gi, "resultado"],
  [/\bautônom(o|a)(s?)\b/gi, "autónom$1$2"],
  [/\bcepticismo\b/gi, "ceticismo"],
  [/\baguardando\b/gi, "a aguardar"],
  [/\bclosing line value\b/gi, "valor face à odd de fecho"],
  [/\ba closing line\b/gi, "a odd de fecho"],
  [/\bclosing(?: odds)?\b/gi, "odd de fecho"],
  [/\bmargem bookmaker\b/gi, "margem da casa de apostas"],
  [/\bodds bookmaker\b/gi, "odds das casas"],
  [/\bbookmakers?\b/gi, "casa de apostas"],
  [/\b(?:margem )?\(?overround\)?/gi, "margem da casa"],
  [/\bsem vig\b/gi, "sem margem"],
  [/\b(?:power-)?de-?vig\b/gi, "sem margem"],
  [/\bfair odds\b/gi, "odds justas"],
  [/\bfair @/gi, "justa @"],
  [/\bbook @/gi, "odd da casa @"],
  [/\breverse line movement\b/gi, "movimento inverso da odd"],
  [/\bsteam moneyline\b/gi, "movimento da odd de vencedor"],
  [/\bsteam ML\b/g, "movimento da odd de vencedor"],
  [/ \(steam\)/gi, ""],
  [/\bsteam\b/gi, "movimento da odd"],
  [/\bmoneyline\b/gi, "vencedor"],
  [/\bhandicap\s*(?:\/|&)\s*spread\b/gi, "handicap"],
  [/\bspread\s*(?:\/|&)\s*handicap(?: asiático)?\b/gi, "handicap"],
  [/\bspreads?\b/gi, "handicap"],
  [/\b(eficiência|erros|telemetria) boxscore\b/gi, "$1 do resumo estatístico"],
  [/\bboxscore\b/gi, "resumo estatístico"],
  [/\bESPN predictor\b/gi, "previsão da ESPN"],
  [/\bpredictor(?: oficial)? ESPN\b/gi, "previsão da ESPN"],
  [/\bpredictor\b/gi, "previsão da ESPN"],
  [/\bmonitorização live\b/gi, "acompanhamento ao vivo"],
  [/\bjogos pré-live\b/gi, "jogos por começar"],
  [/\bpré-live\b/gi, "pré-jogo"],
  [/(?<![/\w-])live(?![\w-])/gi, "ao vivo"],
  [/\bao vivo ao vivo\b/gi, "ao vivo"],
  [/\bkick-?off\b/gi, "início do jogo"],
  [/\btimeline\b/gi, "cronologia"],
  [/\bsnapshots?\b/gi, (m) => (/s$/i.test(m) ? "registos" : "registo")],
  [/\bprior\b/gi, "ponto de partida"],
  [/\bedge (mínimo) (inválido)\b/gi, "vantagem mínima inválida"],
  [/\bedge (insuficiente|elevado|positivo|mínimo|extremo|baixo|residual|limpo|mantido|inválido|superior)\b/gi, (_m, adjective) => `vantagem ${toFeminine(adjective)}`],
  [/(?<![\wÀ-ÿ])um (?=edge\b|vantagem)/gi, "uma "],
  [/(?<![\wÀ-ÿ])o (?=edge\b|vantagem)/gi, "a "],
  [/\bedge\b/gi, "vantagem"],
  [/\bvantagem\/EV\b/gi, "vantagem"],
  [/\+EV(?= ≥)/g, "valor esperado"],
  [/\bEV \(Valor Esperado\)/gi, "Valor esperado"],
  [/\bvalidar \+EV\b/gi, "ver se há valor"],
  [/\+EV\b/g, "com valor"],
  [/\bEV\s*\/\s*vantagem\b/gi, "Valor esperado"],
  [/\bEV%?(?=$|[\s,.)/:≥><])/g, "valor esperado"],
  [/\bstake ajustado\b/gi, "aposta ajustada"],
  [/único pick ativo\b/gi, "uma só aposta ativa"],
  [/\bstake (reduzido|sugerido)\b/gi, (_m, adjective) => `aposta ${toFeminine(adjective)}`],
  [/\bstakes?\b/gi, (m) => (/s$/i.test(m) ? "apostas" : "aposta")],
  [/(?<![/\w])(?:tips|picks)\b/gi, "apostas"],
  [/(?<![/\w])(?:tip|pick)(?=\b)(?!')/gi, "aposta"],
  [/\blog[- ]?loss\b/gi, "erro logarítmico"],
  [/\bexpected goals\b/gi, "golos esperados"],
  [/\bexpected threat\b/gi, "ameaça esperada"],
  [/\btemperature scaling\b/gi, "ajuste de temperatura"],
  [/\busage rate\b/gi, "taxa de utilização"],
  [/\bbenchmark\b/gi, "comparação"],
  [/\bstop-loss\b/gi, "limite de perdas"],
  [/\bESPN summary\b/gi, "resumo da ESPN"],
  [/\bratings\b/gi, "níveis"],
  [/\bbrier score\b/gi, "índice de Brier"],
  [/(?<!-)\bscores?\b/gi, "pontuação"],
  [/\bscanner de valor\b/gi, "procura de valor"],
  [/\bscanner\b/gi, "detetor de apostas"],
  [/\brolling (\d+) ?d(?:ias)?\b/gi, "últimos $1 dias"],
  [/\brolling\b/gi, "recente"],
  [/\b(?:validação|auditoria) walk-forward\b/gi, "validação com jogos posteriores"],
  [/\bwalk-forward\b/gi, "validação com jogos posteriores"],
  [/\bjanela holdout\b/gi, "janela de teste"],
  [/\bholdout\b/gi, "período de teste"],
  [/\bleakage(?: temporal)?\b/gi, "fuga de informação"],
  [/\bbaseline\b/gi, "modelo de referência"],
  [/\bdrawdown máximo\b/gi, "queda máxima"],
  [/\bdrawdown\b/gi, "queda da banca"],
  [/\bensemble\b/gi, "conjunto de modelos"],
  [/\b(?:após )shrinkage\b/gi, "após ajuste prudente"],
  [/\bshrinkage\b/gi, "ajuste prudente"],
  [/\bdivergência \(TVD\)/gi, "divergência"],
  [/\(TVD\b/g, "(diferença"],
  [/\bTVD\b/g, "divergência"],
  [/\bdivergência(?: \w+)? \(divergência\)/gi, "divergência"],
  [/\bdrift\b/gi, "desvio"],
  [/\bhazard\b/gi, "cálculo"],
  [/\bconfiabilidade\b/gi, "fiabilidade"],
  [/\bconfiab\./gi, "fiab."],
  [/\bmomentum\b/gi, "momento"],
  [/\btrust\b/gi, "confiança"],
  [/\bgate\b/gi, "filtro"],
  [/\bgap\b/gi, "diferença"],
  [/\bcoinflip\b/gi, "moeda ao ar"],
  [/(?<![\wÀ-ÿ])(n|d)o sweet spot\b/gi, "$1a zona ideal"],
  [/\bsweet spot\b/gi, "zona ideal"],
  [/\bsetup\b/gi, "sinal"],
  [/\brating\b/gi, "nível"],
  [/\brebound\b/gi, "recuperação"],
  [/\bstandings\b/gi, "classificação"],
  [/\blineups?\b/gi, "onze"],
  [/\bledger\b/gi, "registo"],
  [/\bbackfill\b/gi, "recolha de histórico"],
  [/\bsync\b/gi, "sincronização"],
  [/\bauto-settle\b/gi, "fecho automático"],
  [/\bsettles\b/gi, "apostas fechadas"],
  [/\bpost-mortem\b/gi, "análise"],
  [/\bslippage\b/gi, "variação da odd"],
  [/\bquarter kelly\b/gi, "¼ de Kelly"],
  [/\bpower play\b/gi, "superioridade numérica"],
  [/\bred zone\b/gi, "zona de finalização"],
  [/\banytime\b/gi, "a qualquer momento"],
  [/\bfolds\b/gi, "blocos"],
  [/\bkickoffs\b/gi, "inícios de jogo"],
  [/\btimestamps?\b/gi, "data"],
  [/\btiming\b/gi, "momento"],
  [/\bblend\b/gi, "mistura"],
  [/\bfeature\b/gi, "fator"],
  [/\bshift\b/gi, "variação"],
  [/\bvalue inicial\b/gi, "valor inicial"],
  [/\bvalue\b/gi, "valor"],
  [/\bcoach\b/gi, "treinador"],
  [/\bML\b/g, "vencedor"],
  [/\bHFA\b/g, "fator casa"],
  [/\blogin\b/gi, "início de sessão"],
  [/\bpush server\b/gi, "servidor de notificações"],
  [/\boffline\b/gi, "sem ligação"],
  [/\bCore (?=≥|&|\+)/g, "Mais prováveis "],
  [/\b(sinais|seleções) Core\b/gi, "$1 mais prováveis"],
  [/\bGREEN\b/g, "GANHA"],
  [/\bRED\b(?! ?card)/g, "PERDIDA"],
  [/\bVOID\b/g, "DEVOLVIDA"],
  [/\bmulti-mercado\b/gi, "de vários mercados"],
];

const cache = new Map<string, string>();
const MAX_CACHE = 4000;

/** Maiúscula só onde começa uma frase: "Estudo Live" passa a "Estudo ao vivo". */
const withCase = (from: string, to: string, before: string) => {
  if (!/^[a-zà-ý]/.test(to) || !/^[+(]?[A-ZÀ-Ý]/.test(from)) return to;
  return /[\wÀ-ÿ%,&+/≥×→]\s*$/.test(before) && !/[.!?]\s*$/.test(before) ? to : to.charAt(0).toUpperCase() + to.slice(1);
};

/** Vírgula decimal: 1.85 passa a 1,85. Versões (v1.0), horas e números com vários pontos ficam iguais. */
const decimalComma = (text: string) => text.replace(/(?<![\w.,])(\d+)\.(?!000\b)(\d+)(?![\w]*\.\d)(?!\w)/g, "$1,$2");

export function pt(text: string): string {
  if (text.length < 2 || !/[a-zA-Z\d]/.test(text)) return text;
  const known = cache.get(text);
  if (known !== undefined) return known;
  let result = text;
  if (/[a-zA-Z]/.test(text)) {
    for (const [pattern, replacement] of RULES) {
      result = result.replace(pattern, (match: string, ...rest: unknown[]) => {
        const at = rest.findIndex((item) => typeof item === "number");
        const groups = rest.slice(0, at) as string[];
        const next = typeof replacement === "string"
          ? replacement.replace(/\$(\d)/g, (_m, n: string) => groups[Number(n) - 1] ?? "")
          : replacement(match, ...groups);
        return withCase(match, next, (rest[at + 1] as string).slice(0, rest[at] as number));
      });
    }
  }
  if (/[A-Z]/.test(result)) result = ptNames(result);
  result = decimalComma(result);
  if (cache.size >= MAX_CACHE) cache.clear();
  cache.set(text, result);
  return result;
}

/** O mesmo para o Telegram: o texto já vem com escapes de MarkdownV2, e ligações e comandos ficam como estão. */
export const ptTelegram = (text: string): string =>
  text
    .split(/(\]\([^)]*\)|https?:\S+|`[^`]*`)/)
    .map((part, index) => (index % 2 ? part : pt(part.replace(/\\([().+=!#{}-])/g, "$1"))
      // Um parêntese ou ponto sem escape faz o Telegram recusar a mensagem inteira.
      .replace(/(?<!\\)[().+=!#{}-]/g, "\\$&")))
    .join("");
