// Copyright (c) Microsoft Corporation. All rights reserved.

import {
  isDirectFoundryUrl,
  loadFoundryConfigFromEnv,
  loadSavedState,
  saveState,
  validateFoundryConfig,
} from "./foundryConfig.mjs";

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

function assertMatch(actual, pattern, label) {
  if (!actual || !pattern.test(actual)) {
    throw new Error(`${label}: expected ${pattern}, received ${String(actual)}`);
  }
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
  };
}

assertEqual(
  isDirectFoundryUrl(
    "https://my-resource.services.ai.azure.com/api/projects/my-project",
  ),
  true,
  "valid Foundry project URL",
);
assertEqual(
  isDirectFoundryUrl(
    "https://my-resource.services.ai.azure.com/api/projects/my-project/",
  ),
  true,
  "valid Foundry project URL with trailing slash",
);
assertEqual(
  isDirectFoundryUrl("ws://127.0.0.1:8080/api/voice"),
  false,
  "relay ws URL",
);
assertEqual(
  isDirectFoundryUrl(
    "http://my-resource.services.ai.azure.com/api/projects/my-project",
  ),
  false,
  "http Foundry URL rejected",
);
assertEqual(
  isDirectFoundryUrl("https://my-resource.services.ai.azure.com/api/projects/"),
  false,
  "missing project segment rejected",
);

assertEqual(
  validateFoundryConfig(
    {
      url: "https://my-resource.services.ai.azure.com/api/projects/my-project",
      agentName: "support-agent",
      transport: "webrtc",
      protocol: "auto",
    },
    '{"client_language":"en-US"}',
  ),
  null,
  "valid config",
);
assertMatch(
  validateFoundryConfig(
    {
      url: "https://example.com/api/projects/test",
      agentName: "support-agent",
      transport: "webrtc",
      protocol: "auto",
    },
    "",
  ),
  /services\.ai\.azure\.com/,
  "invalid host message",
);
assertMatch(
  validateFoundryConfig(
    {
      url: "https://my-resource.services.ai.azure.com/api/projects/my-project",
      agentName: "support-agent",
      transport: "webrtc",
      protocol: "auto",
    },
    "[]",
  ),
  /JSON object/,
  "non-object structured inputs message",
);

const parsed = loadFoundryConfigFromEnv({
  VITE_FOUNDRY_PROJECT_ENDPOINT:
    "https://env-res.services.ai.azure.com/api/projects/env-proj",
  VITE_FOUNDRY_AGENT_NAME: "env-agent",
  VITE_FOUNDRY_TRANSPORT: "websocket",
  VITE_FOUNDRY_PROTOCOL: "live",
  VITE_FOUNDRY_STRUCTURED_INPUTS: '{"display_name":"Alex"}',
});
assertEqual(
  parsed.url,
  "https://env-res.services.ai.azure.com/api/projects/env-proj",
  "parsed url",
);
assertEqual(parsed.agentName, "env-agent", "parsed agentName");
assertEqual(parsed.transport, "websocket", "parsed transport");
assertEqual(parsed.protocol, "live", "parsed protocol");
assertEqual(parsed.structuredInputs?.display_name, "Alex", "parsed structuredInputs");

const defaultsFromEnv = loadFoundryConfigFromEnv({
  VITE_FOUNDRY_PROJECT_ENDPOINT:
    "https://env-res.services.ai.azure.com/api/projects/env-proj",
  VITE_FOUNDRY_AGENT_NAME: "env-agent",
});
assertEqual(defaultsFromEnv.transport, "webrtc", "default transport");
assertEqual(defaultsFromEnv.protocol, "auto", "default protocol");

let invalidTransportError = "";
try {
  loadFoundryConfigFromEnv({ VITE_FOUNDRY_TRANSPORT: "invalid" });
} catch (error) {
  invalidTransportError = error instanceof Error ? error.message : String(error);
}
assertMatch(invalidTransportError, /VITE_FOUNDRY_TRANSPORT/, "invalid transport hint");

let invalidInputsError = "";
try {
  loadFoundryConfigFromEnv({ VITE_FOUNDRY_STRUCTURED_INPUTS: "[]" });
} catch (error) {
  invalidInputsError = error instanceof Error ? error.message : String(error);
}
assertMatch(invalidInputsError, /JSON object/, "invalid structuredInputs hint");

assertMatch(
  validateFoundryConfig(null, ""),
  /\.env\.example/,
  "missing .env hint",
);

const storage = createMemoryStorage();
const defaults = loadSavedState(storage, {
  VITE_ENTRA_CLIENT_ID: "11111111-1111-1111-1111-111111111111",
});
assertEqual(defaults.authMode, "az-cli", "default auth mode");
assertEqual(
  defaults.msalClientId,
  "11111111-1111-1111-1111-111111111111",
  "env client id default",
);

saveState(storage, {
  ...defaults,
  authMode: "msal",
  structuredInputs: '{"client_language":"en-US"}',
});
const reloaded = loadSavedState(storage);
assertEqual(reloaded.authMode, "msal", "saved auth mode");
assertEqual(
  reloaded.structuredInputs,
  "",
  "structuredInputs is not persisted in localStorage",
);

console.log("foundryConfig tests passed.");
