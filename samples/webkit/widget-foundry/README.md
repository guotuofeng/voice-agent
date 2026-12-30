# Widget Foundry Direct CDN Sample

Standalone sample showing how to embed `<foundry-voice-chat>` directly from the Azure Front Door CDN `index.js` script and connect directly to a Microsoft Foundry project endpoint with:

- **Local Azure CLI (`az login`)**: Acquires a token for `https://ai.azure.com` on demand from the loopback-only Node server (`POST /api/dev-token`).
- **Microsoft Entra ID (`@azure/msal-browser`)**: Browser-only PKCE sign-in and silent token acquisition (`https://ai.azure.com/.default`) kept in memory.

`index.html` loads the widget and MSAL browser bundles at pinned versions with Subresource Integrity. The sample runs as JavaScript without npm dependencies or a build step.

## Prerequisites

- Node.js 22+
- Azure CLI (`az login`) for local Azure CLI auth, or an Entra SPA app registration for MSAL auth

## Configure Foundry Endpoint

Copy `.env.example` to `.env` (gitignored) and set your Foundry project endpoint, saved voice agent name, transport (`webrtc` or `websocket`), and protocol (`auto`, `realtime`, or `live`):

```powershell
cd samples\webkit\widget-foundry
Copy-Item .env.example .env
```

```env
VITE_FOUNDRY_PROJECT_ENDPOINT=https://<resource>.services.ai.azure.com/api/projects/<project>
VITE_FOUNDRY_AGENT_NAME=my-voice-agent
VITE_FOUNDRY_TRANSPORT=webrtc
VITE_FOUNDRY_PROTOCOL=auto
VITE_FOUNDRY_STRUCTURED_INPUTS={}
```

The server loads `VITE_*` variables from `.env`, `.env.local`, and the process environment (with `process.env` overriding `.env.local`, which overrides `.env`) and exposes them to the page at `/api/config`. Reload the page after editing `.env`. When `VITE_FOUNDRY_PROTOCOL` is `auto`, the widget detects the agent's default `structured_inputs` when starting a call. Any JSON entered in **Structured Inputs Overrides** (or set in `VITE_FOUNDRY_STRUCTURED_INPUTS`) overrides matching keys.

You can also pre-populate MSAL defaults in the same `.env` (or `.env.local`) file:

```env
VITE_ENTRA_CLIENT_ID=<spa-client-id>
VITE_ENTRA_TENANT_ID=<tenant-id-or-organizations>
VITE_ENTRA_REDIRECT_URI=http://127.0.0.1:5177/
```

## Run Locally

```powershell
cd samples\webkit\widget-foundry
node server.mjs
```

Open `http://127.0.0.1:5177/` and allow microphone access.

1. Optionally enter **Structured Inputs Overrides (JSON)** for your agent.
2. Choose an **Auth Mode**:
   - **Local Azure CLI (`az login`)**: Make sure you have run `az login` in your terminal, then click the widget to start a call.
   - **Microsoft Entra ID (`msal-browser` SPA)**: Enter your Entra SPA **Client ID** (and optional **Tenant ID**, default `organizations`), click **Sign in with Microsoft**, then start a call.

For static hosting with Microsoft Entra ID only, serve `index.html` and the app modules and stylesheet under `src\`, provide your Foundry settings via `/api/config` (or directly on `<foundry-voice-chat>`), and register the hosted page URL as an SPA redirect URI. Local Azure CLI sign-in requires `server.mjs`.

## Run Tests

```powershell
node --test
```
