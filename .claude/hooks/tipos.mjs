/** Depois de mudar um ficheiro de TypeScript, mostra logo os erros de tipos. */
import { spawnSync } from "node:child_process";

let text = "";
for await (const part of process.stdin) text += part;
if (/\.tsx?$/.test(JSON.parse(text || "{}").tool_input?.file_path ?? "")) {
  const errors = ["tsconfig.json", "tsconfig.server.json"].flatMap((config) => {
    const run = spawnSync("npx", ["tsc", "--noEmit", "-p", config], { cwd: process.env.CLAUDE_PROJECT_DIR ?? process.cwd(), encoding: "utf8" });
    return run.status ? run.stdout.split("\n").filter((line) => line.includes("error TS")) : [];
  });
  if (errors.length) { console.error([...new Set(errors)].slice(0, 20).join("\n")); process.exit(2); }
}
