// Copyright (c) Microsoft Corporation. All rights reserved.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

async function readDotEnv(envPath = new URL(".env", import.meta.url)) {
  try {
    return parseEnv(await readFile(envPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

export function createWidgetRelayServer({
  envPath = new URL(".env", import.meta.url),
  env = process.env,
} = {}) {
  return createServer(async (req, res) => {
    const pathname = req.url.split("?")[0];
    if (
      (pathname !== "/" && pathname !== "/index.html") ||
      (req.method !== "GET" && req.method !== "HEAD")
    ) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
      return;
    }

    try {
      const [html, dotEnv] = await Promise.all([
        readFile(new URL("index.html", import.meta.url), "utf8"),
        readDotEnv(envPath),
      ]);
      const relayUrl = (env.RELAY_URL || dotEnv.RELAY_URL || "").trim();
      const safeJson = JSON.stringify(relayUrl).replaceAll("<", "\\u003c");
      const page = html.replace('"__RELAY_URL__"', () => safeJson);
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      }).end(req.method === "HEAD" ? undefined : page);
    } catch (error) {
      console.error(`Unable to serve the relay example: ${error.message}`);
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" })
        .end("Unable to load the relay example. Check the server log.");
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const dotEnv = await readDotEnv();
  const host = process.env.HOST || dotEnv.HOST || "localhost";
  const port = Number(process.env.PORT || dotEnv.PORT || 3000);
  const server = createWidgetRelayServer();
  server.on("error", (error) => {
    console.error(`Relay example server failed: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    console.log(`Widget relay example running at http://${host}:${server.address().port}`);
  });
}
