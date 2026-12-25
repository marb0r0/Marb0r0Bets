import { useEffect, useRef, useState } from "react";
import { crestTeam, crestUrl, useFavorites } from "../lib/favoritos";
import type { MatchView } from "../lib/football";
import { loadPrefs, PREFS_EVENT } from "../lib/preferencias";

/** Escudo da equipa favorita, muito esbatido, atrás de toda a aplicação. */
export function EscudoFundo({ matches }: { matches: MatchView[] }) {
  const favorites = useFavorites();
  const [choice, setChoice] = useState(() => loadPrefs().crest);
  const [local, setLocal] = useState<{ key: string; url: string } | null>(null);
  // Uma falha de rede não pode apagar o escudo até à próxima visita: volta a tentar, cada vez com mais calma.
  const [tries, setTries] = useState(0);
  const [hidden, setHidden] = useState(false);
  const timer = useRef(0);
  useEffect(() => {
    const read = () => setChoice(loadPrefs().crest);
    window.addEventListener(PREFS_EVENT, read);
    return () => window.removeEventListener(PREFS_EVENT, read);
  }, []);
  const team = crestTeam(favorites, choice), key = team ? `${team.country}:${team.slug}` : "";
  const known = team ? crestUrl(team, matches) : null;
  useEffect(() => {
    if (!team || known) return;
    let active = true;
    void import("../lib/emblemas").then(({ crestPath }) => {
      const url = crestPath(team.country, team.name);
      if (active && url) setLocal({ key, url });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [key, known]);
  const url = known ?? (local?.key === key ? local.url : null);
  useEffect(() => { setTries(0); setHidden(false); return () => window.clearTimeout(timer.current); }, [url]);
  useEffect(() => {
    const again = () => { if (!document.hidden) setHidden((was) => { if (was) setTries((n) => n + 1); return false; }); };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => { window.removeEventListener("online", again); document.removeEventListener("visibilitychange", again); };
  }, []);
  if (!url) return null;
  const failed = () => {
    setHidden(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setTries((n) => n + 1); setHidden(false); }, Math.min(60_000, 2_000 * 2 ** Math.min(tries, 5)));
  };
  return <div className={url.startsWith("/") ? "escudo-fundo is-small" : "escudo-fundo"} aria-hidden="true">{!hidden && <img key={tries} src={url} alt="" onError={failed} />}</div>;
}
