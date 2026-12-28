// Copyright (c) Microsoft Corporation. All rights reserved.

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Requests a Foundry Entra access token from the local Node server (`az login`). */
export async function fetchDevAccessToken() {
  const response = await fetch("/api/dev-token", {
    method: "POST",
    credentials: "same-origin",
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }
  if (!response.ok) {
    const serverError =
      isRecord(payload) && typeof payload.error === "string"
        ? payload.error
        : `Failed to fetch token from local dev server (HTTP ${response.status}).`;
    throw new Error(serverError);
  }
  if (
    !isRecord(payload) ||
    typeof payload.accessToken !== "string" ||
    !payload.accessToken.trim()
  ) {
    throw new Error("Local dev server returned an empty access token.");
  }
  return payload.accessToken.trim();
}
