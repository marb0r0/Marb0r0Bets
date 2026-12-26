import { useEffect, useState } from "react";
import { fetchPlaces } from "../lib/dados-client";
import { placeText, type Place, type PlacesFile } from "../lib/lugares";

let known: PlacesFile | null = null;
const listeners = new Set<(file: PlacesFile | null) => void>();
const read = () => void fetchPlaces().then((file) => { if (file && file !== known) { known = file; for (const tell of listeners) tell(file); } });
/** Os lugares são os mesmos para todos os cartões: lê-se uma vez e volta-se a perguntar de quarto em quarto de hora. */
export function usePlaces(): PlacesFile | null {
  const [file, setFile] = useState(known);
  useEffect(() => {
    listeners.add(setFile);
    setFile(known);
    read();
    const timer = window.setInterval(() => { if (!document.hidden) read(); }, 15 * 60_000);
    return () => { listeners.delete(setFile); window.clearInterval(timer); };
  }, []);
  return file;
}
/** Em que lugar está a equipa no campeonato dela. */
export default function Lugar({ place }: { place: Place | null }) {
  return place ? <span className="lugar" role="img" aria-label={placeText(place)} title={placeText(place)}>{place[0]}.º</span> : null;
}
