#!/usr/bin/env node
/**
 * Liga o separador "1 a 1 milhão" na app:
 * - types.ts (Page)
 * - App.tsx (nav + import + render)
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
    must(
      src.includes('| "As minhas apostas";'),
      "types.ts: anchor Page union missing"
    );
    src = src.replace(
      '| "As minhas apostas";',
      '| "As minhas apostas"\n  | "1 a 1 milhão";'
    );
    fs.writeFileSync(typesFile, src);
    console.log("types.ts: Page +1 a 1 milhão");
  } else console.log("types.ts: already has Page");
}

// —— App.tsx ——
{
  let src = fs.readFileSync(appFile, "utf8");
  let changed = false;

  if (!src.includes('from "./components/Challenge1to1M"')) {
    must(src.includes('import SportsHub from "./components/SportsHub";'), "SportsHub import missing");
    src = src.replace(
      'import SportsHub from "./components/SportsHub";',
      'import SportsHub from "./components/SportsHub";\nimport Challenge1to1M from "./components/Challenge1to1M";'
    );
    changed = true;
  }

  // Icon: use Rocket if available, else Target already imported — inject Rocket into lucide import
  if (!src.includes("Rocket") && src.includes('from "lucide-react"')) {
    src = src.replace(
      /(\s+)(Target,)/,
      "$1Rocket,$1$2"
    );
    // fallback if pattern differed
    if (!src.includes("Rocket")) {
      src = src.replace(
        'from "lucide-react";',
        ',\n  Rocket,\n} from "lucide-react";'.replace(
          "},\n  Rocket,\n} from",
          "  Rocket,\n} from"
        )
      );
      // safer: add Rocket next to Trophy
      if (!src.includes("Rocket")) {
        src = src.replace("Trophy,", "Trophy,\n  Rocket,");
      }
    }
    changed = true;
  }

  // NAV group
  if (!src.includes('label: "1 a 1 milhão"')) {
    const navAnchor = `{ label: "As minhas apostas", icon: Wallet },`;
    must(src.includes(navAnchor), "NAV_GROUPS anchor missing");
    src = src.replace(
      navAnchor,
      `{ label: "As minhas apostas", icon: Wallet },\n      { label: "1 a 1 milhão", icon: Rocket },`
    );
    changed = true;
  }

  // Render block — place near SportsHub / Outras modalidades
  if (!src.includes("<Challenge1to1M")) {
    const candidates = [
      `        {page === "Outras modalidades" && (\n          <SportsHub dateOffset={dateOffset} slip={slip} togglePick={togglePick} />\n        )}`,
      `{page === "Outras modalidades" && (\n          <SportsHub`,
      `page === "Outras modalidades"`,
    ];
    let inserted = false;
    for (const a of candidates) {
      if (src.includes(a) && a.includes("<SportsHub")) {
        src = src.replace(
          a,
          a +
            `\n\n        {page === "1 a 1 milhão" && (\n          <Challenge1to1M dateOffset={dateOffset} />\n        )}`
        );
        inserted = true;
        changed = true;
        break;
      }
    }
    if (!inserted) {
      // generic: before closing main content or after last page ===
      const marker = `{page === "As minhas apostas"`;
      if (src.includes(marker)) {
        // find end of that block is hard; inject after SportsHub closing pattern
        const soft =
          "<SportsHub dateOffset={dateOffset} slip={slip} togglePick={togglePick} />";
        if (src.includes(soft)) {
          src = src.replace(
            soft,
            soft +
              `\n        )}\n\n        {page === "1 a 1 milhão" && (\n          <Challenge1to1M dateOffset={dateOffset} />`
          );
          // risk of double ); — only if structure was {page && ( <SportsHub /> )}
          changed = true;
          inserted = true;
          console.log("App.tsx: soft insert near SportsHub — verify parentheses");
        }
      }
      if (!inserted) {
        console.warn(
          "App.tsx: could not auto-insert <Challenge1to1M>. Add manually:\n" +
            '  {page === "1 a 1 milhão" && <Challenge1to1M dateOffset={dateOffset} />}'
        );
      }
    }
  }

  // Mobile nav "Mais" highlight
  if (
    src.includes('page === "As minhas apostas"') &&
    !src.includes('page === "1 a 1 milhão"')
  ) {
    src = src.replace(
      /page === "As minhas apostas"/g,
      'page === "As minhas apostas" ||\n            page === "1 a 1 milhão"'
    );
    // only in className conditions — may over-replace; acceptable
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(appFile, src);
    console.log("App.tsx: challenge tab wired");
  } else console.log("App.tsx: no changes needed");
}

console.log("wire-challenge-1m done");
