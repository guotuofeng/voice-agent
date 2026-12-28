// Copyright (c) Microsoft Corporation. All rights reserved.

import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import { createWidgetBackend } from "./server.mjs";

async function listen(server) {
  await once(server.listen(0, "127.0.0.1"), "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}

test("serves only the widget files and validates configuration", async (t) => {
  assert.throws(() => createWidgetBackend({}), /FOUNDRY_PROJECT_ENDPOINT/);
  assert.throws(() => createWidgetBackend({
    projectEndpoint: "http://example.test/project",
    agentName: "agent",
  }), /HTTPS/);
  assert.throws(() => createWidgetBackend({
    projectEndpoint: "https://example.test/project",
    agentName: "..",
  }), /agent name/);
  assert.throws(() => createWidgetBackend({
    projectEndpoint: "https://example.services.ai.azure.com/api/projects/demo",
    agentName: "agent",
    protocol: "unknown",
  }), /realtime or live/);
  assert.throws(() => createWidgetBackend({
    projectEndpoint: "https://example.services.ai.azure.com/api/projects/demo",
    agentName: "agent",
    foundryFeatures: "unexpected",
  }), /FOUNDRY_FEATURES/);
  const server = createWidgetBackend({
    projectEndpoint: "https://example.services.ai.azure.com/api/projects/project",
    agentName: "agent",
  });
  const url = await listen(server);
  t.after(() => close(server));

  const page = await fetch(url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<foundry-voice-chat/);
  const client = await fetch(`${url}/client.js`);
  assert.match(client.headers.get("content-type"), /^text\/javascript/);
  await client.text();
  assert.equal((await fetch(`${url}/api/dev-token`)).status, 404);
  assert.equal((await fetch(`${url}/server.mjs`)).status, 404);
  const config = await fetch(`${url}/api/config`);
  assert.deepEqual(await config.json(), { protocol: "realtime" });
});

test("keeps the token on the backend and relays an immediate SDP offer", { timeout: 10000 }, async (t) => {
  const upstreamServer = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await once(upstreamServer, "listening");
  const upstreamUrl = `ws://127.0.0.1:${upstreamServer.address().port}`;
  let upstreamRequest;
  const upstreamConnected = new Promise((resolve) => {
    upstreamServer.once("connection", (peer, request) => {
      upstreamRequest = request;
      peer.on("message", (data, binary) => peer.send(data, { binary }));
      resolve(peer);
    });
  });

  let requestedScope;
  let requestedUrl;
  const server = createWidgetBackend({
    projectEndpoint: "https://example.services.ai.azure.com/api/projects/project",
    agentName: "saved agent",
    credential: {
      async getToken(scope) {
        requestedScope = scope;
        await new Promise((resolve) => setTimeout(resolve, 50));
        return { token: "test-server-token" };
      },
    },
    connect(url, protocols, options) {
      requestedUrl = url;
      assert.equal(protocols, undefined);
      return new WebSocket(upstreamUrl, options);
    },
  });
  const url = await listen(server);
  const browser = new WebSocket(`${url.replace("http:", "ws:")}/voice?transport=webrtc`, {
    origin: url,
  });
  t.after(async () => {
    browser.terminate();
    for (const peer of upstreamServer.clients) peer.terminate();
    await Promise.all([close(server), close(upstreamServer)]);
  });
  browser.on("error", () => {});

  await once(browser, "open");
  const offer = JSON.stringify({ type: "rtc.call.sdp.create", sdp_offer: "test-sdp" });
  const reply = once(browser, "message");
  browser.send(offer);
  assert.equal((await reply)[0].toString(), offer);
  assert.equal(requestedScope, "https://ai.azure.com/.default");
  const target = new URL(requestedUrl);
  assert.equal(target.protocol, "wss:");
  assert.equal(target.pathname, "/api/projects/project/agents/saved%20agent/endpoint/protocols/voice");
  assert.equal(target.searchParams.get("api-version"), "v1");
  assert.equal(target.searchParams.get("transport"), "webrtc");
  assert.deepEqual(JSON.parse(target.searchParams.get("structured_inputs")), {
    display_name: "",
    user_context: "",
    client_language: "en-US",
    language_policy: "Follow the caller's spoken or requested language.",
    greeting_text: "Hello! How can I help you?",
  });
  await upstreamConnected;
  assert.equal(upstreamRequest.headers.authorization, "Bearer test-server-token");

  const closed = once(browser, "close");
  browser.close();
  await closed;
});

test("keeps the token on the backend and opens a Live WebRTC session", { timeout: 10000 }, async (t) => {
  const upstreamServer = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    handleProtocols(protocols) {
      return protocols.has("live") ? "live" : false;
    },
  });
  await once(upstreamServer, "listening");
  let upstreamRequest;
  const upstreamConnected = new Promise((resolve) => {
    upstreamServer.once("connection", (peer, request) => {
      upstreamRequest = request;
      resolve(peer);
    });
  });

  let requestedLookup;
  let requestedHeaders;
  let requestedProtocol;
  const server = createWidgetBackend({
    projectEndpoint: "https://example.services.ai.azure.com/api/projects/project",
    agentName: "live agent",
    protocol: "live",
    foundryFeatures: "VoiceAgents=V1Preview",
    credential: { async getToken() { return { token: "live-test-token" }; } },
    async fetchImpl(url, options) {
      requestedLookup = url;
      requestedHeaders = options.headers;
      return Response.json({ versions: { latest: { version: "7" } } });
    },
    connect(url, protocols, options) {
      requestedProtocol = protocols;
      const target = new URL(url);
      target.protocol = "ws:";
      target.hostname = "127.0.0.1";
      target.port = String(upstreamServer.address().port);
      return new WebSocket(target, protocols, options);
    },
  });
  const url = await listen(server);
  const browser = new WebSocket(`${url.replace("http:", "ws:")}/voice`, {
    origin: url,
  });
  t.after(async () => {
    browser.terminate();
    for (const peer of upstreamServer.clients) peer.terminate();
    await Promise.all([close(server), close(upstreamServer)]);
  });
  browser.on("error", () => {});

  await once(browser, "open");
  assert.deepEqual(requestedProtocol, ["live"]);
  assert.equal(
    new URL(requestedLookup).pathname,
    "/api/projects/project/agents/live%20agent",
  );
  assert.equal(requestedHeaders.Authorization, "Bearer live-test-token");
  const target = new URL(upstreamRequest.url, "http://localhost");
  assert.equal(
    target.pathname,
    "/api/projects/project/agents/live%20agent/endpoint/protocols/voice/live/sessions",
  );
  assert.equal(target.searchParams.get("api-version"), "v1");
  assert.equal(target.searchParams.get("x-agent-version-override"), "7");
  assert.equal(target.searchParams.get("store"), "false");
  assert.equal(target.searchParams.get("transport"), "webrtc");
  assert.deepEqual(JSON.parse(target.searchParams.get("structured_inputs")), {
    language_policy: "Follow the caller's spoken or requested language.",
    greeting_text: "Hello! How can I help you?",
  });
  assert.equal(upstreamRequest.headers.authorization, "Bearer live-test-token");
  assert.equal(upstreamRequest.headers["sec-websocket-protocol"], "live");
  assert.equal(upstreamRequest.headers["foundry-features"], "VoiceAgents=V1Preview");
});

test("rejects cross-origin WebSockets before requesting credentials", async (t) => {
  let requestedToken = false;
  const server = createWidgetBackend({
    projectEndpoint: "https://example.services.ai.azure.com/api/projects/project",
    agentName: "agent",
    credential: { async getToken() { requestedToken = true; return { token: "unused" }; } },
  });
  const url = await listen(server);
  t.after(() => close(server));
  const browser = new WebSocket(`${url.replace("http:", "ws:")}/voice`, {
    origin: "https://attacker.example",
  });
  browser.on("error", () => {});
  const [, response] = await once(browser, "unexpected-response");
  assert.equal(response.statusCode, 403);
  response.resume();
  browser.terminate();
  assert.equal(requestedToken, false);
});
