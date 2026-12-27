import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Check, Clock, Download, Minus, Plus, Ticket, Upload, X } from "lucide-react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useRegisto } from "../hooks/useRegisto";
import { settleTipBankrollOnServer } from "../lib/bankroll-remote";
import { buildPerformanceExportRows, persistLocalClvToLedger } from "../lib/bet-ledger-clv";
import { BET_LEDGER_SCHEMA, importBetLedger, loadBetLedger, recordBet, settleBet, type BetRecord, type BetStatus } from "../lib/bet-ledger";
import { toSafeCsv } from "../lib/csv";
import { betTitle, byDay, curve, profitOf, summarise } from "../lib/minhas-apostas";
import { generateUniqueId } from "../lib/prng";
import { decidedNow, type LiveGame } from "../lib/registo-vivo";
import { isAdmin } from "../lib/role";
import { updateTipOutcome } from "../lib/tip-journal";
import { dayName } from "./ApostasDoDia";
import Banca, { useBank } from "./Banca";
import BankrollPanel from "./BankrollPanel";
import { DataAge } from "./DataAge";
import TelegramAlertsCard from "./TelegramAlertsCard";

const money = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const signed = (v: number) => `${v > 0 ? "+" : ""}${money.format(v)}`, two = (v: number) => v.toFixed(2).replace(".", ","), pct = (v: number) => `${Math.round(v * 100)}%`;
const when = (iso: string) => new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const amount = (text: string) => Number(text.trim().replace(/\s|€|%/g, "").replace(",", "."));
const changed = () => window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
const SPANS = [{ days: 7, name: "7 dias" }, { days: 30, name: "30 dias" }, { days: 0, name: "Desde sempre" }] as const;
const STATES: ReadonlyArray<{ id: "all" | BetStatus; name: string }> = [{ id: "all", name: "Todas" }, { id: "won", name: "Ganhas" }, { id: "lost", name: "Perdidas" }, { id: "void", name: "Anuladas" }];
const WORD: Record<BetStatus, string> = { pending: "Por decidir", won: "Ganha", lost: "Perdida", void: "Anulada" };
const DAYS = 6;

/** Uma aposta por decidir: o marcador de agora e o que se pode ganhar. */
function Aberta({ bet, game, busy, onSettle }: { bet: BetRecord; game?: LiveGame; busy: boolean; onSettle: (id: string, result: Exclude<BetStatus, "pending">) => void }) {
  const live = game?.fase === "in", over = game?.fase === "post", result = game && (live || over) ? decidedNow(bet, game) : null;
  const state = live ? (result === true ? "Já ganha" : result === false ? "Já perdida" : "A decorrer") : over ? (result === true ? "Ganha, a fechar" : result === false ? "Perdida, a fechar" : "Jogo terminado") : Date.parse(bet.kickoff) > Date.now() ? when(bet.kickoff) : "À espera do resultado";
  return (
    <li className={`aberta${live ? " is-vivo" : ""}${result === true ? " is-ganha" : result === false ? " is-perdida" : ""}`}>
      <p className="aberta-jogo"><span>{bet.match.replace(" vs ", " – ")}<small>{bet.league}</small></span>{game?.golos && <b className="aberta-marcador">{game.marcador}</b>}</p>
      <strong>{betTitle(bet)}</strong>
      <p className="aberta-estado">{live && <i aria-hidden="true" />}{state}{live && game.detalhe ? `, ${game.detalhe}` : ""}</p>
      <dl><div><dt>Apostaste</dt><dd>{money.format(bet.stake)}</dd></div><div><dt>Odd</dt><dd>{two(bet.odds)}</dd></div><div><dt>Podes receber</dt><dd>{money.format(bet.stake * bet.odds)}</dd></div></dl>
      <details><summary>Fechar à mão</summary>
        <div className="aberta-fechar">{(["won", "lost", "void"] as const).map((r) => <button key={r} type="button" className="secondary-btn" disabled={busy} onClick={() => onSettle(bet.id, r)}>{WORD[r]}</button>)}</div>
      </details>
    </li>
  );
}

function Nova({ onDone }: { onDone: (text: string) => void }) {
  const [form, setForm] = useState({ match: "", league: "", selection: "", odds: "", stake: "", chance: "", kickoff: localNow() }), [error, setError] = useState("");
  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const odds = amount(form.odds), stake = amount(form.stake), chance = form.chance.trim() ? amount(form.chance) / 100 : 1 / odds, at = Date.parse(form.kickoff);
    if (!(odds > 1 && odds <= 1000)) return setError("Confirma a odd: tem de ser maior do que 1.");
    if (!(stake > 0 && stake <= 100_000)) return setError("Confirma o valor que apostaste.");
    if (!(chance > 0 && chance <= 1)) return setError("A hipótese vai de 1 a 100%.");
    if (!Number.isFinite(at)) return setError("Confirma o dia e a hora do jogo.");
    try {
      recordBet(window.localStorage, { id: generateUniqueId("bet"), matchId: `manual-${generateUniqueId("bet")}`, match: form.match.trim(), league: form.league.trim() || "Outro", market: form.selection.trim(), selection: form.selection.trim(), capturedAt: new Date().toISOString(), kickoff: new Date(at).toISOString(), probability: chance, odds, stake });
      changed(); onDone("Aposta guardada.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não consegui guardar a aposta."); }
  };
  return (
    <form className="nova-aposta" onSubmit={submit} aria-label="Registar uma aposta">
      <label>Jogo<input required maxLength={160} value={form.match} onChange={set("match")} placeholder="Benfica – FC Porto" /></label>
      <label>Aposta<input required maxLength={160} value={form.selection} onChange={set("selection")} placeholder="Mais de 1,5 golos" /></label>
      <label>Campeonato<input maxLength={160} value={form.league} onChange={set("league")} placeholder="Liga Portugal" /></label>
      <label>Odd<input required inputMode="decimal" value={form.odds} onChange={set("odds")} placeholder="1,50" /></label>
      <label>Valor apostado (€)<input required inputMode="decimal" value={form.stake} onChange={set("stake")} placeholder="5" /></label>
      <label>Dia e hora do jogo<input required type="datetime-local" value={form.kickoff} onChange={set("kickoff")} /></label>
      <label>Hipótese de acertar (%), se quiseres<input inputMode="decimal" value={form.chance} onChange={set("chance")} placeholder="70" /></label>
      <button type="submit" className="primary-btn">Guardar aposta</button>
      {error && <p className="notice-box error" role="alert">{error}</p>}
    </form>
  );
}

/** As apostas da pessoa: quanto ganhou, como vão as abertas e o que já fechou. */
export default function MinhasApostas({ onPicks, onSlip }: { onPicks: () => void; onSlip: () => void }) {
  const registry = useRegisto();
  const [bets, setBets] = useState(() => loadBetLedger(window.localStorage)), [days, setDays] = useState(30), [adding, setAdding] = useState(false), [note, setNote] = useState<{ text: string; bad?: true } | null>(null);
  const [status, setStatus] = useState<"all" | BetStatus>("all"), [league, setLeague] = useState("all"), [search, setSearch] = useState(""), [shown, setShown] = useState(DAYS), [busy, setBusy] = useState(false);
  useEffect(() => {
    const read = () => { try { persistLocalClvToLedger(window.localStorage); } catch { /* as odds finais são um extra */ } setBets(loadBetLedger(window.localStorage)); };
    const names = ["marb0ro:state-updated", "marb0ro:hydrated", "storage"];
    for (const name of names) window.addEventListener(name, read);
    return () => { for (const name of names) window.removeEventListener(name, read); };
  }, []);
  const open = useMemo(() => {
    const rank = (b: BetRecord) => { const g = registry.jogos.get(b.matchId); return g?.fase === "in" ? 0 : g?.fase === "post" ? 1 : 2; };
    return bets.filter((b) => b.status === "pending").sort((a, b) => rank(a) - rank(b) || Date.parse(a.kickoff) - Date.parse(b.kickoff));
  }, [bets, registry]);
  const closed = useMemo(() => bets.filter((b) => b.status !== "pending"), [bets]), leagues = useMemo(() => [...new Set(closed.map((b) => b.league))].sort((a, b) => a.localeCompare(b, "pt-PT")), [closed]);
  const total = useMemo(() => summarise(bets, days, Date.now()), [bets, days]), line = useMemo(() => curve(bets), [bets]), bank = useBank();
  // Com a banca definida vê-se quanto ela valia em cada dia, contando só o que se ganhou e perdeu.
  const chart = useMemo(() => { const last = line[line.length - 1]?.total ?? 0; return bank ? line.map((p) => ({ ...p, total: Number((bank.banca - last + p.total).toFixed(2)) })) : line; }, [line, bank?.banca]);
  const found = useMemo(() => {
    const words = search.trim().toLocaleLowerCase("pt-PT");
    return closed.filter((b) => (status === "all" || b.status === status) && (league === "all" || b.league === league) && (!words || `${b.match} ${b.league} ${betTitle(b)}`.toLocaleLowerCase("pt-PT").includes(words)));
  }, [closed, status, league, search]);
  const groups = useMemo(() => byDay(found), [found]);
  const settle = async (id: string, result: Exclude<BetStatus, "pending">) => {
    if (busy) return;
    setBusy(true); setNote(null);
    try {
      const server = await settleTipBankrollOnServer(window.localStorage, id, result);
      if (server.hasBet && !server.ok) return setNote({ text: server.message ?? "Não consegui fechar a aposta. Tenta outra vez daqui a pouco.", bad: true });
      if (loadBetLedger(window.localStorage).find((b) => b.id === id)?.status === "pending") settleBet(window.localStorage, id, result);
      updateTipOutcome(window.localStorage, id, result, { skipBankrollSettlement: server.hasBet });
      changed(); setNote({ text: `Aposta fechada: ${WORD[result].toLowerCase()}.` });
    } catch (cause) { setNote({ text: cause instanceof Error ? cause.message : "Não consegui fechar a aposta.", bad: true }); }
    finally { setBusy(false); }
  };
  const restore = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setNote({ text: "O ficheiro tem mais de 5 MB.", bad: true });
    try { const r = importBetLedger(window.localStorage, await file.text()); changed(); setNote({ text: `Cópia reposta: ${r.imported} apostas novas, ${r.skipped} que já cá estavam.` }); }
    catch (cause) { setNote({ text: cause instanceof Error ? cause.message : "Não consegui ler o ficheiro.", bad: true }); }
  };
  const save = (name: string, type: string, text: string) => { const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement("a"); a.href = url; a.download = name; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 2000); };
  const saveCsv = () => save("marb0r0bets-apostas.csv", "text/csv;charset=utf-8", toSafeCsv([["Jogo", "Campeonato", "Aposta", "Hipótese", "Odd", "Odd final", "Valor (€)", "Ganho (€)", "Estado", "Registada em", "Fechada em"], ...buildPerformanceExportRows([...open, ...found]).map((r) => [r.match, r.league, r.selection || r.market, r.probability, r.odds, r.closingOdds ?? "", r.stake, r.pnl ?? "", WORD[r.status as BetStatus] ?? r.status, r.capturedAt, r.settledAt ?? ""])]));
  const risk = open.reduce((s, b) => s + b.stake, 0), around = 2 * Math.PI * 74;

  return (
    <div className="minhas">
      <section className="tip-counter minhas-total" aria-labelledby="minhas-total">
        <div className="tip-counter-head">
          <h2 id="minhas-total">O teu resultado</h2>
          <DataAge at={registry.em || undefined} />
        </div>
        <div className="tip-counter-body">
          <div className="tip-counter-ring" role="img" aria-label={total.acerto === null ? "Ainda sem apostas fechadas" : `${pct(total.acerto)} de acerto`}>
            <svg viewBox="0 0 180 180" aria-hidden="true"><circle className="is-track" cx="90" cy="90" r="74" />{total.acerto !== null && <circle className="is-fill" cx="90" cy="90" r="74" strokeDasharray={`${around * total.acerto} ${around}`} transform="rotate(-90 90 90)" />}</svg>
            <span aria-hidden="true">{total.acerto === null ? <><i /><small>sem fechadas</small></> : <><b>{pct(total.acerto)}</b><small>de acerto</small></>}</span>
          </div>
          <div className="tip-counter-main">
            <p aria-live="polite">{total.acerto === null ? "Sem apostas fechadas" : total.lucro >= 0 ? `Ganhaste ${money.format(total.lucro)}` : `Perdeste ${money.format(-total.lucro)}`}</p>
            <dl>
              <div><dt>Ganhas</dt><dd>{total.ganhas}</dd></div><div><dt>Perdidas</dt><dd>{total.perdidas}</dd></div><div><dt>Por decidir</dt><dd>{open.length}</dd></div>
              <div><dt>Por cada 10 € apostados</dt><dd>{total.retorno === null ? "–" : signed(total.retorno * 10)}</dd></div>
            </dl>
          </div>
        </div>
        <div className="tip-counter-spans is-tres" role="group" aria-label="Período">{SPANS.map((s) => <button key={s.days} type="button" aria-pressed={days === s.days} onClick={() => setDays(s.days)}>{s.name}</button>)}</div>
      </section>

      <Banca />
      {note && <p className={note.bad ? "notice-box error" : "notice-box success"} role={note.bad ? "alert" : "status"}>{note.text}</p>}

      <section aria-labelledby="minhas-abertas">
        <div className="results-head">
          <div><h2 id="minhas-abertas">Por decidir</h2>{open.length > 0 && <p>{open.length === 1 ? "1 aposta" : `${open.length} apostas`}, {money.format(risk)} em jogo. Fecham sozinhas quando o jogo acaba.</p>}</div>
          <button type="button" className="secondary-btn" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>{adding ? <X size={16} /> : <Plus size={16} />} {adding ? "Cancelar" : "Registar aposta"}</button>
        </div>
        {adding && <Nova onDone={(text) => { setAdding(false); setNote({ text }); }} />}
        {open.length > 0 ? <ul className="abertas">{open.map((b) => <Aberta key={b.id} bet={b} game={registry.jogos.get(b.matchId)} busy={busy} onSettle={(id, r) => void settle(id, r)} />)}</ul> : !adding && (
          <div className="empty-box"><Ticket size={26} aria-hidden="true" /><p>Não tens apostas por decidir. Junta escolhas ao boletim e regista-as aqui para as veres a correr.</p>
            <div className="minhas-atalhos"><button type="button" className="primary-btn" onClick={onPicks}>Ver prognósticos</button><button type="button" className="secondary-btn" onClick={onSlip}>Abrir boletim</button></div></div>
        )}
      </section>

      {line.length >= 2 && (
        <section aria-labelledby="minhas-curva">
          <h2 id="minhas-curva">{bank ? "A tua banca ao longo do tempo" : "Como tem corrido"}</h2>
          <div className="minhas-curva" role="img" aria-label={bank ? `De ${money.format(chart[0].total)} para ${money.format(chart[chart.length - 1].total)}` : `Do primeiro ao último dia: ${signed(line[line.length - 1].total)}`}>
            <ResponsiveContainer width="100%" height={220} minWidth={0} debounce={80}>
              <AreaChart data={chart} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                <XAxis dataKey="dia" tickFormatter={(d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`} height={28} minTickGap={36} stroke="var(--text-muted)" fontSize={13} tickLine={false} axisLine={false} />
                <YAxis width={62} domain={bank ? ["auto", "auto"] : undefined} stroke="var(--text-muted)" fontSize={13} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v} €`} />
                <ReferenceLine y={bank ? chart[0].total : 0} stroke="var(--line-strong)" />
                <Tooltip labelFormatter={(d) => dayName(String(d))} formatter={(v) => [bank ? money.format(Number(v)) : signed(Number(v)), bank ? "Banca" : "Até este dia"]} contentStyle={{ background: "var(--surface-raised)", border: "1px solid var(--line-strong)", borderRadius: 10, color: "var(--text)", fontSize: 14 }} />
                <Area type="monotone" dataKey="total" stroke="var(--accent)" strokeWidth={2} fill="color-mix(in srgb, var(--accent) 14%, transparent)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {closed.length > 0 && (
        <section aria-labelledby="minhas-fechadas">
          <div className="results-head">
            <h2 id="minhas-fechadas">Já fechadas</h2>
            <div className="results-filters">
              <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setShown(DAYS); }} aria-label="Resultado">{STATES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              {leagues.length > 1 && <select value={league} onChange={(e) => { setLeague(e.target.value); setShown(DAYS); }} aria-label="Campeonato"><option value="all">Todos os campeonatos</option>{leagues.map((l) => <option key={l} value={l}>{l}</option>)}</select>}
              <input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setShown(DAYS); }} placeholder="Procurar equipa" aria-label="Procurar nas apostas fechadas" />
            </div>
          </div>
          {!groups.length && <p className="muted-inline">Nenhuma aposta com estes filtros.</p>}
          {groups.slice(0, shown).map((g) => (
            <div key={g.dia} className="fechadas-dia">
              <h3><span>{dayName(g.dia)}</span><b className={g.lucro > 0 ? "text-positive" : g.lucro < 0 ? "text-danger" : undefined}>{signed(g.lucro)}</b></h3>
              <ul className="day-results">{g.apostas.map((b) => (
                <li key={b.id}>
                  <span className={b.status === "won" ? "is-won" : b.status === "lost" ? "is-lost" : "is-open"}>{b.status === "won" ? <Check size={16} aria-label="Ganha" /> : b.status === "lost" ? <X size={16} aria-label="Perdida" /> : b.status === "void" ? <Minus size={16} aria-label="Anulada" /> : <Clock size={15} aria-label="Por decidir" />}</span>
                  <span><strong>{betTitle(b)}</strong><small>{b.match.replace(" vs ", " – ")}. {money.format(b.stake)} a {two(b.odds)}</small></span>
                  <b>{b.status === "void" ? "devolvida" : signed(profitOf(b))}</b>
                </li>
              ))}</ul>
            </div>
          ))}
          {groups.length > shown && <button type="button" className="secondary-btn" onClick={() => setShown((v) => v + DAYS)}>Mostrar mais dias</button>}
        </section>
      )}

      <div className="minhas-extra">
        <details><summary>Limites da banca</summary><BankrollPanel /></details>
        <details><summary>Guardar ou repor as apostas</summary>
          <div className="minhas-ficheiros">
            <button type="button" className="secondary-btn" disabled={!bets.length} onClick={saveCsv}><Download size={16} /> Folha de cálculo</button>
            <button type="button" className="secondary-btn" disabled={!bets.length} onClick={() => save("marb0r0bets-copia.json", "application/json", JSON.stringify({ schema: BET_LEDGER_SCHEMA, exportedAt: new Date().toISOString(), records: bets }, null, 2))}><Download size={16} /> Cópia de segurança</button>
            <label className="secondary-btn file-btn"><Upload size={16} /> Repor cópia<input type="file" accept="application/json,.json" onChange={(e) => void restore(e)} /></label>
          </div>
        </details>
      </div>
      {isAdmin() && <TelegramAlertsCard />}
    </div>
  );
}
