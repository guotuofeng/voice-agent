// Copyright (c) Microsoft Corporation. All rights reserved.

import {
  FOUNDRY_TOKEN_SCOPES,
  MsalFoundryAuth,
  normalizeMsalSpaConfig,
} from "./msalAuth.mjs";

function assertEqual(actual, expected, label) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(`${label}: expected ${expectedJson}, received ${actualJson}`);
  }
}

function assertThrows(fn, pattern, label) {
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

async function assertRejects(fn, pattern, label) {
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
};

let activeAccount = null;
let silentShouldFail = false;

class InteractionRequiredAuthError extends Error {}

class FakePublicClientApplication {
  constructor(config) {
    assertEqual(config.cache.cacheLocation, "memoryStorage", "tokens stay in memory");
  }
  async initialize() {}
  async handleRedirectPromise() {
    return null;
  }
  getActiveAccount() {
    return activeAccount;
  }
  setActiveAccount(account) {
    activeAccount = account;
  }
  getAllAccounts() {
    return activeAccount ? [activeAccount] : [];
  }
  async loginPopup(request) {
    assertEqual(request?.scopes, [...FOUNDRY_TOKEN_SCOPES], "loginPopup scopes");
    activeAccount = fakeAccount;
    return {
      account: fakeAccount,
      accessToken: "login-token",
    };
  }
  async acquireTokenSilent() {
    if (silentShouldFail) {
      throw new InteractionRequiredAuthError("Interactive sign-in required");
    }
    return {
      account: fakeAccount,
      accessToken: "silent-token",
    };
  }
  async acquireTokenPopup() {
    return {
      account: fakeAccount,
      accessToken: "popup-token",
    };
  }
  async logoutPopup() {
    activeAccount = null;
  }
}

const auth = new MsalFoundryAuth({
  PublicClientApplication: FakePublicClientApplication,
  InteractionRequiredAuthError,
  BrowserCacheLocation: { MemoryStorage: "memoryStorage" },
});
const config = { clientId: "00000000-0000-0000-0000-000000000001" };

await assertRejects(
  () => new MsalFoundryAuth(null).signIn(config, "http://127.0.0.1:5177/"),
  /Unable to load MSAL/,
  "missing CDN script is reported during sign-in",
);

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
