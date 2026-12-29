// Copyright (c) Microsoft Corporation. All rights reserved.

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { createWidgetRelayServer } from "./server.mjs";

async function startServer(t, relayUrl) {
  const directory = await mkdtemp(join(tmpdir(), "widget-relay-"));
  const configPath = join(directory, "config.json");
  t.after(async () => {
    if (relayUrl !== undefined) await unlink(configPath);
    await rmdir(directory);
  });
  if (relayUrl !== undefined) {
    await writeFile(configPath, JSON.stringify({ relayUrl }));
  }
  const server = createWidgetRelayServer({ configPath });
  await once(server.listen(0, "127.0.0.1"), "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test("serves the widget with the configured relay URL and no raw config route", async (t) => {
  const relayUrl = "wss://relay.example.test/api/voice?label=<$&>";
  const url = await startServer(t, ` ${relayUrl} `);
  const response = await fetch(`${url}/index.html`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const html = await response.text();
  assert.match(html, /<foundry-voice-chat\b[^>]*\btransport="webrtc"/);
  const injected = html.match(/const injectedUrl = (".*");/)[1];
  assert.equal(JSON.parse(injected), relayUrl);
  assert.ok(!injected.includes("<"));

  const config = await fetch(`${url}/config.json`);
  assert.equal(config.status, 404);
  await config.text();
});

test("serves the page without a local config file", async (t) => {
  const url = await startServer(t);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /const injectedUrl = "";/);
  assert.match(html, /enter a relay URL above/);
});

test("starting a new call clears the previous call's events", async (t) => {
  const url = await startServer(t);
  const html = await (await fetch(url)).text();
  const [, script] = html.match(/<script>([\s\S]*?)<\/script>/);
  const widget = Object.assign(new EventTarget(), { getAttribute: () => null });
  const log = { textContent: "" };
  const elements = {
    "voice-widget": widget,
    "relay-url": new EventTarget(),
    "relay-protocol": new EventTarget(),
    "relay-structured-inputs": new EventTarget(),
    "event-log": log,
  };
  runInNewContext(script, {
    document: { getElementById: (id) => elements[id] },
    window: { location: { search: "" } },
    URLSearchParams,
  });

  widget.dispatchEvent(new Event("foundry-voice:call"));
  widget.dispatchEvent(new CustomEvent("foundry-voice:message", { detail: "First call" }));
  assert.match(log.textContent, /First call/);

  widget.dispatchEvent(new Event("foundry-voice:call"));
  assert.match(log.textContent, /^\[[^\]]+\] foundry-voice:call$/);

  widget.dispatchEvent(new CustomEvent("foundry-voice:message", { detail: "Second call" }));
  assert.match(log.textContent, /Second call/);
  assert.doesNotMatch(log.textContent, /First call/);
});
