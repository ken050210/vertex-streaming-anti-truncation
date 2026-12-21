# Changelog

[中文](CHANGELOG.zh-CN.md) | English

## Gateway 0.25.6 / SillyTavern 0.22.5

- With preset exclusion enabled on customized SillyTavern hosts, the extension preserves Izumi continuation instructions on both send and regenerate while encoding the player action in `<advice>`. Short inputs that repeat preset wording and earlier advice tags no longer confuse the match.
- Gateway and Docker share the release version. Gateway request handling is unchanged. [Validation](docs/VALIDATION.en.md)

## Gateway 0.25.5 / SillyTavern plugin 0.22.4

- The gateway, Docker image and Tavern extensions now encode multiline text following a stray `<3`. Recent-message matching skips copies inside closing tags and handles trimming together with newline normalization.
- Customized SillyTavern can track text through message reconstruction, mixed templates and chat macros when excluding presets. Izumi prompt rewrites no longer block sending. The extension also handles Meow context updates, tool results and late additions. If a message remains ambiguous, the panel reports it and the extension sends that message unchanged while encoding the others.
- Update the [host patches and frontend extension](docs/SILLYTAVERN.md#定制酒馆的转码范围) together on customized installations. [Validation](docs/VALIDATION.en.md)

## Gateway 0.25.4 / SillyTavern 0.22.3

- **Custom single-field preset text tools (Gateway, SillyTavern, TauriTavern, PayGo)**: [transport-tool-name.mjs](src/transport-tool-name.mjs) no longer hardcodes the single parameter name to `content` and now accepts any single required string field (such as `submit_story_output` with required `response`). The resolved `textField` now flows through [anti-truncation.mjs](src/anti-truncation.mjs), [vertex-text-stream.mjs](src/vertex-text-stream.mjs), [tag-stop.mjs](src/tag-stop.mjs), [gateway.mjs](src/gateway.mjs), [sillytavern.mjs](src/sillytavern.mjs), [tauritavern.mjs](src/tauritavern.mjs), and [paygo.js](integrations/sillytavern/paygo.js) for native argument streaming, OpenAI-compatible SSE/buffered decoding, and tag-stop clipping.
- **Single-target `toolConfig` support**: Requests that declare auxiliary tools (e.g. `fetch_manuscript_reference`) and tool history while targeting the preset text tool via `toolConfig.functionCallingConfig.allowedFunctionNames` are normalized to preserve native Vertex argument streaming; `mode: "NONE"` or excluding the target tool bypasses with `target-tool-choice`. Covered by 7 new unit tests and live `gemini-4-hydrogen` verification on an isolated `SillyTavern 1.19.0` instance. [Validation](docs/VALIDATION.en.md)

## Gateway 0.25.3 / SillyTavern 0.22.2

- **Gateway 0.25.3**: Fixed the console staying stuck on `1` active request with Stop Gateway disabled after cancellation or stalled streams. Abort signals now propagate through tokenization, WebP encoding, bounded JSON/error reading, `gemini-compat`, `vertex-long-decode`, and explicit stream reads; `/api/status` reports active request stage details, and console `refresh()` applies `/api/status` even if `/api/events` fails or races while also refreshing on `visibilitychange`. Mid-stream errors now log `upstreamRead` diagnostics (`stage`, `bytesSent`, `causeCode`), and `gemini-4-argon` long-decode + tag-stop avoids duplicate continuation `POST` calls after client abort or retry.
- **SillyTavern plugin 0.22.2**: Added `br` and `deflate` decoding plus explicit `unsupported_content_encoding` rejection (e.g. `zstd`), guarded response teardown on HTTP `101 upgrade` and pre-header `close`, and recognized `Z_BUF_ERROR` / `Z_DATA_ERROR` / `Z_MEM_ERROR` in error diagnostics. Fixed SemVer `+build` and `-prerelease` handling in `compareVersions`, added a timeout retry and sequence guard for `/status` checks, cleared stale backend warnings after successful generations, skipped silent startup checks on text-only PayGo, suppressed false user-stop error banners when a cancelled row pairs with server `disconnected`, and read `./manifest.json` before `../../manifest.json` during startup `503`.
- **TauriTavern extension 0.22.2**: Omitted regions now follow `tavernDefaultsToGlobal` (`global` for `gemini-4-carbon`/`neon`/`hydrogen` rather than forcing `us-central1`), and requests carrying region-bound `cachedContent` / `cached_content` remain pinned to the primary region on HTTP 429. [Validation](docs/VALIDATION.en.md)

## SillyTavern plugin 0.22.1

- Fixed a false stream interruption in the direct SillyTavern integration. When a valid HTTP terminator arrived in separate reads, the old client could discard response text still waiting to be decoded. The plugin now drains the complete reply through Tavern's configured request proxy. Actual disconnects still surface as errors, and Recent Requests reports whether the HTTP message was complete. [Before-and-after validation](docs/VALIDATION.en.md)

## SillyTavern 0.22.0

- TauriTavern can retry a rate-limited Vertex generation in up to two configured fallback regions. Buffered and streaming requests recognize both HTTP 429 and TT's initial stream error. Once model output begins, the request stays in its original region.

## SillyTavern 0.21.1

- Fixed input encoding when Izumi 1029 moves the player's input into the previous assistant message after Tavern has marked the chat history. Both the first send and regeneration now encode the moved Advice text in the chat-floor and preset-excluding scopes.

## SillyTavern 0.21.0

- The patched Tavern can encode the current input, user and assistant history sent to the model, and database tables, indexes and recalled summaries injected into the request. Fixed a pre-send error when this scope was selected without the database extension loaded.
- A second scope encodes all context except preset prompts. It includes character data and ordinary worldbook entries. Tavern tracks the source during assembly, so a preset prompt and a chat message can share both role and text and still be handled separately. Verified with Izumi 1029 and Meowssiah 2.1.7. [Scope and compatibility guide (Chinese)](docs/SILLYTAVERN.md#定制酒馆的转码范围)
- Input Encoding now shows the last 32 automatic selections with the chosen format, scope and time. A selection is recorded before dispatch and remains available after an upstream error, interrupted stream or manual stop. On the patched Tavern, a selection ID links the record to the outgoing request in the monitor.

## Gateway 0.25.2 / SillyTavern 0.20.7

- Add Account now works when the gateway console is opened over HTTP on a local network. Save and apply the configuration to include the new account in rotation.
- With 429 regional fallback enabled, the Tavern plugin uses the region selected in the Vertex panel when the generation request omits it. Carbon, Neon and Hydrogen start at `global` when neither specifies a region. Update the extension and server plugin, restart SillyTavern, and refresh the page.

## SillyTavern 0.20.6

- Fixed a server crash during regional fallback when the first Vertex region returned HTTP 429 with data still buffered. The plugin now closes the old response and streams the reply from the fallback region.
- Update the frontend extension and server plugin, restart SillyTavern, and refresh the page.

## Gateway 0.25.1 / SillyTavern 0.20.5

- The Tavern extension shows the latest failure and its copy button next to Check Plugin Connection. Generation and manual connection checks both produce reports. Recent Requests keeps earlier failures available.
- Tavern checks the paired server plugin, regional settings and request dispatch, and identifies configuration, authentication and response-format problems. Malformed non-streaming plugin JSON over 512 KiB now produces an error report.
- Failed rows in the gateway overview and request log can copy the full request ID and diagnostics. Both UIs select the report for manual copying if the clipboard is unavailable.

## SillyTavern 0.20.0

- Copy the failed generation's diagnostic report above the chat input. Recent Requests in the Vertex connection panel also covers pending requests and the last completed reply. Reports match browser and server evidence by request ID, with environment, transport, network cause and stream timing.

## Gateway 0.25.0 / SillyTavern 0.19.0

- Standard Vertex connections can select a primary location and an ordered list of fallback locations for HTTP 429 responses. Regional failover is off by default. Each new request starts in the primary location.
- The gateway keeps a separate list per account and shares its existing retry budget across attempts. The SillyTavern plugin supports up to two fallback locations. Both honor `Retry-After` and keep continuation tokens in the region that issued them.

## Gateway 0.24.0 / SillyTavern 0.18.0

The plugin and gateway now compare alternating Unicode, a shared character table and GBK hex using local Gemma token counts. Each candidate includes its reading guide, delimiters and any table. All three formats can also be selected manually.

## Gateway 0.23.0

The standalone gateway adds normal, buffered and streaming anti-truncation profiles for Gemini 4 Neon. For existing model lists, use the Neon button in the console and save. Direct Vertex requests support XHIGH thinking and Neon cost estimates.

## Gateway 0.22.0 / SillyTavern 0.17.1

- In Meow compatibility mode, plain text turns without a tool declaration use the built-in `router_emit`. Turns declaring `soliumbra_reply` use the preset fields.
- The gateway can Unicode-encode the current input and the last two assistant floors. Update the Tavern floor bridge and add `router_unicode_input: recent` to the custom request body. [Encoding setup](docs/GATEWAY.en.md#unicode-input)
- Native Vertex streams can disconnect at a tag (default), wait up to 250 ms for final usage, or read the same request to its natural end. Confirmed usage reaches the request log and clients requesting `stream_options.include_usage`. Generation after the tag may incur charges. [Cutoff settings](docs/GATEWAY.en.md)
- The Tavern extension paints Meow planning before coalesced story text. SillyTavern uses its request proxy for OAuth and generation. TauriTavern surfaces host API errors on structured turns.
- Added an optional argument-streaming patch for a pinned `vertex2openai` upstream revision. [Patch and validation notes](patches/vertex2openai/README.md)

## Gateway 0.21.0

Generation requests now retry upstream HTTP 429 on the same account. The default is 10 additional attempts at 5-second intervals. Adjust both under Connection settings → Local gateway, or set the count to 0 to disable. Streaming output already sent to the client is never replayed.

## Gateway 0.20.0

Meowssiah 2.1.5 users can enable compatibility in the standalone gateway console or set `MEOW_COMPAT=true`. Select the streaming anti-truncation model and enable streaming in Tavern. In one live Gemini 4 Carbon run, Tavern showed planning at 16.8 seconds and story text at 20.0 seconds. Both grew on screen before generation ended.

## SillyTavern 0.17.0

Enable Meowssiah compatibility in the Vertex panel for Meowssiah 2.1.5. Planning appears before the story. Registered columns follow the preset display order, and an omitted optional extra does not hold up the story. Numbered deep-planning steps keep their original text. Older floors retain their original story field when the current declaration changes.

The option defaults to off. Turning it off restores the saved transport tool name and the previous native streaming behavior. Update both the extension and server plugin, restart SillyTavern, and refresh the browser.

## SillyTavern 0.16.1 / Gateway 0.19.1

With native Vertex argument streaming, a story field that starts before the first planning text is displayed immediately. Late planning text follows the story. This applies to Meowssiah 2.1.0 in streaming anti-truncation mode with the preset text tool set to `soliumbra_reply`.

## SillyTavern 0.16.0 / Gateway 0.19.0

The plugin and gateway now ship the previously deployed optional exempt-block setting, including cross-chunk matching.

For Meowssiah 2.1.0, select `soliumbra_reply` as the preset text tool. The transport preserves the declared fields, history and tool choice, and streams formatted text as upstream arguments arrive. Out-of-order sections wait for their display position. Tag cutoff counts displayed tags outside exempt blocks and keeps the matched closing tag. Missing required sections, interrupted streams and token-limit endings are not confirmed as complete replies.

## SillyTavern 0.15.0 and Gateway 0.18.1

- Forward the selected thinking level for Gemini 4 Carbon, Hydrogen and supported Gemini 3 text models. Gemini 3.1 Pro receives a medium preset as `MEDIUM`. Gemini 2.5 retains its token budgets.
- Tavern's Unicode and optimized input modes can encode the two most recent assistant messages together with the current input.

- The gateway and Tavern plugin now use the text tool name setting to select a tool already declared by the preset, such as `game_content(content)`. An empty field keeps the built-in transport.

## SillyTavern 0.14.0 · Final usage after a tag cutoff

- The optional natural-end mode streams text up to the configured tag and reads the same request to its end for Google's final usage. Generation beyond the tag can be billed. Existing profiles keep immediate cutoff or the 250 ms wait. [Tag cutoff and usage (Chinese)](docs/SILLYTAVERN.md#自定义标签截停)
- The Tavern panel groups input encoding and tag cutoff settings. New profiles opt in to tag cutoff, and upgrades keep the effective rule. Users who enabled Argon long decode can still turn it off. New installations enable automatic continuation through the standalone gateway. [Tavern settings (Chinese)](docs/SILLYTAVERN.md#使用)
- Tavern can use a fixed name such as `scene_reply` for the text transport tool. Client tools keep their names. An exact clash with the configured name stops the request before generation. [Text transport tool name (Chinese)](docs/SILLYTAVERN.md#正文传输工具名)

## SillyTavern 0.13.1 · First request after restart

Optimized input now waits for the first Gemma token count before requesting the second. This lets SillyTavern 1.19 finish loading its tokenizer and use both counts on the first request after a restart.

## SillyTavern 0.13.0 · Optional Chinese input encoding

The Vertex panel offers optimized encoding for the current input or the full context. It compares alternating Unicode escapes with a shared table of frequent characters, includes the reading guide in the estimate, and shows the selected format. Existing selections carry over. [Input encoding guide](docs/SILLYTAVERN.md#优化转码实验)

## SillyTavern 0.12.1 · Usage at tag cutoff

A clipped reply carries Google's final token and cache counts when the provider supplies them. With partial data, the receipt preserves known fields and the native server can estimate visible text locally. The Vertex panel offers an optional 250 ms wait for the final usage event. [Tag cutoff and metering](docs/SILLYTAVERN.md#自定义标签截停)

## Gateway 0.18.0 · Gemini 4 Carbon (2026-11-10)

The gateway routes all three `gemini-4-carbon` profiles to Vertex `global`, including when the account uses a regional endpoint for other models. Express users must supply their Google Cloud project ID. To add Carbon to a saved model list, select the variants in the console and click **添加 Gemini 4 Carbon（global）**. [Gateway guide](docs/GATEWAY.en.md#model-library-and-variants)

## Gateway 0.17.0 / SillyTavern 0.12.0 (2026-11-10)

Unicode input now has two scopes. Current input keeps the existing floor match. Full context encodes system instructions and conversation text, including the current input, while preserving tool arguments, attachments and separate tool results. Existing Unicode settings keep current-input mode. Both text-to-image scopes render ❤, ❤️, 🙂, flags, skin tones and common emoji sequences. Errors for missing glyphs and malformed sequences identify the message part and code point.

When Google blocks a prompt, clients receive the reason code, explanation and blocked categories that Google supplied. Tavern also reports errors carried by an HTTP 200 response or arriving after streamed text has started. Diagnostic text is redacted and limited to 4096 characters.

Ordinary SillyTavern can use Vertex PayGo 0.6.1-pre1 alongside the extension. PayGo selects the tier, prepares the ticket and records usage. Update both anti-truncation components, restart Tavern and reload the page. [Tavern guide (Chinese)](docs/SILLYTAVERN.md) · [Validation](docs/VALIDATION.en.md)

## SillyTavern 0.11.0 / TauriTavern custom tag stop (2026-11-08)

TauriTavern's Vertex panel supports the same custom tag stop as SillyTavern. The extension keeps text through the matching closing tag in both streaming and buffered replies. The default is two complete `<tucao>…</tucao>` pairs. [TauriTavern guide (Chinese)](docs/SILLYTAVERN.md#tauritavern)

## Gateway 0.16.2 / SillyTavern 0.10.0 — Stream replies after rendering text to images (2026-11-06)

In the SillyTavern Vertex panel, select streaming anti-truncation and either text-to-image option, then enable streaming in Tavern. Once the plugin renders the selected text as WebP pages, Vertex streams the answer and Tavern receives each restored text fragment as it arrives. The panel reports the transport used by the server. Buffered and image-only requests still deliver complete replies.

Both image modes passed live tests through the SillyTavern 1.19.0 plugin backend with Gemini 4 Argon. See the [timings and readback results](docs/VALIDATION.en.md).

## Gateway 0.16.1 / SillyTavern 0.9.1 — Streaming anti-truncation with client tools (2026-11-05)

The 0.16.1 / 0.9.1 patch isolates the browser-metadata regression test from Node 22 HTTP globals; runtime behavior is unchanged from the initial 0.16.0 / 0.9.0 tags.

- Native argument streaming carries text and client calls together: text is restored progressively, while complete client calls retain thought signatures, Gemini 4 call IDs and tool-result linkage. Repeated calls to the same tool, nested objects, arrays and scalar arguments are supported; unfinished calls are never delivered for execution.
- Translatable image, tool and tool-history requests can use the gateway's native argument stream. SillyTavern and TauriTavern also support streaming text beside client tools. TT retains its own media/history conversion and requires a version that replays native tool history.
- Verified with 284 offline tests and two live Gemini 4 Argon requests through the official TT 2.4.0 Rust backend: inline image, progressive text, two executed fixture tools and result replay. WebView UI, existing character workflows and arbitrary third-party tools remain untested. Native web search and untranslatable requests retain their existing bypass rules. Progressive delivery through custom upstreams still depends on the upstream.

## Gateway 0.15.0 / SillyTavern 0.8.0 — Custom tag stop

**Custom tag stop**: enabled by default with tag name `tucao` and count `2`. Edit the tag name and count in the gateway console or SillyTavern Vertex panel; for example, `A` + `1` stops after a complete `<A>…</A>` pair. CLI: `TAG_STOP=true`, `STOP_TAG=tucao`, `STOP_COUNT=2`; set `TAG_STOP=false` to disable. Legacy `TUCAO_STOP` remains a toggle alias, and existing explicit opt-outs stay off. Matching is exact, case-sensitive, and requires tags without attributes. Unmatched closing tags do not count; same-name nesting counts as one outermost pair. Only anti-truncation replies are affected. Keep the matched closing tag and discard everything after it, **including any later MVU update block**. Counting resets per request, including Continue, and excludes history, thoughts and real-tool arguments. Replies below the count, normal profiles and bypassed requests are unchanged. Tags may span streaming chunks; streaming cancels upstream reading, while non-streaming clips after the full reply arrives. No final usage is fabricated and incurred charges remain. This release required both SillyTavern components to be updated. TT support came later.

## Gateway 0.14.0 / SillyTavern 0.7.0 — Optional second-tucao stop (2026-11-04)

Optional **stop after the second tucao section**: off by default. Enable it in the gateway console (`TUCAO_STOP=true` for CLI), or in the SillyTavern Vertex panel. When anti-truncation is active, keep the second complete, case-sensitive `</tucao>` and discard what follows; text after the first tag continues normally. Tags may span streaming chunks. Streaming cancels upstream reading; non-streaming clips after the full reply arrives. Thoughts and real-tool arguments do not count. Fewer than two tags, normal profiles and bypassed requests are unchanged. Counting starts anew for each request, including Continue; history is excluded. Use only for presets with two tucao sections per reply. A local stop does not fabricate final token usage or reverse upstream charges. This version required both SillyTavern components. The switch was available in the gateway and SillyTavern.


## Gateway 0.13.1 / SillyTavern 0.6.3 — Transport prompt update (2026-11-03)

Tags: `gateway-v0.13.1`, `sillytavern-v0.6.3`; Docker: `0.13.1` / `latest`.

- Clarify that the transport carries the requested reply, preserving language, sections, formatting and markup without unsolicited transport, tool-selection or serialization commentary.
- Finish the call when content is complete; avoid repetitive filler while preserving repetition explicitly requested by the task. Client tools, continuation, stable tool names and decoding remain unchanged.
- Git-installed plugins, the installer ZIP, standalone gateway and Docker include the same core change. Update both Tavern components, restart the server and refresh the page; pull and recreate Docker containers while retaining their data volume.
- No loop detector or user-preset changes. All 257 offline tests passed; real-model effectiveness remains unverified.

## Standalone gateway 0.13.0 — optional weak and keyless access (2026-10-30)

Tag `gateway-v0.13.0`, Docker image `0.13.0`. The SillyTavern installer is released separately as `sillytavern-v0.6.2`.

- Strict access remains the default. Explicitly select weak-key access (1–512 visible ASCII characters) or keyless access through the console or `GATEWAY_KEY_MODE`.
- Console transitions to weak or keyless access require confirmation. Keyless mode opens both API and console access, clears the saved gateway key and accepts omitted or placeholder client keys. Anyone who can reach the service can call models, read logs and change settings.
- Access-mode changes invalidate other console sessions. Settings survive restart; returning to keyed access requires a key. Host, Origin and CSRF checks remain active.
- Updated bilingual setup, Docker and validation documentation. The Docker smoke test now exercises strict/weak/keyless transitions, keyless persistence after container replacement, and restoring strict authentication without model inference.

## SillyTavern integration 0.6.2 — Unicode input for single-floor game cards (2026-10-30)

Tag `sillytavern-v0.6.2`, including the one-step installer and SHA-256 checksums. Both halves report 0.6.2. The functional change is in the UI extension (TauriTavern runs the same extension); the gateway's floor bridge script is unchanged.

- SillyTavern UI extension, Unicode input: when the chat has no real user floor (or the latest one is empty), the text of the chat variable 我的行动 is matched and encoded instead. Single-floor game cards such as 诡秘之主：第五纪 keep the whole game in message 0 and pass the player's input through their injections and the preset's `{{getvar::我的行动}}`; until now every generation stopped with "no real user floor". Chats that have a user floor still use only that floor's text.
- The panel's option label, status lines and stop message now speak of "user input".
- Validation: new offline tests cover the order of the two sources and a simulated single-floor request in which both copies of the input (the `<new_user>` block and the "[我的行动]" injection) are encoded while tag lines stay unchanged.

## Standalone gateway 0.12.0 — opt-in account rotation (2026-10-29)

Tag `gateway-v0.12.0`, Docker image `0.12.0`. This release updates the standalone gateway; it does not publish a new SillyTavern integration package.

- Account rotation is off by default. The existing connection remains the primary account; add up to 19 additional accounts in the console or through `GATEWAY_ACCOUNTS_FILE` for CLI deployments. Eligible accounts are selected round robin per request.
- Configure the per-account timeout (default 60 seconds), consecutive failure threshold (2), and cooldown (60 seconds). At the threshold, skip the failed account and try the next eligible one if no output has reached the client. Every account is attempted at most once per request; streaming output is never replayed. The overall request timeout still applies.
- Vertex service accounts, Express keys and OAuth tokens can share a pool; custom upstreams use their own pool. Each attempt rebuilds the endpoint, authentication and transport for its selected account. Accounts share the model list and service tier. Model discovery still uses the primary account.
- Saved credentials are write-only in the console. Account status shows failures and cooldowns; request logs show the account attempts. Saving settings or restarting resets pool state. Retries may incur additional usage, and displayed cost estimates cover only the final attempt's reported usage.
- Updated console and health endpoint version labels, CLI environment examples, bilingual setup and Docker documentation. Existing settings retain single-account behavior until rotation is enabled.
- Validation: 251 offline tests passed, including concurrent distribution, failover thresholds, cooldown recovery, authentication and response-body timeouts, client cancellation, no replay after streaming starts, mixed Vertex authentication and settings persistence/redaction. Desktop dark and mobile light UI checks passed with synthetic credentials. No real model inference was performed. See [validation](docs/VALIDATION.en.md).

## SillyTavern integration 0.6.1 — shorter long-decode description

Tag `sillytavern-v0.6.1` (one-step package). The standalone gateway and its Docker image stay at 0.11.0.

- The description under the Vertex panel's long-decode option no longer mentions Continue or the untested combinations with anti-truncation, Express, Flex and Priority. Behavior is unchanged, and the risks remain listed in [Gemini 4](docs/GEMINI4.en.md#output-limits-and-long-decode).
- Only the UI extension changed. A 0.6.0 server plugin keeps working with it; the panel's connection check then suggests updating the server plugin as well.

## Standalone gateway 0.11.0 and SillyTavern integration 0.6.0 — Gemini 4 Argon output limits, optional long decode and cacheable anti-truncation

Tags `gateway-v0.11.0` (Docker image `0.11.0`) and `sillytavern-v0.6.0` (one-step package) share these changes. They affect the standalone gateway, the SillyTavern server plugin and UI extension, and the TauriTavern adaptation. The prepared 0.10.2 / 0.5.3 was never released; its changes are included here.

Output limits and long decode:

- Gemini 4 Argon output limits above one request's maximum no longer fail with `gemini4_long_decode_required`. They are sent as the maximum of the request actually made to Google: 65,536 when it streams, otherwise 32,768 (buffered anti-truncation, Tavern's connection test and background generations, image input). A custom upstream always gets 32,768 and TauriTavern 65,536. Requests the Tavern plugin leaves to Tavern's own route are unchanged, and saved presets are not modified. The `x-gemini-output-tokens-requested`, `x-gemini-output-tokens-applied` and `x-gemini-long-decode` headers, the gateway log's `outputLimit` and the Tavern panel report the limit sent.
- New opt-in "Gemini 4 Argon 超长回复自动续写" (long decode), off by default, in the gateway console (`GEMINI_LONG_DECODE` in CLI mode) and the Tavern Vertex panel. Argon requests over the single-request limit then use the native `v1beta1` API. When Google ends a request with `CONTINUATION`, the request is sent again with its continuation token until Google finishes, and the parts are joined into one reply with usage added up. Requests are added only when a reply actually exceeds the limit. On the gateway, compatible-endpoint requests switch to the native API when it can carry them; a custom upstream gets the client's limit unchanged. Not available in TauriTavern.
- Known long-decode risks are listed in [Gemini 4](docs/GEMINI4.en.md#output-limits-and-long-decode): anti-truncation across continued requests is untested with real long replies; Express, Flex and Priority on `v1beta1` are untested; each continuation resends and bills the full context; the whole request stays within the upstream timeout; a failure midway ends a stream with an error event and fails a unary reply.
- When an older Tavern server plugin still returns `gemini4_long_decode_required`, the panel asks to update it.
- Native argument streams also accept the string terminator shown in Google's example: a fragment with only `jsonPath` and no value, once the text has started. Missing values, other value types and misplaced terminators still fail. The standalone gateway, the Tavern plugin and TauriTavern share this parser.

Prompt caching with anti-truncation:

- The synthetic anti-truncation tool is now always named `router_emit` instead of a fresh random name per request (`router_emit_` plus 24 hex digits). Tool declarations come before the prompt, so a changing name made every request start differently: Vertex implicit caching never matched, and character settings and chat history were billed at full price every turn.
- Continue no longer switches to a different tool description; only the final instruction differs, so it shares the cache with ordinary requests.
- Since 0.9.0 client tools are declared next to the synthetic tool. If a client tool's name starts with `router_emit`, that request uses a random name (`router_` plus 24 hex digits) so its real calls are not taken for the synthetic one; only that request misses the cache.
- Live comparison in an isolated SillyTavern (Gemini 4 Argon, Standard, `global`, a real preset prompt and a constructed next turn): with anti-truncation off, the next turn reused 49.7% of the prompt (17,265 of 34,713 tokens); with streaming anti-truncation and a fixed name, 49.7% (17,315 of 34,810); with 0.5.2's random names, 0. That run used an earlier build of this fix on 0.8.0. A later run with this release's naming sent byte-identical requests and got no cached tokens that time: implicit caching is not guaranteed, so a fixed name makes a hit possible rather than certain.

Updating and validation:

- Update the half that actually runs: the server plugin in SillyTavern (a Git install updates itself when Tavern starts) together with the extension, the extension in TauriTavern, or the gateway source or image.
- Validation: 237 offline tests passed, including simulated multi-request continuations and client tools named `router_emit` or `router_emit_v2`. Short live Argon requests (service account, Standard, `global`), three before and three after combining the changes, confirmed that streamed and unary `v1beta1` requests accept a 100,000 limit and finish in one request, and that a buffered request capped at 32,768 succeeds. No reply that continues across requests was tested live.

## Standalone gateway 0.10.1 and SillyTavern integration 0.5.2 — Express global routing

Tags `gateway-v0.10.1` (Docker image `0.10.1`) and `sillytavern-v0.5.2` (one-step package) share this fix.

- Express now uses a supplied project ID or project number in `projects/{project}/locations/global`. Previously the standalone gateway treated it as a note and always used the projectless endpoint, which could resolve Argon in `us-central1` despite the console showing `global`.
- Gemini 4 Argon requests without an Express project fail locally with `express_project_required` and guidance to fill it in. Existing configurations remain readable and editable; earlier models retain the projectless endpoint when no project is supplied. The console shows that Express chooses the location in that case.
- The Tavern plugin uses the shared URL builder instead of appending the project path again. Both response modes and both anti-truncation modes retain one upstream request per successful call.
- Validation: 225 offline tests passed. The built Docker image passed 6 focused routing tests and isolated Compose smoke checks. The packaged Tavern code passed 30 tests and all 50 package-file hashes matched. No real provider inference was performed for this fix.

## Standalone gateway 0.10.0 — custom upstream and cost estimates

Tag `gateway-v0.10.0` (Docker image `0.10.0`). Standalone gateway only; the SillyTavern integration stays at 0.5.1 with unchanged code, and a Git-installed server plugin gains an unused `src/pricing.mjs`.

- The request log gains a usage / estimated cost column: each record carries `usage` (input, its cached part, output including thinking) and an `estimatedCostUsd` from Google's list prices built into the gateway. Prices were checked on 2026-10-17 against the Vertex generative AI pricing page. The estimate picks promotional or regular prices by request date, applies the tier the upstream reports (Priority ×1.8, Flex ×0.5), adds 10% for Gemini 3+ outside `global`, and uses long-context rates for 2.5 Pro and 3.1 Pro Preview above 200K input tokens. Custom upstreams, Provisioned Throughput and models missing from the table are not estimated.
- To get usage for streamed replies, the gateway adds `stream_options.include_usage` to compatible-endpoint streams it requests from Vertex; when the client did not ask for usage, that chunk is not forwarded. Custom upstreams are not asked for it.

- Connection settings gain a fourth option, **custom upstream** (自定义上游): the base URL (up to `/v1`) and API key of an OpenAI-compatible service that serves Gemini models. Requests go to `<base>/chat/completions` with `Authorization: Bearer`. Vertex project, location and service tier are not used. CLI mode uses `CUSTOM_UPSTREAM_URL` and `CUSTOM_UPSTREAM_API_KEY`.
- With a custom upstream, upstream model names are sent exactly as saved, since relays name models in different ways. Names may use capitals, brackets, Chinese or prefixes (non-empty, no control characters, at most 200 characters). Discovery reads `<base>/models` and shows the names that contain `gemini`, exactly as listed. Gemini-specific handling such as Gemini 4 thinking levels follows the Gemini model a name refers to, and is skipped when none is recognizable. A profile list without explicit entries defaults to `gemini-3.7-flash` for a custom upstream.
- After a save with a custom upstream, the console compares the saved names with the upstream's model list (listing only, no inference) and warns about missing names, suggesting a similar listed name when there is one. It does not block the save.
- Normal profiles are forwarded as-is; both anti-truncation profiles use the synthetic-tool transport over the compatible API. Streaming anti-truncation has no Vertex native argument stream, is logged as `tool-transport-buffered-fields`, and arrives piece by piece only if the upstream forwards tool arguments in pieces.
- The CLI's missing/duplicate authentication messages are now `Configure one upstream authentication method: …` / `Configure exactly one upstream authentication method: …` and list `CUSTOM_UPSTREAM_URL`. The console labels upstream error details "上游：" instead of "Google：".
- Validation: 224 local tests pass, including new tests for configuration checks, gateway forwarding, discovery, console saving, price calculation and logged usage. Against a local mock OpenAI-compatible service, the console saved the settings, listed models, completed a streaming anti-truncation test and showed token usage in the request log. Its list mixed `gemini-3.7-flash`, `google/gemini-2.5-pro` and `[满血]Gemini-2.5-Pro`; the selected name reached the mock service unchanged, and the unlisted `google/gemini-3.7-flash` was flagged after saving. No real third-party relay was contacted and no real Vertex request was sent, so the estimates have not been compared with a real bill.

## Standalone gateway 0.9.1 and SillyTavern integration 0.5.1 — tool results on native routes

Tags `gateway-v0.9.1` (Docker image `0.9.1`) and `sillytavern-v0.5.1` (one-step package) on the same commit. Replaces 0.9.0/0.5.0 for anyone using tools.

- Fix: after a tool ran, the next request failed with HTTP 400 on native routes (the SillyTavern plugin, Express and Flex). The anti-truncation instruction shared a turn with the function responses, which Gemini 3.7 rejects ("Requests ending with a model turn are not supported"). User text after function responses now starts its own turn, both in the gateway's native translation and after Tavern's prompt conversion in the plugin. The compatible endpoint (Standard and full-mode Priority) was not affected.
- Found by live testing of 0.9.0/0.5.0: the plugin returned the real call with its signature, and the tool-result request then failed. With the fix, live Gemini 3.7 Flash requests through the plugin (Standard) and through the gateway's Flex route completed the call and the tool-result round trip in non-streaming and streaming modes, with restored text and a normal stop; so did Gemini 4 Argon through the plugin. 217 local tests and 115 release-file checks passed.

## Standalone gateway 0.9.0 and SillyTavern integration 0.5.0 — client tools under anti-truncation

Tags `gateway-v0.9.0` (Docker image `0.9.0`) and `sillytavern-v0.5.0` (one-step package) on the same commit. Update both Tavern halves together; an older server plugin keeps tool requests on Tavern's route.

- **Gateway.** Requests with client tools (`tool_choice` omitted or `auto`) or tool history are now wrapped instead of skipped. The randomly named synthetic tool is appended after the client tools, `tool_choice` becomes `required`, the client's `parallel_tool_calls` is kept, and the closing instruction asks for all visible text in the synthetic tool and other tools whenever the task needs them. Real tool calls reach the client next to the restored text with the `tool_calls` finish reason; streamed real calls are renumbered from index 0. `tool_choice: "none"` keeps the client tools declared but forces the synthetic tool. A forced `tool_choice` (`required` or a named function), legacy `functions`/`function_call`/`role: function`, structured output and multiple candidates still skip the wrapper. The native argument stream carries only the synthetic tool, so streaming requests with client tools or tool history use the buffered fallback (`tool-transport-buffered-fields`); on Express and Flex that is a native stream of whole function calls.
- **SillyTavern server plugin.** Tavern's registered function tools and its tool history now go through anti-truncation as well. Tool history uses Tavern's own prompt conversion; tool definitions become native declarations ahead of the synthetic tool. Real calls return to Tavern as Gemini `functionCall` parts with their thought signature (and the native call ID on Gemini 4 Argon), in an event of their own because Tavern's stream reader ignores text in an event that carries a call. In streaming mode such requests do not stream function arguments, so the text arrives when the model has finished it; thoughts still stream. Tools whose schema cannot become a native declaration (for example with `default` or `pattern`), non-function tools, a forced tool choice and legacy functions keep Tavern's route.
- **Extension.** The server's status now reports `features: ["client-tools"]`. Without it, tool requests keep Tavern's route and the panel says the server plugin is too old; other requests are unaffected. The packaged extension now also contains `src/vertex-schema.mjs` and `src/wire.mjs` for the schema check. In TauriTavern, tool requests keep its plain route because its handling of tool history has not been checked.
- Console log labels now say that `existing-tools` and `tool-history` mean legacy functions.
- Validation: 215 local tests and 115 release-file checks passed; the local Docker image passed the isolated Compose smoke test; Tavern 1.19.0's own prompt converter turned signed and unsigned tool history (Gemini 3.7 Flash and Gemini 4 Argon) into the expected native request offline. No live Vertex request was made for this release.

## Standalone gateway 0.8.0 — Docker deployment

- Publish Node 24 Linux images on GHCR for amd64 and arm64, with `latest`, `0.8.0` and commit tags. The default Compose file pulls the image; `compose.build.yaml` enables a source build. Includes a persistent settings volume, non-root execution, a read-only root filesystem and a local liveness check.
- Native installs keep their loopback default. Container listening and explicit console/API public URLs support mapped ports and HTTPS reverse proxies while retaining Host/Origin, session and CSRF checks.
- Add bilingual deployment instructions and an isolated Compose smoke test for setup, authentication, persistence across recreation, service networking, CJK rendering and shutdown. No real inference is part of this test.

## Unreleased — update experience

Available from `main` (2026-10-14); the version stays 0.4.0.

- The extension no longer requires the server plugin to report exactly its own version, only 0.3.1 or later. SillyTavern auto-updates a Git-installed server plugin on every start but never the extension, so after each release those users used to hit a version mismatch that blocked Continue and image input.
- The panel now tells a missing server plugin from an outdated one and gives the update steps for each install method; when the versions differ but are compatible, a manual check suggests updating the older half.
- The Tavern guide's update section now explains, per install method, how to update and what Tavern updates on its own.

## SillyTavern integration 0.4.0

The standalone gateway stays at 0.7.0. Tag `sillytavern-v0.4.0`. Both halves now read 0.4.0; when upgrading from 0.3.x, update both together, since the panel reports a version mismatch while only one half is updated.

- Releases the two sections below: the TauriTavern adaptation and the Tavern plugin part of the Gemini 4 Argon adaptation.
- The one-step package matches the release commit on `main`. It also works for SillyTavern in Termux; TauriTavern does not use the package.
- See [validation](docs/VALIDATION.en.md).

## TauriTavern adaptation

Released in SillyTavern integration 0.4.0. See the [TauriTavern section (Chinese)](docs/SILLYTAVERN.md#tauritavern).

- The UI extension now works on its own in [TauriTavern](https://github.com/Darkatse/TauriTavern), which cannot run the server plugin. There the extension shapes the request and restores the reply itself: the transport instruction is appended to Tavern's own Vertex request and the native `tools`/`toolConfig` travel in its Additional Parameters. TauriTavern keeps the credentials, prompt conversion, sampling and thinking settings.
- Both transport modes read Google's raw streaming events as TauriTavern forwards them, so native finish codes are kept; buffered mode does not stream arguments and delivers one checked, complete reply. Unicode input and the Continue adaptation work; image input does not. YAML Additional Parameters for Vertex cannot be merged, so that request uses plain Vertex and the panel says why.
- `anti-truncation`, `vertex-text-stream`, `vertex-protocol` and `gemini4` no longer import `node:crypto` at module top level, so a WebView can load them. Gateway and SillyTavern server-plugin behaviour is unchanged.
- Add an [install guide for AI agents (Chinese)](docs/AGENT-INSTALL.md) and a "Which one to install" section at the top of both READMEs: how to tell SillyTavern from TauriTavern, a command-line-only install, what to ask the user and how to check the result. The Tavern guide gains command-line equivalents for its UI steps and notes that the Release ZIP predates `main` and that the packaged UI folder cannot be used in TauriTavern. A new section covers phones: SillyTavern in Termux and the TauriTavern app.
- 202 local tests passed. The extension completed six requests against a simulated Tavern route in a Chromium engine and loaded in a local TauriTavern 2.1.1 and 2.3.0. Six live Vertex requests (Gemini 3.7 Flash) covered streaming, buffered, Continue and output-limit cases; their bodies were built by a script following TauriTavern's source, so a request sent by its own backend remains unverified. See [validation](docs/VALIDATION.en.md).

## Gemini 4 Argon

The Tavern plugin part is released in SillyTavern integration 0.4.0; the gateway part is a `main` source update from 2026-10-14 and the gateway version stays 0.7.0. Use the [source update instructions](docs/GEMINI4.en.md#updating).

- Adapt `gemini-4-argon` across normal, buffered and native-streaming profiles, and the SillyTavern Vertex plugin. Use thinking levels instead of numeric budgets, filter documented unsupported parameters and extend the optional text-prefill conversion.
- Preserve native function-call IDs together with thought signatures. Reject explicit caching, numeric thinking budgets and limits requiring unimplemented continuation-token long decode before inference.
- 191 local tests and three bounded live gateway requests passed; native streaming delivered seven content-bearing reads. Express is covered by mocks. See [validation](docs/VALIDATION.en.md) for exact boundaries.

## SillyTavern integration 0.3.1

The standalone gateway stays at 0.7.0. Tag `sillytavern-v0.3.1`.

- Tavern Continue requests use a suffix-only transport instruction with Continue prefill on or off, buffered or streaming anti-truncation, and image input. Existing messages and Tavern's continuation nudge are preserved, and Tavern still appends the reply. No automatic retry or additional model turn is introduced.
- Fix streaming anti-truncation arriving all at once in Tavern. Tavern's global `compression()` compressed the plugin's `text/event-stream` reply and held it until the end; streamed replies now send `Cache-Control: no-store, no-transform`, so text reaches the page as Vertex produces it. All earlier plugin versions are affected.
- Continuation is identified by `type: "continue"`, not by an assistant-role preset. Ordinary requests and tool/Schema bypasses keep their behavior. Both plugin halves must match; the panel reports adaptation after the server confirms it.
- New one-step package: `npm run package:sillytavern` now includes an installer (double-click `install-windows.cmd` on Windows, `sh install.sh` elsewhere). One run places the server plugin and UI extension, installs the image renderer, and enables server plugins in `config.yaml` after backing it up. It stops without overwriting or deleting anything when it finds a Git or manual copy. Covered by temporary-directory tests and one install-and-update run with `npm ci` against a simulated Tavern folder; not yet installed into a real Tavern.
- Passed 183 local tests and 60 offline cases using Tavern's actual prompt converter. Six live Gemini 3.7 Flash / Standard requests through an isolated backend reused Tavern's credentials: every suffix matched exactly without repeating the prefix, and both native streams delivered seven content chunks. Tavern's configuration, credentials and settings files stayed unchanged. This short-text check does not establish open-ended or long-context continuation quality; live Tavern page interaction remains unverified.
- The streaming fix was reproduced with Tavern's own `express` and `compression()` and a simulated upstream sending ten pieces over 3 seconds: before the fix the reply arrived in one read after 3.2 seconds, after it in 11 reads starting at 26 ms. Installed into a running SillyTavern 1.19.0, the plugin reports 0.3.1 ready. A real Vertex reply streaming in the Tavern page has not been observed yet.

## 0.7.0 (experimental)

Fixes and refinements after 0.6.0. The SillyTavern plugin stays at 0.3.0 (tag `sillytavern-v0.3.0`).

- **Provider error details.** Provider HTTP errors (`upstream_http_error`) and provider error events that arrive before any output (`upstream_stream_error` from the compatible endpoint, `native_stream_error`) now include `upstreamError` in the client error: Google's status, its ErrorInfo reason and the error message with markup, email addresses, key-like strings, long tokens and the request's own credential removed, capped at 240 characters. Logs and the event list keep only the status and reason. On native routes, `responseIntegrity.nativeFinishReason` records Google's own finish code, such as `MALFORMED_FUNCTION_CALL`.
- **Clearer failures.** New error codes: `credential_error` (502: the token exchange failed, or the key or token contains characters that cannot be sent in an HTTP header), `upstream_unreachable` (502: DNS, connection, TLS or proxy failure) and `image_render_failed` (503: local rendering failure). `upstream_protocol_error` now means only a genuine protocol or stream violation. A broken or stalled error body no longer hides the provider status or `Retry-After`: the error body is read for at most about 5 seconds, with or without prompt retry. An oversized request now actually receives `413 request_too_large`; an upload that never finishes ends with `504 upstream_timeout` at the deadline.
- **Streams.** On native routes and buffered SSE replies, the empty-choices usage chunk is sent only when the request sets `stream_options.include_usage: true`. `router_anti_truncation` now arrives on the finish chunk instead of a separate empty-choices chunk.
- **Native translation.** A parameterless function call without `args` is accepted. Only leading system/developer messages become `systemInstruction`; later ones are sent in place as user text. Images in system/developer messages return 400. An image's `detail` sets the request-wide media resolution only when every image asks for the same level. `unsupported_native_schema` paths now name the tool's index and the node that holds an unresolved `$ref`.
- **Credentials and settings.** The gateway key must be 16–512 visible ASCII characters with no spaces; Express API keys and access tokens containing non-ASCII characters (such as smart quotes) are rejected when saved. A failed early token refresh keeps using the still-valid cached token. An invalid environment value no longer blocks the console: environment settings are ignored and the reason is shown. The first save stores only the selected mode's credential, and a checkbox can delete the other modes' saved credentials. Changing the gateway key signs out other console sessions; the first save also signs out other sessions opened with the setup link, and other saves keep sign-ins. After an API port change, the old port answers `503 gateway_port_changed`. `npm run gateway` without any credential variable now names the variables to set.
- **Upgrade note.** A gateway key, Express API key or access token saved earlier with non-ASCII characters (including letters such as `é`) now stops the gateway from starting, both at console autostart and with `npm run gateway`. The console still opens: sign in with the old key and save a visible-ASCII replacement.
- **Console.** Chinese messages for more errors. The connection test shows the transport, the failure cause and the request ID, and no longer stops at Node's default 300-second wait. The request log shows Unicode and image-input results and readable transport labels. The region chosen before Express, Flex or Priority forced `global` comes back, and an unsaved draft survives a session expiry. Screen-reader and contrast fixes.
- **Input encoding.** Image pages are now lossless WebP instead of PNG: the pixels are identical and full pages are smaller. Line wrapping no longer blocks the event loop for seconds on long text, and text never runs past the page edge. Invisible format characters (ZWSP, ZWNJ, WJ, BOM, VS15) no longer reject a request. In `all` mode a trailing Gemini 3.7/3.8 text prefill becomes a user turn before rendering. Unicode input leaves matches inside tags or existing `⟦U:…⟧` blocks elsewhere in a message unchanged; only complete one-line tags in the surrounding text count for this.
- **SillyTavern integration.** The panel shows the image page count, says when nothing was converted and when an image request is still delivered without streaming, and names the cause when image input refuses a request. Before an image request, the frontend checks that the server plugin's version matches. Plain anti-truncation requests over 8 MiB use Tavern's own route.
- **Tooling and docs.** CI adds macOS, the minimum supported Node.js 22.9.0 and a 15-minute job limit. `Start-GUI.cmd` checks for Node.js 22.9+ first. The release check detects more credential and path leaks, including this package's gateway-key format. The docs add proxy setup (`NODE_USE_ENV_PROXY`), first-run import from the environment, how to report a security problem and the credit to 灰鸠「GoldRush」 for the Unicode encoding rules.
- Checked with local tests and simulated upstreams only; no live Google, proxy, browser or SillyTavern check has been made for these changes yet. See [validation](docs/VALIDATION.en.md).

## 0.6.0 (experimental) / SillyTavern integration 0.3.0

- Add an installable SillyTavern integration: a UI extension and a server plugin add the anti-truncation selector to Tavern's own Google Vertex AI connection panel, reuse Tavern's saved credentials and run inside the Tavern process. It is off by default. Install and update both halves together; the panel checks that their versions match. See the [guide (Chinese)](docs/SILLYTAVERN.md).
- Add opt-in Unicode input. The default-off `UNICODE_INPUT` switch applies to all models and encodes the Han characters and ASCII letters of the latest real user floor as `⟦U:…⟧`. Clients must send `router_unicode_input.user_floor`: a missing floor returns `400 unicode_floor_required`, and an encoded request over the size limit returns `413 unicode_input_too_large`. A Tavern Helper script supplies the floor for custom API connections. See the [acceptance record](docs/UNICODE-INPUT-AUDIT.md).
- Add opt-in current-turn/all-conversation text-to-PNG input, mutually exclusive with Unicode; preserve system instructions and tool contracts.
- Bundle Noto CJK font and canvas runtime dependency; package dependency lock and font license.
- Bound rendering and fail explicitly on unsupported input; keep fixed-field diagnostics. See [image input validation](docs/IMAGE-INPUT-VALIDATION.md).
- The Tavern panel uses one 输入转码 (input encoding) selector with off, Unicode, image (current turn) and image (whole conversation), so Unicode and image input stay mutually exclusive.
- Fixes: on the streaming anti-truncation path, native prompt blocks with codes such as `OTHER` or `JAILBREAK` are reported as `content_filter` instead of `error`, and `native_finish_reason` keeps Google's original code. SSE parsing accepts CRLF and mixed line endings, including a CRLF split across chunks. Concurrent recovery of a stale settings lock is serialized, so one writer cannot delete another's new lock. Cancellation and the deadline also stop waits for authentication and the request body. See the [2026-09-30 review (Chinese)](docs/AUDIT-2026-09-30.md).
- Pass 135 local tests and 85 release-file checks. See [validation](docs/VALIDATION.en.md).

## 0.5.2 (experimental)

- A settings lock left behind by a process that exited mid-save no longer makes every later save fail: locks older than a minute are cleared. Saving while another process saves shows a Chinese message in the console.
- The connection test shows the actual tier the compatible endpoint reports (for example `ON_DEMAND_PRIORITY`) instead of "not reported", matching the request log.
- The console opens when `GUI_PORT` is 80 instead of answering every request with 403.
- Document that `UPSTREAM_TIMEOUT_MS` is also the total limit for one request: a stream still running at that point is cut off and logged as `504 upstream_timeout`. The README and the console's timeout hint say so; behavior is unchanged.
- Tidy the code: one shared SSE parser replaces five separate ones, native request translation now sits next to the checks that decide whether a request translates without loss, and unused code and exports are removed. Client-visible behavior is unchanged except that an SSE event over 2 MiB reports `sse_event_limit` everywhere and compatible streams no longer carry a stray blank line before each event.
- Pass 85 local tests, 58 release-file checks, an old-vs-new comparison over 768 split streams and 12 bounded live requests. See [validation](docs/VALIDATION.en.md).

## 0.5.1 (experimental)

- Priority with a service account or access token now uses the OpenAI-compatible endpoint, like Standard. Requests there no longer fail with `unsupported_native_fields`; "streaming" mode still uses native progressive output, and Express and Flex remain native-only.
- Read the actual tier from `usage.extra_properties.google.traffic_type`, where the compatible endpoint reports it, so Priority logs show `ON_DEMAND_PRIORITY` instead of an unknown tier.
- Pass 84 local tests, 57 release-file checks and two bounded live Priority requests. See [validation](docs/VALIDATION.en.md).

## 0.5.0 (experimental)

- Make prompt-submission retry rules configurable: one rule per line in the console, or `GEMINI_PROMPT_RETRY_MATCHES` separated by `|`. Rules are case-insensitive substrings; the default is only "The prompt could not be submitted". Matching now also reads OpenAI-compatible `refusal` fields, where Vertex's compatible stream reports this block, and native `promptFeedback` block reasons. Generated text is still never scanned.
- Drop fields Google documents as unsupported before the first submission, for example penalties, candidate count and sampling on Gemini 3.7/3.8 Flash. The `x-gemini-dropped-params` header and `droppedParams` log field list the removed names.
- `UPSTREAM_TIMEOUT_MS` now bounds waiting for response headers and between body chunks. Node's built-in fetch previously stopped after 300 s regardless of the setting.
- Report specific anti-truncation restoration codes instead of a generic protocol error.
- Pass 83 local tests, 57 release-file checks and one bounded live streaming request. See [validation](docs/VALIDATION.en.md).

## 0.4.1 (experimental)

- Distinguish missing messages, invalid message types and unexpected streaming chunks from invalid candidate objects. Preserve the failing candidate's known finish reason without accepting malformed output.
- Keep non-streaming and buffered validation metadata when errors reach the gateway handler. Empty replies retain their classification; client errors and console events expose the same fixed diagnostics without recording private content.
- Verify that enabled prompt recovery preserves unmatched response bytes, including fragmented Unicode and bodies beyond the inspection limit. These errors do not trigger text insertion or extra submissions.
- Pass 77 local tests and 56 release-file checks. This update fixes diagnostics; it cannot recover an upstream response that contains no message.

## 0.4.0 (experimental)

- Add independently configurable model visibility, Gemini 3.7/3.8 Flash text-prefill conversion and one-time prompt submission recovery. Visibility and prefill conversion default on; recovery defaults off and requires custom text.
- Preserve disabled profiles in the console while excluding them from client model lists. A known upstream 401 also hides the shared connection; transient failures remain visible.
- Recover matching HTTP, HTTP-200 JSON and initial SSE errors before client output, using the same model, credentials and service tier. Insert user text after leading system/developer messages; never retry after content starts or loop on a second rejection.
- Add a persistent text editor, approximate token/UTF-8 counts, validation, request-log indicators and explicit test cost limits. Custom text and credentials are excluded from logs.
- Pass 74 local tests plus isolated console save/reload, hidden-model, retry-log and responsive theme checks. No paid inference was performed for this update. See [validation](docs/VALIDATION.en.md).

## 0.3.1 (experimental)

- Validate ordinary, tool and restored completions, including every streaming candidate's finish reason and DONE. Empty replies, malformed tool arguments, upstream error events and interrupted streams fail without automatic replay; length limits and refusals remain visible.
- Use native JSON Schema fields to preserve closed objects, property names, nullable values, local references and unconstrained arrays. Reject unsupported constraints locally with a parameter path, then validate completed native structured output without repairing it.
- Add response-integrity metadata and console labels linked to request IDs. Logs still exclude prompts, replies, tool arguments and credentials.
- Pass 53 local tests and three bounded live Gemini 3.8 requests: Standard normal, progressive anti-truncation, and Flex strict Schema. See [validation](docs/VALIDATION.en.md) for the scope and remaining limits.

## 0.3.0 (experimental)

- Fetch and search Google's paginated Gemini publisher catalog using the selected credentials; explain access failures and support manual model IDs.
- Save up to 100 named model profiles, including normal, buffered anti-truncation and streaming anti-truncation variants of one upstream model. Existing aliases and behavior are preserved on upgrade.
- Expose saved aliases through `/v1/models`, route requests by alias, and return the selected alias in JSON/SSE responses. Buffered profiles make a non-streaming upstream request even when a client expects SSE.
- Select profiles in the console test page and client setup; include model, mode and upstream ID in request logs.
- Keep provider authentication failures separate from local sign-in, and reject interrupted/error SSE responses for normal profiles too.
- Verify discovery, pagination failures, migration, persistence and transport combinations with local fixtures. No real inference was performed for this update.

## 0.2.0 (experimental)

- Add a local console with overview, connection settings, request logs, bounded tests, light/dark themes and responsive layout.
- Support target project IDs, complete service-account JSON paste/import, Express API keys and existing OAuth tokens.
- Add explicit Standard / Flex / Priority selection with native regular/streaming requests and separate requested/actual tier metadata.
- Persist configuration outside the repository with revision checks, write-only secrets and hot application that preserves active replies.
- `npm start` launches the console; `npm run gateway` retains CLI-only operation. Windows users can run `Start-GUI.cmd`.
- Add local protocol, security boundary and persistence tests. GUI/tier combinations were validated with local fixtures; no paid upstream tests were run for this release.

## 0.1.0 (experimental)

The first standalone release extracts the Gemini 3.7 Flash text-tool transport from a local Node.js router.

- Supported streaming requests use native Vertex `partialArgs` and deliver ordinary OpenAI SSE text during generation.
- Requests retain the compatible fallback when translation would drop fields. Existing client tools, structured output and other conflicts skip wrapping.
- Request logs record restoration, finish reason and stream completion, linked to the response request ID.
- The package includes setup instructions, SillyTavern settings, local protocol tests and bilingual documentation.
- [Xeltra233 / Antigravity-gateway](https://github.com/Xeltra233/Antigravity-gateway) is credited for the transport design, with its MIT license preserved.

The default checks use simulated upstream responses. See [validation](docs/VALIDATION.en.md) for what has and has not been tested.
