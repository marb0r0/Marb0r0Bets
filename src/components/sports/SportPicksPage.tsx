import { useEffect, useState, type ReactNode } from "react";
import { fetchElo, fetchPoints } from "../../lib/dados-client";
import { setElo } from "../../lib/elo";
import { footballDateKey } from "../../lib/football";
import { loadMultiSportBoard, type MultiSportBoard } from "../../lib/multi-sport";
import { setPoints } from "../../lib/pontos";
import type { SlipPick } from "../../types";
import { LiveCredit } from "../LiveCredit";
import SportPicks from "./SportPicks";

/** As escolhas do dia das outras modalidades dentro dos Prognósticos, sempre com o marcador de agora. */
export default function SportPicksPage({ dateOffset, slip, togglePick, onOpen, head }: { head?: ReactNode; dateOffset: number; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onOpen: (home: string) => void }) {
  const [board, setBoard] = useState<{ offset: number; data: MultiSportBoard } | null>(null);
  const current = board?.offset === dateOffset ? board.data : null, live = Boolean(current?.events.some((e) => e.phase === "in"));
  useEffect(() => {
    let active = true;
    const read = async (force: boolean) => {
      const [elo, points] = await Promise.all([fetchElo(), fetchPoints()]);
      setElo(elo); setPoints(points);
      const data = await loadMultiSportBoard(dateOffset, force, { includeExpandedSports: true });
      if (active) setBoard((prev) => (prev?.offset === dateOffset && prev.data.events.length && !data.events.length ? prev : { offset: dateOffset, data }));
    };
    void read(false).catch(() => undefined);
    const timer = window.setInterval(() => { if (!document.hidden) void read(true).catch(() => undefined); }, live ? 20_000 : 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [dateOffset, live]);
  if (!current) return <div className="day-picks">{head}<div className="skeleton-grid" aria-label="A carregar prognósticos">{[0, 1, 2].map((i) => <div className="skeleton-card" key={i}><div className="skeleton-line w-40" /><div className="skeleton-line w-85" /></div>)}</div></div>;
  return (
    <>
      <SportPicks events={current.events} day={footballDateKey(dateOffset)} slip={slip} togglePick={togglePick} whole head={head} onOpen={(id) => { const event = current.events.find((e) => e.id === id); if (event) onOpen(event.home); }} />
      {current.events.some((e) => e.slugs) && <LiveCredit />}
    </>
  );
}
