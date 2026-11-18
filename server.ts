import fs from "node:fs";
import path from "node:path";
import express from "express";
import type { Request, Response } from "express";
import cs2Handler from "./api/cs2.ts";
import multiSportHandler from "./api/multi-sport.ts";
import multiSportLiveHandler from "./api/multi-sport-live.ts";

const port = Number(process.env.PORT || 3000);
const host = "0.0.0.0";
const distDir = path.resolve(process.cwd(), "dist");
const isDev = process.env.NODE_ENV === "development";

async function startServer() {
  const app = express();

  app.all("/api/cs2", (req: Request, res: Response) => {
    void cs2Handler(req, res);
  });
  app.all("/api/multi-sport", (req: Request, res: Response) => {
    void multiSportHandler(req, res);
  });
  app.all("/api/multi-sport-live", (req: Request, res: Response) => {
    void multiSportLiveHandler(req, res);
  });

  if (isDev || !fs.existsSync(path.join(distDir, "index.html"))) {
    app.get("/@vite/client", (_req: Request, res: Response) => {
      res.type("application/javascript").send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay {}
`);
    });
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host,
        port,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(port, host, () => {
    console.log(`Marb0r0Bets server listening on http://${host}:${port}`);
  });
}

void startServer();
