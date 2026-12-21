import test from "node:test";
import assert from "node:assert/strict";
import {
  AiServiceError,
  GEMINI_MODEL,
  clearAiCache,
  runAiAnalysis,
  validateAiAnalyzeRequest,
} from "./ai.ts";

test("validateAiAnalyzeRequest rejects invalid tasks, shapes, and oversized contexts", () => {
  assert.throws(
    () => validateAiAnalyzeRequest(null),
    (err: unknown) => err instanceof AiServiceError && err.status === 400
  );
  assert.throws(
    () => validateAiAnalyzeRequest({ task: "unknown_task", context: { a: 1 } }),
    (err: unknown) => err instanceof AiServiceError && err.code === "invalid_task"
  );
  assert.throws(
    () => validateAiAnalyzeRequest({ task: "match_pre", context: [] }),
    (err: unknown) => err instanceof AiServiceError && err.code === "invalid_context"
  );
  assert.throws(
    () =>
      validateAiAnalyzeRequest({
        task: "match_pre",
        context: { huge: Array.from({ length: 40 }, () => "x".repeat(800)) },
      }),
    (err: unknown) => err instanceof AiServiceError && err.code === "payload_too_large"
  );
});

test("runAiAnalysis fails closed with 503 when GEMINI_API_KEY is missing", async () => {
  clearAiCache();
  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      () => runAiAnalysis({ task: "match_pre", context: { match: "Benfica vs Porto", probHome: 0.54 } }),
      (err: unknown) => err instanceof AiServiceError && err.status === 503 && err.code === "missing_gemini_api_key"
    );
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
  }
});

test("runAiAnalysis returns structured pt-PT payload, caches hits, and respects forceRefresh", async () => {
  clearAiCache();
  let calls = 0;
  const mockGenerate = async () => {
    calls += 1;
    return JSON.stringify({
      verdict: "favoravel",
      headline: "Leitura coerente com vantagem estatística casa",
      confidenceNote: "Base histórica sólida com acordo de mercado.",
      summary: "Os modelos convergem na solidez caseira com risco controlado.",
      tacticalInsights: ["Dixon-Coles superior a 55%", "Sem baixas críticas reportadas"],
      opportunities: [
        {
          market: "1X2",
          selection: "Vitória Casa",
          rationale: "Edge positivo de +4,2 p.p. face ao mercado justo.",
          caution: "Confirmar onzes 60 minutos antes do início.",
        },
      ],
      risks: ["Eventual rotação europeia a meio da semana."],
      bankrollGuidance: "Usar ¼-Kelly sem ultrapassar 2% da banca.",
      nextAction: "Validar odd final antes do registo no boletim.",
    });
  };

  const payload = {
    task: "match_pre",
    context: { match: "Benfica vs Porto", homeXg: 1.72, awayXg: 0.94 },
  };

  const first = await runAiAnalysis(payload, { generate: mockGenerate, sleep: async () => {} });
  assert.equal(calls, 1);
  assert.equal(first.cached, false);
  assert.equal(first.model, GEMINI_MODEL);
  assert.equal(first.verdict, "favoravel");
  assert.equal(first.opportunities.length, 1);

  const second = await runAiAnalysis(payload, { generate: mockGenerate, sleep: async () => {} });
  assert.equal(calls, 1);
  assert.equal(second.cached, true);

  const forced = await runAiAnalysis(
    { ...payload, forceRefresh: true },
    { generate: mockGenerate, sleep: async () => {} }
  );
  assert.equal(calls, 2);
  assert.equal(forced.cached, false);
});

test("runAiAnalysis retries transient 503 errors and maps 429 quota cleanly", async () => {
  clearAiCache();
  let attempts = 0;
  const flakyGenerate = async () => {
    attempts += 1;
    if (attempts === 1) {
      const err = new Error("503 Service Unavailable") as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    return JSON.stringify({
      verdict: "cautela",
      headline: "Cautela no mercado ao vivo",
      confidenceNote: "Telemetria parcial.",
      summary: "Ritmo moderado até nova atualização.",
      tacticalInsights: ["Amostra curta de remates enquadrados."],
      opportunities: [],
      risks: ["Latência de telemetria"],
      bankrollGuidance: "Aguardar próxima janela.",
      nextAction: "Reavaliar aos 60 minutos.",
    });
  };

  const recovered = await runAiAnalysis(
    { task: "match_live", context: { match: "Sporting vs Braga", minute: 38 } },
    { generate: flakyGenerate, sleep: async () => {} }
  );
  assert.equal(attempts, 2);
  assert.equal(recovered.verdict, "cautela");

  clearAiCache();
  await assert.rejects(
    () =>
      runAiAnalysis(
        { task: "scanner_portfolio", context: { count: 4 } },
        {
          generate: async () => {
            const err = new Error("RESOURCE_EXHAUSTED 429") as Error & { status?: number };
            err.status = 429;
            throw err;
          },
          sleep: async () => {},
        }
      ),
    (err: unknown) => err instanceof AiServiceError && err.status === 429 && err.code === "gemini_quota_exceeded"
  );
});

test("validateAiAnalyzeRequest and runAiAnalysis support new tasks and isolate cache by question", async () => {
  clearAiCache();

  assert.throws(
    () => validateAiAnalyzeRequest({ task: "team_scout", context: { team: "Benfica" }, question: 123 }),
    (err: unknown) => err instanceof AiServiceError && err.code === "invalid_question"
  );

  const validated = validateAiAnalyzeRequest({
    task: "simulator_scenario",
    context: { homeXg: 1.85, awayXg: 0.9 },
    question: "  Qual o risco no Mais de 2.5?  ",
  });
  assert.equal(validated.question, "Qual o risco no Mais de 2.5?");

  const prompts: string[] = [];
  const mockGenerate = async (prompt: string) => {
    prompts.push(prompt);
    return JSON.stringify({
      verdict: "cautela",
      headline: `Resposta ${prompts.length}`,
      confidenceNote: "Baseado nos parâmetros simulados.",
      summary: "Análise efetuada.",
      tacticalInsights: ["xG assimétrico favorável à equipa da casa."],
      opportunities: [],
      risks: ["Sensibilidade a eficácia de finalização."],
      bankrollGuidance: "Manter disciplina de banca.",
      nextAction: "Comparar com odds de abertura.",
    });
  };

  await runAiAnalysis(
    { task: "daily_postmortem", context: { settled: 14, won: 9, lost: 5 } },
    { generate: mockGenerate, sleep: async () => {} }
  );
  await runAiAnalysis(
    {
      task: "daily_postmortem",
      context: { settled: 14, won: 9, lost: 5 },
      question: "Porque falharam os jogos live?",
    },
    { generate: mockGenerate, sleep: async () => {} }
  );

  const slotsReq = validateAiAnalyzeRequest({
    task: "slots_strategy",
    context: {
      selectedSlot: { name: "Blood Suckers", rtp: 98.0, bonusProbPerSpin: 0.011 },
      budgetEur: 50,
      betPerSpinEur: 0.4,
    },
  });
  assert.equal(slotsReq.task, "slots_strategy");

  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /Porque falharam os jogos live\?/);
});

test("runAiAnalysis maps abort/timeout errors to 504 gemini_timeout", async () => {
  clearAiCache();
  await assert.rejects(
    () =>
      runAiAnalysis(
        { task: "match_live", context: { match: "Benfica vs Sporting", minute: 62 } },
        {
          generate: async () => {
            const err = new Error("This operation was aborted");
            err.name = "AbortError";
            throw err;
          },
          sleep: async () => {},
        }
      ),
    (err: unknown) => err instanceof AiServiceError && err.status === 504 && err.code === "gemini_timeout"
  );
});


