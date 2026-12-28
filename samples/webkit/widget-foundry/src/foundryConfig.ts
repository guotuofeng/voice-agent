// Copyright (c) Microsoft Corporation. All rights reserved.

const FOUNDRY_PROJECT_HOST_RE = /^[\da-z-]+\.services\.ai\.azure\.com$/i;
const FOUNDRY_PROJECT_PATH_RE = /^\/api\/projects\/[^/]+\/?$/;

const STORAGE_KEYS = {
  authMode: "foundry-voice-widget-foundry-auth-mode",
  msalClientId: "foundry-voice-widget-foundry-msal-client-id",
  msalTenantId: "foundry-voice-widget-foundry-msal-tenant-id",
} as const;

export type AuthMode = "az-cli" | "msal";
export type TransportMode = "webrtc" | "websocket";
export type ProtocolMode = "auto" | "realtime" | "live";

export interface FoundryEndpointConfig {
  url: string;
  agentName: string;
  transport: TransportMode;
  protocol: ProtocolMode;
  structuredInputs?: Record<string, unknown>;
}

export interface FoundryWidgetState {
  structuredInputs: string;
  authMode: AuthMode;
  msalClientId: string;
  msalTenantId: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isDirectFoundryUrl(url: string | undefined): boolean {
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

export function parseFoundryConfigFile(raw: unknown): FoundryEndpointConfig {
  if (!isRecord(raw)) {
    throw new Error("config.json must contain a JSON object.");
  }
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  const agentName =
    typeof raw.agentName === "string" ? raw.agentName.trim() : "";
  const rawTransport =
    typeof raw.transport === "string" ? raw.transport.trim() : "webrtc";
  const rawProtocol =
    typeof raw.protocol === "string" ? raw.protocol.trim() : "auto";

  if (rawTransport !== "webrtc" && rawTransport !== "websocket") {
    throw new Error(
      'config.json "transport" must be "webrtc" or "websocket".',
    );
  }
  if (
    rawProtocol !== "auto" &&
    rawProtocol !== "realtime" &&
    rawProtocol !== "live"
  ) {
    throw new Error(
      'config.json "protocol" must be "auto", "realtime", or "live".',
    );
  }

  if (
    raw.structuredInputs !== undefined &&
    !isRecord(raw.structuredInputs)
  ) {
    throw new Error('config.json "structuredInputs" must be a JSON object.');
  }

  return {
    url,
    agentName,
    transport: rawTransport,
    protocol: rawProtocol,
    structuredInputs: isRecord(raw.structuredInputs)
      ? raw.structuredInputs
      : undefined,
  };
}

export async function loadFoundryConfigFile(
  configUrl = "./config.json",
  fetchFn: typeof fetch = fetch,
): Promise<FoundryEndpointConfig> {
  const response = await fetchFn(configUrl, { cache: "no-store" });
  if (response.status === 404) {
    throw new Error(
      "Missing public/config.json. Copy public/config.example.json to public/config.json and set your Foundry endpoint and agentName.",
    );
  }
  if (!response.ok) {
    throw new Error(
      `Failed to load ${configUrl} (HTTP ${response.status}).`,
    );
  }
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new Error(`${configUrl} is not valid JSON.`);
  }
  return parseFoundryConfigFile(raw);
}

export function validateFoundryConfig(
  endpoint: FoundryEndpointConfig | null,
  structuredInputs: string,
): string | null {
  if (!endpoint) {
    return "Waiting for public/config.json to load.";
  }
  const url = endpoint.url.trim();
  if (!url || !isDirectFoundryUrl(url)) {
    return "Configure a valid Foundry project endpoint in public/config.json (https://<resource>.services.ai.azure.com/api/projects/<project>).";
  }
  if (!endpoint.agentName.trim()) {
    return "Configure a saved Foundry voice agent name in public/config.json.";
  }
  const rawInputs = structuredInputs.trim();
  if (rawInputs) {
    try {
      const parsed: unknown = JSON.parse(rawInputs);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return "Structured inputs must be a JSON object.";
      }
    } catch {
      return "Structured inputs must be valid JSON.";
    }
  }
  return null;
}

export function loadSavedState(
  storage: StorageLike | undefined,
  env: Record<string, string | undefined> = {},
): FoundryWidgetState {
  const read = (key: string): string => {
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

export function saveState(
  storage: StorageLike | undefined,
  state: FoundryWidgetState,
): void {
  if (!storage) {
    return;
  }
  const write = (key: string, value: string): void => {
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
