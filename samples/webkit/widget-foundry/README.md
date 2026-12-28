# Widget Foundry Direct CDN Sample

Standalone sample showing how to embed `<foundry-voice-chat>` directly from the Azure Front Door CDN `index.js` script and connect directly to a Microsoft Foundry project endpoint with:

- **Local Azure CLI (`az login`)**: Acquires a token for `https://ai.azure.com` on demand from the loopback-only Node server (`POST /api/dev-token`).
- **Microsoft Entra ID (`@azure/msal-browser`)**: Browser-only PKCE sign-in and silent token acquisition (`https://ai.azure.com/.default`) kept in memory.

`index.html` loads the widget and MSAL browser bundles at pinned versions with Subresource Integrity. The sample runs as JavaScript without npm dependencies or a build step.

## Prerequisites

- Node.js 22+
- Azure CLI (`az login`) for local Azure CLI auth, or an Entra SPA app registration for MSAL auth

## Configure Foundry Endpoint

Copy `public\config.example.json` to `public\config.json` (gitignored) and set your Foundry project endpoint, saved voice agent name, transport (`webrtc` or `websocket`), and protocol (`auto`, `realtime`, or `live`):

```json
{
  "url": "https://<resource>.services.ai.azure.com/api/projects/<project>",
  "agentName": "my-voice-agent",
  "transport": "webrtc",
  "protocol": "auto",
  "structuredInputs": {}
}
```

The server serves `public\config.json` at `/config.json`. Reload the page after editing it. When `protocol` is `"auto"`, the widget detects the agent's default `structured_inputs` when starting a call. Any JSON entered in **Structured Inputs Overrides** (or set in `config.json`) overrides matching keys.

You can optionally pre-populate MSAL defaults in `.env.local`. The `VITE_ENTRA_*` names remain supported so existing local settings still work:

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

For static hosting with Microsoft Entra ID only, serve `index.html` and the app modules and stylesheet under `src\`. Place `config.json` next to `index.html` and register the hosted page URL as an SPA redirect URI. Local Azure CLI sign-in requires `server.mjs`.

## Run Tests

```powershell
node --test
```
