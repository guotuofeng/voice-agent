# Foundry Voice Widget CDN (`index.js`) Usage Guide

This guide explains how to embed the Microsoft Foundry voice widget (`<foundry-voice-chat>`) in any web page by loading the hosted `index.js` bundle from the CDN. No `npm install` or build step is required.

## 1. Load the CDN script

Add the versioned `index.js` script to your page `<head>` with `defer`, `crossorigin="anonymous"`, and Subresource Integrity (`integrity`):

```html
<script
  defer
  crossorigin="anonymous"
  integrity="sha384-Kair9l916qpsWdGcOFgCjtKNqAPy4c4jYVos0QeAql4HBMsrJS56MKHVC7UGpFQP"
  src="https://voice-widget.speech-test.microsoft.com/voice-widget/0.1.0-beta.3/index.js"
></script>
```

When `index.js` loads, it automatically registers the `<foundry-voice-chat>` custom element (rendered in an open Shadow DOM).

## 2. Add `<foundry-voice-chat>` to your page

Place the custom element in your HTML `<body>` and configure it for one of the three supported connection patterns.

### Option A: Connect to a hosted voice relay (recommended for public websites)

The hosted relay handles Foundry authentication and WebRTC signaling. The browser does not need an Azure access token.

```html
<foundry-voice-chat
  id="voice-widget"
  url="wss://<your-relay-endpoint>.azurefd.net/api/voice"
  protocol="live"
  transport="webrtc"
  responses-delegation="true"
  variant="full"
  placement="bottom-right"
></foundry-voice-chat>
```

See [widget-relay/README.md](./widget-relay/README.md) for a complete standalone example.

### Option B: Connect through your own backend relay

Your backend server authenticates with Microsoft Foundry and exposes a WebSocket endpoint (for example, `wss://<your-host>/voice`) that relays WebRTC control messages while audio travels directly between the browser and Foundry.

```html
<foundry-voice-chat
  id="voice-widget"
  url="wss://<your-host>/voice"
  protocol="realtime"
  transport="webrtc"
  variant="full"
  placement="bottom-right"
></foundry-voice-chat>
```

See [widget-local-backend/README.md](./widget-local-backend/README.md) for a complete Node.js backend example.

### Option C: Connect directly to a Microsoft Foundry project endpoint

Set `url` to your Foundry project endpoint and `agent-name` to your saved voice agent name. Direct Foundry connections require a short-lived Entra ID access token for `https://ai.azure.com/.default`, which you supply dynamically inside the `foundry-voice:call` event using `event.detail.setConfig(...)`:

```html
<foundry-voice-chat
  id="voice-widget"
  url="https://<resource>.services.ai.azure.com/api/projects/<project>"
  agent-name="my-voice-agent"
  transport="webrtc"
  protocol="auto"
  variant="full"
  placement="bottom-right"
></foundry-voice-chat>

<script>
  const widget = document.getElementById("voice-widget");

  widget.addEventListener("foundry-voice:call", (event) => {
    event.detail.setConfig(
      getEntraAccessToken().then((accessToken) => ({ accessToken })),
    );
  });
</script>
```

> Note: `event.detail.setConfig(...)` accepts either a plain config object or a `Promise` that resolves to a config object (for example, `event.detail.setConfig(fetchConfigWithToken())`).

See [widget-foundry/README.md](./widget-foundry/README.md) for a complete example using `@azure/msal-browser` and local Azure CLI authentication.

## 3. HTML attributes reference

### Connection attributes

| Attribute | Values / Format | Description |
| --- | --- | --- |
| `url` | `wss://...` or `https://<resource>.services.ai.azure.com/api/projects/<project>` | WebSocket relay URL or direct Foundry project endpoint. |
| `agent-name` | string | Saved Foundry voice agent name (used with direct Foundry project URLs). |
| `api-version` | string (default `"v1"`) | Foundry API version for direct connections. |
| `transport` | `"webrtc"` \| `"websocket"` | Media transport protocol. Use `"webrtc"` for browser voice calls. |
| `protocol` | `"auto"` \| `"realtime"` \| `"live"` | Voice agent protocol. `"auto"` detects the agent protocol and default structured inputs on direct Foundry connections. |
| `agent-version-override` | string | Optional saved agent version override. |
| `structured-inputs` | JSON object string | Optional key-value inputs sent to the agent (for example, `'{"display_name":"Alex"}'`). |
| `store` | `"true"` \| `"false"` | Controls whether Foundry stores the conversation. |
| `responses-delegation` | `"true"` \| `"false"` | Enables responses delegation for Live protocol sessions. |
| `foundry-features` | string | Optional `Foundry-Features` header value when using preview features (for example, `"VoiceAgents=V1Preview"`). |
| `override-config` | JSON object string | Advanced session configuration overrides. |
| `config-url` | URL string | Optional URL to fetch widget configuration JSON. |

### Layout and appearance attributes

| Attribute | Values / Default | Description |
| --- | --- | --- |
| `variant` | `"tiny"` \| `"compact"` \| `"full"` (default `"full"`) | Visual size of the collapsed/launcher widget. |
| `placement` | `"top-left"` \| `"top"` \| `"top-right"` \| `"bottom-left"` \| `"bottom"` \| `"bottom-right"` (default `"bottom-right"`) | Screen corner or edge where the floating widget is placed. |
| `layout` | `"default"` \| `"page"` \| `"side-panel"` (default `"default"`) | Container layout mode. |
| `default-size` | `"compact"` \| `"expanded"` (default `"compact"`) | Initial panel size when opened. |
| `default-expanded` | boolean (default `false`) | Open the widget panel on initial load. |
| `always-expanded` | boolean (default `false`) | Keep the widget panel open and prevent collapsing. |
| `dismissible` | boolean (default `false`) | Allow the user to dismiss the widget. |
| `start-collapsed` | boolean (default `false`) | Start the launcher in a collapsed state. |
| `show-resize-button` | boolean (default `true`) | Show the button to toggle between compact and expanded panel sizes. |
| `mobile-fullscreen` | boolean (default `true`) | Expand to full screen on small mobile viewports. |
| `show-avatar-when-collapsed` | boolean (default `true`) | Show the avatar in the collapsed launcher. |
| `avatar-image-url` | URL string | Custom avatar image URL. |
| `avatar-orb-color-1` | CSS color (default `"#0078d4"`) | Primary gradient color for the default orb avatar. |
| `avatar-orb-color-2` | CSS color (default `"#50e6ff"`) | Secondary gradient color for the default orb avatar. |
| `syntax-highlight-theme` | `"light"` \| `"dark"` (default `"light"`) | Code block syntax highlighting theme in transcripts. |

### Interaction and content attributes

| Attribute | Values / Default | Description |
| --- | --- | --- |
| `mic-muting` | boolean (default `true`) | Show the microphone mute toggle button. |
| `transcript` | boolean (default `true`) | Display the live conversation transcript. |
| `text-input` | boolean (default `true`) | Allow users to type messages in addition to speaking. |
| `text-contents` | JSON object string | Override built-in UI labels and messages. |
| `show-agent-status` | boolean (default `true`) | Show agent listening/speaking status in the UI. |
| `show-conversation-id` | boolean (default `false`) | Display the conversation ID in the panel. |
| `end-confirmation` | boolean (default `false`) | Ask for confirmation before ending an active call. |
| `allow-events` | boolean (default `false`) | Allow programmatic user messages sent via the `foundry-voice:user-message` event. |
| `markdown-link-allowed-hosts` | comma-separated hosts or JSON array | Restrict clickable links rendered in transcript Markdown to specific hosts. |
| `markdown-link-include-www` | boolean (default `true`) | Automatically allow the `www.` subdomain for allowed Markdown link hosts. |
| `markdown-link-allow-http` | boolean (default `false`) | Allow `http://` links in transcript Markdown (by default only `https://` is allowed). |

## 4. JavaScript events

### Listening to widget events (outbound)

Attach standard `addEventListener` handlers to the `<foundry-voice-chat>` element:

```html
<script>
  const widget = document.getElementById("voice-widget");

  widget.addEventListener("foundry-voice:call", (event) => {
    // Cancelable. Call event.preventDefault() to block the call,
    // or event.detail.setConfig(configOrPromise) to update config before connecting.
    console.log("Starting call with config:", event.detail.config);
  });

  widget.addEventListener("foundry-voice:status", (event) => {
    // { status, ready, isAudioBlocked }
    console.log("Status:", event.detail.status, "ready:", event.detail.ready);
  });

  widget.addEventListener("foundry-voice:mode", (event) => {
    // { mode, isSpeaking, isListening }
    console.log("Mode:", event.detail.mode);
  });

  widget.addEventListener("foundry-voice:message", (event) => {
    // { message }
    console.log("Transcript message:", event.detail.message);
  });

  widget.addEventListener("foundry-voice:error", (event) => {
    // { code, message, error }
    console.error("Widget error:", event.detail.code, event.detail.message);
  });

  widget.addEventListener("foundry-voice:disconnect", (event) => {
    // { reason, ... }
    console.log("Disconnected:", event.detail.reason);
  });
</script>
```

### Controlling the widget with events (inbound)

You can dispatch events on either the `<foundry-voice-chat>` element or `document`:

- **Expand, collapse, or toggle the panel:**

  ```js
  widget.dispatchEvent(
    new CustomEvent("foundry-voice:expand", {
      detail: { action: "expand" }, // "expand" | "collapse" | "toggle"
    }),
  );
  ```

- **Send a text message into the conversation** (requires `allow-events="true"` on `<foundry-voice-chat>`):

  ```js
  widget.dispatchEvent(
    new CustomEvent("foundry-voice:user-message", {
      detail: { message: "Check the status of my order." },
    }),
  );
  ```

## 5. Browser and security requirements

- **Secure context required:** Microphone access requires `https://` in production, or `http://localhost` / `http://127.0.0.1` for local development.
- **Pin version and SRI hash:** Always keep the pinned version URL, `crossorigin="anonymous"`, and `integrity` hash on the `<script>` tag.
- **Do not embed secrets in HTML:** Never put API keys or long-lived tokens in attributes or static files. Use a backend relay, or acquire short-lived Entra ID tokens per call in `foundry-voice:call`.
- **CORS / allowed origins:** When connecting to a hosted relay, add your website's exact origin (for example, `https://www.example.com`) to the relay's `ALLOWED_ORIGINS` setting.

## 6. Samples in this folder

| Sample | Connection pattern | Description |
| --- | --- | --- |
| [widget-relay](./widget-relay/README.md) | Hosted relay | Standalone HTML page connecting to an existing hosted voice relay over WebRTC. |
| [widget-local-backend](./widget-local-backend/README.md) | Backend relay | Local Node.js server using `DefaultAzureCredential` to authenticate and relay WebRTC signaling. |
| [widget-foundry](./widget-foundry/README.md) | Direct Foundry | Direct browser connection to a Foundry project endpoint using local Azure CLI auth or `@azure/msal-browser`. |
