import { useEffect, useState } from "react";
import { crestTeam, crestUrl, useFavorites } from "../lib/favoritos";
import type { MatchView } from "../lib/football";
import { loadPrefs, PREFS_EVENT } from "../lib/preferencias";

/** Escudo da equipa favorita, muito esbatido, atrás de toda a aplicação. */
export function EscudoFundo({ matches }: { matches: MatchView[] }) {
  const favorites = useFavorites();
  const [choice, setChoice] = useState(() => loadPrefs().crest);
  const [local, setLocal] = useState<{ key: string; url: string } | null>(null);
  const [broken, setBroken] = useState("");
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
  if (!url || url === broken) return null;
  return <div className={url.startsWith("/") ? "escudo-fundo is-small" : "escudo-fundo"} aria-hidden="true"><img src={url} alt="" onError={() => setBroken(url)} /></div>;
}
