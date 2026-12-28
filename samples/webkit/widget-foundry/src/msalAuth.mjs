// Copyright (c) Microsoft Corporation. All rights reserved.

export const FOUNDRY_TOKEN_SCOPES = [
  "https://ai.azure.com/.default",
];

const DEFAULT_TENANT_ID = "organizations";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Validates and normalizes Entra SPA App Registration settings. */
export function normalizeMsalSpaConfig(input, defaultRedirectUri) {
  const clientId = input.clientId.trim();
  if (!clientId) {
    throw new Error("Enter an Entra SPA Application (client) ID.");
  }
  if (/\s/.test(clientId)) {
    throw new Error("Entra client ID must not contain whitespace.");
  }

  const tenantId = input.tenantId?.trim() || DEFAULT_TENANT_ID;
  if (/[\s/?#]/.test(tenantId)) {
    throw new Error(
      "Entra tenant ID must be a tenant GUID, domain, or 'organizations'/'common'.",
    );
  }

  const rawRedirectUri = input.redirectUri?.trim() || defaultRedirectUri.trim();
  let redirectUrl;
  try {
    redirectUrl = new URL(rawRedirectUri);
  } catch {
    throw new Error("Redirect URI must be a valid URL.");
  }

  const isLoopbackHttp =
    redirectUrl.protocol === "http:" &&
    LOOPBACK_HOSTS.has(redirectUrl.hostname.toLowerCase());
  if (redirectUrl.protocol !== "https:" && !isLoopbackHttp) {
    throw new Error(
      "Redirect URI must use https:// (or http://localhost / http://127.0.0.1 for local development).",
    );
  }

  return {
    clientId,
    tenantId,
    authority: `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}`,
    redirectUri: redirectUrl.toString(),
  };
}

/** Builds an MSAL browser configuration keeping tokens in memory only. */
function buildMsalConfiguration(config, cacheLocation) {
  return {
    auth: {
      clientId: config.clientId,
      authority: config.authority,
      redirectUri: config.redirectUri,
    },
    cache: {
      cacheLocation,
    },
  };
}

/** Manages browser-side Entra ID sign-in (PKCE) and Foundry token acquisition via MSAL. */
export class MsalFoundryAuth {
  constructor(sdk = globalThis.msal) {
    this.#sdk = sdk;
  }

  getSignedInAccount() {
    if (!this.#client || !this.#initialized) {
      return undefined;
    }
    const account = this.#resolveAccount(this.#client);
    return account ? toSignedInAccount(account) : undefined;
  }

  async signIn(input, defaultRedirectUri) {
    const client = await this.#ensureClient(input, defaultRedirectUri);
    const result = await client.loginPopup({
      scopes: [...FOUNDRY_TOKEN_SCOPES],
    });
    const account = result.account ?? this.#resolveAccount(client);
    if (!account) {
      throw new Error(
        "Microsoft Entra sign-in succeeded but no account was returned.",
      );
    }
    client.setActiveAccount(account);
    return toSignedInAccount(account);
  }

  async acquireAccessToken(input, defaultRedirectUri) {
    const client = await this.#ensureClient(input, defaultRedirectUri);
    const account = this.#resolveAccount(client);
    if (!account) {
      throw new Error(
        "Sign in with Microsoft before starting a conversation in MSAL mode.",
      );
    }

    let result;
    try {
      result = await client.acquireTokenSilent({
        scopes: [...FOUNDRY_TOKEN_SCOPES],
        account,
      });
    } catch (error) {
      if (error instanceof this.#sdk.InteractionRequiredAuthError) {
        result = await client.acquireTokenPopup({
          scopes: [...FOUNDRY_TOKEN_SCOPES],
          account,
        });
      } else {
        throw error;
      }
    }

    const token = result.accessToken.trim();
    if (!token) {
      throw new Error("Microsoft Entra returned an empty access token.");
    }
    return token;
  }

  async signOut() {
    const client = this.#client;
    if (!client || !this.#initialized) {
      return;
    }
    const account = this.#resolveAccount(client);
    try {
      if (account) {
        await client.logoutPopup({ account });
      }
    } finally {
      client.setActiveAccount(null);
      this.#client = undefined;
      this.#clientKey = undefined;
      this.#initialized = false;
    }
  }

  #sdk;
  #client;
  #clientKey;
  #initialized = false;

  async #ensureClient(input, defaultRedirectUri) {
    const normalized = normalizeMsalSpaConfig(input, defaultRedirectUri);
    if (!this.#sdk) {
      throw new Error("Unable to load MSAL. Check that the CDN is reachable and reload the page.");
    }
    const key = `${normalized.clientId}|${normalized.authority}|${normalized.redirectUri}`;
    if (!this.#client || this.#clientKey !== key) {
      this.#client = new this.#sdk.PublicClientApplication(
        buildMsalConfiguration(normalized, this.#sdk.BrowserCacheLocation.MemoryStorage),
      );
      this.#clientKey = key;
      this.#initialized = false;
    }
    if (!this.#initialized) {
      await this.#client.initialize();
      const redirectResult = await this.#client.handleRedirectPromise();
      if (redirectResult?.account) {
        this.#client.setActiveAccount(redirectResult.account);
      }
      this.#initialized = true;
    }
    return this.#client;
  }

  #resolveAccount(client) {
    const active = client.getActiveAccount();
    if (active) {
      return active;
    }
    const accounts = client.getAllAccounts();
    if (accounts.length > 0) {
      client.setActiveAccount(accounts[0]);
      return accounts[0];
    }
    return undefined;
  }
}

function toSignedInAccount(account) {
  return {
    homeAccountId: account.homeAccountId,
    username: account.username,
    name: account.name || undefined,
  };
}
