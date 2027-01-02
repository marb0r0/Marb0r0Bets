import { sportExperts, type CouncilPart } from "../../lib/conselho-modalidades";
import { TENNIS_EXPERTS } from "../../lib/conselho-tenis";
import { VOLLEY_EXPERTS } from "../../lib/conselho-voleibol";
import { SPORT_LEAGUES } from "../../lib/ligas-modalidades";
import { pointsFile, WORLD } from "../../lib/pontos";
import { SPORT_NAME } from "../../lib/sport-card";
import type { OtherSport } from "../../lib/multi-sport";

type Proof = Pick<CouncilPart, "ativo" | "n" | "ganho">;
const GROUPS: Record<string, string> = { "rugbi-clubes": "Clubes europeus de râguebi", "rugbi-sul": "Super Rugby", "rugbi-selecoes": "Seleções de râguebi", [WORLD]: "Basquetebol europeu" };
const status = (part: Proof) => (part.ativo ? `Em uso, erra menos ${part.ganho.toLocaleString("pt-PT")}%` : part.n ? "Em teste" : "A juntar jogos");

/** Especialistas de cada modalidade e o que mostraram em jogos que não conheciam. */
export default function SportExperts() {
  const file = pointsFile();
  if (!file) return null;
  const bySport = new Map<OtherSport, Array<{ id: string; name: string; margem: Proof; total: Proof }>>();
  for (const [id, league] of Object.entries(file.ligas)) {
    const council = league.conselho;
    if (!council) continue;
    const sport = council.sport as OtherSport;
    bySport.set(sport, [...(bySport.get(sport) ?? []), { id, name: GROUPS[id] ?? SPORT_LEAGUES.find((l) => l.grupo === id)?.name ?? id, ...council.resultado }]);
  }
  const tennis = file.tenis, volley = file.voleibol?.conselho;
  if (!bySport.size && !tennis && !volley) return null;
  const list = (experts: ReadonlyArray<{ id: string; nome: string; ve: string }>) => (
    <details className="coupon-why"><summary>{experts.length} especialistas</summary><ul>{experts.map((e) => <li key={e.id}><b>{e.nome}:</b> {e.ve}</li>)}</ul></details>
  );
  return (
    <div className="subpanel">
      <h3>Especialistas de cada modalidade</h3>
      <p className="card-body-text">Aprendem todos os dias com os jogos acabados. Só mexem na previsão onde erraram menos do que o modelo em jogos que não conheciam.</p>
      <div className="sport-experts">
        {[...bySport].map(([sport, leagues]) => (
          <section key={sport}>
            <h4>{SPORT_NAME[sport]}</h4>
            <dl>{leagues.map((l) => <div key={l.id}><dt>{l.name}</dt><dd>Vencedor: {status(l.margem)}. Total: {status(l.total)}.</dd></div>)}</dl>
            {list(sportExperts(sport))}
          </section>
        ))}
        {tennis && <section><h4>Ténis</h4><dl>{tennis.homens && <div><dt>ATP, homens</dt><dd>Vencedor: {status(tennis.homens)}.</dd></div>}<div><dt>{tennis.homens ? "WTA, mulheres" : "ATP e WTA"}</dt><dd>Vencedor: {status(tennis.conselho)}.</dd></div></dl>{list(TENNIS_EXPERTS)}</section>}
        {volley && <section><h4>Voleibol</h4><dl><div><dt>Universitário, homens e mulheres</dt><dd>Vencedor: {status(volley)}.</dd></div></dl>{list(VOLLEY_EXPERTS)}</section>}
      </div>
    </div>
  );
}
