#!/usr/bin/env node
/** Patch App.tsx: closing tick + goal notify */
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");
const file = path.join(root, "src", "App.tsx");
let src = fs.readFileSync(file, "utf8");
let changed = false;

if (!src.includes("live-side-effects")) {
  const anchor = 'import { autoSettleTipsFromMatches } from "./lib/auto-settle";';
  if (!src.includes(anchor)) throw new Error("auto-settle import not found");
  src = src.replace(
    anchor,
    anchor +
      '\nimport { notifyGoalEvent, runClosingCaptureTick } from "./lib/live-side-effects";'
  );
  changed = true;
}

// After setBoard in live poll success path, or after matches assignment effect
if (!src.includes("runClosingCaptureTick(")) {
  const hook = "  useEffect(() => {\n    liveMatchesRef.current = matches;\n  }, [matches]);";
  if (!src.includes(hook)) throw new Error("liveMatchesRef effect not found");
  const extra = `  useEffect(() => {\n    liveMatchesRef.current = matches;\n  }, [matches]);\n\n  useEffect(() => {\n    if (typeof window === "undefined" || !matches.length) return;\n    runClosingCaptureTick(window.localStorage, matches, { minutesBeforeKickoff: 20 });\n  }, [matches]);`;
  src = src.replace(hook, extra);
  changed = true;
}

if (!src.includes("notifyGoalEvent(")) {
  const needle =
    "setGoalAlerts((items) => [\n            ...items,\n            {\n              id,\n              match: `${fresh.home} vs ${fresh.away}`,\n              team,\n              score: `${fresh.homeScore} – ${fresh.awayScore}`,\n            },\n          ]);";
  if (!src.includes("setGoalAlerts((items) => [")) {
    throw new Error("setGoalAlerts block not found");
  }
  // inject after setGoalAlerts block - find score line and add notify after timeout setup is complex
  // simpler: after setHighlightedTeams for goal
  const marker =
    "setGoalAlerts((items) => [\n            ...items,\n            {\n              id,\n              match: `${fresh.home} vs ${fresh.away}`,\n              team,\n              score: `${fresh.homeScore} – ${fresh.awayScore}`,\n            },\n          ]);";
  if (src.includes(marker)) {
    src = src.replace(
      marker,
      marker +
        '\n          notifyGoalEvent(window.localStorage, {\n            matchId: fresh.id,\n            match: `${fresh.home} vs ${fresh.away}`,\n            team,\n            score: `${fresh.homeScore} – ${fresh.awayScore}`,\n          });'
    );
    changed = true;
  } else {
    // softer match
    const soft = "score: `${fresh.homeScore} – ${fresh.awayScore}`,";
    const idx = src.indexOf(soft);
    if (idx < 0) throw new Error("goal score line not found");
    // find end of setGoalAlerts call after this
    const end = src.indexOf("]);", idx);
    if (end < 0) throw new Error("setGoalAlerts end not found");
    const insertAt = end + 3;
    const inject =
      "\n          notifyGoalEvent(window.localStorage, {\n            matchId: fresh.id,\n            match: `${fresh.home} vs ${fresh.away}`,\n            team,\n            score: `${fresh.homeScore} – ${fresh.awayScore}`,\n          });";
    src = src.slice(0, insertAt) + inject + src.slice(insertAt);
    changed = true;
  }
}

if (changed) {
  fs.writeFileSync(file, src);
  console.log("Patched App.tsx live side-effects");
} else {
  console.log("App.tsx already has live side-effects");
}
