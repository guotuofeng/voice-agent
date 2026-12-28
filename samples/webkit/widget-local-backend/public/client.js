// Copyright (c) Microsoft Corporation. All rights reserved.

const widget = document.getElementById("voice-widget");
const status = document.getElementById("status");
widget.setAttribute("inert", "");
const response = await fetch("/api/config", { cache: "no-store" });
if (!response.ok) {
  throw new Error(`Unable to load voice-agent configuration (HTTP ${response.status}).`);
}
const config = await response.json();
const relay = new URL("/voice", window.location.href);
relay.protocol = relay.protocol === "https:" ? "wss:" : "ws:";
widget.setAttribute("url", relay.href);
widget.setAttribute("protocol", config.protocol);
widget.removeAttribute("inert");

widget.addEventListener("foundry-voice:status", ({ detail }) => {
  status.textContent = `Status: ${detail.status}`;
});
widget.addEventListener("foundry-voice:error", ({ detail }) => {
  status.textContent = `Error (${detail.code}): ${detail.message}`;
});
widget.addEventListener("foundry-voice:disconnect", ({ detail }) => {
  status.textContent = `Disconnected (${detail.reason})`;
});
