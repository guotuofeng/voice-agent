// Copyright (c) Microsoft Corporation. All rights reserved.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { parseEnv, promisify } from "node:util";

const HOST = "127.0.0.1";
const PORT = 5177;
const execFileAsync = promisify(execFile);
const ENTRA_DEFAULTS = [
  "VITE_ENTRA_CLIENT_ID",
  "VITE_ENTRA_TENANT_ID",
  "VITE_ENTRA_REDIRECT_URI",
];
const FILES = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/src/styles.css", "src/styles.css"],
  ["/src/main.mjs", "src/main.mjs"],
  ["/src/devToken.mjs", "src/devToken.mjs"],
  ["/src/foundryConfig.mjs", "src/foundryConfig.mjs"],
  ["/src/msalAuth.mjs", "src/msalAuth.mjs"],
  ["/config.json", "public/config.json"],
  ["/config.example.json", "public/config.example.json"],
]);
const CONTENT_TYPES = {
  css: "text/css",
  html: "text/html",
  json: "application/json",
  mjs: "text/javascript",
};

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, {
    ...headers,
    "Content-Type": `${type}; charset=utf-8`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function sendJson(res, status, body, headers) {
  send(res, status, "application/json", JSON.stringify(body), headers);
}

async function acquireAzureCliToken() {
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
  const parsed = JSON.parse(stdout);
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

async function readEntraDefaults() {
  let localEnv = {};
  try {
    localEnv = parseEnv(await readFile(new URL(".env.local", import.meta.url), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }
  return Object.fromEntries(
    ENTRA_DEFAULTS.map((key) => [key, process.env[key] ?? localEnv[key]]),
  );
}

export function createWidgetServer({ getToken = acquireAzureCliToken } = {}) {
  return createServer(async (req, res) => {
    const host = req.headers.host?.toLowerCase();
    const port = req.socket.localPort;
    if (
      req.socket.remoteAddress !== HOST ||
      (host !== `${HOST}:${port}` && host !== `localhost:${port}`)
    ) {
      sendJson(res, 403, { error: "Forbidden." });
      return;
    }

    let pathname;
    try {
      pathname = new URL(req.url, `http://${HOST}`).pathname;
    } catch (error) {
      if (error.code !== "ERR_INVALID_URL") {
        throw error;
      }
      sendJson(res, 400, { error: "Invalid request URL." });
      return;
    }

    if (pathname === "/api/dev-token") {
      if (req.method !== "POST") {
        sendJson(res, 405, { error: `Use POST ${pathname}.` }, { Allow: "POST" });
        return;
      }
      const origin = req.headers.origin;
      const fetchSite = req.headers["sec-fetch-site"];
      if (
        (origin && origin !== `http://${host}`) ||
        (fetchSite && fetchSite !== "same-origin")
      ) {
        sendJson(res, 403, { error: "Forbidden." });
        return;
      }
      try {
        sendJson(res, 200, await getToken());
      } catch {
        sendJson(res, 500, {
          error: "Failed to acquire an Azure CLI token for https://ai.azure.com. Run 'az login' and try again.",
        });
      }
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendJson(res, 405, { error: "Use GET or HEAD." }, { Allow: "GET, HEAD" });
      return;
    }
    if (pathname === "/api/entra-defaults") {
      try {
        sendJson(res, 200, await readEntraDefaults());
      } catch (error) {
        console.error(`Failed to read Entra defaults: ${error.code ?? error.name}`);
        sendJson(res, 500, { error: "Unable to read local Entra defaults." });
      }
      return;
    }
    const file = FILES.get(pathname);
    if (!file) {
      sendJson(res, 404, { error: "Not found." });
      return;
    }
    try {
      const content = await readFile(new URL(file, import.meta.url));
      send(
        res,
        200,
        CONTENT_TYPES[file.split(".").at(-1)],
        req.method === "HEAD" ? undefined : content,
      );
    } catch (error) {
      if (error.code === "ENOENT" && file === "public/config.json") {
        sendJson(res, 404, { error: "Copy public/config.example.json to public/config.json." });
        return;
      }
      console.error(`Failed to serve ${file}: ${error.code ?? error.name}`);
      sendJson(res, 500, { error: "Unable to read sample file." });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = createWidgetServer();
  server.on("error", (error) => {
    console.error(`Foundry voice widget server failed: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(PORT, HOST, () => {
    console.log(`Foundry voice widget: http://${HOST}:${PORT}/`);
  });
}
