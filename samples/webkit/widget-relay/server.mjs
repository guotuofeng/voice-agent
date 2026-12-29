// Copyright (c) Microsoft Corporation. All rights reserved.

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

async function readRelayUrl(configPath) {
  let config;
  try {
    config = await readFile(configPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return "";
    throw error;
  }
  const { relayUrl } = JSON.parse(config);
  if (typeof relayUrl !== "string") {
    throw new Error("config.json must contain a relayUrl string.");
  }
  return relayUrl.trim();
}

export function createWidgetRelayServer({
  configPath = new URL("config.json", import.meta.url),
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
      const [html, relayUrl] = await Promise.all([
        readFile(new URL("index.html", import.meta.url), "utf8"),
        readRelayUrl(configPath),
      ]);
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
  const host = process.env.HOST || "localhost";
  const port = Number(process.env.PORT || 3000);
  const server = createWidgetRelayServer();
  server.on("error", (error) => {
    console.error(`Relay example server failed: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    console.log(`Widget relay example running at http://${host}:${server.address().port}`);
  });
}
