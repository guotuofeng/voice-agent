// Copyright (c) Microsoft Corporation. All rights reserved.

import "./styles.css";
import { fetchDevAccessToken } from "./devToken.js";
import {
  loadFoundryConfigFile,
  loadSavedState,
  saveState,
  validateFoundryConfig,
  type AuthMode,
  type FoundryEndpointConfig,
  type FoundryWidgetState,
} from "./foundryConfig.js";
import { MsalFoundryAuth } from "./msalAuth.js";

interface CallConfigPatch {
  url?: string;
  agentName?: string;
  transport?: "webrtc" | "websocket";
  protocol?: "auto" | "realtime" | "live";
  accessToken?: string;
  structuredInputs?: Record<string, unknown>;
}

interface CallEventDetail {
  config: { url?: string };
  setConfig: (patch: CallConfigPatch | Promise<CallConfigPatch>) => void;
}

interface AgentResolvedEventDetail {
  protocol: "realtime" | "live";
  structuredInputs?: Record<string, unknown>;
  setStructuredInputs: (inputs: Record<string, unknown>) => void;
}

const DEFAULT_STRUCTURED_INPUTS: Record<
  "realtime" | "live",
  Record<string, string>
> = {
  realtime: {
    display_name: "",
    user_context: "",
    client_language: "en-US",
    language_policy: "Follow the caller's spoken or requested language.",
    greeting_text: "Hello! How can I help you?",
  },
  live: {
    language_policy: "Follow the caller's spoken or requested language.",
    greeting_text: "Hello! How can I help you?",
  },
};

function mergeDefaultStructuredInputs(
  protocol: "realtime" | "live",
  detectedInputs?: Record<string, unknown>,
): Record<string, unknown> {
  const fallback = DEFAULT_STRUCTURED_INPUTS[protocol];
  if (!detectedInputs) {
    return { ...fallback };
  }
  const merged: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detectedInputs)) {
    merged[key] =
      value === "" && typeof fallback[key] === "string" && fallback[key] !== ""
        ? fallback[key]
        : value;
  }
  return merged;
}

interface StatusEventDetail {
  status: string;
  ready: boolean;
  isAudioBlocked: boolean;
}

interface ErrorEventDetail {
  code: string;
  message: string;
}

interface DisconnectEventDetail {
  reason: string;
}

function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}.`);
  }
  return el as T;
}

function resolveDefaultRedirectUri(): string {
  const env = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env;
  return (
    env?.VITE_ENTRA_REDIRECT_URI?.trim() ||
    `${window.location.origin}${window.location.pathname}`
  );
}

function parseJsonObject(raw: string): Record<string, unknown> | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed: unknown = JSON.parse(trimmed);
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed as Record<string, unknown>;
  }
  return undefined;
}

const env =
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> })
    .env ?? {};

let endpointConfig: FoundryEndpointConfig | null = null;
let configLoadError: string | null = null;
let lastAutoStructuredInputs = "";

const widget = getElement<HTMLElement>("foundry-widget");
const configStatus = getElement<HTMLParagraphElement>("config-status");
const structuredInputsInput = getElement<HTMLTextAreaElement>(
  "foundry-structured-inputs",
);

const authModeSelect = getElement<HTMLSelectElement>("auth-mode");
const azCliNote = getElement<HTMLParagraphElement>("az-cli-note");
const msalPanel = getElement<HTMLDivElement>("msal-panel");
const msalClientIdInput = getElement<HTMLInputElement>("msal-client-id");
const msalTenantIdInput = getElement<HTMLInputElement>("msal-tenant-id");
const msalSignInButton = getElement<HTMLButtonElement>("msal-signin");
const msalSignOutButton = getElement<HTMLButtonElement>("msal-signout");
const msalStatus = getElement<HTMLSpanElement>("msal-status");
const widgetStatus = getElement<HTMLParagraphElement>("widget-status");

const msalAuth = new MsalFoundryAuth();
const defaultRedirectUri = resolveDefaultRedirectUri();

function setOptionalAttribute(
  element: HTMLElement,
  name: string,
  value: string,
): void {
  const trimmed = value.trim();
  if (trimmed) {
    element.setAttribute(name, trimmed);
  } else {
    element.removeAttribute(name);
  }
}

function readFormState(): FoundryWidgetState {
  return {
    structuredInputs: structuredInputsInput.value.trim(),
    authMode:
      authModeSelect.value === "msal"
        ? ("msal" satisfies AuthMode)
        : ("az-cli" satisfies AuthMode),
    msalClientId: msalClientIdInput.value.trim(),
    msalTenantId: msalTenantIdInput.value.trim(),
  };
}

function applyStateToWidget(state: FoundryWidgetState): void {
  if (endpointConfig) {
    setOptionalAttribute(widget, "url", endpointConfig.url);
    setOptionalAttribute(widget, "agent-name", endpointConfig.agentName);
    widget.setAttribute("transport", endpointConfig.transport);
    if (
      endpointConfig.protocol === "realtime" ||
      endpointConfig.protocol === "live"
    ) {
      widget.setAttribute("protocol", endpointConfig.protocol);
    } else {
      widget.removeAttribute("protocol");
    }
  }
  setOptionalAttribute(widget, "structured-inputs", state.structuredInputs);

  const validationError =
    configLoadError ??
    validateFoundryConfig(endpointConfig, state.structuredInputs);
  configStatus.classList.toggle("status-text--error", Boolean(validationError));
  configStatus.textContent =
    validationError ??
    `Configured: ${endpointConfig?.agentName} (${endpointConfig?.transport}, ${endpointConfig?.protocol})`;

  const isMsal = state.authMode === "msal";
  azCliNote.classList.toggle("hidden", isMsal);
  msalPanel.classList.toggle("hidden", !isMsal);
}

function syncFromForm(): void {
  const state = readFormState();
  saveState(window.localStorage, state);
  applyStateToWidget(state);
}

async function acquireRawToken(state: FoundryWidgetState): Promise<string> {
  return state.authMode === "msal"
    ? msalAuth.acquireAccessToken(
        {
          clientId: state.msalClientId,
          tenantId: state.msalTenantId,
        },
        defaultRedirectUri,
      )
    : fetchDevAccessToken();
}

const initialState = loadSavedState(window.localStorage, env);
authModeSelect.value = initialState.authMode;
msalClientIdInput.value = initialState.msalClientId;
msalTenantIdInput.value = initialState.msalTenantId;
applyStateToWidget(initialState);

const configReady = loadFoundryConfigFile()
  .then((loaded) => {
    endpointConfig = loaded;
    configLoadError = null;
    structuredInputsInput.value =
      loaded.structuredInputs &&
      Object.keys(loaded.structuredInputs).length > 0
        ? JSON.stringify(loaded.structuredInputs, null, 2)
        : "";
    applyStateToWidget(readFormState());
  })
  .catch((error) => {
    endpointConfig = null;
    configLoadError = error instanceof Error ? error.message : String(error);
    applyStateToWidget(readFormState());
  });

for (const el of [structuredInputsInput, msalClientIdInput, msalTenantIdInput]) {
  el.addEventListener("input", syncFromForm);
}
authModeSelect.addEventListener("change", syncFromForm);

msalSignInButton.addEventListener("click", async () => {
  const state = readFormState();
  msalSignInButton.disabled = true;
  msalStatus.classList.remove("status-text--error");
  msalStatus.textContent = "Signing in...";
  try {
    const account = await msalAuth.signIn(
      {
        clientId: state.msalClientId,
        tenantId: state.msalTenantId,
      },
      defaultRedirectUri,
    );
    msalStatus.textContent = `Signed in as ${
      account.name ? `${account.name} (${account.username})` : account.username
    }`;
    msalSignOutButton.classList.remove("hidden");
  } catch (error) {
    msalStatus.classList.add("status-text--error");
    msalStatus.textContent =
      error instanceof Error ? error.message : String(error);
  } finally {
    msalSignInButton.disabled = false;
  }
});

msalSignOutButton.addEventListener("click", async () => {
  msalSignOutButton.disabled = true;
  try {
    await msalAuth.signOut();
  } finally {
    msalStatus.classList.remove("status-text--error");
    msalStatus.textContent = "Not signed in";
    msalSignOutButton.classList.add("hidden");
    msalSignOutButton.disabled = false;
  }
});

async function acquireFoundryConfig(
  state: FoundryWidgetState,
): Promise<CallConfigPatch> {
  await configReady;
  if (configLoadError) {
    throw new Error(configLoadError);
  }
  const validationError = validateFoundryConfig(
    endpointConfig,
    state.structuredInputs,
  );
  if (validationError || !endpointConfig) {
    throw new Error(validationError ?? "Foundry config is not loaded.");
  }
  const accessToken = await acquireRawToken(state);
  return {
    url: endpointConfig.url,
    agentName: endpointConfig.agentName,
    transport: endpointConfig.transport,
    protocol: endpointConfig.protocol,
    structuredInputs: parseJsonObject(state.structuredInputs),
    accessToken,
  };
}

widget.addEventListener("foundry-voice:call", (event) => {
  const detail = (event as CustomEvent<CallEventDetail>).detail;
  const state = readFormState();
  widgetStatus.classList.remove("status-text--error");
  widgetStatus.textContent = `Acquiring Foundry token (${
    state.authMode === "msal" ? "MSAL SPA" : "Local Azure CLI"
  })...`;
  detail.setConfig(acquireFoundryConfig(state));
});

widget.addEventListener("foundry-voice:agent-resolved", (event) => {
  const detail = (event as CustomEvent<AgentResolvedEventDetail>).detail;
  const merged = mergeDefaultStructuredInputs(
    detail.protocol,
    detail.structuredInputs,
  );
  detail.setStructuredInputs(merged);

  const current = structuredInputsInput.value.trim();
  if (!current || current === lastAutoStructuredInputs) {
    const formatted = JSON.stringify(merged, null, 2);
    structuredInputsInput.value = formatted;
    lastAutoStructuredInputs = formatted.trim();
    applyStateToWidget(readFormState());
  }
});

widget.addEventListener("foundry-voice:status", (event) => {
  const detail = (event as CustomEvent<StatusEventDetail>).detail;
  widgetStatus.classList.remove("status-text--error");
  const suffix = detail.ready ? " (ready)" : "";
  widgetStatus.textContent = `Status: ${detail.status}${suffix}`;
});

widget.addEventListener("foundry-voice:error", (event) => {
  const detail = (event as CustomEvent<ErrorEventDetail>).detail;
  widgetStatus.classList.add("status-text--error");
  widgetStatus.textContent = `Error (${detail.code}): ${detail.message}`;
});

widget.addEventListener("foundry-voice:disconnect", (event) => {
  const detail = (event as CustomEvent<DisconnectEventDetail>).detail;
  widgetStatus.classList.remove("status-text--error");
  widgetStatus.textContent = `Disconnected (${detail.reason})`;
});
