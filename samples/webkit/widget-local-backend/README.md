# Foundry Voice Widget with a backend relay

This example combines the Foundry voice widget with the server-side authentication and WebRTC control relay described in [Connect a voice agent with WebRTC](https://learn.microsoft.com/azure/foundry/agents/how-to/connect-voice-agent-webrtc).

The Node server uses `DefaultAzureCredential` to obtain a Foundry token and opens the agent's authenticated WebSocket. The browser never receives that token. The widget exchanges WebRTC control messages through the server; microphone and speaker audio travel directly between the browser and Foundry. Unlike the Learn browser client, the widget handles WebRTC negotiation and the voice UI.

## Prerequisites

- Node.js 22 or later and npm.
- A saved Foundry voice agent using the **realtime** or **Live** protocol and a WebRTC-capable browser with a microphone.
- An Azure identity with permission to invoke the agent. For local development, sign in with `az login`; `DefaultAzureCredential` also supports other Azure credential sources.
- Network access to the widget CDN.

## Run locally

```powershell
cd samples\webkit\widget-local-backend
npm install
$env:FOUNDRY_PROJECT_ENDPOINT = "https://<resource>.services.ai.azure.com/api/projects/<project>"
$env:FOUNDRY_VOICE_AGENT_NAME = "<saved-agent-name>"
# Optional: realtime is the default. Choose live for a GPT Live voice agent.
$env:FOUNDRY_VOICE_AGENT_PROTOCOL = "live"
# Optional: required only when using a preview voice-agent feature.
$env:FOUNDRY_FEATURES = "VoiceAgents=V1Preview"
node server.mjs
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000), select **Start a call**, and allow microphone access. The server waits for its authenticated Foundry WebSocket to open before accepting the widget's WebSocket, so the widget can send its SDP offer immediately.

If you omit `FOUNDRY_VOICE_AGENT_PROTOCOL`, the sample uses the realtime endpoint from the Learn article. Set it to `live` for a Live agent. For Live sessions the server looks up the agent's latest saved version and connects to `/voice/live/sessions` with the `live` WebSocket subprotocol and `store=false`. The browser never receives the Azure access token in either mode.

The server selects the sample's structured-input defaults by protocol and sends them to Foundry in `structured_inputs`. Both protocols send `language_policy` and `greeting_text`. Realtime also sends `display_name`, `user_context`, and `client_language`. No environment variable is needed for these inputs.

Set `FOUNDRY_FEATURES=VoiceAgents=V1Preview` only if the saved agent uses a preview feature that requires the `Foundry-Features` WebSocket header.

If the widget reports a signaling connection failure, check the terminal running `server.mjs` for Foundry's response. An HTTP 400 commonly means the configured protocol does not match the saved agent.

Run `npm test` for local tests that use a simulated Foundry WebSocket; these don't require Azure credentials.

This is a local development example, not a production service. Before deploying it, use HTTPS/WSS, authenticate and authorize users, validate origins for the deployed host, and configure STUN/TURN as needed. The server's Azure identity is shared by clients; do not expose this unauthenticated relay to other users. See the [production readiness checklist](https://learn.microsoft.com/azure/foundry/agents/concepts/voice-agent-best-practice#production-readiness-checklist).
