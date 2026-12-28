// Copyright (c) Microsoft Corporation. All rights reserved.

import {
  BrowserCacheLocation,
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
  type AuthenticationResult,
  type Configuration,
  type EndSessionPopupRequest,
  type PopupRequest,
  type SilentRequest,
} from "@azure/msal-browser";

export const FOUNDRY_TOKEN_SCOPES: readonly string[] = [
  "https://ai.azure.com/.default",
];

const DEFAULT_TENANT_ID = "organizations";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export interface MsalSpaConfigInput {
  clientId: string;
  tenantId?: string;
  redirectUri?: string;
}

export interface NormalizedMsalSpaConfig {
  clientId: string;
  tenantId: string;
  authority: string;
  redirectUri: string;
}

export interface MsalSignedInAccount {
  homeAccountId: string;
  username: string;
  name?: string;
}

export interface MsalClientLike {
  initialize(): Promise<void>;
  handleRedirectPromise(): Promise<AuthenticationResult | null>;
  getActiveAccount(): AccountInfo | null;
  setActiveAccount(account: AccountInfo | null): void;
  getAllAccounts(): AccountInfo[];
  loginPopup(request?: PopupRequest): Promise<AuthenticationResult>;
  acquireTokenSilent(request: SilentRequest): Promise<AuthenticationResult>;
  acquireTokenPopup(request: PopupRequest): Promise<AuthenticationResult>;
  logoutPopup(logoutRequest?: EndSessionPopupRequest): Promise<void>;
}

export type MsalClientFactory = (config: Configuration) => MsalClientLike;

/** Validates and normalizes Entra SPA App Registration settings. */
export function normalizeMsalSpaConfig(
  input: MsalSpaConfigInput,
  defaultRedirectUri: string,
): NormalizedMsalSpaConfig {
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
  let redirectUrl: URL;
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
export function buildMsalConfiguration(
  config: NormalizedMsalSpaConfig,
): Configuration {
  return {
    auth: {
      clientId: config.clientId,
      authority: config.authority,
      redirectUri: config.redirectUri,
    },
    cache: {
      cacheLocation: BrowserCacheLocation.MemoryStorage,
    },
  };
}

/** Manages browser-side Entra ID sign-in (PKCE) and Foundry token acquisition via MSAL. */
export class MsalFoundryAuth {
  public constructor(createClient: MsalClientFactory = defaultCreateClient) {
    this.createClient = createClient;
  }

  public getSignedInAccount(): MsalSignedInAccount | undefined {
    if (!this.client || !this.initialized) {
      return undefined;
    }
    const account = this.resolveAccount(this.client);
    return account ? toSignedInAccount(account) : undefined;
  }

  public async signIn(
    input: MsalSpaConfigInput,
    defaultRedirectUri: string,
  ): Promise<MsalSignedInAccount> {
    const client = await this.ensureClient(input, defaultRedirectUri);
    const result = await client.loginPopup({
      scopes: [...FOUNDRY_TOKEN_SCOPES],
    });
    const account = result.account ?? this.resolveAccount(client);
    if (!account) {
      throw new Error(
        "Microsoft Entra sign-in succeeded but no account was returned.",
      );
    }
    client.setActiveAccount(account);
    return toSignedInAccount(account);
  }

  public async acquireAccessToken(
    input: MsalSpaConfigInput,
    defaultRedirectUri: string,
  ): Promise<string> {
    const client = await this.ensureClient(input, defaultRedirectUri);
    const account = this.resolveAccount(client);
    if (!account) {
      throw new Error(
        "Sign in with Microsoft before starting a conversation in MSAL mode.",
      );
    }

    let result: AuthenticationResult;
    try {
      result = await client.acquireTokenSilent({
        scopes: [...FOUNDRY_TOKEN_SCOPES],
        account,
      });
    } catch (error) {
      if (error instanceof InteractionRequiredAuthError) {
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

  public async signOut(): Promise<void> {
    const client = this.client;
    if (!client || !this.initialized) {
      return;
    }
    const account = this.resolveAccount(client);
    try {
      if (account) {
        await client.logoutPopup({ account });
      }
    } finally {
      client.setActiveAccount(null);
      this.client = undefined;
      this.clientKey = undefined;
      this.initialized = false;
    }
  }

  private readonly createClient: MsalClientFactory;
  private client: MsalClientLike | undefined;
  private clientKey: string | undefined;
  private initialized = false;

  private async ensureClient(
    input: MsalSpaConfigInput,
    defaultRedirectUri: string,
  ): Promise<MsalClientLike> {
    const normalized = normalizeMsalSpaConfig(input, defaultRedirectUri);
    const key = `${normalized.clientId}|${normalized.authority}|${normalized.redirectUri}`;
    if (!this.client || this.clientKey !== key) {
      this.client = this.createClient(buildMsalConfiguration(normalized));
      this.clientKey = key;
      this.initialized = false;
    }
    if (!this.initialized) {
      await this.client.initialize();
      const redirectResult = await this.client.handleRedirectPromise();
      if (redirectResult?.account) {
        this.client.setActiveAccount(redirectResult.account);
      }
      this.initialized = true;
    }
    return this.client;
  }

  private resolveAccount(client: MsalClientLike): AccountInfo | undefined {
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

function toSignedInAccount(account: AccountInfo): MsalSignedInAccount {
  return {
    homeAccountId: account.homeAccountId,
    username: account.username,
    name: account.name || undefined,
  };
}

function defaultCreateClient(config: Configuration): MsalClientLike {
  return new PublicClientApplication(config);
}
