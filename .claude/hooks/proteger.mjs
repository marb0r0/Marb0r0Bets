/** Impede editar ficheiros que não se escrevem à mão: chaves e registos de dependências. */
import { basename } from "node:path";

let text = "";
for await (const part of process.stdin) text += part;
const file = basename(JSON.parse(text || "{}").tool_input?.file_path ?? "");
if (file === "package-lock.json" || file === "bun.lock") {
  console.error("As dependências mudam-se com `bun install` ou `bun update`; o package-lock.json não se usa neste projeto.");
  process.exit(2);
}
if (/^\.env(\..+)?$/.test(file) && file !== ".env.example") {
  console.error("As chaves ficam nas variáveis da Vercel ou nos segredos do GitHub, não num ficheiro.");
  process.exit(2);
}
