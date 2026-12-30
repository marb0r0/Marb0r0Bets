import { useEffect, useState } from "react";
import { fetchElo, fetchPoints } from "../lib/dados-client";
import { setElo } from "../lib/elo";
import { loadMultiSportBoard, savedMultiSportBoard, type MultiSportBoard, type MultiSportEvent } from "../lib/multi-sport";
import { setPoints } from "../lib/pontos";

const NONE: MultiSportEvent[] = [];
/** Os jogos das outras modalidades num dia, sempre com o marcador de agora. Os últimos vistos aparecem logo. */
export function useDesportos(offset: number, ligado = true): { events: MultiSportEvent[]; pronto: boolean } {
  const [board, setBoard] = useState<{ offset: number; data: MultiSportBoard; final: boolean } | null>(null);
  const current = board?.offset === offset ? board : null, live = Boolean(current?.data.events.some((e) => e.phase === "in"));
  useEffect(() => {
    if (!ligado) return;
    let active = true;
    const kept = savedMultiSportBoard(offset);
    if (kept) setBoard((prev) => (prev?.offset === offset ? prev : { offset, data: kept, final: false }));
    const read = async (force: boolean) => {
      const ratings = Promise.all([fetchElo(), fetchPoints()]).then(([elo, points]) => { setElo(elo); setPoints(points); });
      const data = await loadMultiSportBoard(offset, force, {
        includeExpandedSports: true,
        ...(force || kept ? {} : { onPartial: (part: MultiSportBoard) => { void ratings.then(() => { if (active) setBoard((prev) => (prev?.offset === offset && prev.final ? prev : { offset, data: part, final: false })); }); } }),
      });
      await ratings;
      if (active) setBoard((prev) => (prev?.offset === offset && prev.data.events.length && !data.events.length ? { ...prev, final: true } : { offset, data, final: true }));
    };
    void read(false).catch(() => undefined);
    const timer = window.setInterval(() => { if (!document.hidden) void read(true).catch(() => undefined); }, live ? 20_000 : 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [offset, live, ligado]);
  return { events: current?.data.events ?? NONE, pronto: Boolean(current?.final) };
}
