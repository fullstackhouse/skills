---
name: signed-in-browser
description: Do a step on a website the user is signed into — an admin console, a billing or usage dashboard, a vendor order page, an OAuth/API-key settings page — by starting a Codex agent that drives the user's real Chrome through Paseo, instead of handing the step to the user. Use when a step needs the user's web login and no CLI, API or MCP tool reaches it, or when the user says "use my chrome/browser", "do it via the browser", "can't you do this for me". Needs Paseo on the machine where the user's Chrome runs. Stops for the user only at consent, secrets, payments and destructive changes.
---

# signed-in-browser

You are running **signed-in-browser**. Goal: get one web step done in the user's own, already signed-in Chrome without making the user do it — and bring them in only where a human must decide.

Why a Codex agent: Claude agents under Paseo usually have no tool that reaches the user's real Chrome (Claude in Chrome needs `--chrome` and the same claude.ai account as the extension). Paseo's own browser and Playwright are signed out of everything. Codex's bundled **Chrome plugin** talks to the user's real Chrome through its extension, so a Codex agent can do it.

## 0. Gate

1. **No tool first.** If a CLI, API or MCP tool can do the step (`gh`, `tailscale`, a provider API, `tofu`), use it and stop here — one cheap command settles it. A tool that does only the read half (lists, but can't delete) still means the browser for the other half. The browser is for what has no other door.
2. **Same machine.** Paseo `list_hosts`: `self` is the host you run on; its `label` tells a laptop/desktop (e.g. "…MacBook Pro") from a server box (e.g. "work-box"). The Codex agent must run where the user's Chrome runs. If `self` is a server, don't reach across: file one ask whose send action hands this step to an agent on the user's machine (`paseo-handoff`), and stop.
3. **Codex is there.** `inspect_provider codex` → `status: available`. If not, go to step 5 (fallback).

## 1. Write the brief

One step, one brief. Name:

- **URL** to open — the app's own URL (console, dashboard), not the vendor's marketing site — and the **goal** in one sentence.
- **What to read back**: the exact facts you need (ids, prices, a table), as plain text, plus the final page URL as evidence. If the premise may not hold (the thing may not exist, or may not be the one you mean), ask it to say which claims the page confirms and which it can't.
- **Stop points** (the agent stops, leaves the tab open, and reports `NEEDS_HUMAN: <what, on which page>`) — always these, plus any the task adds:
  - creating, revealing, copying or rotating a secret (API key, token, client secret, password);
  - paying, ordering, subscribing, changing a plan;
  - deleting or removing anything, granting access or roles, OAuth consent;
  - a login, 2FA or CAPTCHA prompt — stop at once, don't try to sign in.

Read-only navigation, search, filtering and reading pages need no stop.

## 2. Start the Codex agent

Paseo `create_agent`, on the host from step 0:

- `provider`: `codex/<default model>` (`list_models codex`, the `isDefault` one; `settings.thinkingOptionId: "medium"` for multi-page filtering). `settings.modeId`: `full-access` (the Chrome plugin's Node runtime and extension socket are blocked by the default sandbox).
- `title`: `Browser: <step>`; `background: true`; `notifyOnFinish: true`.
- `initialPrompt` — this template, filled in:

```text
Use the Chrome plugin (control-chrome skill) to work in the user's real Chrome; the user explicitly asks for Chrome.
Connect with the plugin's own browser client, not the unified-computer-use `cua.createBrowserTab` path (that one fails under Paseo with "browser access host is unavailable"):
  node_repl → const { setupBrowserRuntime } = await import("<chrome plugin root>/scripts/browser-client.mjs");
  const agent = await setupBrowserRuntime(); const chrome = await agent.browsers.get("chrome");
  then read chrome.documentation() and open your own tab.
The plugin root is usually ~/.codex/.tmp/bundled-marketplaces/openai-bundled/plugins/chrome; if not, find ~/.codex -path '*plugins/chrome/scripts/browser-client.mjs'.

Task: <goal>. Start at <URL>.
Report back, as plain text: <facts to read back>, the final page URL, and which Chrome tab you left open.

Stop points — do NOT do these; stop, leave the tab open on that page, and end your reply with `NEEDS_HUMAN: <what, on which page>`:
<stop points from step 1>
Never put a secret value in your reply. Don't edit files in any repository.
Don't call ask, status or other agent-coordination tools: only report; the agent that started you talks to the user.
If the Chrome connection fails, try once more, then end with `BROWSER_UNAVAILABLE: <exact error>`.
```

Keep the returned agent id. Wait for its finish notification; if none comes, check every minute or two with `get_agent_activity` (`limit: 1` returns its last reply whole). `get_agent_status` is not a reliable "done" signal — it can stay `running` after the reply is written. Browser steps are slow (5–25 min is normal); after 30 min with no reply, treat it as `BROWSER_UNAVAILABLE`.

## 3. Act on the reply

- **Done** → verify independently where you can (the API sees the new resource, the number matches another source), then continue the original work. A report of success is not proof; for pure reads, keep the page URL it reported as the evidence.
- **Found, but ambiguous or against the premise** (the match is still in use, two candidates) → don't act; file a decision ask with what it found and one option per reading.
- **`NEEDS_HUMAN`** → file **one** ask: title = the decision in plain words; body = what the agent found, the page left open in Chrome, and exactly what will happen on each button. Actions:
  - consent / payment / delete / grant → a send action whose prompt names the Codex agent id and tells you to `send_agent_prompt` it to do that one action and report back;
  - secret → the user reveals it themselves in the open tab; give the one command that moves it from the clipboard to its destination (e.g. `pbpaste | gh secret set NAME -R owner/repo`) and a "Done" send action so you verify it landed. The secret never passes through any agent;
  - login / 2FA / CAPTCHA → "Signed in, continue" send action whose prompt names the Codex agent id and resumes it.

Keep the Codex agent unarchived while an ask can still resume it.
- **`BROWSER_UNAVAILABLE`** or no reply → step 5.

## 4. Clean up

`archive_agent` the Codex agent once its step is accepted and no open ask can still resume it. Say in your reply which tab it left open, if any.

## 5. Fallback: the user does it

Only when step 0's gate or the Codex agent failed. File one ask with the exact URL, every field value, the stop point the user must handle, the error that blocked the agent, and a "Done" send action so you verify the result. Don't make the user debug the browser connection.

## Hard rules

- **Never hand the user a signed-in web step before trying this skill**, unless step 0 sent you elsewhere.
- **The stop points are not optional.** The user's Chrome holds every login they have; the agent does nothing irreversible, paid or secret-bearing without a click.
- **No secret in any transcript**: not in the brief, the reply, the ask, or a file.
- **One step per agent.** A second, unrelated web step gets its own brief and agent.
