// Copyright (c) Microsoft Corporation. All rights reserved.

import { fetchDevAccessToken } from "./devToken.mjs";
import {
  loadFoundryConfigFile,
  loadSavedState,
  saveState,
  validateFoundryConfig,
} from "./foundryConfig.mjs";
import { MsalFoundryAuth } from "./msalAuth.mjs";

const DEFAULT_STRUCTURED_INPUTS = {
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

function mergeDefaultStructuredInputs(protocol, detectedInputs) {
  const fallback = DEFAULT_STRUCTURED_INPUTS[protocol];
  if (!detectedInputs) {
    return { ...fallback };
  }
  const merged = {};
  for (const [key, value] of Object.entries(detectedInputs)) {
    merged[key] =
      value === "" && typeof fallback[key] === "string" && fallback[key] !== ""
        ? fallback[key]
        : value;
  }
  return merged;
}

function getElement(id) {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}.`);
  }
  return el;
}

async function loadEntraDefaults() {
  try {
    const response = await fetch("./api/entra-defaults", { cache: "no-store" });
    if (response.status === 404) {
      return {};
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } catch (error) {
    console.error("Unable to load Entra defaults. Enter them manually.", error);
    return {};
  }
}

function parseJsonObject(raw) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  const parsed = JSON.parse(trimmed);
  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    return parsed;
  }
  return undefined;
}

let endpointConfig = null;
let configLoadError = null;
let lastAutoStructuredInputs = "";

const widget = getElement("foundry-widget");
const configStatus = getElement("config-status");
const structuredInputsInput = getElement("foundry-structured-inputs");

const authModeSelect = getElement("auth-mode");
const azCliNote = getElement("az-cli-note");
const msalPanel = getElement("msal-panel");
const msalClientIdInput = getElement("msal-client-id");
const msalTenantIdInput = getElement("msal-tenant-id");
const msalSignInButton = getElement("msal-signin");
const msalSignOutButton = getElement("msal-signout");
const msalStatus = getElement("msal-status");
const widgetStatus = getElement("widget-status");

const msalAuth = new MsalFoundryAuth();
const env = await loadEntraDefaults();
const defaultRedirectUri =
  env.VITE_ENTRA_REDIRECT_URI?.trim() ||
  `${window.location.origin}${window.location.pathname}`;

function setOptionalAttribute(element, name, value) {
  const trimmed = value.trim();
  if (trimmed) {
    element.setAttribute(name, trimmed);
  } else {
    element.removeAttribute(name);
  }
}

function readFormState() {
  return {
    structuredInputs: structuredInputsInput.value.trim(),
    authMode: authModeSelect.value === "msal" ? "msal" : "az-cli",
    msalClientId: msalClientIdInput.value.trim(),
    msalTenantId: msalTenantIdInput.value.trim(),
  };
}

function applyStateToWidget(state) {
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

function syncFromForm() {
  const state = readFormState();
  saveState(window.localStorage, state);
  applyStateToWidget(state);
}

async function acquireRawToken(state) {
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

async function acquireFoundryConfig(state) {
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
  const { detail } = event;
  const state = readFormState();
  widgetStatus.classList.remove("status-text--error");
  widgetStatus.textContent = `Acquiring Foundry token (${
    state.authMode === "msal" ? "MSAL SPA" : "Local Azure CLI"
  })...`;
  detail.setConfig(acquireFoundryConfig(state));
});

widget.addEventListener("foundry-voice:agent-resolved", (event) => {
  const { detail } = event;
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
  const { detail } = event;
  widgetStatus.classList.remove("status-text--error");
  const suffix = detail.ready ? " (ready)" : "";
  widgetStatus.textContent = `Status: ${detail.status}${suffix}`;
});

widget.addEventListener("foundry-voice:error", (event) => {
  const { detail } = event;
  widgetStatus.classList.add("status-text--error");
  widgetStatus.textContent = `Error (${detail.code}): ${detail.message}`;
});

widget.addEventListener("foundry-voice:disconnect", (event) => {
  const { detail } = event;
  widgetStatus.classList.remove("status-text--error");
  widgetStatus.textContent = `Disconnected (${detail.reason})`;
});
