// Copyright (c) Microsoft Corporation. All rights reserved.

const FOUNDRY_PROJECT_HOST_RE = /^[\da-z-]+\.services\.ai\.azure\.com$/i;
const FOUNDRY_PROJECT_PATH_RE = /^\/api\/projects\/[^/]+\/?$/;

const STORAGE_KEYS = {
  authMode: "foundry-voice-widget-foundry-auth-mode",
  msalClientId: "foundry-voice-widget-foundry-msal-client-id",
  msalTenantId: "foundry-voice-widget-foundry-msal-tenant-id",
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isDirectFoundryUrl(url) {
  if (!url) {
    return false;
  }
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === "https:" &&
      FOUNDRY_PROJECT_HOST_RE.test(parsed.hostname) &&
      FOUNDRY_PROJECT_PATH_RE.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function loadFoundryConfigFromEnv(env = {}) {
  const url = env.VITE_FOUNDRY_PROJECT_ENDPOINT?.trim() ?? "";
  const agentName = env.VITE_FOUNDRY_AGENT_NAME?.trim() ?? "";
  const rawTransport = env.VITE_FOUNDRY_TRANSPORT?.trim() || "webrtc";
  const rawProtocol = env.VITE_FOUNDRY_PROTOCOL?.trim() || "auto";

  if (rawTransport !== "webrtc" && rawTransport !== "websocket") {
    throw new Error(
      'VITE_FOUNDRY_TRANSPORT in .env must be "webrtc" or "websocket".',
    );
  }
  if (
    rawProtocol !== "auto" &&
    rawProtocol !== "realtime" &&
    rawProtocol !== "live"
  ) {
    throw new Error(
      'VITE_FOUNDRY_PROTOCOL in .env must be "auto", "realtime", or "live".',
    );
  }

  let structuredInputs;
  const rawStructuredInputs = env.VITE_FOUNDRY_STRUCTURED_INPUTS?.trim() ?? "";
  if (rawStructuredInputs) {
    let parsed;
    try {
      parsed = JSON.parse(rawStructuredInputs);
    } catch {
      throw new Error(
        "VITE_FOUNDRY_STRUCTURED_INPUTS in .env must be valid JSON.",
      );
    }
    if (!isRecord(parsed)) {
      throw new Error(
        "VITE_FOUNDRY_STRUCTURED_INPUTS in .env must be a JSON object.",
      );
    }
    structuredInputs = parsed;
  }

  return {
    url,
    agentName,
    transport: rawTransport,
    protocol: rawProtocol,
    structuredInputs,
  };
}

export function validateFoundryConfig(endpoint, structuredInputs) {
  if (!endpoint) {
    return "Missing .env configuration. Copy .env.example to .env and set VITE_FOUNDRY_PROJECT_ENDPOINT and VITE_FOUNDRY_AGENT_NAME.";
  }
  const url = endpoint.url.trim();
  if (!url || !isDirectFoundryUrl(url)) {
    return "Configure a valid Foundry project endpoint in .env (VITE_FOUNDRY_PROJECT_ENDPOINT=https://<resource>.services.ai.azure.com/api/projects/<project>).";
  }
  if (!endpoint.agentName.trim()) {
    return "Configure a saved Foundry voice agent name in .env (VITE_FOUNDRY_AGENT_NAME).";
  }
  const rawInputs = structuredInputs.trim();
  if (rawInputs) {
    try {
      const parsed = JSON.parse(rawInputs);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return "Structured inputs must be a JSON object.";
      }
    } catch {
      return "Structured inputs must be valid JSON.";
    }
  }
  return null;
}

export function loadSavedState(storage, env = {}) {
  const read = (key) => {
    try {
      return storage?.getItem(key) ?? "";
    } catch {
      return "";
    }
  };

  const savedAuthMode = read(STORAGE_KEYS.authMode);

  return {
    structuredInputs: "",
    authMode: savedAuthMode === "msal" ? "msal" : "az-cli",
    msalClientId:
      read(STORAGE_KEYS.msalClientId) || env.VITE_ENTRA_CLIENT_ID?.trim() || "",
    msalTenantId:
      read(STORAGE_KEYS.msalTenantId) || env.VITE_ENTRA_TENANT_ID?.trim() || "",
  };
}

export function saveState(storage, state) {
  if (!storage) {
    return;
  }
  const write = (key, value) => {
    try {
      storage.setItem(key, value);
    } catch {
      // Ignore storage quota or private-mode errors.
    }
  };
  write(STORAGE_KEYS.authMode, state.authMode);
  write(STORAGE_KEYS.msalClientId, state.msalClientId.trim());
  write(STORAGE_KEYS.msalTenantId, state.msalTenantId.trim());
}
