import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { installPullToRefresh, isInstalledApp } from "../lib/touch-gestures";

export function PullToRefresh({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) {
  const [progress, setProgress] = useState(0);
  const [pulled, setPulled] = useState(false);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    if (!isInstalledApp()) return;
    return installPullToRefresh(setProgress, () => {
      setPulled(true);
      refreshRef.current();
    });
  }, []);

  useEffect(() => {
    if (!pulled || refreshing) return;
    const timer = window.setTimeout(() => setPulled(false), 600);
    return () => window.clearTimeout(timer);
  }, [pulled, refreshing]);

  if (!pulled && progress < 0.15) return null;
  return (
    <div className="pull-refresh" role="status" style={{ opacity: pulled ? 1 : progress }}>
      <RefreshCw size={16} className={pulled ? "spin" : ""} style={pulled ? undefined : { transform: `rotate(${progress * 270}deg)` }} />
      <span>{pulled ? "A atualizar…" : progress >= 1 ? "Larga para atualizar" : "Puxa para atualizar"}</span>
    </div>
  );
}
