import fs from "node:fs";
import path from "node:path";
import type { Server } from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import cs2Handler from "./api/cs2.ts";
import multiSportHandler from "./api/multi-sport.ts";
import multiSportLiveHandler from "./api/multi-sport-live.ts";

function readArg(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && process.argv[index + 1]) {
    return process.argv[index + 1];
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

const cliPort = readArg("--port");
const envPort = process.env.PORT;
const nginxPort = process.env.NGINX_PORT || "8080";
const fallbackPort = process.env.DEFAULT_APP_PORT || "3000";
const effectivePort = cliPort || (envPort && envPort !== nginxPort ? envPort : fallbackPort);
const parsedPort = Number(effectivePort);
const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
const host = readArg("--host") || process.env.HOST || "0.0.0.0";
const distDir = path.resolve(process.cwd(), "dist");
const isDev = process.env.NODE_ENV === "development";

const VITE_CLIENT_STUB = `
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
`;

async function startServer() {
  const app = express();
  const useViteDev = isDev || !fs.existsSync(path.join(distDir, "index.html"));

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, mode: useViteDev ? "development" : "production" });
  });

  app.all("/api/cs2", (req: Request, res: Response) => {
    void cs2Handler(req, res);
  });
  app.all("/api/multi-sport", (req: Request, res: Response) => {
    void multiSportHandler(req, res);
  });
  app.all("/api/multi-sport-live", (req: Request, res: Response) => {
    void multiSportLiveHandler(req, res);
  });

  let viteInstance: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  let vitePromise: Promise<{ middlewares: express.RequestHandler; close: () => Promise<void> }> | null = null;

  if (useViteDev) {
    app.get("/@vite/client", (_req: Request, res: Response) => {
      res.type("application/javascript").send(VITE_CLIENT_STUB);
    });

    vitePromise = import("vite")
      .then(({ createServer }) =>
        createServer({
          server: {
            middlewareMode: true,
            host,
            port,
            allowedHosts: true,
            hmr: false,
            ws: false,
          },
          appType: "spa",
        }),
      )
      .then((vite) => {
        viteInstance = vite;
        return vite;
      });

    vitePromise.catch((err) => {
      console.error("Failed to initialize Vite dev middleware:", err);
    });

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      try {
        const vite = viteInstance ?? (await vitePromise);
        if (!vite) {
          next();
          return;
        }
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const httpServer: Server = app.listen(port, host, () => {
    console.log(`Marb0r0Bets server listening on http://${host}:${port}`);
  });

  httpServer.on("error", (err) => {
    console.error(`Marb0r0Bets server error on ${host}:${port}:`, err);
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => process.exit(0), 2000);
    forceTimer.unref();

    Promise.resolve(viteInstance ? viteInstance.close() : undefined)
      .catch(() => undefined)
      .finally(() => {
        httpServer.close(() => {
          clearTimeout(forceTimer);
          process.exit(0);
        });
      });
  };

  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Fatal error starting Marb0r0Bets server:", err);
  process.exit(1);
});
