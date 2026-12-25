import { SPORT_ORDER } from "../../lib/ligas-modalidades";
import { SPORT_NAME } from "../../lib/sport-names";
import SportIcon from "../SportIcon";
import type { OtherSport } from "../../lib/multi-sport-types";

export type SportTab = "all" | OtherSport;

/** Desportos por baixo de "Outras modalidades" no menu. */
export default function SportMenu({ value, onChange }: { value: SportTab; onChange: (next: SportTab) => void }) {
  return (
    <ul className="nav-sports" aria-label="Desportos">
      {(["all", ...SPORT_ORDER] as SportTab[]).map((id) => (
        <li key={id}><button type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{id === "all" ? <span className="sport-tab-zero" /> : <SportIcon sport={id} size={18} />}{id === "all" ? "Todas" : SPORT_NAME[id]}</button></li>
      ))}
    </ul>
  );
}
