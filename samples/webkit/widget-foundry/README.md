# Widget Foundry Direct CDN Sample

Standalone sample showing how to embed `<foundry-voice-chat>` directly from the Azure Front Door CDN `index.js` script and connect directly to a Microsoft Foundry project endpoint with:

- **Local Azure CLI (`az login`)**: Acquires a token for `https://ai.azure.com` on demand from the local Vite dev/preview server (`POST /api/dev-token`).
- **Microsoft Entra ID (`@azure/msal-browser`)**: Browser-only PKCE sign-in and silent token acquisition (`https://ai.azure.com/.default`) kept in memory (`BrowserCacheLocation.MemoryStorage`).

`index.html` loads the published CDN `index.js` bundle with Subresource Integrity (`integrity` + `crossorigin="anonymous"`).

## Prerequisites

- Node.js 20+ and `npm` (or `pnpm`)
- Azure CLI (`az login`) for Local Azure CLI auth, or an Entra SPA App Registration for MSAL auth

Install dependencies:

```powershell
cd samples\webkit\widget-foundry
npm install
```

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

Because `config.json` is loaded at runtime via `fetch("./config.json")`, you can change it per environment in `dist\config.json` without rebuilding. When `protocol` is `"auto"`, the CDN `index.js` widget automatically detects the agent's default `structured_inputs` when starting a call; any JSON entered in **Structured Inputs Overrides** (or set in `config.json`) overrides matching keys.

You can optionally pre-populate MSAL defaults with Vite environment variables in `.env.local`:

```env
VITE_ENTRA_CLIENT_ID=<spa-client-id>
VITE_ENTRA_TENANT_ID=<tenant-id-or-organizations>
VITE_ENTRA_REDIRECT_URI=http://127.0.0.1:5177/
```

## Run Locally

```powershell
npm run dev
```

Open `http://127.0.0.1:5177/` and allow microphone access.

1. Optionally enter **Structured Inputs Overrides (JSON)** for your agent.
2. Choose an **Auth Mode**:
   - **Local Azure CLI (`az login`)**: Make sure you have run `az login` in your terminal, then click the widget to start a call.
   - **Microsoft Entra ID (`msal-browser` SPA)**: Enter your Entra SPA **Client ID** (and optional **Tenant ID**, default `organizations`), click **Sign in with Microsoft**, then start a call.

## Check, Test, Build, and Preview

```powershell
npm run check
npm test
npm run build
npm run preview
```
