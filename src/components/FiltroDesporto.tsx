import { useEffect, useRef } from "react";
import type { AnySport } from "../lib/multi-sport-types";
import { SPORT_ORDER } from "../lib/ligas-modalidades";
import { SPORT_NAME } from "../lib/sport-card";
import SportIcon from "./SportIcon";

export type SportChoice = "all" | AnySport;
const ORDER: readonly AnySport[] = ["football", ...SPORT_ORDER];
const nameOf = (id: SportChoice) => (id === "all" ? "Todos" : id === "football" ? "Futebol" : SPORT_NAME[id]);
/** Escolher um desporto ou todos. Só aparecem os que têm alguma coisa nesse dia, e o que está escolhido. */
export default function FiltroDesporto({ value, onChange, counts, extra = 0 }: { value: SportChoice; onChange: (value: SportChoice) => void; counts: ReadonlyMap<AnySport, number>; /** Múltiplas: juntam desportos e só contam em Todos. */ extra?: number }) {
  const row = useRef<HTMLDivElement>(null), total = [...counts.values()].reduce((s, n) => s + n, extra), shown = ORDER.filter((id) => counts.get(id) || id === value);
  useEffect(() => {
    const box = row.current, own = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (box && own) box.scrollTo({ left: own.offsetLeft - (box.clientWidth - own.offsetWidth) / 2 });
  }, [value, shown.length]);
  return (
    <div className="desportos" role="group" aria-label="Desporto" ref={row}>
      {(["all", ...shown] as SportChoice[]).map((id) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {id !== "all" && <SportIcon sport={id} size={18} />}<span>{nameOf(id)}</span><b>{id === "all" ? total : counts.get(id) ?? 0}</b>
        </button>
      ))}
    </div>
  );
}
