import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Bell, BellOff, Star, X } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { TIERS } from "../lib/bet-tiers";
import { loadBetLedger } from "../lib/bet-ledger";
import { crestTeam, removeFavorite, toggleFavorite, useFavorites, type Favorite } from "../lib/favoritos";
import type { MatchView } from "../lib/football";
import { limitBlock, loadLimits, lossesOf, PERIODS, requestLimits, startPause, type LossLimits, type Period } from "../lib/limites";
import { getNotifyPermission, isNotifyEnabled, requestNotifyPermission, setNotifyEnabled } from "../lib/app-notifications";
import { loadAlerts, saveAlerts } from "../lib/avisos-prefs";
import { recentNotices, type Notice } from "../lib/avisos-recentes";
import { teamKey, type AlertPrefs } from "../lib/avisos-regras";
import { SPORT_ORDER } from "../lib/ligas-modalidades";
import type { AnySport } from "../lib/multi-sport-types";
import { PUSH_CHANGED, pushSupported, usePushState } from "../lib/push";
import { cleanCode, copySettings, newCode, stopCopy, syncCopy } from "../lib/copia";
import { isAdmin } from "../lib/role";
import { SPORT_NAME } from "../lib/sport-names";
import SportIcon from "./SportIcon";
import { durationText, usage } from "../lib/tempo-uso";
import { applyContrast, loadPrefs, loadThemeChoice, savePrefs, type Prefs, type ThemeChoice } from "../lib/preferencias";

const BIG_CLUBS = [
  { name: "Benfica", team: { id: "1929", logo: null } },
  { name: "FC Porto", team: { id: "437", logo: null } },
  { name: "Sporting CP", team: { id: "2250", logo: null } },
  { name: "Braga", team: { id: "2994", logo: null } },
];
const keyOf = (f: Favorite) => `${f.country}:${f.slug}`;
const THEMES: Array<{ id: ThemeChoice; name: string }> = [{ id: "auto", name: "Automático" }, { id: "light", name: "Claro" }, { id: "dark", name: "Escuro" }];
const REMINDERS: Array<{ id: Prefs["reminder"]; name: string }> = [{ id: 0, name: "Nunca" }, { id: 30, name: "30 min" }, { id: 60, name: "1 hora" }, { id: 120, name: "2 horas" }];
const PERIOD_NAME: Record<Period, string> = { dia: "Por dia", semana: "Por semana", mes: "Por mês" };
const PAUSES = [{ days: 1, name: "24 horas" }, { days: 7, name: "7 dias" }, { days: 30, name: "30 dias" }];
const NEWS: Array<{ date: string; items: string[] }> = [
  { date: "26 de dezembro", items: ["Diz quanto tens de banca e vê o valor certo para cada aposta.", "Prognósticos arrumados: escolhas, resultados e contagem, cada um no seu sítio.", "Cartão vermelho à frente da equipa que ficou com menos um.", "Comparar a odd de várias casas para a mesma aposta.", "Prognósticos e alertas de andebol e voleibol.", "Lesões e castigos dos titulares entram na previsão de futebol.", "Resumo do mês e apostas parecidas.", "Horas sem avisos e lista dos últimos que recebeste.", "Página para cada equipa que segues: próximos jogos, forma e as nossas apostas nela.", "Resumo dos últimos 7 dias: o que correu bem, o que falhou e porquê.", "Aviso quando uma aposta do teu boletim fica ganha ou perdida.", "Guardar as tuas apostas com um código e abri-las noutro telemóvel.", "Andebol e voleibol da Europa, com resultados.", "A app abre mais depressa, mesmo com pouca rede.", "Textos mais simples na Análise das apostas.", "Alertas com a app fechada e em todos os desportos, à escolha por equipa e por desporto.", "Seguir equipas de basquetebol, hóquei e outros desportos.", "Evolução do acerto, mês a mês e por desporto.", "Página Apostas mais simples."] },
  { date: "25 de dezembro", items: ["Conselho de 20 especialistas que aprende todos os dias e corrige as previsões onde provar que melhora.", "Previsões melhores: cantos, desequilíbrio entre equipas e jogos de todas as provas entram nas contas.", "Resultados das escolhas, dia a dia e por tipo de aposta.", "Como pode acabar a época: campeão, lugares do topo e descida.", "Ranking dos clubes mais fortes e “E se jogassem?”, com dois clubes à escolha.", "Hipóteses de título semana a semana.", "Partilhar as escolhas do dia como imagem.", "Margem de erro em cada percentagem e o porquê à vista.", "As ligas principais e a ordem escolhida ficam guardadas.", "Bot do Telegram: escolhas iguais às da app, /jogo com o nome da equipa e botões.", "Registo dos prognósticos selado: se alguém mudar um número antigo, a aplicação avisa."] },
  { date: "24 de dezembro", items: ["Melhores previsões nas taças e nas provas europeias: contam os jogos de todas as competições.", "Registo público das escolhas do dia, igual para todos.", "Mais odds de golos nos campeonatos novos.", "Seguir equipas, com aviso antes do jogo e nos golos.", "Pesquisa por frases, como “jogo do Benfica amanhã”.", "Partilhar um jogo e guardá-lo no calendário.", "Limites de perda, pausas e aviso de tempo.", "Setas que mostram se a odd subiu ou desceu.", "Contas melhores nos campeonatos novos, equipa a equipa.", "Previsões de golos corrigidas nas ligas principais: contavam golos a mais.", "Cuidados a ter antes de apostar em cada jogo.", "Guardar jogos, contraste alto e pausa depois de perdas seguidas."] },
  { date: "22 de dezembro", items: ["Mais de 120 campeonatos novos, incluindo a Liga Portugal 2.", "Emblemas das equipas.", "Nova página de Prognósticos."] },
];
const euro = (value: number) => `${value.toFixed(2).replace(".", ",")} €`;
const when = (iso: string) => new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: ReadonlyArray<{ id: T; name: string }>; value: T; onChange: (id: T) => void }) {
  return (
    <div className="pref-choice" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.name}</button>)}
    </div>
  );
}
const Block = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
  <section className="pref-block"><h3>{title}</h3>{hint && <p className="muted-inline">{hint}</p>}{children}</section>
);

function Teams({ matches }: { matches: MatchView[] }) {
  const favorites = useFavorites();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [crest, setCrest] = useState(() => loadPrefs().crest);
  const followed = favorites.filter((f) => !f.match);
  const teams = matches.flatMap((m) => [{ name: m.home, league: m.leagueId, team: m.homeTeam }, { name: m.away, league: m.leagueId, team: m.awayTeam }]);
  const missing = BIG_CLUBS.filter((c) => !favorites.some((f) => f.name === c.name || (c.team && f.id === c.team.id)));
  const add = (event: FormEvent) => {
    event.preventDefault();
    const wanted = text.trim().toLowerCase();
    const found = teams.find((t) => t.name.toLowerCase() === wanted);
    if (!found) return setNote("Essa equipa não joga no dia que tens aberto. Também a podes seguir ao abrir um jogo dela.");
    if (!favorites.some((f) => f.name === found.name)) toggleFavorite(found.name, found.league, found.team);
    setText("");
    setNote("");
  };
  return (
    <Block title="As tuas equipas" hint="Aparecem primeiro e são delas os alertas que recebes. Para seguir equipas de outros desportos, abre um jogo delas.">
      {favorites.length > 0 && (
        <ul className="pref-teams">
          {favorites.map((f) => <li key={`${f.country}:${f.slug}`}><Star size={15} fill="currentColor" aria-hidden="true" /> {f.name}<button type="button" aria-label={`Deixar de seguir ${f.name}`} onClick={() => removeFavorite(f)}><X size={15} /></button></li>)}
        </ul>
      )}
      {followed.length > 0 && (
        <label className="pref-escudo">Escudo de fundo
          <select value={crestTeam(favorites, crest) ? keyOf(crestTeam(favorites, crest)!) : "nenhum"} onChange={(e) => setCrest(savePrefs({ crest: e.target.value }).crest)}>
            {followed.map((f) => <option key={keyOf(f)} value={keyOf(f)}>{f.name}</option>)}
            <option value="nenhum">Nenhum</option>
          </select>
        </label>
      )}
      {missing.length > 0 && <div className="pref-chips">{missing.map((c) => <button key={c.name} type="button" className="secondary-btn" onClick={() => toggleFavorite(c.name, "por.1", c.team)}><Star size={14} /> {c.name}</button>)}</div>}
      <form className="pref-add" onSubmit={add}>
        <input type="text" list="pref-equipas" value={text} onChange={(e) => setText(e.target.value)} placeholder="Outra equipa" aria-label="Nome da equipa" autoComplete="off" />
        <datalist id="pref-equipas">{[...new Set(teams.map((t) => t.name))].sort((a, b) => a.localeCompare(b, "pt")).map((name) => <option key={name} value={name} />)}</datalist>
        <button type="submit" className="secondary-btn" disabled={!text.trim()}>Seguir</button>
      </form>
      {note && <p className="fine-print" role="status">{note}</p>}
    </Block>
  );
}

const KINDS = [["inicio", "15 minutos antes do jogo"], ["marcador", "Golos e pontos"], ["fim", "Resultado final"], ["vermelho", "Expulsões"], ["vivo", "Apostas ao vivo novas"], ["aposta", "Apostas do boletim ganhas ou perdidas"], ["escolhas", "Escolhas do dia das outras modalidades"]] as const;
const SPORTS: AnySport[] = ["football", ...SPORT_ORDER];
const QUIET = [{ id: "nunca", name: "Nunca" }, { id: "23-8", name: "23h às 8h" }, { id: "0-9", name: "0h às 9h" }, { id: "1-10", name: "1h às 10h" }];
const KIND_NAME: Record<Notice["tipo"], string> = { inicio: "avisos antes do jogo", marcador: "golos e pontos", fim: "resultados finais", vermelho: "expulsões", aposta: "avisos das apostas" };
/** O que chegou há pouco, com o que é preciso para deixar de receber cada tipo. */
function Recent({ prefs, change }: { prefs: AlertPrefs; change: (part: Partial<AlertPrefs>) => void }) {
  const [list, setList] = useState<Notice[]>([]), [open, setOpen] = useState<number | null>(null);
  useEffect(() => { let active = true; void recentNotices().then((value) => { if (active) setList(value); }); return () => { active = false; }; }, []);
  if (!list.length) return null;
  return (
    <details className="coupon-why avisos-recentes">
      <summary>Últimos avisos recebidos</summary>
      <ul>{list.map((n, i) => (
        <li key={`${n.em}${n.titulo}`}>
          <span><b>{n.titulo}</b><small>{n.texto} {when(new Date(n.em).toISOString())}</small></span>
          {open !== i ? <button type="button" className="link-btn" onClick={() => setOpen(i)}>Não quero destes</button> : (
            <span className="pref-chips">
              {prefs[n.tipo] ? <button type="button" className="secondary-btn" onClick={() => change({ [n.tipo]: false })}>Sem {KIND_NAME[n.tipo]}</button> : <small>Já não recebes {KIND_NAME[n.tipo]}.</small>}
              {n.desporto && (!prefs.semDesportos.includes(n.desporto) ? <button type="button" className="secondary-btn" onClick={() => change({ semDesportos: [...prefs.semDesportos, n.desporto!] })}>Sem {n.desporto === "football" ? "futebol" : SPORT_NAME[n.desporto].toLowerCase()}</button> : <small>Já não recebes avisos deste desporto.</small>)}
            </span>
          )}
        </li>
      ))}</ul>
    </details>
  );
}
const CLOCK_URL = "/api/avisos/passagem";
function Alerts() {
  const [prefs, setPrefs] = useState(loadAlerts), favorites = useFavorites().filter((f) => !f.match), push = usePushState();
  const [on, setOn] = useState(() => isNotifyEnabled()), [denied, setDenied] = useState(() => getNotifyPermission() === "denied");
  const change = (part: Partial<AlertPrefs>) => setPrefs(saveAlerts(part));
  const flip = <T extends string>(list: T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const start = async () => {
    const result = await requestNotifyPermission();
    setDenied(result === "denied");
    if (result !== "granted") return;
    setNotifyEnabled(true);
    setOn(true);
    window.dispatchEvent(new CustomEvent(PUSH_CHANGED, { detail: true }));
  };
  const stop = () => { setNotifyEnabled(false); setOn(false); window.dispatchEvent(new CustomEvent(PUSH_CHANGED, { detail: false })); };
  const hint = denied ? "Os avisos estão bloqueados nas definições deste navegador." : !on ? "Estão desligados neste aparelho."
    : push.registado && push.relogio ? "Chegam mesmo com a app fechada." : "Por agora só chegam com a app aberta.";
  return (
    <Block title="Alertas" hint={hint}>
      {!denied && getNotifyPermission() !== "unsupported" && <button type="button" className={on ? "secondary-btn pref-alert-switch" : "primary-btn pref-alert-switch"} onClick={() => (on ? stop() : void start())}>{on ? <BellOff size={16} /> : <Bell size={16} />} {on ? "Desligar alertas" : "Ligar alertas"}</button>}
      {on && push.registado && <button type="button" className="secondary-btn pref-alert-switch" onClick={() => window.dispatchEvent(new CustomEvent(PUSH_CHANGED, { detail: true }))}>Enviar aviso de teste</button>}
      {on && push.nota && <p className="fine-print" role="status">{push.nota}</p>}
      {on && !pushSupported() && <p className="fine-print">{/iPhone|iPad/.test(navigator.userAgent) ? "No iPhone os avisos só funcionam com a app instalada: no Safari, Partilhar e Adicionar ao ecrã principal." : "Este navegador só mostra avisos com a app aberta."}</p>}
      {isAdmin() && on && push.registado && !push.relogio && (
        <p className="fine-print">Para chegarem com a app fechada, abre conta grátis em cron-job.org e manda visitar este endereço de minuto a minuto: <code className="pref-clock">{window.location.origin}{CLOCK_URL}</code></p>
      )}
      <h4>O que avisar</h4>
      {KINDS.map(([id, name]) => <label key={id} className="pref-check"><input type="checkbox" checked={prefs[id]} onChange={(e) => change({ [id]: e.target.checked })} /> {name}</label>)}
      {favorites.length > 0 && <>
        <h4>De que equipas</h4>
        <div className="pref-chips">{favorites.map((f) => { const active = !prefs.semEquipas.includes(teamKey(f)); return <button key={teamKey(f)} type="button" className="pref-toggle" aria-pressed={active} onClick={() => change({ semEquipas: flip(prefs.semEquipas, teamKey(f)) })}>{active ? <Bell size={15} /> : <BellOff size={15} />} {f.name}</button>; })}</div>
      </>}
      <h4>De que desportos</h4>
      <div className="pref-chips">{SPORTS.map((id) => <button key={id} type="button" className="pref-toggle" aria-pressed={!prefs.semDesportos.includes(id)} onClick={() => change({ semDesportos: flip(prefs.semDesportos, id) })}><SportIcon sport={id} size={16} /> {id === "football" ? "Futebol" : SPORT_NAME[id]}</button>)}</div>
      <h4>Não incomodar</h4>
      <Choice label="Horas sem avisos" options={QUIET} value={prefs.silencio?.join("-") ?? "nunca"} onChange={(id) => change({ silencio: id === "nunca" ? null : (id.split("-").map(Number) as [number, number]) })} />
      <Recent prefs={prefs} change={change} />
      <p className="fine-print">No basquetebol, andebol, lacrosse e futebol australiano marca-se a toda a hora: avisamos só quando muda quem vai à frente.</p>
    </Block>
  );
}

const COPY_ERROR = { "sem-copia": "Não encontrámos nenhuma cópia com esse código.", "codigo-errado": "Esse código não abre a cópia.", falhou: "Não foi possível guardar agora. Tenta outra vez daqui a pouco." };
function Copy() {
  const [own, setOwn] = useState(() => copySettings(window.localStorage)), [show, setShow] = useState(false), [text, setText] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const run = async (code: string, ligar: boolean) => {
    setBusy(true); setNote("");
    const { estado, mudou } = await syncCopy(window.localStorage, code, ligar);
    setBusy(false);
    if (estado !== "guardada" && estado !== "igual") return setNote(COPY_ERROR[estado]);
    // As páginas leram os dados antigos ao abrir.
    if (mudou) return window.location.reload();
    if (!own) setShow(!ligar);
    setOwn(copySettings(window.localStorage)); setNote("Guardado.");
  };
  const connect = (event: FormEvent) => { event.preventDefault(); const code = cleanCode(text); if (code) void run(code, true); else setNote("O código tem 20 letras e números."); };
  return (
    <Block title="Guardar as tuas apostas" hint={own ? `Última cópia: ${when(new Date(own.em).toISOString())}. Atualiza-se sozinha.` : "Uma cópia das tuas apostas, banca e equipas, protegida por um código que só tu tens. Serve para outro telemóvel ou se perderes este."}>
      {own ? <>
        {show && <><code className="copia-codigo">{own.codigo}</code><p className="fine-print">Guarda este código fora da app. Sem ele ninguém abre a cópia, nem nós.</p></>}
        <div className="pref-chips">
          <button type="button" className="secondary-btn" aria-expanded={show} onClick={() => setShow(!show)}>{show ? "Esconder código" : "Ver código"}</button>
          {show && <button type="button" className="secondary-btn" onClick={() => void navigator.clipboard?.writeText(own.codigo).then(() => setNote("Código copiado."), () => setNote("Não deu para copiar: toma nota dele."))}>Copiar código</button>}
          <button type="button" className="secondary-btn" disabled={busy} onClick={() => void run(own.codigo, false)}>{busy ? "A guardar…" : "Guardar agora"}</button>
          <button type="button" className="secondary-btn" onClick={() => { stopCopy(window.localStorage); setOwn(null); setNote(""); }}>Parar neste aparelho</button>
        </div>
      </> : <>
        <button type="button" className="primary-btn copia-criar" disabled={busy} onClick={() => void run(newCode(), false)}>{busy ? "A guardar…" : "Criar o meu código"}</button>
        <form className="pref-add" onSubmit={connect}>
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Já tenho um código" aria-label="Código da cópia" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          <button type="submit" className="secondary-btn" disabled={busy || !text.trim()}>Usar</button>
        </form>
      </>}
      {note && <p className="fine-print" role="status">{note}</p>}
    </Block>
  );
}

const SOURCES = [
  ["apisports", "Andebol e voleibol da Europa", "API_FOOTBALL_KEY", "https://dashboard.api-football.com/"],
  ["odds", "Odds reais das casas nas ligas principais", "THE_ODDS_API_KEY", "https://the-odds-api.com/"],
  ["futsal", "Jogos de futsal", "SPORTS_API_KEY", "https://sportsapi.app/"],
  ["cs2", "Jogos de Counter-Strike 2", "GGSCORE_API_KEY", "https://ggscore.net/"],
  ["reserva", "Jogos de futebol se a fonte principal falhar", "FOOTBALL_DATA_KEY", "https://www.football-data.org/client/register"],
  ["direto", "Mais atualizações por minuto nos jogos em direto", "SPORTSCORE_KEY", "https://sportscore.com/developers/api/key/"],
] as const;
const DB_WHY: Record<string, string> = { quota: "Está parada porque gastou o limite gratuito deste mês. Volta sozinha no início do próximo, ou muda já para uma nova.", falta: "Ainda não há nenhuma ligada." };
/** Só para o admin: que fontes gratuitas faltam ligar e o que cada uma acrescenta. */
function Sources() {
  const [on, setOn] = useState<Record<string, boolean> | null>(null), [db, setDb] = useState<{ ok: boolean; motivo?: string } | null>(null);
  useEffect(() => { let active = true; void fetch("/api/health?fontes=1", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((b: { fontes?: Record<string, boolean>; base?: { ok: boolean; motivo?: string } } | null) => { if (active) { setOn(b?.fontes ?? null); setDb(b?.base ?? null); } }).catch(() => undefined); return () => { active = false; }; }, []);
  if (!on) return null;
  const missing = SOURCES.some(([id]) => !on[id]);
  return (<>
    {db && <Block title="Base de dados" hint={db.ok ? "Está a funcionar." : DB_WHY[db.motivo ?? ""] ?? "Não responde neste momento."}>
      {!db.ok && <ol className="passos"><li>Entra em <a href="https://console.neon.tech" target="_blank" rel="noreferrer">console.neon.tech</a> e cria um projeto novo, gratuito.</li><li>Copia a ligação que começa por <code>postgresql://</code>.</li><li>No Vercel, em Settings, Environment Variables, troca o valor de <code>DATABASE_URL</code> por essa ligação.</li><li>Carrega em Redeploy. A app cria as tabelas sozinha e leva para lá as apostas que tem guardadas de reserva.</li></ol>}
    </Block>}
    <Block title="Fontes de dados" hint={missing ? "Todas têm plano gratuito. Cria a conta no site, copia a chave e cola-a no Vercel, em Settings, Environment Variables, com o nome indicado. Depois carrega em Redeploy." : "Estão todas ligadas."}>
      <ul className="fontes">{SOURCES.map(([id, what, name, url]) => <li key={id}><span className={on[id] ? "is-on" : ""}>{on[id] ? "Ligada" : "Por ligar"}</span><b>{what}</b>{!on[id] && <small><a href={url} target="_blank" rel="noreferrer">{new URL(url).hostname.replace("www.", "")}</a> <code>{name}</code></small>}</li>)}</ul>
    </Block>
  </>);
}

const STREAKS = [{ id: 0, name: "Nunca" }, { id: 3, name: "3 perdas" }, { id: 5, name: "5 perdas" }];
function Limits({ onPaused }: { onPaused: () => void }) {
  const [saved, setSaved] = useState(() => loadLimits(window.localStorage));
  const goal = saved.pending?.limits ?? saved.limits;
  const [draft, setDraft] = useState<Record<Period, string>>(() => ({ dia: goal.dia?.toString() ?? "", semana: goal.semana?.toString() ?? "", mes: goal.mes?.toString() ?? "" }));
  const [streak, setStreak] = useState(goal.seguidas ?? 0);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState<(typeof PAUSES)[number] | null>(null);
  const losses = lossesOf(loadBetLedger(window.localStorage));
  const block = limitBlock(window.localStorage);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const wanted: LossLimits = {};
    for (const p of PERIODS) {
      const raw = draft[p].trim().replace(",", ".");
      if (!raw) continue;
      const value = Number(raw);
      if (!Number.isFinite(value) || value <= 0) return setNote(`Escreve um valor acima de zero em “${PERIOD_NAME[p]}”, ou deixa vazio.`);
      wanted[p] = value;
    }
    if (streak) wanted.seguidas = streak;
    try {
      const next = requestLimits(window.localStorage, wanted);
      setSaved(next);
      setNote(next.pending ? `Subir ou tirar um limite só vale a partir de ${when(next.pending.from)}. Até lá fica o anterior.` : "Limites guardados.");
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    } catch { setNote("Não foi possível guardar neste dispositivo."); }
  };
  return (
    <>
      <Block title="Limite de perda" hint="Quando lá chegares, a app deixa de registar apostas novas. Conta só as apostas que registas aqui.">
        <form className="pref-limits" onSubmit={save}>
          {PERIODS.map((p) => (
            <label key={p}>{PERIOD_NAME[p]} (€)
              <input type="text" inputMode="decimal" value={draft[p]} placeholder="Sem limite" onChange={(e) => setDraft((d) => ({ ...d, [p]: e.target.value }))} />
              <small>Perdido: {euro(losses[p])}</small>
            </label>
          ))}
          <div className="pref-streak">
            <span>Parar 24 horas depois de perdas seguidas</span>
            <Choice label="Parar depois de perdas seguidas" options={STREAKS} value={streak} onChange={setStreak} />
          </div>
          <button type="submit" className="secondary-btn">Guardar limites</button>
        </form>
        {(note || block) && <p className="fine-print" role="status">{note || block}</p>}
      </Block>
      <Block title="Fazer uma pausa" hint="A app fica fechada para ti neste dispositivo durante esse tempo. Não dá para voltar atrás.">
        {asking ? (
          <div className="pref-chips">
            <span>Fechar a app durante {asking.name}?</span>
            <button type="button" className="primary-btn" onClick={() => { try { startPause(window.localStorage, asking.days); onPaused(); } catch { setNote("Não foi possível guardar neste dispositivo."); setAsking(null); } }}>Sim, fazer pausa</button>
            <button type="button" className="secondary-btn" onClick={() => setAsking(null)}>Cancelar</button>
          </div>
        ) : <div className="pref-chips">{PAUSES.map((p) => <button key={p.days} type="button" className="secondary-btn" onClick={() => setAsking(p)}>{p.name}</button>)}</div>}
        <p className="fine-print">Para te autoexcluíres de todas as casas legais em Portugal, usa o site do SRIJ (srij.turismodeportugal.pt). Apoio gratuito: <a href="tel:1414">Linha Vida 1414</a>.</p>
      </Block>
    </>
  );
}

export default function Preferencias({ matches, onClose, onTheme, onPaused }: { matches: MatchView[]; onClose: () => void; onTheme: (choice: ThemeChoice) => void; onPaused: () => void }) {
  const box = useFocusTrap<HTMLDivElement>(true);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [theme, setTheme] = useState(loadThemeChoice);
  const [time] = useState(() => usage(window.localStorage));
  const change = (part: Partial<Prefs>) => setPrefs(savePrefs(part));
  return (
    <div className="xray-overlay" role="dialog" aria-modal="true" aria-label="Preferências">
      <button type="button" className="xray-backdrop" aria-label="Fechar" onClick={onClose} />
      <div className="xray-modal pref-modal" ref={box}>
        <div className="xray-head">
          <h2>Preferências</h2>
          <button type="button" className="icon-ghost-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </div>
        <Teams matches={matches} />
        <Alerts />
        <Copy />
        {isAdmin() && <Sources />}
        <Block title="O teu estilo" hint="A categoria que os Prognósticos mostram primeiro no telemóvel.">
          <Choice label="Estilo de aposta" options={TIERS} value={prefs.tier} onChange={(tier) => change({ tier })} />
        </Block>
        <Block title="Aspeto" hint="Automático segue o teu telemóvel, que pode mudar sozinho ao anoitecer.">
          <Choice label="Aspeto" options={THEMES} value={theme} onChange={(id) => { setTheme(id); onTheme(id); }} />
          <label className="pref-check"><input type="checkbox" checked={prefs.contrast} onChange={(e) => { change({ contrast: e.target.checked }); applyContrast(e.target.checked); }} /> Contraste alto, para ler melhor</label>
        </Block>
        <Block title="Aviso de tempo" hint={`Lembra-te de há quanto tempo estás na app. Hoje: ${durationText(time.today)}. Últimos 7 dias: ${durationText(time.week)}.`}>
          <Choice label="Aviso de tempo" options={REMINDERS} value={prefs.reminder} onChange={(reminder) => change({ reminder })} />
        </Block>
        <Limits onPaused={onPaused} />
        <details className="pref-news">
          <summary>Novidades da app</summary>
          {NEWS.map((n) => <div key={n.date}><h4>{n.date}</h4><ul>{n.items.map((i) => <li key={i}>{i}</li>)}</ul></div>)}
        </details>
      </div>
    </div>
  );
}
