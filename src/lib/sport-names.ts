/** Nome de cada desporto, à parte para o menu não carregar as contas das apostas. */
import type { OtherSport } from "./multi-sport-types.ts";

export const SPORT_NAME: Record<OtherSport, string> = {
  basketball: "Basquetebol", tennis: "Ténis", hockey: "Hóquei no gelo", baseball: "Basebol", "american-football": "Futebol americano",
  mma: "MMA", rugby: "Râguebi", volleyball: "Voleibol", "australian-football": "Futebol australiano", lacrosse: "Lacrosse", handball: "Andebol", futsal: "Futsal", cs2: "Counter-Strike 2",
};
