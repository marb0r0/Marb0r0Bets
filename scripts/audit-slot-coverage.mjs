#!/usr/bin/env node
/**
 * Fase 1 & 2: Auditoria de cobertura do catálogo Betclic PT face à base pública
 * slreport/slot-database (Hugging Face, CC-BY-4.0, 5.669 slots, sem API key).
 *
 * Uso: node --experimental-strip-types scripts/audit-slot-coverage.mjs [limite]
 */
import { BETCLIC_PT_SLOTS } from "../src/lib/betclic-slots.ts";
import {
  matchSlotMetadata,
  normalizeSlotName,
  toSlotSlug,
} from "../src/lib/slot-enrichment.ts";

const limitArg = Number(process.argv[2]);
const targets =
  Number.isFinite(limitArg) && limitArg > 0
    ? BETCLIC_PT_SLOTS.slice(0, Math.floor(limitArg))
    : BETCLIC_PT_SLOTS;

async function lookupOne(slot) {
  const url =
    `https://datasets-server.huggingface.co/search?dataset=slreport%2Fslot-database` +
    `&config=default&split=train&query=${encodeURIComponent(slot.name)}&length=15`;
  try {
    const resp = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) return { slot, status: "http_error", code: resp.status };
    const data = await resp.json();
    const candidates = (Array.isArray(data?.rows) ? data.rows : [])
      .map((item) => item?.row)
      .filter((r) => r && typeof r.name === "string")
      .map((r) => ({
        name: r.name,
        slug: toSlotSlug(r.name),
        provider: r.provider ?? null,
        rtp: typeof r.rtp === "number" ? r.rtp : null,
        volatility: r.volatility ?? null,
        maxWin: typeof r.max_win === "number" ? r.max_win : null,
        hitFrequencyPct: typeof r.hit_frequency === "number" ? r.hit_frequency : null,
        hasBonusBuy: typeof r.has_bonus_buy === "boolean" ? r.has_bonus_buy : null,
        source: "slreport/slot-database (Hugging Face)",
      }));
    const match = matchSlotMetadata(slot.name, slot.provider, candidates, 0.62);
    return { slot, status: match.matchType, match };
  } catch (err) {
    return { slot, status: "network_error", error: err instanceof Error ? err.message : String(err) };
  }
}

async function lookupWithRetry(slot) {
  const first = await lookupOne(slot);
  if (first.status !== "network_error" && first.status !== "http_error") return first;
  await new Promise((r) => setTimeout(r, 400));
  return lookupOne(slot);
}

const results = [];
const concurrency = 2;
for (let i = 0; i < targets.length; i += concurrency) {
  const chunk = targets.slice(i, i + concurrency);
  const res = await Promise.all(chunk.map(lookupWithRetry));
  results.push(...res);
}

const counts = { exact: 0, fuzzy: 0, none: 0, http_error: 0, network_error: 0 };
const byProvider = {};
const missing = [];

for (const r of results) {
  counts[r.status] = (counts[r.status] ?? 0) + 1;
  const prov = r.slot.provider;
  if (!byProvider[prov]) byProvider[prov] = { total: 0, matched: 0 };
  byProvider[prov].total += 1;
  if (r.status === "exact" || r.status === "fuzzy") {
    byProvider[prov].matched += 1;
  } else {
    missing.push({ name: r.slot.name, normalized: normalizeSlotName(r.slot.name), provider: prov, status: r.status });
  }
}

const matched = counts.exact + counts.fuzzy;
const pct = targets.length ? ((matched / targets.length) * 100).toFixed(1) : "0.0";
console.log(`Cobertura Betclic PT vs slreport/slot-database: ${matched}/${targets.length} (${pct}%)`);
console.log("Resumo:", JSON.stringify(counts));
console.log("Por provedor:", JSON.stringify(byProvider, null, 2));
if (missing.length) {
  console.log("Sem correspondência (amostra até 20):", JSON.stringify(missing.slice(0, 20), null, 2));
}
