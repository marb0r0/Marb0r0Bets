import { useState } from "react";
import { Bookmark, CalendarPlus, Share2, Star } from "lucide-react";
import { isFollowed, isSavedMatch, toggleFavorite, toggleSavedMatch, useFavorites } from "../lib/favoritos";
import type { MatchView, TeamIdentity } from "../lib/football";
import { gameUrl, saveToCalendar, share, shareText } from "../lib/partilha";

export function FollowButton({ name, leagueId, team }: { name: string; leagueId: string; team?: TeamIdentity | null }) {
  const on = isFollowed(useFavorites(), name, leagueId, team);
  return (
    <button type="button" className={`match-action${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => toggleFavorite(name, leagueId, team)}>
      <Star size={16} fill={on ? "currentColor" : "none"} /> {on ? "A seguir" : "Seguir"} {name}
    </button>
  );
}

export function ShareButton({ match, bet }: { match: MatchView; bet?: { title: string; probability: number; fairOdds: number } }) {
  const [done, setDone] = useState("");
  const send = async () => {
    const result = await share(shareText(match, bet), gameUrl(match, window.location.origin));
    if (result !== "copiado") return;
    setDone("Copiado");
    window.setTimeout(() => setDone(""), 2500);
  };
  return <button type="button" className="match-action" aria-live="polite" onClick={() => void send()}><Share2 size={16} /> {done || "Partilhar"}</button>;
}

/** Seguir as equipas, partilhar e guardar no calendário. */
export function MatchActions({ match }: { match: MatchView }) {
  const saved = isSavedMatch(useFavorites(), match.id);
  return (
    <div className="match-actions">
      <FollowButton name={match.home} leagueId={match.leagueId} team={match.homeTeam} />
      <FollowButton name={match.away} leagueId={match.leagueId} team={match.awayTeam} />
      {match.phase !== "post" && <button type="button" className={`match-action${saved ? " is-on" : ""}`} aria-pressed={saved} onClick={() => toggleSavedMatch(match)}><Bookmark size={16} fill={saved ? "currentColor" : "none"} /> {saved ? "Jogo guardado" : "Guardar jogo"}</button>}
      <ShareButton match={match} />
      {match.phase === "pre" && <button type="button" className="match-action" onClick={() => void saveToCalendar(match, gameUrl(match, window.location.origin))}><CalendarPlus size={16} /> Calendário</button>}
    </div>
  );
}
