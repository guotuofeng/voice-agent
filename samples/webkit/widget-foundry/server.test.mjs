// Copyright (c) Microsoft Corporation. All rights reserved.

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createWidgetServer } from "./server.mjs";

async function startServer(t, options) {
  const server = createWidgetServer(options);
  await once(server.listen(0, "127.0.0.1"), "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test("serves the browser modules and .env config without exposing local files", async (t) => {
  const envDir = await mkdtemp(join(tmpdir(), "widget-foundry-"));
  t.after(() => rm(envDir, { recursive: true, force: true }));
  await writeFile(
    join(envDir, ".env"),
    [
      "VITE_FOUNDRY_PROJECT_ENDPOINT=https://res.services.ai.azure.com/api/projects/proj",
      "VITE_FOUNDRY_AGENT_NAME=from-dot-env",
      "VITE_FOUNDRY_TRANSPORT=webrtc",
      "SECRET_KEY=do-not-expose",
    ].join("\n"),
  );
  await writeFile(
    join(envDir, ".env.local"),
    "VITE_FOUNDRY_AGENT_NAME=from-dot-env-local\nVITE_ENTRA_CLIENT_ID=client-123\n",
  );

  const url = await startServer(t, {
    envDir,
    env: { VITE_FOUNDRY_PROTOCOL: "live" },
  });
  const page = await fetch(`${url}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /src="\.\/src\/main\.mjs"/);

  const module = await fetch(`${url}/src/main.mjs`, { method: "HEAD" });
  assert.equal(module.status, 200);
  assert.match(module.headers.get("content-type"), /^text\/javascript/);
  assert.equal(await module.text(), "");

  const config = await fetch(`${url}/api/config`);
  assert.equal(config.status, 200);
  assert.deepEqual(await config.json(), {
    VITE_FOUNDRY_PROJECT_ENDPOINT: "https://res.services.ai.azure.com/api/projects/proj",
    VITE_FOUNDRY_AGENT_NAME: "from-dot-env-local",
    VITE_FOUNDRY_TRANSPORT: "webrtc",
    VITE_FOUNDRY_PROTOCOL: "live",
    VITE_ENTRA_CLIENT_ID: "client-123",
  });

  for (const hidden of ["/.env", "/.env.local", "/config.json", "/config.example.json"]) {
    const res = await fetch(`${url}${hidden}`);
    assert.equal(res.status, 404, `${hidden} should not be served`);
    await res.json();
  }
});

test("issues uncached CLI tokens only for local same-origin POSTs", async (t) => {
  let tokenRequests = 0;
  const url = await startServer(t, {
    getToken: async () => {
      tokenRequests++;
      return { accessToken: "test-token" };
    },
  });
  const tokenUrl = `${url}/api/dev-token`;

  const get = await fetch(tokenUrl);
  assert.equal(get.status, 405);
  assert.equal(get.headers.get("allow"), "POST");
  await get.json();

  for (const headers of [
    { origin: "https://example.test" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const denied = await fetch(tokenUrl, { method: "POST", headers });
    assert.equal(denied.status, 403);
    await denied.json();
  }

  const wrongHost = await new Promise((resolve, reject) => {
    request(tokenUrl, {
      method: "POST",
      headers: { host: "example.test" },
    }, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode));
      response.on("error", reject);
    }).on("error", reject).end();
  });
  assert.equal(wrongHost, 403);
  assert.equal(tokenRequests, 0);

  const token = await fetch(tokenUrl, {
    method: "POST",
    headers: { origin: url, "sec-fetch-site": "same-origin" },
  });
  assert.equal(token.status, 200);
  assert.equal(token.headers.get("cache-control"), "no-store");
  assert.deepEqual(await token.json(), { accessToken: "test-token" });
  assert.equal(tokenRequests, 1);
});
