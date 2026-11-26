#!/usr/bin/env node
/**
 * Liga o separador "1 a 1 milhão" em types.ts + App.tsx (idempotente).
 * Executar: node scripts/wire-challenge-1m.cjs
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const typesFile = path.join(root, "src", "types.ts");
const appFile = path.join(root, "src", "App.tsx");

function must(cond, msg) {
  if (!cond) throw new Error(msg);
}

// —— types.ts ——
{
  let src = fs.readFileSync(typesFile, "utf8");
  if (!src.includes('"1 a 1 milhão"')) {
    must(src.includes('| "As minhas apostas"'), "types.ts: Page union anchor missing");
    if (src.includes('| "As minhas apostas";')) {
      src = src.replace('| "As minhas apostas";', '| "As minhas apostas"\n  | "1 a 1 milhão";');
    } else {
      src = src.replace('| "As minhas apostas"', '| "As minhas apostas"\n  | "1 a 1 milhão"');
    }
    fs.writeFileSync(typesFile, src);
    console.log("types.ts: Page +1 a 1 milhão");
  } else {
    console.log("types.ts: ok");
  }
}

// —— App.tsx ——
{
  let src = fs.readFileSync(appFile, "utf8");
  let changed = false;

  if (!src.includes("Challenge1to1M")) {
    must(src.includes('import SportsHub from "./components/SportsHub";'), "SportsHub import missing");
    src = src.replace(
      'import SportsHub from "./components/SportsHub";',
      'import SportsHub from "./components/SportsHub";\nimport Challenge1to1M from "./components/Challenge1to1M";'
    );
    changed = true;
    console.log("App.tsx: import Challenge1to1M");
  }

  if (!src.includes("Rocket")) {
    if (src.includes("Trophy,")) {
      src = src.replace("Trophy,", "Trophy,\n  Rocket,");
      changed = true;
      console.log("App.tsx: Rocket icon");
    } else if (src.includes("Wallet,")) {
      src = src.replace("Wallet,", "Wallet,\n  Rocket,");
      changed = true;
    } else {
      throw new Error("Cannot inject Rocket into lucide import");
    }
  }

  if (!src.includes('label: "1 a 1 milhão"')) {
    const anchors = [
      '{ label: "As minhas apostas", icon: Wallet },',
      '{ label: "As minhas apostas", icon: Wallet }',
    ];
    let done = false;
    for (const a of anchors) {
      if (src.includes(a)) {
        src = src.replace(
          a,
          a.endsWith(",")
            ? a + '\n      { label: "1 a 1 milhão", icon: Rocket },'
            : a + ',\n      { label: "1 a 1 milhão", icon: Rocket }'
        );
        done = true;
        changed = true;
        console.log("App.tsx: NAV item");
        break;
      }
    }
    must(done, "NAV_GROUPS anchor for As minhas apostas missing");
  }

  if (!src.includes("<Challenge1to1M")) {
    const patterns = [
      {
        find: "{page === \"Outras modalidades\" && (",
        // insert a sibling block after the whole SportsHub conditional is fragile;
        // instead inject right before As minhas apostas page block if present
      },
    ];

    // Strategy: after first occurrence of SportsHub component usage, close and add new page
    const sportsUsage = src.indexOf("<SportsHub");
    must(sportsUsage >= 0, "<SportsHub usage not found");

    // Find end of that JSX expression: look for "/>" or "></SportsHub>" then closing )}
    const afterSports = src.slice(sportsUsage);
    const closeSelf = afterSports.indexOf("/>");
    const closeTag = afterSports.indexOf("</SportsHub>");
    let insertAt = -1;
    if (closeSelf >= 0 && (closeTag < 0 || closeSelf < closeTag)) {
      insertAt = sportsUsage + closeSelf + 2;
    } else if (closeTag >= 0) {
      insertAt = sportsUsage + closeTag + "</SportsHub>".length;
    }
    must(insertAt > 0, "Could not find end of SportsHub JSX");

    // Skip whitespace and optional )}
    let tail = src.slice(insertAt);
    const m = tail.match(/^\s*\)\s*\}/);
    if (m) insertAt += m[0].length;

    const block = `\n\n        {page === "1 a 1 milhão" && (\n          <Challenge1to1M dateOffset={dateOffset} />\n        )}`;
    src = src.slice(0, insertAt) + block + src.slice(insertAt);
    changed = true;
    console.log("App.tsx: render Challenge1to1M");
  }

  // Highlight in mobile "Mais" menu className conditions
  if (src.includes('page === "As minhas apostas"') && !src.includes('page === "1 a 1 milhão"')) {
    // Only replace in mobile nav className ternary — limit to one safe pattern
    const mobilePat =
      'page === "As minhas apostas"\n              ? "mobile-nav-btn active"';
    if (src.includes('page === "Outras modalidades"') && src.includes("mobile-nav-btn")) {
      src = src.replace(
        /page === "As minhas apostas"/g,
        'page === "As minhas apostas" || page === "1 a 1 milhão"'
      );
      changed = true;
      console.log("App.tsx: mobile nav highlight");
    }
  }

  if (changed) {
    fs.writeFileSync(appFile, src);
    console.log("App.tsx written");
  } else {
    console.log("App.tsx already wired");
  }
}

console.log("wire-challenge-1m: done");
