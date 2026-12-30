// Copyright (c) Microsoft Corporation. All rights reserved.

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { parseEnv, promisify } from "node:util";

const HOST = "127.0.0.1";
const PORT = 5177;
const execFileAsync = promisify(execFile);
const CLIENT_ENV_KEYS = [
  "VITE_FOUNDRY_PROJECT_ENDPOINT",
  "VITE_FOUNDRY_AGENT_NAME",
  "VITE_FOUNDRY_TRANSPORT",
  "VITE_FOUNDRY_PROTOCOL",
  "VITE_FOUNDRY_STRUCTURED_INPUTS",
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

async function readOptionalEnvFile(fileUrl) {
  try {
    return parseEnv(await readFile(fileUrl, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
    return {};
  }
}

async function readClientEnv(envDir, env) {
  const baseDir =
    envDir instanceof URL
      ? envDir
      : pathToFileURL(
          envDir.endsWith("/") || envDir.endsWith("\\") ? envDir : `${envDir}/`,
        );
  const [dotEnv, localEnv] = await Promise.all([
    readOptionalEnvFile(new URL(".env", baseDir)),
    readOptionalEnvFile(new URL(".env.local", baseDir)),
  ]);
  return Object.fromEntries(
    CLIENT_ENV_KEYS.map((key) => [
      key,
      env[key] ?? localEnv[key] ?? dotEnv[key],
    ]),
  );
}

export function createWidgetServer({
  getToken = acquireAzureCliToken,
  envDir = new URL(".", import.meta.url),
  env = process.env,
} = {}) {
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
    if (pathname === "/api/config") {
      try {
        sendJson(res, 200, await readClientEnv(envDir, env));
      } catch (error) {
        console.error(`Failed to read .env configuration: ${error.code ?? error.name}`);
        sendJson(res, 500, { error: "Unable to read local .env configuration." });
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
