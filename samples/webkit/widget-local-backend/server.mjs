// Copyright (c) Microsoft Corporation. All rights reserved.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { DefaultAzureCredential } from "@azure/identity";
import { WebSocket, WebSocketServer } from "ws";

const HOST = "127.0.0.1";
const PORT = 3000;
const TOKEN_SCOPE = "https://ai.azure.com/.default";
const COMMON_STRUCTURED_INPUTS = {
  language_policy: "Follow the caller's spoken or requested language.",
  greeting_text: "Hello! How can I help you?",
};
const DEFAULT_STRUCTURED_INPUTS = {
  realtime: {
    display_name: "",
    user_context: "",
    client_language: "en-US",
    ...COMMON_STRUCTURED_INPUTS,
  },
  live: COMMON_STRUCTURED_INPUTS,
};
const files = new Map([
  ["/", ["public/index.html", "text/html"]],
  ["/client.js", ["public/client.js", "text/javascript"]],
]);

function createAgentWebSocketUrl(projectEndpoint, agentName, protocol, version) {
  const endpoint = new URL(projectEndpoint);
  endpoint.protocol = "wss:";
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/, "")}/agents/${encodeURIComponent(agentName)}/endpoint/protocols/voice`;
  if (protocol === "live") endpoint.pathname += "/live/sessions";
  endpoint.searchParams.set("api-version", "v1");
  endpoint.searchParams.set("transport", "webrtc");
  endpoint.searchParams.set(
    "structured_inputs",
    JSON.stringify(DEFAULT_STRUCTURED_INPUTS[protocol]),
  );
  if (protocol === "live") {
    if (!version) throw new Error("Live protocol requires a saved agent version.");
    endpoint.searchParams.set("x-agent-version-override", version);
    endpoint.searchParams.set("store", "false");
  }
  return endpoint;
}

async function getLatestAgentVersion(projectEndpoint, agentName, token, fetchImpl) {
  const url = new URL(projectEndpoint);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/agents/${encodeURIComponent(agentName)}`;
  url.searchParams.set("api-version", "v1");
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Agent lookup failed (HTTP ${response.status}). Check the project endpoint, agent name, and permissions.`);
  }
  const agent = await response.json();
  const version = agent?.versions?.latest?.version;
  if (typeof version !== "string" || !version.trim()) {
    throw new Error("The Foundry agent response does not contain a latest saved version.");
  }
  return version.trim();
}

function getHandshakeFailure(status, rawBody, token) {
  let detail = rawBody.trim();
  try {
    const body = JSON.parse(detail);
    detail =
      body?.error?.message ??
      body?.error?.code ??
      body?.message ??
      detail;
  } catch {
    // Keep the response text when Foundry does not return JSON.
  }
  if (token) detail = detail.replaceAll(token, "[redacted]");
  detail = detail.replace(/[\r\n\t]+/g, " ").slice(0, 1000);
  return `Foundry rejected the voice connection (HTTP ${status})${detail ? `: ${detail}` : "."}`;
}

export function createWidgetBackend({
  projectEndpoint,
  agentName,
  protocol = "realtime",
  foundryFeatures,
  credential = new DefaultAzureCredential(),
  connect = (url, protocols, options) => new WebSocket(url, protocols, options),
  fetchImpl = fetch,
}) {
  if (!projectEndpoint || !agentName?.trim()) {
    throw new Error("Set FOUNDRY_PROJECT_ENDPOINT and FOUNDRY_VOICE_AGENT_NAME.");
  }
  agentName = agentName.trim();
  if (agentName === "." || agentName === "..") {
    throw new Error("FOUNDRY_VOICE_AGENT_NAME must be a valid agent name.");
  }
  const projectUrl = new URL(projectEndpoint);
  if (
    projectUrl.protocol !== "https:" ||
    projectUrl.username ||
    projectUrl.password ||
    projectUrl.search ||
    projectUrl.hash ||
    !/^[\da-z-]+\.services\.ai\.azure\.com$/i.test(projectUrl.hostname) ||
    !/^\/api\/projects\/[^/]+\/?$/.test(projectUrl.pathname)
  ) {
    throw new Error("FOUNDRY_PROJECT_ENDPOINT must be an HTTPS Foundry project URL (https://<resource>.services.ai.azure.com/api/projects/<project>).");
  }
  if (protocol !== "realtime" && protocol !== "live") {
    throw new Error("FOUNDRY_VOICE_AGENT_PROTOCOL must be realtime or live.");
  }
  if (foundryFeatures !== undefined && foundryFeatures !== "VoiceAgents=V1Preview") {
    throw new Error("FOUNDRY_FEATURES must be VoiceAgents=V1Preview when set.");
  }

  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname === "/api/config" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      }).end(JSON.stringify({ protocol }));
      return;
    }
    const file = files.get(pathname);
    if (!file || (req.method !== "GET" && req.method !== "HEAD")) {
      res.writeHead(404).end("Not found");
      return;
    }
    try {
      const body = await readFile(new URL(file[0], import.meta.url));
      res.writeHead(200, {
        "Content-Type": `${file[1]}; charset=utf-8`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch (error) {
      console.error(`Unable to serve ${file[0]}: ${error.message}`);
      res.writeHead(500).end("Unable to read sample file");
    }
  });

  const browserSockets = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  server.on("upgrade", async (req, socket, head) => {
    const expectedHosts = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`];
    if (new URL(req.url, "http://localhost").pathname !== "/voice" ||
        !expectedHosts.includes(req.headers.host) ||
        req.headers.origin !== `http://${req.headers.host}`) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }

    let upstream;
    const stopUpstream = () => {
      if (upstream && upstream.readyState !== WebSocket.CLOSED) upstream.terminate();
    };
    socket.once("close", stopUpstream);
    socket.on("error", stopUpstream);

    let stage = "credentials";
    try {
      const token = await credential.getToken(TOKEN_SCOPE);
      if (!token?.token) throw new Error("DefaultAzureCredential returned no token.");
      if (socket.destroyed) return;

      stage = "connection";
      let version;
      if (protocol === "live") {
        version = await getLatestAgentVersion(
          projectUrl,
          agentName,
          token.token,
          fetchImpl,
        );
        if (socket.destroyed) return;
      }
      const upstreamUrl = createAgentWebSocketUrl(
        projectUrl,
        agentName,
        protocol,
        version,
      );
      upstream = connect(upstreamUrl.href, protocol === "live" ? ["live"] : undefined, {
        headers: {
          Authorization: `Bearer ${token.token}`,
          ...(foundryFeatures
            ? { "Foundry-Features": foundryFeatures }
            : {}),
        },
        handshakeTimeout: 20_000,
        maxPayload: 256 * 1024,
      });
      await new Promise((resolve, reject) => {
        upstream.once("open", resolve);
        upstream.once("error", reject);
        upstream.once("unexpected-response", (_request, response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk) => {
            if (body.length < 2048) body += chunk.slice(0, 2048 - body.length);
          });
          response.once("end", () =>
            reject(getHandshakeFailure(response.statusCode, body, token.token)),
          );
          response.once("error", () =>
            reject(getHandshakeFailure(response.statusCode, body, token.token)),
          );
        });
        upstream.once("close", () => reject(new Error("Foundry connection closed before opening.")));
      });
      if (socket.destroyed) {
        upstream.terminate();
        return;
      }

      browserSockets.handleUpgrade(req, socket, head, (browser) => {
        socket.removeListener("close", stopUpstream);
        socket.removeListener("error", stopUpstream);
        browser.on("error", () => upstream.terminate());
        upstream.on("error", () => browser.close(1011, "Voice agent connection failed"));
        browser.on("message", (data, binary) => {
          if (upstream.readyState === WebSocket.OPEN) upstream.send(data, { binary });
        });
        upstream.on("message", (data, binary) => {
          if (browser.readyState === WebSocket.OPEN) browser.send(data, { binary });
        });
        browser.once("close", () => upstream.close());
        upstream.once("close", () => browser.close());
      });
    } catch (error) {
      if (stage === "credentials") {
        console.error("Could not obtain an Azure credential. Run 'az login' or configure another DefaultAzureCredential source.");
      } else {
        console.error(error.message);
      }
      stopUpstream();
      if (!socket.destroyed) socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    }
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const server = createWidgetBackend({
      projectEndpoint: process.env.FOUNDRY_PROJECT_ENDPOINT,
      agentName: process.env.FOUNDRY_VOICE_AGENT_NAME,
      protocol: process.env.FOUNDRY_VOICE_AGENT_PROTOCOL || "realtime",
      foundryFeatures: process.env.FOUNDRY_FEATURES || undefined,
    });
    server.on("error", (error) => {
      console.error(`Backend server failed: ${error.message}`);
      process.exitCode = 1;
    });
    server.listen(PORT, HOST, () => {
      console.log(`Open http://${HOST}:${PORT}/`);
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
