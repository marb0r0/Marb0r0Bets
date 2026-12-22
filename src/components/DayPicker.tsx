import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, clampOffset, dayOffset, dayText, MAX_DAY_OFFSET, MIN_DAY_OFFSET, monthWeeks, shiftMonth } from "../lib/calendar-month";

const WEEKDAYS = ["S", "T", "Q", "Q", "S", "S", "D"];
const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** Dia anterior, dia seguinte e, ao carregar na data, um calendário para saltar para qualquer dia. */
export function DayPicker({ today, offset, onChange }: { today: string; offset: number; onChange: (offset: number) => void }) {
  const selected = addDays(today, offset);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(selected);
  const [focused, setFocused] = useState(selected);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>(`[data-day="${focused}"]`)?.focus();
  }, [open, focused]);

  const toggle = () => { setMonth(selected); setFocused(selected); setOpen((v) => !v); };
  const choose = (next: number) => { onChange(clampOffset(next)); setOpen(false); trigger.current?.focus(); };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") { event.stopPropagation(); setOpen(false); trigger.current?.focus(); return; }
    const move = MOVES[event.key];
    if (!move || !(event.target as HTMLElement).dataset.day) return;
    event.preventDefault();
    const next = addDays(today, clampOffset(dayOffset(focused, today) + move));
    setMonth(next);
    setFocused(next);
  };

  return (
    <div className="date-switcher" ref={root}>
      <button type="button" className="date-step-btn" onClick={() => onChange(clampOffset(offset - 1))} disabled={offset <= MIN_DAY_OFFSET} aria-label="Dia anterior">
        <ChevronLeft size={16} />
      </button>
      <button ref={trigger} type="button" className="date-display" onClick={toggle} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`Escolher o dia. Agora: ${dayText(selected, { weekday: "long", day: "numeric", month: "long" })}`}>
        <CalendarDays size={15} />
        <span>{offset === 0 ? "Hoje, " : offset === 1 ? "Amanhã, " : offset === -1 ? "Ontem, " : ""}{dayText(selected, Math.abs(offset) < 2 ? { day: "numeric", month: "short" } : { weekday: "short", day: "numeric", month: "short" })}</span>
      </button>
      <button type="button" className="date-step-btn" onClick={() => onChange(clampOffset(offset + 1))} disabled={offset >= MAX_DAY_OFFSET} aria-label="Dia seguinte">
        <ChevronRight size={16} />
      </button>
      {open && (
        <div className="day-calendar" role="dialog" aria-label="Escolher o dia" onKeyDown={onKeyDown}>
          <div className="day-calendar-head">
            <button type="button" className="date-step-btn" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))} disabled={dayOffset(shiftMonth(month, 0), today) <= MIN_DAY_OFFSET}>
              <ChevronLeft size={16} />
            </button>
            <strong aria-live="polite">{dayText(month, { month: "long", year: "numeric" })}</strong>
            <button type="button" className="date-step-btn" aria-label="Mês seguinte" onClick={() => setMonth(shiftMonth(month, 1))} disabled={dayOffset(shiftMonth(month, 1), today) > MAX_DAY_OFFSET}>
              <ChevronRight size={16} />
            </button>
          </div>
          <table>
            <thead><tr>{WEEKDAYS.map((d, i) => <th key={i} scope="col">{d}</th>)}</tr></thead>
            <tbody>
              {monthWeeks(month).map((week, w) => (
                <tr key={w}>
                  {week.map((day, i) => {
                    if (!day) return <td key={i} />;
                    const at = dayOffset(day, today);
                    return (
                      <td key={i}>
                        <button type="button" data-day={day} disabled={at < MIN_DAY_OFFSET || at > MAX_DAY_OFFSET}
                          className={`${day === selected ? "is-selected" : ""}${at === 0 ? " is-today" : ""}`}
                          aria-current={at === 0 ? "date" : undefined} aria-pressed={day === selected}
                          aria-label={dayText(day, { weekday: "long", day: "numeric", month: "long" })}
                          onClick={() => choose(at)}>
                          {Number(day.slice(6))}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {offset !== 0 && <button type="button" className="secondary-btn" onClick={() => choose(0)}>Voltar a hoje</button>}
        </div>
      )}
    </div>
  );
}
