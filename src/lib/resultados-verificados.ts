/**
 * Resultados que nenhuma fonte da app deu e que se confirmaram à mão num relato público do jogo.
 * O que o administrador puser na app vale sempre mais do que isto.
 */
import { manualKey, type Manual } from "./resultado-manual.ts";

const EM = "2027-01-02T06:00:00.000Z";
export const VERIFIED: readonly Manual[] = [
  // Relato da Sky Sports: o primeiro canto do Doncaster foi aos 36 minutos.
  { chave: "401880023|Doncaster Rovers sem cantos antes do minuto 10", won: true, score: "2–2", em: EM, de: "fonte" },
  // Relato da Sky Sports: o primeiro canto do Barnsley foi aos 27 minutos.
  { chave: "401880024|Barnsley sem cantos antes do minuto 10", won: true, score: "1–2", em: EM, de: "fonte" },
  // Sete relatos lidos: aos 21 minutos havia um canto para cada lado, mas nenhum diz em que minuto. Sem prova, não conta.
  { chave: "401900840|Pelo menos 1 canto antes do minuto 10", nula: true, em: EM, de: "fonte" },
];

const DAY = 86_400_000;
/** Os cantos por minuto ou aparecem logo ou nunca; os números de jogadores podem ser corrigidos dias depois. */
const giveUpAfter = (estat?: string): number => (estat === "cedo" ? 2 : 6) * DAY;
type Special = { matchId: string; title: string; kickoff: string; estat?: string; won?: boolean; nula?: boolean };
/** Uma aposta em cantos ou jogadores que ao fim destes dias ninguém sabe decidir deixa de contar, em vez de ficar em aberto para sempre. */
export const unsolvable = (list: readonly Special[], now: number): Manual[] => list.flatMap((p): Manual[] =>
  p.won === undefined && !p.nula && now - Date.parse(p.kickoff) > giveUpAfter(p.estat) ? [{ chave: manualKey(p), nula: true, em: new Date(now).toISOString(), de: "fonte" }] : []);
