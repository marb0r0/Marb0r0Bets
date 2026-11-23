#!/usr/bin/env node
/**
 * Surgical patches for App.tsx and DecisionScanner.tsx
 * - NotificationToggle in header
 * - notifyActionableTips when A+/A tips are journaled
 * - captureClosingFromMatches on scanner tick
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function patchApp() {
  const file = path.join(root, "src", "App.tsx");
  let src = fs.readFileSync(file, "utf8");
  let changed = false;

  if (!src.includes("NotificationToggle")) {
    const next = src.replace(
      'import { OfflineIndicator, PWAInstallButton } from "./components/PWAStatus";',
      'import { NotificationToggle, OfflineIndicator, PWAInstallButton } from "./components/PWAStatus";'
    );
    if (next === src) throw new Error("App import anchor not found");
    src = next;
    changed = true;
  }

  if (!src.includes("<NotificationToggle")) {
    const next = src.replace(
      "            <PWAInstallButton />",
      "            <NotificationToggle />\n            <PWAInstallButton />"
    );
    if (next === src) throw new Error("App PWAInstallButton anchor not found");
    src = next;
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(file, src);
    console.log("Patched App.tsx");
  } else {
    console.log("App.tsx already wired");
  }
}

function patchScanner() {
  const file = path.join(root, "src", "components", "DecisionScanner.tsx");
  let src = fs.readFileSync(file, "utf8");
  let changed = false;

  if (!src.includes('from "../lib/app-notifications"')) {
    const anchor = 'import type { ForecastRecord, SlipPick } from "../types";';
    if (!src.includes(anchor)) throw new Error("Scanner types import not found");
    src = src.replace(
      anchor,
      anchor +
        '\nimport { notifyActionableTips } from "../lib/app-notifications";\nimport { captureClosingFromMatches } from "../lib/closing-line";'
    );
    // captureEntryOdds may already be imported from closing-line - merge if needed
    if ((src.match(/from "\.\.\/lib\/closing-line"/g) || []).length > 1) {
      // collapse duplicate closing-line imports
      src = src.replace(
        /import \{ captureEntryOdds \} from "\.\.\/lib\/closing-line";\n/,
        ""
      );
      src = src.replace(
        'import { captureClosingFromMatches } from "../lib/closing-line";',
        'import { captureClosingFromMatches, captureEntryOdds } from "../lib/closing-line";'
      );
    }
    changed = true;
  }

  // Closing capture effect (once)
  if (!src.includes("captureClosingFromMatches")) {
    throw new Error("import of captureClosingFromMatches failed");
  }

  if (!src.includes("captureClosingFromMatches(window.localStorage")) {
    const marker =
      "  // Keep empirical league\u00d7market calibration table synchronized whenever ledger updates";
    const alt =
      "  // Keep empirical league×market calibration table synchronized whenever ledger updates";
    const effect = `
  useEffect(() => {
    if (typeof window === "undefined" || !matches.length) return;
    try {
      captureClosingFromMatches(window.localStorage, matches, { minutesBeforeKickoff: 20 });
    } catch {
      /* storage */
    }
  }, [matches, sessionTick]);
`;
    if (src.includes(marker)) {
      src = src.replace(marker, effect + "\n" + marker);
      changed = true;
    } else if (src.includes(alt)) {
      src = src.replace(alt, effect + "\n" + alt);
      changed = true;
    } else {
      // insert after first useEffect block ends - fallback after session listeners
      const hook =
        'window.removeEventListener("marb0ro:hydrated", sync);\n    };\n  }, []);';
      if (!src.includes(hook)) throw new Error("Scanner useEffect anchor not found for closing");
      src = src.replace(hook, hook + effect);
      changed = true;
    }
  }

  // notify on actionable tips
  if (!src.includes("notifyActionableTips(")) {
    const needle =
      "if ((item.grade === \"A+\" || item.grade === \"A\") && item.adjustedStakePct > 0) {\n          registerActionableTip(window.localStorage);\n          actionableAdded++;\n        }";
    if (!src.includes("registerActionableTip(window.localStorage)")) {
      throw new Error("registerActionableTip block not found");
    }
    // After the loop, when added > 0, also notify
    const after = `if (added > 0) {
      setJournalMsg(
        \`\${added} tip(s) registada(s) no diário\` +
          (actionableAdded ? \` · \${actionableAdded} slot(s) A+/A\` : "") +
          "."
      );`;
    const notifyBlock = `if (added > 0) {
      try {
        const actionableTips = ruled
          .filter((c) => (c.grade === "A+" || c.grade === "A") && c.adjustedStakePct > 0)
          .map((c) => ({
            match: c.match,
            selection: c.selection,
            grade: c.grade,
            odds: c.odds,
            matchId: c.matchId,
            market: c.market,
          }));
        notifyActionableTips(actionableTips, window.localStorage);
      } catch {
        /* notifications optional */
      }
      setJournalMsg(
        \`\${added} tip(s) registada(s) no diário\` +
          (actionableAdded ? \` · \${actionableAdded} slot(s) A+/A\` : "") +
          "."
      );`;
    if (!src.includes(after)) {
      // try without escaped template
      const soft = src.indexOf("tip(s) registada(s) no di");
      if (soft < 0) throw new Error("journal message block not found");
      // Find "if (added > 0)" before that
      const region = src.slice(Math.max(0, soft - 200), soft + 400);
      console.log("region preview", region.slice(0, 180));
      throw new Error("exact journal block mismatch");
    }
    src = src.replace(after, notifyBlock);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(file, src);
    console.log("Patched DecisionScanner.tsx");
  } else {
    console.log("DecisionScanner.tsx already wired");
  }
}

patchApp();
patchScanner();
console.log("wire-notify-closing done");
