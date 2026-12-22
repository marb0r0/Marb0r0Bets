import type { LiveForecast, MatchDetail, MatchView, TeamLineup } from "./football.ts";
import type { AgentLearningState } from "./agent-learning.ts";
import type { MatchPropsForecast } from "./props-markets.ts";
import type { AgentConsensusVote, MatchAgentContext } from "./agent-engine.ts";
import { clamp, pct, pick1X2, waitingVote, executedVote } from "./autonomous-common.ts";
import { formationAttackIndex } from "./autonomous-prematch.ts";

export type AutonomousLiveInputs = {
  match: MatchView;
  fc: LiveForecast | null;
  detail?: MatchDetail | null;
  context?: MatchAgentContext | null;
  hasHist: boolean;
  hasForm: boolean;
  learningState?: AgentLearningState | null;
  livePropsForecast?: MatchPropsForecast | null;
};

/**
 * Evaluates 58 autonomous conditional live quantitative agents.
 * Strictly checks telemetry presence (`tel.*`, `recentMomentum`, `lineups`, `timeline`)
 * and returns `waiting` whenever live feeds have not yet published a signal.
 */
export function buildAutonomousLiveAgents(
  input: AutonomousLiveInputs
): AgentConsensusVote[] {
  const { match, fc, detail, hasHist, hasForm, learningState, livePropsForecast } = input;
  const tel = fc?.telemetrySummary;
  const votes: AgentConsensusVote[] = [];

  const isHardBlocked = Boolean(!fc || fc.varFreezeAlert || fc.scoreReconciled === false);
  const scoreDiff = fc ? fc.score.home - fc.score.away : 0;
  const canVoteLiveWin = (side: "1" | "2"): boolean => {
    if (!fc || isHardBlocked) return false;
    if (side === "1") {
      if (scoreDiff <= -2) return false;
      if (fc.minute >= 60 && scoreDiff < 0 && fc.probabilities.home < 0.18) return false;
      return fc.probabilities.home >= 0.14;
    }
    if (scoreDiff >= 2) return false;
    if (fc.minute >= 60 && scoreDiff > 0 && fc.probabilities.away < 0.18) return false;
    return fc.probabilities.away >= 0.14;
  };
  const gateLiveVote = (v: "1" | "X" | "2" | "neutro"): "1" | "X" | "2" | "neutro" => {
    if (isHardBlocked) return "neutro";
    if (v === "1" || v === "2") return canVoteLiveWin(v) ? v : "neutro";
    if (v === "X" && fc && Math.abs(scoreDiff) >= 2 && fc.probabilities.draw < 0.18) return "neutro";
    return v;
  };

  // ── 1. Ritmo live (+7) ─────────────────────────────────────────────────

  // #1 auto-live-xg-residual
  if (!fc || !tel?.hasLiveXg || !tel.liveXg) {
    votes.push(waitingVote("auto-live-xg-residual", "Diferencial xG vs Marcador (Regressão)", "Ritmo live", "Sem xG ao vivo publicado pela ESPN."));
  } else {
    const hRes = tel.liveXg.home - fc.score.home;
    const aRes = tel.liveXg.away - fc.score.away;
    const net = hRes - aRes;
    const vote = gateLiveVote(net >= 0.45 ? "1" : net <= -0.45 ? "2" : "neutro");
    votes.push(executedVote("auto-live-xg-residual", "Diferencial xG vs Marcador (Regressão)", "Ritmo live", vote, clamp(0.54 + Math.abs(net) * 0.18, 0.54, 0.84), `xG vs marcador: Casa ${hRes >= 0 ? "+" : ""}${hRes.toFixed(2)} vs Fora ${aRes >= 0 ? "+" : ""}${aRes.toFixed(2)}.`));
  }

  // #2 auto-live-shot-volume
  if (!fc || !tel?.hasTotalShots || !tel.totalShots) {
    votes.push(waitingVote("auto-live-shot-volume", "Volume Bruto de Finalização Live", "Ritmo live", "Sem contagem de remates totais."));
  } else {
    const gap = tel.totalShots.home - tel.totalShots.away;
    const vote = gateLiveVote(gap >= 4 ? "1" : gap <= -4 ? "2" : "neutro");
    votes.push(executedVote("auto-live-shot-volume", "Volume Bruto de Finalização Live", "Ritmo live", vote, clamp(0.52 + Math.abs(gap) * 0.03, 0.52, 0.82), `Remates totais: ${tel.totalShots.home}–${tel.totalShots.away} ao min. ${fc.minute}'.`));
  }

  // #3 auto-live-sot-precision
  if (!fc || !tel?.hasShotsOnTarget || !tel.shotsOnTarget) {
    votes.push(waitingVote("auto-live-sot-precision", "Precisão de Enquadramento à Baliza", "Ritmo live", "Sem remates enquadrados disponíveis."));
  } else {
    const gap = tel.shotsOnTarget.home - tel.shotsOnTarget.away;
    const hPrec = tel.totalShots && tel.totalShots.home > 0 ? tel.shotsOnTarget.home / tel.totalShots.home : 0.35;
    const aPrec = tel.totalShots && tel.totalShots.away > 0 ? tel.shotsOnTarget.away / tel.totalShots.away : 0.35;
    const composite = gap * 0.25 + (hPrec - aPrec) * 1.4;
    const vote = gateLiveVote(composite >= 0.45 ? "1" : composite <= -0.45 ? "2" : "neutro");
    votes.push(executedVote("auto-live-sot-precision", "Precisão de Enquadramento à Baliza", "Ritmo live", vote, clamp(0.53 + Math.abs(composite) * 0.14, 0.53, 0.84), `Enquadramento ${tel.shotsOnTarget.home}–${tel.shotsOnTarget.away} (${(hPrec * 100).toFixed(0)}% vs ${(aPrec * 100).toFixed(0)}%).`));
  }

  // #4 auto-live-possession-utility
  if (!fc || !tel?.hasPossession || !tel.possession || (!tel.hasTotalShots && !tel.hasShotsOnTarget)) {
    votes.push(waitingVote("auto-live-possession-utility", "Posse Útil vs Esterilidade", "Ritmo live", "Requer posse de bola + remates para distinguir posse útil."));
  } else {
    const pDiff = tel.possession.home - tel.possession.away;
    const sDiff = (tel.shotsOnTarget?.home ?? tel.totalShots?.home ?? 0) - (tel.shotsOnTarget?.away ?? tel.totalShots?.away ?? 0);
    const alignedHome = pDiff >= 10 && sDiff >= 2;
    const alignedAway = pDiff <= -10 && sDiff <= -2;
    const vote = gateLiveVote(alignedHome ? "1" : alignedAway ? "2" : "neutro");
    votes.push(executedVote("auto-live-possession-utility", "Posse Útil vs Esterilidade", "Ritmo live", vote, alignedHome || alignedAway ? 0.65 : 0.48, `Posse ${tel.possession.home}%–${tel.possession.away}% · dif. remates ${sDiff >= 0 ? "+" : ""}${sDiff}.`));
  }

  // #5 auto-live-momentum-10m
  if (!fc || !fc.recentMomentum) {
    votes.push(waitingVote("auto-live-momentum-10m", "Aceleração nos Últimos 10 Minutos", "Ritmo live", "A acumular janela temporal de ≥ 3 min entre snapshots."));
  } else {
    const rm = fc.recentMomentum;
    const vote = gateLiveVote(
      rm.dominantSide === "home" ? "1" : rm.dominantSide === "away" ? "2" : "neutro"
    );
    votes.push(executedVote("auto-live-momentum-10m", "Aceleração nos Últimos 10 Minutos", "Ritmo live", vote, rm.dominantSide !== "balanced" ? 0.68 : 0.5, rm.summary));
  }

  // #6 auto-live-box-pressure
  if (!fc || !tel || (!tel.hasCorners && !tel.hasTotalShots)) {
    votes.push(waitingVote("auto-live-box-pressure", "Pressão na Área (Cantos + Remates)", "Ritmo live", "Sem cantos nem remates para medir pressão na área."));
  } else {
    const cDiff = tel.corners ? tel.corners.home - tel.corners.away : 0;
    const sDiff = tel.totalShots ? tel.totalShots.home - tel.totalShots.away : 0;
    const boxScore = cDiff * 0.55 + sDiff * 0.25;
    const vote = gateLiveVote(boxScore >= 2.2 ? "1" : boxScore <= -2.2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-box-pressure", "Pressão na Área (Cantos + Remates)", "Ritmo live", vote, clamp(0.52 + Math.abs(boxScore) * 0.04, 0.52, 0.82), `Pressão área: índice ${boxScore >= 0 ? "+" : ""}${boxScore.toFixed(1)} (cantos ${tel.corners?.home ?? 0}–${tel.corners?.away ?? 0}).`));
  }

  // #7 auto-live-tempo-autocorr
  if (!fc || !tel?.hasLiveXg || !tel.liveXg || fc.minute < 10) {
    votes.push(waitingVote("auto-live-tempo-autocorr", "Ritmo Composto xG/Minuto vs Prior", "Ritmo live", "Requer xG live após min. 10."));
  } else {
    const preRate = (match.homeXg + match.awayXg) / 90;
    const liveRate = (tel.liveXg.home + tel.liveXg.away) / Math.max(10, fc.minute);
    const ratio = preRate > 0 ? liveRate / preRate : 1;
    const topSide = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = gateLiveVote(
      ratio <= 0.65 && fc.score.home === fc.score.away
        ? "X"
        : ratio >= 1.25 && Math.abs(tel.liveXg.home - tel.liveXg.away) >= 0.5
          ? tel.liveXg.home > tel.liveXg.away
            ? "1"
            : "2"
          : topSide === "X" && ratio <= 0.8 && fc.probabilities.draw >= 0.27
            ? "X"
            : "neutro"
    );
    votes.push(executedVote("auto-live-tempo-autocorr", "Ritmo Composto xG/Minuto vs Prior", "Ritmo live", vote, clamp(0.54 + Math.abs(ratio - 1) * 0.25, 0.54, 0.78), `Ritmo xG ${ratio.toFixed(2)}× do esperado pré-jogo.`));
  }

  // ── 2. Modelo de golos (+4) ────────────────────────────────────────────

  // #8 auto-live-bayesian-shrinkage
  if (!fc || (!hasHist && !hasForm)) {
    votes.push(waitingVote("auto-live-bayesian-shrinkage", "Ponderação Bayesiana Prior vs Live", "Modelo de golos", "Sem base prior nem cálculo live válido."));
  } else {
    const remFrac = fc.remainingCurveFraction ?? Math.max(0.05, (90 - fc.minute) / 90);
    const priorW = clamp(remFrac, 0.1, 0.9);
    const prior = match.priorSource === "odds" ? match.model : match.modelRaw;
    const hBlend = prior.home * priorW + fc.probabilities.home * (1 - priorW);
    const dBlend = prior.draw * priorW + fc.probabilities.draw * (1 - priorW);
    const aBlend = prior.away * priorW + fc.probabilities.away * (1 - priorW);
    const vote = gateLiveVote(pick1X2(hBlend, dBlend, aBlend));
    votes.push(executedVote("auto-live-bayesian-shrinkage", "Ponderação Bayesiana Prior vs Live", "Modelo de golos", vote, Math.max(hBlend, dBlend, aBlend), `Fusão Prior (${(priorW * 100).toFixed(0)}%) × Live (${((1 - priorW) * 100).toFixed(0)}%) aponta ${vote}.`));
  }

  // #9 auto-live-over-remaining
  if (!fc || !fc.remainingMarkets) {
    votes.push(waitingVote("auto-live-over-remaining", "Taxa de Golo Restante (+0,5 Golos)", "Modelo de golos", "Sem distribuição de golos restantes."));
  } else {
    const o05 = fc.remainingMarkets.over05Remaining;
    const remDiff = fc.remainingXg.home - fc.remainingXg.away;
    const vote = gateLiveVote(
      o05 <= 0.4 && fc.score.home === fc.score.away
        ? "X"
        : o05 >= 0.68 && Math.abs(remDiff) >= 0.35
          ? remDiff > 0
            ? "1"
            : "2"
          : "neutro"
    );
    votes.push(executedVote("auto-live-over-remaining", "Taxa de Golo Restante (+0,5 Golos)", "Modelo de golos", vote, clamp(Math.max(o05, 1 - o05), 0.52, 0.85), `+0,5 golos restantes ${pct(o05)} · xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}.`));
  }

  // #10 auto-live-projected-margin
  if (!fc) {
    votes.push(waitingVote("auto-live-projected-margin", "Projeção Final de Margem (xG Projetado)", "Modelo de golos", "Sem projeção final de marcador."));
  } else {
    const projDiff = fc.projectedFinal.home - fc.projectedFinal.away;
    const vote = gateLiveVote(
      projDiff >= 0.45
        ? "1"
        : projDiff <= -0.45
          ? "2"
          : scoreDiff === 0 && fc.probabilities.draw >= 0.27 && Math.abs(projDiff) < 0.24
            ? "X"
            : "neutro"
    );
    votes.push(executedVote("auto-live-projected-margin", "Projeção Final de Margem (xG Projetado)", "Modelo de golos", vote, vote === "neutro" ? 0.48 : clamp(0.5 + Math.abs(projDiff) * 0.2, 0.52, 0.88), `Projeção final ${fc.projectedFinal.home.toFixed(2)}–${fc.projectedFinal.away.toFixed(2)}.`));
  }

  // #11 auto-live-next-goal-asymmetry
  if (!fc || !fc.nextGoal) {
    votes.push(waitingVote("auto-live-next-goal-asymmetry", "Assimetria Instantânea de Próximo Golo", "Modelo de golos", "Sem hazard de próximo golo disponível."));
  } else {
    const gap = fc.nextGoal.home - fc.nextGoal.away;
    const vote = gateLiveVote(
      fc.nextGoal.drawNone >= 0.56 && fc.score.home === fc.score.away
        ? "X"
        : gap >= 0.14
          ? "1"
          : gap <= -0.14
            ? "2"
            : "neutro"
    );
    votes.push(executedVote("auto-live-next-goal-asymmetry", "Assimetria Instantânea de Próximo Golo", "Modelo de golos", vote, clamp(0.52 + Math.max(Math.abs(gap), fc.nextGoal.drawNone - 0.35), 0.52, 0.85), `Assimetria próximo golo: Casa ${pct(fc.nextGoal.home)} vs Fora ${pct(fc.nextGoal.away)}.`));
  }

  // ── 3. Tática e alinhamentos (+4) ──────────────────────────────────────

  // #12 auto-live-halftime-shift
  if (!fc || fc.minute < 45) {
    votes.push(waitingVote("auto-live-halftime-shift", "Ajuste Tático Pós-Intervalo / 2.ª Parte", "Tática e alinhamentos", "Ativa a partir do intervalo / 2.ª parte (≥ 45')."));
  } else {
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const flatStart = fc.minute < 52 && !fc.recentMomentum && scoreDiff === 0 && Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away) < 0.5;
    const vote = flatStart ? "neutro" : gateLiveVote(leader);
    votes.push(executedVote("auto-live-halftime-shift", "Ajuste Tático Pós-Intervalo / 2.ª Parte", "Tática e alinhamentos", vote, Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away), `Leitura 2.ª parte (${fc.minute}'): ${fc.score.home}–${fc.score.away}, modelo ${leader}.`));
  }

  // #13 auto-live-equalizer-urgency
  if (!fc || fc.minute < 50 || Math.abs(fc.score.home - fc.score.away) !== 1) {
    votes.push(waitingVote("auto-live-equalizer-urgency", "Urgência de Empate (Desvantagem 1 Golo)", "Tática e alinhamentos", "Ativa após min. 50 quando há diferença exata de 1 golo."));
  } else {
    const trailingHome = fc.score.home < fc.score.away;
    const trailingRemXg = trailingHome ? fc.remainingXg.home : fc.remainingXg.away;
    const leadingRemXg = trailingHome ? fc.remainingXg.away : fc.remainingXg.home;
    const pushForEqualizer = trailingRemXg >= 0.48 && trailingRemXg > leadingRemXg * 1.15 && fc.probabilities.draw >= 0.24;
    const vote = gateLiveVote(
      pushForEqualizer
        ? "X"
        : fc.minute >= 65
          ? trailingHome
            ? "2"
            : "1"
          : "neutro"
    );
    votes.push(executedVote("auto-live-equalizer-urgency", "Urgência de Empate (Desvantagem 1 Golo)", "Tática e alinhamentos", vote, clamp(0.55 + Math.abs(trailingRemXg - leadingRemXg) * 0.22, 0.55, 0.8), pushForEqualizer ? `Equipa em desvantagem pressiona com ${trailingRemXg.toFixed(2)} xG restante.` : `Líder contém pressão (${leadingRemXg.toFixed(2)} vs ${trailingRemXg.toFixed(2)} xG).`));
  }

  // #14 auto-live-cushion-lock
  if (!fc || Math.abs(fc.score.home - fc.score.away) < 2) {
    votes.push(waitingVote("auto-live-cushion-lock", "Gestão de Vantagem Segura (2+ Golos)", "Tática e alinhamentos", "Ativa apenas com vantagem ≥ 2 golos."));
  } else {
    const homeLead = fc.score.home - fc.score.away >= 2;
    const leadProb = homeLead ? fc.probabilities.home : fc.probabilities.away;
    const vote: "1" | "X" | "2" | "neutro" = isHardBlocked ? "neutro" : homeLead ? "1" : "2";
    votes.push(executedVote("auto-live-cushion-lock", "Gestão de Vantagem Segura (2+ Golos)", "Tática e alinhamentos", vote, clamp(leadProb, 0.65, 0.94), `Vantagem de ${Math.abs(fc.score.home - fc.score.away)} golos sustenta triunfo (${pct(leadProb)}).`));
  }

  // #15 auto-live-late-shutdown
  if (!fc || fc.minute < 75) {
    votes.push(waitingVote("auto-live-late-shutdown", "Contenção Tática em Reta Final (75'+)", "Tática e alinhamentos", "Ativa a partir do minuto 75."));
  } else {
    const u05 = fc.remainingMarkets?.under05Remaining ?? 0.5;
    const currentResult: "1" | "X" | "2" =
      fc.score.home > fc.score.away ? "1" : fc.score.home === fc.score.away ? "X" : "2";
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked || fc.minute >= 90 ? "neutro" : u05 >= 0.55 ? currentResult : "neutro";
    votes.push(executedVote("auto-live-late-shutdown", "Contenção Tática em Reta Final (75'+)", "Tática e alinhamentos", vote, clamp(u05, 0.54, 0.88), `Min. ${fc.minute}': prob. sem mais golos ${pct(u05)} (marcador ${currentResult}).`));
  }

  // ── 4. Jogadores e disponibilidade (+2) ────────────────────────────────

  // #16 auto-live-foul-aggression
  if (!fc || !tel || (!tel.hasFouls && !tel.hasYellowCards)) {
    votes.push(waitingVote("auto-live-foul-aggression", "Intensidade de Faltas & Pressão Física", "Jogadores e disponibilidade", "Sem contagem de faltas ou cartões amarelos."));
  } else {
    const fH = tel.fouls?.home ?? 0;
    const fA = tel.fouls?.away ?? 0;
    const yH = tel.yellowCards?.home ?? 0;
    const yA = tel.yellowCards?.away ?? 0;
    const aggDiff = (fA - fH) * 0.12 + (yA - yH) * 0.45; // positive = away more undisciplined
    const vote = gateLiveVote(aggDiff >= 0.85 ? "1" : aggDiff <= -0.85 ? "2" : "neutro");
    votes.push(executedVote("auto-live-foul-aggression", "Intensidade de Faltas & Pressão Física", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : clamp(0.55 + Math.abs(aggDiff) * 0.08, 0.55, 0.74), `Faltas ${fH}–${fA} · amarelos ${yH}–${yA}.`));
  }

  // #17 auto-live-sub-offensive-delta
  const hLineup = detail?.lineups?.home;
  const aLineup = detail?.lineups?.away;
  if (!fc || (!hLineup && !aLineup)) {
    votes.push(waitingVote("auto-live-sub-offensive-delta", "Impacto das Substituições Ativas", "Jogadores e disponibilidade", "Sem substituições em tempo real publicadas."));
  } else {
    const subAttackScore = (lineup: TeamLineup | null | undefined): number => {
      if (!lineup) return 0;
      const inPlayers = [...lineup.starters, ...lineup.substitutes].filter((p) => p.subbedIn);
      return inPlayers.reduce((acc, p) => {
        const pos = p.position.trim();
        if (/^(f|fw|st|cf|lw|rw|ss|w|att|av)/i.test(pos)) return acc + 1;
        if (/^(d|df|cb|lb|rb|wb|gk|gr|def)/i.test(pos)) return acc - 0.6;
        return acc + 0.25;
      }, 0);
    };
    const delta = subAttackScore(hLineup) - subAttackScore(aLineup);
    const totalSubs =
      [...(hLineup?.starters ?? []), ...(hLineup?.substitutes ?? []), ...(aLineup?.starters ?? []), ...(aLineup?.substitutes ?? [])].filter((p) => p.subbedIn).length;
    if (totalSubs === 0) {
      votes.push(waitingVote("auto-live-sub-offensive-delta", "Impacto das Substituições Ativas", "Jogadores e disponibilidade", "Ainda sem substituições efetuadas no encontro."));
    } else {
      const vote = gateLiveVote(delta >= 1.1 ? "1" : delta <= -1.1 ? "2" : "neutro");
      votes.push(executedVote("auto-live-sub-offensive-delta", "Impacto das Substituições Ativas", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.62, `${totalSubs} substituição(ões) registada(s); saldo ofensivo ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}.`));
    }
  }

  // ── 5. Risco e decisão (+2) ────────────────────────────────────────────

  // #18 auto-live-stoppage-volatility
  if (!fc || fc.minute < 78) {
    votes.push(waitingVote("auto-live-stoppage-volatility", "Risco de Descontos & Variância Tardia", "Risco e decisão", "Monitorização de descontos ativa após min. 78."));
  } else {
    const added = fc.addedMinutesEstimate ?? 3;
    const tightScore = Math.abs(fc.score.home - fc.score.away) <= 1;
    const currentLead = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked || fc.minute >= 90
        ? "neutro"
        : added >= 5 && tightScore
          ? "neutro"
          : currentLead;
    votes.push(executedVote("auto-live-stoppage-volatility", "Risco de Descontos & Variância Tardia", "Risco e decisão", vote, vote === "neutro" ? 0.42 : 0.66, `Tempo extra est. +${added}' · diferença ${Math.abs(fc.score.home - fc.score.away)} g.`));
  }

  // #19 auto-live-trust-quorum
  if (!fc) {
    votes.push(waitingVote("auto-live-trust-quorum", "Controlo de Convicção e Entropia Live", "Risco e decisão", "Sem cálculo probabilístico live disponível."));
  } else {
    const trust = fc.liveTrustScore ?? 50;
    const topP = Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const topC = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const strongOk = !isHardBlocked && fc.minute < 90 && trust >= 52 && topP >= 0.45;
    votes.push(executedVote("auto-live-trust-quorum", "Controlo de Convicção e Entropia Live", "Risco e decisão", strongOk ? topC : "neutro", strongOk ? clamp(topP, 0.52, 0.9) : 0.42, `Trust live ${trust}/100 · convicção máxima ${pct(topP)}.`));
  }

  // ── 6. Aprendizagem e validação (+1) ───────────────────────────────────

  // #20 auto-live-category-calibrator
  if (!fc) {
    votes.push(waitingVote("auto-live-category-calibrator", "Calibrador de Regime Live Aprendido", "Aprendizagem e validação", "Sem contexto live ativo para calibrar."));
  } else {
    const trust = fc.liveTrustScore ?? 50;
    const topC = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const bias = learningState?.liveCategoryBias?.["Resultado 1X2"];
    const degraded = bias?.status === "penalizado";
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked || fc.minute >= 90 || degraded || trust < 48 ? "neutro" : topC;
    votes.push(executedVote("auto-live-category-calibrator", "Calibrador de Regime Live Aprendido", "Aprendizagem e validação", vote, degraded ? 0.4 : clamp(trust / 100, 0.5, 0.84), degraded ? `Regime 1X2 live penalizado na aprendizagem recente (Brier ${bias?.brier.toFixed(3)}).` : `Regime live validado (trust ${trust}/100${bias ? `, ${bias.resolved}j resolvidos` : ""}).`));
  }

  // ── Expansão +28 Especialistas Live (Total Live = 48) ────────────────────

  // +9 Ritmo live
  // #21 auto-live-xg-per-shot
  if (!fc || !tel?.hasLiveXg || !tel.liveXg || !tel.hasTotalShots || !tel.totalShots || tel.totalShots.home + tel.totalShots.away < 4) {
    votes.push(waitingVote("auto-live-xg-per-shot", "Qualidade Média por Remate (xG/Remate)", "Ritmo live", "Requer xG live e ≥ 4 remates totais."));
  } else {
    const hQ = tel.totalShots.home > 0 ? tel.liveXg.home / tel.totalShots.home : 0;
    const aQ = tel.totalShots.away > 0 ? tel.liveXg.away / tel.totalShots.away : 0;
    const diff = hQ - aQ;
    const vote = gateLiveVote(diff >= 0.055 ? "1" : diff <= -0.055 ? "2" : "neutro");
    votes.push(executedVote("auto-live-xg-per-shot", "Qualidade Média por Remate (xG/Remate)", "Ritmo live", vote, vote === "neutro" ? 0.49 : clamp(0.55 + Math.abs(diff) * 1.4, 0.55, 0.82), `Qualidade média: Casa ${hQ.toFixed(2)} vs Fora ${aQ.toFixed(2)} xG/rem.`));
  }

  // #22 auto-live-danger-ratio
  if (!fc || !tel?.hasShotsOnTarget || !tel.shotsOnTarget || !tel.hasCorners || !tel.corners) {
    votes.push(waitingVote("auto-live-danger-ratio", "Rácio de Ameaça Enquadrada + Cantos", "Ritmo live", "Requer remates à baliza e cantos."));
  } else {
    const hDanger = tel.shotsOnTarget.home * 2 + tel.corners.home * 0.7;
    const aDanger = tel.shotsOnTarget.away * 2 + tel.corners.away * 0.7;
    const net = hDanger - aDanger;
    const vote = gateLiveVote(net >= 3.5 ? "1" : net <= -3.5 ? "2" : "neutro");
    votes.push(executedVote("auto-live-danger-ratio", "Rácio de Ameaça Enquadrada + Cantos", "Ritmo live", vote, vote === "neutro" ? 0.49 : clamp(0.54 + Math.abs(net) * 0.025, 0.54, 0.83), `Índice perigo: Casa ${hDanger.toFixed(1)} vs Fora ${aDanger.toFixed(1)}.`));
  }

  // #23 auto-live-territory-lock
  if (!fc || !tel?.hasPossession || !tel.possession || !tel.hasCorners || !tel.corners) {
    votes.push(waitingVote("auto-live-territory-lock", "Domínio Territorial & Posse Ofensiva", "Ritmo live", "Requer posse e cantos ao vivo."));
  } else {
    const pDiff = tel.possession.home - tel.possession.away;
    const cDiff = tel.corners.home - tel.corners.away;
    const vote = gateLiveVote(pDiff >= 12 && cDiff >= 2 ? "1" : pDiff <= -12 && cDiff <= -2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-territory-lock", "Domínio Territorial & Posse Ofensiva", "Ritmo live", vote, vote === "neutro" ? 0.49 : 0.64, `Posse ${tel.possession.home}%–${tel.possession.away}% · cantos ${tel.corners.home}–${tel.corners.away}.`));
  }

  // #24 auto-live-clinical-finishing
  if (!fc || !tel?.hasShotsOnTarget || !tel.shotsOnTarget || fc.minute < 15) {
    votes.push(waitingVote("auto-live-clinical-finishing", "Eficácia Clínica vs Desperdício Live", "Ritmo live", "Requer enquadramento após 15'."));
  } else {
    const hConv = tel.shotsOnTarget.home > 0 ? fc.score.home / tel.shotsOnTarget.home : 0;
    const aConv = tel.shotsOnTarget.away > 0 ? fc.score.away / tel.shotsOnTarget.away : 0;
    const sotGap = tel.shotsOnTarget.home - tel.shotsOnTarget.away;
    const vote = gateLiveVote(sotGap >= 3 && hConv >= aConv ? "1" : sotGap <= -3 && aConv >= hConv ? "2" : "neutro");
    votes.push(executedVote("auto-live-clinical-finishing", "Eficácia Clínica vs Desperdício Live", "Ritmo live", vote, vote === "neutro" ? 0.5 : 0.62, `Conversão enquadrada: ${(hConv * 100).toFixed(0)}% vs ${(aConv * 100).toFixed(0)}%.`));
  }

  // #25 auto-live-counterattack-threat
  if (!fc || !tel?.hasPossession || !tel.possession || !tel.hasShotsOnTarget || !tel.shotsOnTarget) {
    votes.push(waitingVote("auto-live-counterattack-threat", "Ameaça em Transição (Remates c/ Menor Posse)", "Ritmo live", "Requer posse e remates enquadrados."));
  } else {
    const hCounter = tel.possession.home <= 43 && tel.shotsOnTarget.home >= tel.shotsOnTarget.away + 2;
    const aCounter = tel.possession.away <= 43 && tel.shotsOnTarget.away >= tel.shotsOnTarget.home + 2;
    const vote = gateLiveVote(hCounter ? "1" : aCounter ? "2" : "neutro");
    votes.push(executedVote("auto-live-counterattack-threat", "Ameaça em Transição (Remates c/ Menor Posse)", "Ritmo live", vote, vote === "neutro" ? 0.5 : 0.61, hCounter || aCounter ? "Transição letal detetada mesmo com menor posse." : "Sem assimetria relevante de contra-ataque."));
  }

  // #26 auto-live-early-tempo-surge
  if (!fc || fc.minute < 15 || fc.minute > 40 || !tel?.hasTotalShots || !tel.totalShots) {
    votes.push(waitingVote("auto-live-early-tempo-surge", "Arranque Intenso Inicial (15'–35')", "Ritmo live", "Janela dedicada à fase inicial (15'–40')."));
  } else {
    const sGap = tel.totalShots.home - tel.totalShots.away;
    const vote = gateLiveVote(sGap >= 4 ? "1" : sGap <= -4 ? "2" : "neutro");
    votes.push(executedVote("auto-live-early-tempo-surge", "Arranque Intenso Inicial (15'–35')", "Ritmo live", vote, vote === "neutro" ? 0.49 : 0.61, `Pressão inicial ao min. ${fc.minute}': remates ${tel.totalShots.home}–${tel.totalShots.away}.`));
  }

  // #27 auto-live-second-half-pressure
  if (!fc || fc.minute < 50 || !fc.recentMomentum) {
    votes.push(waitingVote("auto-live-second-half-pressure", "Pressão Acumulada na 2.ª Parte", "Ritmo live", "Requer minuto ≥ 50 e janela de momentum ativa."));
  } else {
    const rm = fc.recentMomentum;
    const shotDiff = rm.deltaHomeShots - rm.deltaAwayShots;
    const vote = gateLiveVote(shotDiff >= 2 ? "1" : shotDiff <= -2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-second-half-pressure", "Pressão Acumulada na 2.ª Parte", "Ritmo live", vote, vote === "neutro" ? 0.5 : 0.65, `Fluxo 2.ª parte: ${rm.summary}`));
  }

  // #28 auto-live-redcard-man-advantage
  if (!fc || !tel?.hasRedCards || !tel.redCards) {
    votes.push(waitingVote("auto-live-redcard-man-advantage", "Assimetria Numérica (Expulsões)", "Ritmo live", "Sem registo de cartões vermelhos na telemetria."));
  } else {
    const rcDiff = tel.redCards.away - tel.redCards.home; // positive => away has more reds => home man advantage
    const vote = gateLiveVote(rcDiff >= 1 ? "1" : rcDiff <= -1 ? "2" : "neutro");
    votes.push(executedVote("auto-live-redcard-man-advantage", "Assimetria Numérica (Expulsões)", "Ritmo live", vote, vote === "neutro" ? 0.5 : clamp(0.68 + Math.abs(rcDiff) * 0.08, 0.68, 0.85), `Vermelhos: Casa ${tel.redCards.home} vs Fora ${tel.redCards.away}.`));
  }

  // #29 auto-live-keeper-workload
  if (!fc || !tel?.hasShotsOnTarget || !tel.shotsOnTarget) {
    votes.push(waitingVote("auto-live-keeper-workload", "Carga Defensiva & Defesa de Guarda-Redes", "Ritmo live", "Requer remates à baliza para medir carga no guarda-redes."));
  } else {
    const hSaves = Math.max(0, tel.shotsOnTarget.away - fc.score.away);
    const aSaves = Math.max(0, tel.shotsOnTarget.home - fc.score.home);
    const workDiff = aSaves - hSaves; // positive => away GK working harder => home creating danger
    const vote = gateLiveVote(workDiff >= 3 ? "1" : workDiff <= -3 ? "2" : "neutro");
    votes.push(executedVote("auto-live-keeper-workload", "Carga Defensiva & Defesa de Guarda-Redes", "Ritmo live", vote, vote === "neutro" ? 0.5 : 0.61, `Defesas implícitas: GR Casa ${hSaves} vs GR Fora ${aSaves}.`));
  }

  // +6 Modelo de golos
  // #30 auto-live-poisson-remaining-win
  if (!fc || !fc.remainingMarkets) {
    votes.push(waitingVote("auto-live-poisson-remaining-win", "Probabilidade Poisson do Tempo Restante", "Modelo de golos", "Sem matriz Poisson do tempo restante."));
  } else {
    const rm = fc.remainingMarkets;
    const topRest = rm.homeRestWin >= rm.drawRest && rm.homeRestWin >= rm.awayRestWin ? "1" : rm.awayRestWin >= rm.drawRest ? "2" : "X";
    const matchLeader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = gateLiveVote(topRest === matchLeader ? matchLeader : "neutro");
    votes.push(executedVote("auto-live-poisson-remaining-win", "Probabilidade Poisson do Tempo Restante", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away), 0.55, 0.88), `Tempo restante: Casa ${pct(rm.homeRestWin)} · Emp ${pct(rm.drawRest)} · Fora ${pct(rm.awayRestWin)}.`));
  }

  // #31 auto-live-clean-sheet-hold
  if (!fc || !fc.remainingMarkets) {
    votes.push(waitingVote("auto-live-clean-sheet-hold", "Resistência de Baliza Inviolada Restante", "Modelo de golos", "Sem probabilidades de golo restante por equipa."));
  } else {
    const rm = fc.remainingMarkets;
    const hZeroRest = 1 - rm.awayGoalRemaining;
    const aZeroRest = 1 - rm.homeGoalRemaining;
    const vote = gateLiveVote(
      scoreDiff >= 1 && hZeroRest >= 0.72
        ? "1"
        : scoreDiff <= -1 && aZeroRest >= 0.72
          ? "2"
          : "neutro"
    );
    votes.push(executedVote("auto-live-clean-sheet-hold", "Resistência de Baliza Inviolada Restante", "Modelo de golos", vote, vote === "neutro" ? 0.5 : clamp(Math.max(hZeroRest, aZeroRest), 0.62, 0.88), `Contenção restante: Casa ${pct(hZeroRest)} · Fora ${pct(aZeroRest)}.`));
  }

  // #32 auto-live-over15-rem-pace
  if (!fc || !fc.remainingMarkets) {
    votes.push(waitingVote("auto-live-over15-rem-pace", "Ritmo de Múltiplos Golos Restantes (+1,5)", "Modelo de golos", "Sem projeção +1,5 restante."));
  } else {
    const o15 = fc.remainingMarkets.over15Remaining;
    const remDiff = fc.remainingXg.home - fc.remainingXg.away;
    const vote = gateLiveVote(
      o15 >= 0.48 && Math.abs(remDiff) >= 0.45
        ? remDiff > 0 ? "1" : "2"
        : o15 <= 0.12 && scoreDiff === 0 && fc.minute >= 70
          ? "X"
          : "neutro"
    );
    votes.push(executedVote("auto-live-over15-rem-pace", "Ritmo de Múltiplos Golos Restantes (+1,5)", "Modelo de golos", vote, vote === "neutro" ? 0.49 : 0.62, `+1,5 restantes ${pct(o15)} · dif. xG rest. ${remDiff >= 0 ? "+" : ""}${remDiff.toFixed(2)}.`));
  }

  // #33 auto-live-draw-decay-clock
  if (!fc) {
    votes.push(waitingVote("auto-live-draw-decay-clock", "Decaimento Temporal do Empate ao Vivo", "Modelo de golos", "Sem probabilidade live."));
  } else {
    const vote = gateLiveVote(
      scoreDiff === 0 && fc.minute >= 68 && fc.probabilities.draw >= 0.42
        ? "X"
        : scoreDiff !== 0 && fc.minute >= 72 && fc.probabilities.draw <= 0.16
          ? scoreDiff > 0 ? "1" : "2"
          : "neutro"
    );
    votes.push(executedVote("auto-live-draw-decay-clock", "Decaimento Temporal do Empate ao Vivo", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(1 - fc.probabilities.draw * 0.4, 0.58, 0.88), `Empate atual ${pct(fc.probabilities.draw)} ao min. ${fc.minute}'.`));
  }

  // #34 auto-live-variance-band-margin
  if (!fc) {
    votes.push(waitingVote("auto-live-variance-band-margin", "Banda de Variância & Consolidação de Vantagem", "Modelo de golos", "Sem cálculo probabilístico live."));
  } else {
    const sorted = [fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away].sort((a, b) => b - a);
    const leadGap = sorted[0] - sorted[1];
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = gateLiveVote(leadGap >= 0.25 ? leader : "neutro");
    votes.push(executedVote("auto-live-variance-band-margin", "Banda de Variância & Consolidação de Vantagem", "Modelo de golos", vote, vote === "neutro" ? 0.46 : clamp(0.58 + leadGap * 0.45, 0.58, 0.9), `Margem de liderança live: +${(leadGap * 100).toFixed(1)} p.p.`));
  }

  // #35 auto-live-pre-live-convergence
  if (!fc) {
    votes.push(waitingVote("auto-live-pre-live-convergence", "Convergência Modelo Pré-Jogo × Tempo Real", "Modelo de golos", "Sem previsão live."));
  } else {
    const preTop = pick1X2(match.modelRaw.home, match.modelRaw.draw, match.modelRaw.away);
    const liveTop = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = gateLiveVote(preTop === liveTop && Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away) >= 0.48 ? liveTop : "neutro");
    votes.push(executedVote("auto-live-pre-live-convergence", "Convergência Modelo Pré-Jogo × Tempo Real", "Modelo de golos", vote, vote === "neutro" ? 0.48 : 0.66, `Pré (${preTop}) ${preTop === liveTop ? "converge com" : "diverge de"} Live (${liveTop}).`));
  }

  // +5 Tática e alinhamentos
  // #36 auto-live-formation-matchup
  if (!fc || (!detail?.lineups?.home && !detail?.lineups?.away)) {
    votes.push(waitingVote("auto-live-formation-matchup", "Estrutura Tática Em Campo ao Vivo", "Tática e alinhamentos", "Sem formações oficiais publicadas."));
  } else {
    const hf = formationAttackIndex(detail?.lineups.home?.formation);
    const af = formationAttackIndex(detail?.lineups.away?.formation);
    const diff = hf !== null && af !== null ? hf - af : 0;
    const vote = gateLiveVote(Math.abs(diff) >= 0.26 ? (diff > 0 ? "1" : "2") : "neutro");
    votes.push(executedVote("auto-live-formation-matchup", "Estrutura Tática Em Campo ao Vivo", "Tática e alinhamentos", vote, vote === "neutro" ? 0.5 : 0.59, `Formações: ${detail?.lineups.home?.formation ?? "—"} vs ${detail?.lineups.away?.formation ?? "—"}.`));
  }

  // #37 auto-live-fresh-legs-count
  if (!fc || (!hLineup && !aLineup)) {
    votes.push(waitingVote("auto-live-fresh-legs-count", "Renovação Física (Pernas Frescas em Campo)", "Tática e alinhamentos", "Sem dados de substituições."));
  } else {
    const hIn = [...(hLineup?.starters ?? []), ...(hLineup?.substitutes ?? [])].filter((p) => p.subbedIn).length;
    const aIn = [...(aLineup?.starters ?? []), ...(aLineup?.substitutes ?? [])].filter((p) => p.subbedIn).length;
    if (hIn === 0 && aIn === 0) {
      votes.push(waitingVote("auto-live-fresh-legs-count", "Renovação Física (Pernas Frescas em Campo)", "Tática e alinhamentos", "Ainda sem alterações físicas em campo."));
    } else {
      const diff = hIn - aIn;
      const vote = gateLiveVote(diff >= 2 ? "1" : diff <= -2 ? "2" : "neutro");
      votes.push(executedVote("auto-live-fresh-legs-count", "Renovação Física (Pernas Frescas em Campo)", "Tática e alinhamentos", vote, vote === "neutro" ? 0.5 : 0.58, `Refrescos em campo: Casa ${hIn} vs Fora ${aIn}.`));
    }
  }

  // #38 auto-live-game-state-park-bus
  if (!fc || fc.minute < 65 || Math.abs(scoreDiff) !== 1) {
    votes.push(waitingVote("auto-live-game-state-park-bus", "Bloco Baixo Defensivo em Vantagem", "Tática e alinhamentos", "Ativa após min. 65 com margem mínima de 1 golo."));
  } else {
    const leader: "1" | "2" = scoreDiff > 0 ? "1" : "2";
    const u05 = fc.remainingMarkets?.under05Remaining ?? 0.5;
    const vote = gateLiveVote(u05 >= 0.56 ? leader : "neutro");
    votes.push(executedVote("auto-live-game-state-park-bus", "Bloco Baixo Defensivo em Vantagem", "Tática e alinhamentos", vote, vote === "neutro" ? 0.49 : clamp(u05, 0.56, 0.84), `Vantagem mínima ao min. ${fc.minute}': retenção de baliza inviolada ${pct(u05)}.`));
  }

  // #39 auto-live-chasing-open-space
  if (!fc || fc.minute < 60 || Math.abs(scoreDiff) < 1) {
    votes.push(waitingVote("auto-live-chasing-open-space", "Espaço Aberto em Transição (Perseguidor)", "Tática e alinhamentos", "Ativa após min. 60 quando uma equipa persegue o resultado."));
  } else {
    const leader: "1" | "2" = scoreDiff > 0 ? "1" : "2";
    const leaderRemXg = scoreDiff > 0 ? fc.remainingXg.home : fc.remainingXg.away;
    const trailingRemXg = scoreDiff > 0 ? fc.remainingXg.away : fc.remainingXg.home;
    const counterEdge = leaderRemXg >= trailingRemXg * 0.9 && leaderRemXg >= 0.35;
    const vote = gateLiveVote(counterEdge ? leader : "neutro");
    votes.push(executedVote("auto-live-chasing-open-space", "Espaço Aberto em Transição (Perseguidor)", "Tática e alinhamentos", vote, vote === "neutro" ? 0.49 : 0.65, `Líder mantém ${leaderRemXg.toFixed(2)} xG em transição vs ${trailingRemXg.toFixed(2)}.`));
  }

  // #40 auto-live-discipline-card-trap
  if (!fc || (!fc.secondYellowRisk && !tel?.hasYellowCards)) {
    votes.push(waitingVote("auto-live-discipline-card-trap", "Armadilha Disciplinar & Risco de 2.º Amarelo", "Tática e alinhamentos", "Sem cartões ou risco de expulsão reportados."));
  } else {
    const hRisk = fc.secondYellowRisk?.home ?? tel?.yellowCards?.home ?? 0;
    const aRisk = fc.secondYellowRisk?.away ?? tel?.yellowCards?.away ?? 0;
    const diff = aRisk - hRisk;
    const vote = gateLiveVote(diff >= 2 ? "1" : diff <= -2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-discipline-card-trap", "Armadilha Disciplinar & Risco de 2.º Amarelo", "Tática e alinhamentos", vote, vote === "neutro" ? 0.5 : 0.62, `Pressão disciplinar: Casa ${hRisk} vs Fora ${aRisk} amarelados.`));
  }

  // +2 Jogadores e disponibilidade
  // #41 auto-live-goalscorer-on-pitch
  if (!fc || (!hLineup && !aLineup)) {
    votes.push(waitingVote("auto-live-goalscorer-on-pitch", "Presença de Finalizadores em Campo", "Jogadores e disponibilidade", "Requer onzes/suplentes publicados."));
  } else {
    const onPitchAtt = (l: TeamLineup | null | undefined) => {
      if (!l) return 0;
      const starters = l.starters.filter((p) => !p.subbedOut && /^(f|fw|st|cf|lw|rw|att|av)/i.test(p.position.trim())).length;
      const subIn = [...l.starters, ...l.substitutes].filter((p) => p.subbedIn && !p.subbedOut && /^(f|fw|st|cf|lw|rw|att|av)/i.test(p.position.trim())).length;
      return starters + subIn;
    };
    const gap = onPitchAtt(hLineup) - onPitchAtt(aLineup);
    const vote = gateLiveVote(gap >= 2 ? "1" : gap <= -2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-goalscorer-on-pitch", "Presença de Finalizadores em Campo", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.59, `Atacantes ativos em campo: ${onPitchAtt(hLineup)} vs ${onPitchAtt(aLineup)}.`));
  }

  // #42 auto-live-disciplinary-suspension-risk
  if (!fc || !fc.secondYellowRisk) {
    votes.push(waitingVote("auto-live-disciplinary-suspension-risk", "Risco de Inferioridade Numérica Iminente", "Jogadores e disponibilidade", "Sem contagem de jogadores sob 2.º amarelo."));
  } else {
    const hS = fc.secondYellowRisk.home;
    const aS = fc.secondYellowRisk.away;
    const vote = gateLiveVote(hS >= 3 && aS <= 1 ? "2" : aS >= 3 && hS <= 1 ? "1" : "neutro");
    votes.push(executedVote("auto-live-disciplinary-suspension-risk", "Risco de Inferioridade Numérica Iminente", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.6, `Risco 2.º amarelo: Casa ${hS} vs Fora ${aS}.`));
  }

  // +4 Risco e decisão
  // #43 auto-live-minute-maturity-gate
  if (!fc) {
    votes.push(waitingVote("auto-live-minute-maturity-gate", "Porta de Maturidade do Cronómetro Live", "Risco e decisão", "Sem cronómetro oficial."));
  } else {
    const mature = !isHardBlocked && fc.minute >= 20 && fc.minute < 89;
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const topP = Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = mature && topP >= 0.48 ? gateLiveVote(leader) : "neutro";
    votes.push(executedVote("auto-live-minute-maturity-gate", "Porta de Maturidade do Cronómetro Live", "Risco e decisão", vote, mature ? clamp(topP, 0.52, 0.86) : 0.42, `Minuto ${fc.minute}' (${mature ? "janela madura 20'–88'" : "variância elevada / fim de jogo"}).`));
  }

  // #44 auto-live-telemetry-completeness
  if (!fc || !tel) {
    votes.push(waitingVote("auto-live-telemetry-completeness", "Auditoria de Completude de Telemetria Live", "Risco e decisão", "Sem bloco de telemetria ao vivo."));
  } else {
    const signals = [tel.hasLiveXg, tel.hasShotsOnTarget, tel.hasTotalShots, tel.hasCorners, tel.hasPossession, tel.hasTimeline].filter(Boolean).length;
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const ok = !isHardBlocked && signals >= 3 && fc.minute < 90;
    votes.push(executedVote("auto-live-telemetry-completeness", "Auditoria de Completude de Telemetria Live", "Risco e decisão", ok ? gateLiveVote(leader) : "neutro", ok ? 0.63 : 0.43, `${signals}/6 sensores live ativos.`));
  }

  // #45 auto-live-anti-trap-comeback-veto
  if (!fc) {
    votes.push(waitingVote("auto-live-anti-trap-comeback-veto", "Veto Anti-Armadilha de Reviravolta Improvável", "Risco e decisão", "Sem estado de marcador ao vivo."));
  } else {
    const trailingImpossible = (scoreDiff <= -2 && fc.probabilities.home < 0.25) || (scoreDiff >= 2 && fc.probabilities.away < 0.25);
    const leader: "1" | "X" | "2" = scoreDiff > 0 ? "1" : scoreDiff < 0 ? "2" : "X";
    const vote = isHardBlocked || fc.minute >= 90 ? "neutro" : trailingImpossible ? gateLiveVote(leader) : "neutro";
    votes.push(executedVote("auto-live-anti-trap-comeback-veto", "Veto Anti-Armadilha de Reviravolta Improvável", "Risco e decisão", vote, trailingImpossible ? 0.78 : 0.5, trailingImpossible ? `Marcador ${fc.score.home}–${fc.score.away} veta sinais de reviravolta e confirma ${leader}.` : "Marcador ainda competitivo."));
  }

  // #46 auto-live-clock-desync-shield
  if (!fc) {
    votes.push(waitingVote("auto-live-clock-desync-shield", "Escudo de Integridade Cronómetro/VAR", "Risco e decisão", "Sem estado live."));
  } else {
    const clean = !fc.varFreezeAlert && fc.scoreReconciled !== false && fc.minute < 90;
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = clean && Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away) >= 0.52 ? gateLiveVote(leader) : "neutro";
    votes.push(executedVote("auto-live-clock-desync-shield", "Escudo de Integridade Cronómetro/VAR", "Risco e decisão", clean ? vote : "neutro", clean ? 0.64 : 0.35, clean ? "Relógio, VAR e timeline sincronizados." : "Alerta de VAR ou dessincronização — veto protetor ativo."));
  }

  // +2 Aprendizagem e validação
  // #47 auto-live-window-regime-check
  if (!fc) {
    votes.push(waitingVote("auto-live-window-regime-check", "Auditoria de Janela Temporal Live", "Aprendizagem e validação", "Sem minuto oficial."));
  } else {
    const winKey = fc.minute < 30 ? "0-29'" : fc.minute <= 45 ? "30-45'" : fc.minute < 65 ? "46-64'" : fc.minute < 80 ? "65-79'" : "80'+";
    const bias = learningState?.liveCategoryBias?.[winKey];
    const penalized = bias?.status === "penalizado";
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote = !isHardBlocked && !penalized && fc.minute < 90 && (fc.liveTrustScore ?? 50) >= 54 ? gateLiveVote(leader) : "neutro";
    votes.push(executedVote("auto-live-window-regime-check", "Auditoria de Janela Temporal Live", "Aprendizagem e validação", vote, penalized ? 0.41 : 0.61, `Janela ${winKey}${penalized ? " penalizada" : " validada"} na calibração live.`));
  }

  // #48 auto-live-prematch-bias-carryover
  if (!fc) {
    votes.push(waitingVote("auto-live-prematch-bias-carryover", "Transição de Calibração Pré-Jogo → Live", "Aprendizagem e validação", "Sem probabilidade live."));
  } else {
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const preBias = learningState?.leagueMarketBias?.[`${match.league}|${leader}`];
    const overconfident = preBias?.status === "sobreconfiante" && preBias.resolved >= 6;
    const vote = !isHardBlocked && !overconfident && fc.minute < 90 && Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away) >= 0.5 ? gateLiveVote(leader) : "neutro";
    votes.push(executedVote("auto-live-prematch-bias-carryover", "Transição de Calibração Pré-Jogo → Live", "Aprendizagem e validação", vote, overconfident ? 0.42 : 0.62, overconfident ? `Pré-jogo sobreconfiante em ${match.league} (${leader}): exige cautela ao vivo.` : `Transição pré→live saudável em ${match.league} (${leader}).`));
  }

  // ── Expansão +6 Especialistas Live Multi-Mercado (Total Live = 54) ───────

  // #49 auto-live-corners-velocity
  if (!fc || !tel?.hasCorners || !tel.corners || fc.minute < 10) {
    votes.push(waitingVote("auto-live-corners-velocity", "Cadência Real de Cantos Live", "Ritmo live", "Requer cantos ao vivo e ≥ 10' de jogo."));
  } else {
    const cDiff = tel.corners.home - tel.corners.away;
    const totalCorners = tel.corners.home + tel.corners.away;
    const cRate = totalCorners / Math.max(10, fc.minute);
    const vote = gateLiveVote(cDiff >= 3 ? "1" : cDiff <= -3 ? "2" : "neutro");
    const liveCornerTotal = livePropsForecast?.corners?.available ? livePropsForecast.corners.expectedTotal : null;
    votes.push(executedVote("auto-live-corners-velocity", "Cadência Real de Cantos Live", "Ritmo live", vote, vote === "neutro" ? 0.49 : clamp(0.55 + Math.abs(cDiff) * 0.04, 0.55, 0.82), `Cantos ${tel.corners.home}–${tel.corners.away} (${(cRate * 90).toFixed(1)}/90')${liveCornerTotal !== null ? ` · esp. ${liveCornerTotal.toFixed(1)}` : ""}.`));
  }

  // #50 auto-live-sot-conversion-gap
  if (!fc || !tel?.hasShotsOnTarget || !tel.shotsOnTarget) {
    votes.push(waitingVote("auto-live-sot-conversion-gap", "Qualidade & Eficiência de Remates Enquadrados", "Ritmo live", "Sem remates enquadrados ao vivo."));
  } else {
    const sotDiff = tel.shotsOnTarget.home - tel.shotsOnTarget.away;
    const vote = gateLiveVote(sotDiff >= 3 ? "1" : sotDiff <= -3 ? "2" : "neutro");
    votes.push(executedVote("auto-live-sot-conversion-gap", "Qualidade & Eficiência de Remates Enquadrados", "Ritmo live", vote, vote === "neutro" ? 0.49 : clamp(0.56 + Math.abs(sotDiff) * 0.04, 0.56, 0.85), `Remates enq. ${tel.shotsOnTarget.home}–${tel.shotsOnTarget.away}.`));
  }

  // #51 auto-live-handicap-margin-hold
  if (!fc || fc.minute < 20) {
    votes.push(waitingVote("auto-live-handicap-margin-hold", "Sustentação de Handicap & Margem Live", "Modelo de golos", "Requer ≥ 20' de jogo e modelo live."));
  } else {
    const remDiff = fc.remainingXg.home - fc.remainingXg.away;
    const vote = gateLiveVote(
      scoreDiff >= 1 && remDiff >= -0.25
        ? "1"
        : scoreDiff <= -1 && remDiff <= 0.25
          ? "2"
          : scoreDiff === 0 && Math.abs(remDiff) >= 0.45
            ? remDiff > 0 ? "1" : "2"
            : "neutro"
    );
    votes.push(executedVote("auto-live-handicap-margin-hold", "Sustentação de Handicap & Margem Live", "Modelo de golos", vote, vote === "neutro" ? 0.49 : 0.63, `Margem ${scoreDiff >= 0 ? "+" : ""}${scoreDiff} · xG restante dif. ${remDiff >= 0 ? "+" : ""}${remDiff.toFixed(2)}.`));
  }

  // #52 auto-live-cards-escalation
  if (!fc || (!tel?.hasFouls && !fc.secondYellowRisk)) {
    votes.push(waitingVote("auto-live-cards-escalation", "Escalada Disciplinar & Faltas em Direto", "Jogadores e disponibilidade", "Sem registo live de faltas nem amarelos."));
  } else {
    const hWarn = fc.secondYellowRisk?.home ?? 0;
    const aWarn = fc.secondYellowRisk?.away ?? 0;
    const wDiff = aWarn - hWarn;
    const vote = gateLiveVote(wDiff >= 2 ? "1" : wDiff <= -2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-cards-escalation", "Escalada Disciplinar & Faltas em Direto", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.59, `Amarelados em campo: ${hWarn} casa vs ${aWarn} fora.`));
  }

  // #53 auto-live-scorer-threat-active
  const liveScorerPlayers = livePropsForecast?.goalscorers?.players ?? [];
  if (!fc || !livePropsForecast?.goalscorers?.available || liveScorerPlayers.length === 0) {
    votes.push(waitingVote("auto-live-scorer-threat-active", "Ameaça Ativa dos Marcadores em Campo", "Jogadores e disponibilidade", "Sem dados ativos de marcadores no feed live."));
  } else {
    const topH = liveScorerPlayers.filter((c) => c.playerInfo?.side === "home")[0]?.probability ?? 0;
    const topA = liveScorerPlayers.filter((c) => c.playerInfo?.side === "away")[0]?.probability ?? 0;
    const gap = topH - topA;
    const vote = gateLiveVote(gap >= 0.14 ? "1" : gap <= -0.14 ? "2" : "neutro");
    votes.push(executedVote("auto-live-scorer-threat-active", "Ameaça Ativa dos Marcadores em Campo", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.6, `Top marcador ativo: ${liveScorerPlayers[0]?.selection ?? "—"} (${pct(liveScorerPlayers[0]?.probability ?? 0)}).`));
  }

  // #54 auto-live-agent-stats-gate
  if (!fc || !learningState || learningState.liveSettledCount < 4 || Object.keys(learningState.agentStats).length === 0) {
    votes.push(waitingVote("auto-live-agent-stats-gate", "Filtro Empírico por Taxa de Acerto Live dos Agentes", "Aprendizagem e validação", "Requer ≥ 4 sinais live liquidados com estatística por agente."));
  } else {
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const aligned = votes
      .filter((v) => v.status === "executed" && v.vote === leader)
      .map((v) => learningState.agentStats[`live:${v.id}`])
      .filter((st): st is NonNullable<typeof st> => Boolean(st && st.resolved >= 2));
    if (aligned.length === 0) {
      votes.push(executedVote("auto-live-agent-stats-gate", "Filtro Empírico por Taxa de Acerto Live dos Agentes", "Aprendizagem e validação", "neutro", 0.5, "Sem histórico live suficiente nos agentes concordantes."));
    } else {
      const avgHit = aligned.reduce((s, st) => s + st.hitRate, 0) / aligned.length;
      const veto = avgHit < 0.45;
      const endorse = !veto && avgHit >= 0.58 && aligned.length >= 2;
      votes.push(executedVote("auto-live-agent-stats-gate", "Filtro Empírico por Taxa de Acerto Live dos Agentes", "Aprendizagem e validação", veto ? "neutro" : endorse ? gateLiveVote(leader) : "neutro", veto ? 0.41 : endorse ? 0.68 : 0.5, `Histórico live dos concordantes (${aligned.length}): acerto ${(avgHit * 100).toFixed(0)}%.`));
    }
  }

  // ── Expansão +4 Especialistas Live Multi-Mercado (Total Live = 58) ───────

  // #55 auto-live-btts-remaining-window
  if (!fc || !fc.remainingMarkets) {
    votes.push(waitingVote("auto-live-btts-remaining-window", "Janela Restante de Ambas Marcam (BTTS Live)", "Modelo de golos", "Sem distribuição live para projetar BTTS restante."));
  } else {
    const bttsP = fc.remainingMarkets.bttsRemaining;
    const bothScored = fc.score.home > 0 && fc.score.away > 0;
    const vote = gateLiveVote(
      bothScored && scoreDiff === 0 && fc.minute >= 65
        ? "X"
        : bttsP >= 0.62 && fc.score.home > 0 && fc.score.away === 0 && fc.remainingXg.away >= 0.7
          ? "X"
          : "neutro"
    );
    votes.push(executedVote("auto-live-btts-remaining-window", "Janela Restante de Ambas Marcam (BTTS Live)", "Modelo de golos", vote, bothScored ? 0.64 : clamp(Math.max(bttsP, 1 - bttsP), 0.52, 0.8), `BTTS live ${bothScored ? "já verificado" : pct(bttsP)} · xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}.`));
  }

  // #56 auto-live-asian-handicap-cover
  if (!fc || isHardBlocked) {
    votes.push(waitingVote("auto-live-asian-handicap-cover", "Cobertura de Handicap Asiático (-0.5/+0.5) Live", "Modelo de golos", "Sem estado live reconciliado para projetar cobertura asiática."));
  } else {
    const projMargin = fc.projectedFinal.home - fc.projectedFinal.away;
    const vote = gateLiveVote(
      projMargin >= 0.75 && fc.probabilities.home >= 0.58
        ? "1"
        : projMargin <= -0.75 && fc.probabilities.away >= 0.58
          ? "2"
          : "neutro"
    );
    votes.push(executedVote("auto-live-asian-handicap-cover", "Cobertura de Handicap Asiático (-0.5/+0.5) Live", "Modelo de golos", vote, vote === "neutro" ? 0.49 : clamp(0.55 + Math.abs(projMargin) * 0.14, 0.55, 0.86), `Margem final projetada ${projMargin >= 0 ? "+" : ""}${projMargin.toFixed(2)} golos.`));
  }

  // #57 auto-live-corners-race-advantage
  if (!fc || !tel?.hasCorners || !tel.corners) {
    votes.push(waitingVote("auto-live-corners-race-advantage", "Corrida de Cantos & Pressão Territorial Live", "Ritmo live", "Sem contagem oficial de cantos ao vivo."));
  } else {
    const cDiff = tel.corners.home - tel.corners.away;
    const vote = gateLiveVote(cDiff >= 4 ? "1" : cDiff <= -4 ? "2" : "neutro");
    const cProj = livePropsForecast?.corners?.available ? livePropsForecast.corners.expectedTotal : null;
    votes.push(executedVote("auto-live-corners-race-advantage", "Corrida de Cantos & Pressão Territorial Live", "Ritmo live", vote, vote === "neutro" ? 0.49 : clamp(0.56 + Math.abs(cDiff) * 0.035, 0.56, 0.84), `Corrida de cantos ${tel.corners.home}–${tel.corners.away}${cProj !== null ? ` (proj. total ${cProj.toFixed(1)})` : ""}.`));
  }

  // #58 auto-live-cards-over-threshold
  if (!fc || (!livePropsForecast?.cards?.available && !tel?.hasFouls && !fc.secondYellowRisk)) {
    votes.push(waitingVote("auto-live-cards-over-threshold", "Limiar Projetado de Cartões ao Vivo", "Jogadores e disponibilidade", "Sem telemetria live de faltas/cartões disponível."));
  } else {
    const cardsExp = livePropsForecast?.cards?.expectedTotal ?? null;
    const hWarn = fc.secondYellowRisk?.home ?? 0;
    const aWarn = fc.secondYellowRisk?.away ?? 0;
    const highRiskEdge = aWarn - hWarn;
    const vote = gateLiveVote(highRiskEdge >= 2 ? "1" : highRiskEdge <= -2 ? "2" : "neutro");
    votes.push(executedVote("auto-live-cards-over-threshold", "Limiar Projetado de Cartões ao Vivo", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.61, `${cardsExp !== null ? `Cartões esp. ${cardsExp.toFixed(1)} · ` : ""}amarelados em campo ${hWarn}–${aWarn}.`));
  }

  return votes;
}
