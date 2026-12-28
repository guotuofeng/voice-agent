// Copyright (c) Microsoft Corporation. All rights reserved.

import {
  InteractionRequiredAuthError,
  type AccountInfo,
  type AuthenticationResult,
} from "@azure/msal-browser";
import {
  FOUNDRY_TOKEN_SCOPES,
  MsalFoundryAuth,
  normalizeMsalSpaConfig,
  type MsalClientLike,
} from "./msalAuth.js";

function assertEqual(actual: unknown, expected: unknown, label: string): void {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(`${label}: expected ${expectedJson}, received ${actualJson}`);
  }
}

function assertThrows(fn: () => unknown, pattern: RegExp, label: string): void {
  try {
    fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!pattern.test(message)) {
      throw new Error(`${label}: expected ${pattern}, received ${message}`);
    }
    return;
  }
  throw new Error(`${label}: expected error matching ${pattern}`);
}

async function assertRejects(
  fn: () => Promise<unknown>,
  pattern: RegExp,
  label: string,
): Promise<void> {
  try {
    await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!pattern.test(message)) {
      throw new Error(`${label}: expected ${pattern}, received ${message}`);
    }
    return;
  }
  throw new Error(`${label}: expected rejection matching ${pattern}`);
}

const normalized = normalizeMsalSpaConfig(
  { clientId: "00000000-0000-0000-0000-000000000001" },
  "http://127.0.0.1:5177/",
);
assertEqual(
  normalized.authority,
  "https://login.microsoftonline.com/organizations",
  "default authority",
);
assertEqual(normalized.redirectUri, "http://127.0.0.1:5177/", "redirectUri");

assertThrows(
  () => normalizeMsalSpaConfig({ clientId: "" }, "http://127.0.0.1:5177/"),
  /client/i,
  "empty clientId",
);
assertThrows(
  () =>
    normalizeMsalSpaConfig(
      { clientId: "abc", redirectUri: "http://example.com/" },
      "http://127.0.0.1:5177/",
    ),
  /https:\/\//,
  "non-loopback http redirectUri",
);

const fakeAccount = {
  homeAccountId: "home-1",
  environment: "login.microsoftonline.com",
  tenantId: "tenant-1",
  username: "user@contoso.com",
  localAccountId: "local-1",
  name: "Test User",
} as AccountInfo;

let activeAccount: AccountInfo | null = null;
let silentShouldFail = false;

const fakeClient: MsalClientLike = {
  async initialize() {},
  async handleRedirectPromise() {
    return null;
  },
  getActiveAccount() {
    return activeAccount;
  },
  setActiveAccount(account) {
    activeAccount = account;
  },
  getAllAccounts() {
    return activeAccount ? [activeAccount] : [];
  },
  async loginPopup(request) {
    assertEqual(request?.scopes, [...FOUNDRY_TOKEN_SCOPES], "loginPopup scopes");
    activeAccount = fakeAccount;
    return {
      account: fakeAccount,
      accessToken: "login-token",
    } as AuthenticationResult;
  },
  async acquireTokenSilent() {
    if (silentShouldFail) {
      throw new InteractionRequiredAuthError(
        "interaction_required",
        "Interactive sign-in required",
      );
    }
    return {
      account: fakeAccount,
      accessToken: "silent-token",
    } as AuthenticationResult;
  },
  async acquireTokenPopup() {
    return {
      account: fakeAccount,
      accessToken: "popup-token",
    } as AuthenticationResult;
  },
  async logoutPopup() {
    activeAccount = null;
  },
};

const auth = new MsalFoundryAuth(() => fakeClient);
const config = { clientId: "00000000-0000-0000-0000-000000000001" };

await assertRejects(
  () => auth.acquireAccessToken(config, "http://127.0.0.1:5177/"),
  /Sign in with Microsoft/,
  "requires sign-in before token acquisition",
);

const signedIn = await auth.signIn(config, "http://127.0.0.1:5177/");
assertEqual(signedIn.username, "user@contoso.com", "signed-in username");

const silentToken = await auth.acquireAccessToken(
  config,
  "http://127.0.0.1:5177/",
);
assertEqual(silentToken, "silent-token", "silent token");

silentShouldFail = true;
const popupToken = await auth.acquireAccessToken(
  config,
  "http://127.0.0.1:5177/",
);
assertEqual(popupToken, "popup-token", "popup fallback token");

await auth.signOut();
assertEqual(auth.getSignedInAccount(), undefined, "signed out");

console.log("msalAuth tests passed.");
