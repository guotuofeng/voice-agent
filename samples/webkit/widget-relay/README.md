# Foundry Voice Widget with a hosted relay

This example embeds `<foundry-voice-chat>` in a standalone HTML page and connects it to an existing hosted voice relay over WebRTC. The hosted relay handles authentication and signaling. The page loads the versioned widget from the CDN with Subresource Integrity; there is no `npm install` or build step.

## Run locally

1. Use a WebRTC-capable browser with a microphone and Node.js 22 or later. Have the `wss://` endpoint of a deployed voice relay that allows the `http://localhost:3000` origin.
2. Copy the example configuration:

   ```powershell
   cd samples\webkit\widget-relay
   Copy-Item .env.example .env
   ```

3. Set `RELAY_URL` in `.env` (gitignored) to your relay's WebSocket endpoint. The URL is visible to the browser, so do not include credentials. You can also set `HOST` and `PORT` in `.env` or via environment variables. Alternatively, skip the `.env` file and enter the URL in the page.
4. Run `node server.mjs` and open [http://localhost:3000](http://localhost:3000).
5. Select the protocol supported by your relay (`live` or `realtime`), start a call, and allow microphone access. You can also enter structured inputs for the agent as JSON. The event log resets when you start a new call.

The Node server only serves the page. It does not connect to Foundry or proxy the call. If you need a local relay that authenticates with Foundry, use the [local backend sample](../widget-local-backend/README.md) instead.

## Host on an HTTPS website

Serve `index.html` as a static page and set the `url` attribute on `<foundry-voice-chat>`, or pass `?url=` with a URL-encoded relay endpoint. Add the site's exact HTTPS origin to the hosted relay's `ALLOWED_ORIGINS`. You do not need `server.mjs` for this setup.

## Run tests

From the sample directory, run `node --test`. The tests do not require a hosted relay or Azure credentials.
