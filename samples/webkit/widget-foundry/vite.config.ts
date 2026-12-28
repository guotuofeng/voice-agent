// Copyright (c) Microsoft Corporation. All rights reserved.

import { execFile } from "node:child_process";
import type { IncomingMessage, ServerResponse } from "node:http";
import { promisify } from "node:util";
import { defineConfig, type Connect, type Plugin } from "vite";

const execFileAsync = promisify(execFile);
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: Record<string, unknown>,
): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

async function acquireAzureCliToken(): Promise<{
  accessToken: string;
  expiresOn?: string;
}> {
  const { stdout } = await execFileAsync(
    "az",
    [
      "account",
      "get-access-token",
      "--resource",
      "https://ai.azure.com",
      "--output",
      "json",
    ],
    {
      shell: process.platform === "win32",
      timeout: 20_000,
      windowsHide: true,
    },
  );
  const parsed = JSON.parse(stdout) as {
    accessToken?: unknown;
    expiresOn?: unknown;
  };
  const accessToken =
    typeof parsed?.accessToken === "string" ? parsed.accessToken.trim() : "";
  if (!accessToken) {
    throw new Error("Azure CLI returned an empty access token.");
  }
  return {
    accessToken,
    expiresOn:
      typeof parsed?.expiresOn === "string" ? parsed.expiresOn : undefined,
  };
}

function isAllowedLocalRequest(req: IncomingMessage): boolean {
  const remote = req.socket?.remoteAddress ?? "";
  if (!LOOPBACK_ADDRESSES.has(remote)) {
    return false;
  }
  const fetchSite = req.headers["sec-fetch-site"];
  if (fetchSite && fetchSite !== "same-origin") {
    return false;
  }
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function createAzureCliTokenMiddleware(): Connect.NextHandleFunction {
  return async (req, res, next) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname !== "/api/dev-token") {
      next();
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { error: `Use POST ${pathname}.` });
      return;
    }
    if (!isAllowedLocalRequest(req)) {
      sendJson(res, 403, { error: "Forbidden." });
      return;
    }

    try {
      const token = await acquireAzureCliToken();
      sendJson(res, 200, token);
    } catch {
      sendJson(res, 500, {
        error:
          "Failed to acquire an Azure CLI token for https://ai.azure.com. Run 'az login' and try again.",
      });
    }
  };
}

function azureCliTokenPlugin(): Plugin {
  const middleware = createAzureCliTokenMiddleware();
  return {
    name: "foundry-voice-az-cli-token",
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [azureCliTokenPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5177,
  },
  preview: {
    host: "127.0.0.1",
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
