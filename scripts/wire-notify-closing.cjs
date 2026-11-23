#!/usr/bin/env node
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
    src = next; changed = true;
  }
  if (!src.includes("<NotificationToggle")) {
    const next = src.replace(
      "            <PWAInstallButton />",
      "            <NotificationToggle />\n            <PWAInstallButton />"
    );
    if (next === src) throw new Error("App PWAInstallButton anchor not found");
    src = next; changed = true;
  }
  if (changed) { fs.writeFileSync(file, src); console.log("Patched App.tsx"); }
  else console.log("App.tsx already wired");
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
      anchor + '\nimport { notifyActionableTips } from "../lib/app-notifications";'
    );
    changed = true;
  }

  if (!src.includes("captureClosingFromMatches")) {
    if (src.includes('import { captureEntryOdds } from "../lib/closing-line";')) {
      src = src.replace(
        'import { captureEntryOdds } from "../lib/closing-line";',
        'import { captureClosingFromMatches, captureEntryOdds } from "../lib/closing-line";'
      );
      changed = true;
    } else {
      throw new Error("closing-line import not found");
    }
  }

  if (!src.includes("captureClosingFromMatches(window.localStorage")) {
    const alt = "  // Keep empirical league\u00d7market calibration table synchronized whenever ledger updates";
    const effect = `\n  useEffect(() => {\n    if (typeof window === "undefined" || !matches.length) return;\n    try {\n      captureClosingFromMatches(window.localStorage, matches, { minutesBeforeKickoff: 20 });\n    } catch {\n      /* storage */\n    }\n  }, [matches, sessionTick]);\n`;
    if (src.includes(alt)) {
      src = src.replace(alt, effect + "\n" + alt);
      changed = true;
    } else {
      const hook = 'window.removeEventListener("marb0ro:hydrated", sync);\n    };\n  }, []);';
      if (!src.includes(hook)) throw new Error("Scanner useEffect anchor not found");
      src = src.replace(hook, hook + effect);
      changed = true;
    }
  }

  if (!src.includes("notifyActionableTips(")) {
    if (!src.includes("registerActionableTip(window.localStorage)")) {
      throw new Error("registerActionableTip block not found");
    }
    const marker = "if (added > 0) {";
    const soft = src.indexOf("tip(s) registada");
    if (soft < 0) throw new Error("journal msg not found");
    const blockStart = src.lastIndexOf("if (added > 0) {", soft);
    if (blockStart < 0) throw new Error("added block not found near journal");
    const inject = `if (added > 0) {\n      try {\n        const actionableTips = ruled\n          .filter((c) => (c.grade === "A+" || c.grade === "A") && c.adjustedStakePct > 0)\n          .map((c) => ({\n            match: c.match,\n            selection: c.selection,\n            grade: c.grade,\n            odds: c.odds,\n            matchId: c.matchId,\n            market: c.market,\n          }));\n        notifyActionableTips(actionableTips, window.localStorage);\n      } catch {\n        /* notifications optional */\n      }\n`;
    src = src.slice(0, blockStart) + inject + src.slice(blockStart + marker.length);
    changed = true;
  }

  if (changed) { fs.writeFileSync(file, src); console.log("Patched DecisionScanner.tsx"); }
  else console.log("DecisionScanner already wired");
}

patchApp();
patchScanner();
console.log("done");
