# Validation

[中文](VALIDATION.md) | English

## SillyTavern 0.22.5 and Gateway 0.25.6 (2026-12-21)

- In an isolated customized host with Izumi 1029 and automatic encoding, two `{{lastUserMessage}}` slots could keep the player input on first send and encode the continuation instruction on regenerate. After the fix, all eight outgoing requests across four rounds preserved both instructions and encoded the action. Controlled replies covered short inputs matching preset text and restored serialized history.
- Before the additional short-input and multiple-tag fixes, one live `gemini-4-argon` send and one regeneration both returned paired `IzumiEnd` tags. Automated tests also cover retained advice tags. Output length can still vary.

## Gateway 0.25.5 and SillyTavern 0.22.4 input encoding (2026-12-20)

- In an isolated customized SillyTavern instance, Izumi 1029 with the transport tool removed previously blocked first sends, regeneration and continuation after rewriting prompts. All three now encoded the test text and preserved the preset marker. Automatic selection chose GBK and a live `gemini-4-argon` request returned the expected “飞鸟” with a normal stop. Regeneration and continuation used controlled replies after inspecting outgoing requests.
- The same frontend assembled requests with scripts off and on for 99 preset files. With scripts on, Unicode encoded all 667 occurrences of synthetic test phrases present in the requests and preserved the preset marker. Automatic selection was sampled on 17 files. Batch tests used fixed assembly costs and intercepted model calls and external downloads. They did not cover remote modules, context eviction or live databases.
- Shared encoder regressions cover multiline tag recognition, closing tags that repeat message text, whitespace and CRLF normalization. Preset tracking requires host patches in customized SillyTavern.

## Gateway 0.25.4 & SillyTavern / TT 0.22.3 Custom Single-Field Preset Tool Validation (2026-12-08)

Added support for preset text tools using any single required string field (such as `submit_story_output` with `response`) alongside auxiliary tools and single-target `toolConfig.functionCallingConfig.allowedFunctionNames`. Verified locally and on an isolated `SillyTavern 1.19.0` copy on cloud VPS (`tavern-sg`, Node `v24.16.0`), then removed the temporary lab directory without touching the production instance.

| Environment | Scope & Controlled Conditions | Observed Result |
| --- | --- | --- |
| Local verification & packaging | `npm run verify` (503 unit tests + 172 release files check) and `npm run package:sillytavern` | Passed (0 failed, 0 skipped) |
| VPS isolated ST `1.19.0` live streaming & buffered | Installed bundled package via `install.mjs --skip-deps` into an isolated ST (`127.0.0.1:18088`) and tested `gemini-4-hydrogen` (`full`, `global`, `max_tokens: 4096`) through the installed `createFetchInterceptor` and `/generate`: `submit_story_output(response)` + `fetch_manuscript_reference` + simulated tool history + `toolConfig` | Passed: streaming delivered 6 progressive text frames (139 chars) with `restored=true` and no tool leakage; buffered returned 61 chars with `restored=true` |
| VPS isolated ST tag-stop & regressions | Same isolated instance testing `submit_story_output(response)` with `{ tag: "tucao", count: 1 }`, plus `game_content(content)` and built-in `router_emit` streaming | Passed: stopped cleanly at `</tucao>` (`vertexStopAfter="</tucao>"`) dropping trailing text; both regressions returned `restored=true` |
| VPS rejection & controlled stream fault | Multi-field schema (`response` + `extra`) through `createFetchInterceptor`; abrupt mid-stream close on partial `$.response` into installed `restoreSillyTavernResponse` | Passed: multi-field schema bypassed with `target-tool-schema`; interrupted stream rejected with `anti_truncation_native_stream_interrupted` |

Remaining untested boundaries: live browser UI testing alongside third-party preset scripts and separate live Vertex requests through the `0.25.4` standalone gateway / Docker container (covered offline by unit tests; the published GHCR workflow also runs `npm run verify` and `npm run test:docker` on tag `gateway-v0.25.4`).

## Gateway 0.25.3 & SillyTavern / TauriTavern 0.22.2 Stability & End-to-End Validation (2026-12-02)

Fixed user-reported regressions from 2026-12-01 to 2026-12-02: stuck `1` active request / disabled Stop Gateway button, spurious backend disconnect warnings, stale error banners after user-initiated Stop, direct-proxy compression/teardown edge cases, duplicate Argon continuation `POST` calls after tag-stop and client retry, and TauriTavern Carbon omitted-region / `cachedContent` failover. Verified in isolated temporary directories on cloud VPS (`tavern-sg`, Ubuntu, Node `v24.16.0`, Docker `29.1.3`, Chromium `1255`, isolated `SillyTavern 1.19.0`) with all temporary artifacts cleaned up and production directories untouched.

| Environment | Scope & Controlled Conditions | Observed Result |
| --- | --- | --- |
| Cloud VPS isolated suite & packaging check | `npm run verify` (496 unit tests + 172 release files syntax/leak scan) + `npm run package:sillytavern` + `test/package-sillytavern.test.mjs` (3 tests) | Passed (0 failed, 0 skipped) |
| Cloud VPS isolated Docker smoke | `docker compose -f compose.yaml -f compose.build.yaml build` and `npm run test:docker` | Passed (non-root read-only rootfs, CJK WebP, persistence, healthcheck, graceful shutdown) |
| Real Chromium Gateway Console UI (Suite B) | `#setup=...` initial save and reload persistence; controlled stalled SSE showing `1` active request, disabled Stop button, and `stream-response` stage detail; CDP intercept forcing `/api/events` HTTP `500` while `/api/status` succeeds; Stop Gateway button click | Passed: console recovered to `0` active requests and re-enabled Stop during `/api/events` `500`, Stop shut down the gateway, zero unexpected browser errors |
| Isolated ST `1.19.0` + bundled installer server path (Suites C1 / C3) | Installed via `install.mjs --skip-deps` into an isolated ST copy behind Express `compression()` (`no-transform`), replaying split `0\r\n\r`+`\n` chunked `gzip`, `br`, `deflate`, `global 429 -> us 200`, plus injected `zstd`, HTTP `101`, and truncated `gzip` | Passed: `gzip`/`br`/`deflate`/`429` delivered `RIVER-719` + `[DONE]`; `zstd` returned `502` `unsupported_content_encoding`, HTTP `101` rejected promptly with `502`, truncated `gzip` surfaced `vertex_upstream_body_interrupted` with `Z_BUF_ERROR` |
| Real Chromium isolated ST `1.19.0` UI (Suite C2) | Panel mount, clean silent startup check, manual readiness check, streaming/tag-stop reload persistence, CDP out-of-order `/status` race (late `503` arriving after `200`), and user Stop (`cancelled` + server `disconnected`) | Passed: ready status stayed intact and Copy Error Report remained hidden after user Stop, zero uncaught exceptions |
| Packaged TT `tauritavern.mjs` & Argon long-decode single-POST (Suite D) | Loaded packaged `dist/sillytavern/extension/tauritavern.mjs` (omitted Carbon region and `cachedContent` on `429`), plus Argon long-decode + tag-stop + prompt-retry fixture | Passed: omitted Carbon tried `global,eu`, `cachedContent` stayed pinned to `1` request on `429`, Argon ended with `[DONE]`, `argonCalls === 1`, and `active === 0` |
| Published Docker `0.25.3` live image Vertex check | Pulled `ghcr.io/ken050210/vertex-streaming-anti-truncation:0.25.3` (`sha256:d546d9cd...8854`) and ran `scripts/docker-image-live.mjs --live` (`gemini-3.7-flash-antitruncation` image-input, 512 max tokens, no retry) | Passed (`2,182 ms`): HTTP `200`, `DOCKER_OK`, `imageInput="encoded"`, `transport="tool-transport"`, `restored=true`, `finishReason="stop"`, container removed, credential unchanged |
| Standalone Gateway `0.25.3` live Vertex & mid-stream abort | Ran `scripts/smoke.mjs --live --env` (`gemini-3.7-flash-antitruncation` buffered & native streaming), plus live streaming request aborted during `stream-response` through console + `/api/stop` | Passed: buffered and native streaming (`6` progressive reads across `452 ms`) both returned `restored=true`, `finishReason="stop"`; abort cleared `activeRequests` to `0` and `/api/stop` succeeded (`6,799 ms`) |
| Published `SillyTavern 0.22.2` ZIP live Vertex check | Downloaded release asset `vertex-anti-truncation-sillytavern-0.22.2.zip` (verified SHA-256 `0d10c4d8...68e0`), installed via `install.mjs --skip-deps` into isolated ST `1.19.0`, and ran live `gemini-3.7-flash` (streaming/buffered), `gemini-4-carbon` streaming, and mid-stream stop + recovery | Passed: `/status` ready `0.22.2`; `ST_LIVE_FLASH_OK` (`1,473 ms`), `ST_LIVE_CARBON_OK` (`3,186 ms`), buffered `ST_LIVE_BUFFERED_OK` (`restored=true`, `2,103 ms`); mid-stream stop logged `disconnected` (`239` bytes) and follow-up returned `ST_AFTER_STOP_OK` |

Remaining untested boundaries: Android Termux (`Node 24.22.2`) on-device WebView and the native TauriTavern Rust desktop binary were not executed directly on `0.22.2`.

## Redundancy Cleanup, PayGo 0.6.2 Compatibility Fix & End-to-End Validation (2026-12-02)

Extracted lightweight SillyTavern protocol constants, version comparison, and bypass helpers into [integrations/sillytavern/contract.js](../integrations/sillytavern/contract.js), consolidated duplicated retry-header parsing, bounded JSON reading, console UI state helpers, prompt registry updates, and diagnostic styles, and tightened [the SillyTavern packager](../scripts/package-sillytavern.mjs) to an explicit backend file whitelist.

Live integration testing against `ST-Vertex-PayGo` 0.6.2 uncovered a compatibility regression: v0.6.2 wraps `globalThis.fetch` with `vertexPayGoFetchBridge` instead of `payGoFetch`, so checking `window.fetch.name === "payGoFetch"` left `payGoInstalled` false when PayGo loaded first. A shared `hasPayGo()` helper in [integrations/sillytavern/shared.js](../integrations/sillytavern/shared.js) now checks `payGoFetch` and the 0.6.2 readiness API `STVertexPayGo.getStatus().ready === true` (avoiding false positives if PayGo leaves its bridge behind after a failed init), while [integrations/sillytavern/index.js](../integrations/sillytavern/index.js) also subscribes to `st-vertex-paygo:ready` to refresh region-editor visibility and transport bindings. [PayGo regression tests](../test/paygo.test.mjs)

| Environment | Scope & Controlled Conditions | Observed Result |
| --- | --- | --- |
| Local unit & release checks | 472 unit tests (`npm test`) + 172 release files (`npm run check`) | Passed (0 failed, 0 skipped) |
| Local Docker (Compose + live image request) | Image build, isolated Compose smoke, and `scripts/docker-image-live.mjs --live` | Passed (`DOCKER_OK`) |
| Local Gateway + Console + controlled stream faults | Browser console UI, `scripts/smoke.mjs --live`, and controlled `mid-stream-disconnect` / `unterminated-done` | Passed (live streaming/buffered and fault handling verified) |
| Local isolated SillyTavern 1.19.0 | Bundled `install.mjs` installation and live streaming generation | Passed (`ST_REAL_OK`) |
| VPS `TauriTavern 2.5.1-linux-x64-portable` (`Xvfb` + WebKitGTK, Ubuntu 24.04 x64) | Full-repo extension load, disk & restart persistence (`buffered` + `global` fallback), live `gemini-3.7-flash` streaming/buffered (512 max tokens), and controlled single TT HTTP 200 SSE 429 injection on `us` retrying live on `global` | Passed: `TT_STREAM_OK` (2,992 ms), `TT_BUFFERED_OK` (1,994 ms), `TT_429_FALLBACK_OK` (1,197 ms wait, `us HTTP 429` -> `global HTTP 200`, 3,442 ms), zero `browserErrors` |
| VPS isolated `SillyTavern 1.19.0` + `ST-Vertex-PayGo` 0.6.2 (frontend + server) | Re-tested after upgrade-in-place via `install.mjs`: mutual UI hiding, reload persistence, `gemini-3.7-flash` Standard streaming/non-streaming/image-input (`current-turn`, 1 WebP page) & Flex streaming, plus `gemini-4-carbon` via `/api/plugins/vertex-paygo/native-gemini/generate` streaming & non-streaming (all 512 max tokens) | Passed: `PAYGO_STREAM_OK`, `PAYGO_JSON_OK`, `PAYGO_IMG_OK` (image-input 200), `PAYGO_FLEX_OK`, `PAYGO_G4_STREAM_OK`, `PAYGO_G4_JSON_OK` (`restored=true`) |

Remaining untested boundaries: PayGo `Priority` and `PayGo Only` tiers, TauriTavern's in-app Git URL extension manager install/update UI, TT + Gemini 4 multi-turn client tool signatures, and Android / Termux mobile WebViews.

## SillyTavern 0.22.1 false stream interruptions on direct Vertex requests (2026-12-01)

Two isolated Windows installations ran SillyTavern 1.19.0 at `06bde939f` with Node 24.22.2. Both cases used the plugin’s public generation endpoint. The 0.21.1 server build was `8e9eb17dbbc7` and the patched build was `97174caa7b32`.

The patched installation sent a weather prompt to `gemini-4-argon` in `us`. The client received 55 text chunks totalling 6,961 characters, including the requested ending `RIVER-719`, followed by `STOP` and `[DONE]`. The complete 28,120-byte upstream SSE response was retained for replay.

The replay returned 429 in `global` and served the complete recorded response in `us`. After the client received the first text, the fixture briefly occupied the decompression worker and sent the five bytes of the final HTTP chunk in two writes of four and one. Version 0.21.1 delivered 2,396 characters and reported `vertex_restoration_failed` with `ERR_STREAM_PREMATURE_CLOSE` on the open HTTP 200 stream. The patched installation delivered all 6,961 characters with the same text SHA-256 as the live response and a `STOP` finish. Under these conditions node-fetch 3.3.2 can destroy a response that still has data to deliver. The patched client uses Node’s HTTP parser to recognize the end of the message. [Regression coverage](../test/sillytavern-proxy.test.mjs)

A second live generation exercised an actual interruption. The fixture closed the Vertex TLS connection after the client received text. The client received 160 characters and `vertex_upstream_body_interrupted`, without `[DONE]`. The server recorded an incomplete HTTP message, an active client and an unexpired deadline. The original user reports lack wire captures that would establish whether this framing issue occurred in any of those requests.

The 0.22.1 release ZIP upgraded the same isolated installation through its bundled installer. The server reported version 0.22.1 and build `1f6d190d7167`. Replaying the same split response through the public generation endpoint again produced all 6,961 characters with the original text hash. A separate live request to `us` returned exactly `WILLOW-438 RIVER-719`, followed by `STOP` and `[DONE]`.

## SillyTavern 0.22.0 (2026-11-30)

An isolated Windows TT desktop client loaded the packaged UI extension. The Vertex panel saved buffered mode with US as the primary region and global as the fallback. After a reload, the generation API received a short prompt and a controlled initial TT 429 stream event. TT's native backend then sent one live Gemini 4 Carbon request to global. The client received `TT_REGION_OK` and recorded `us=429,global=200`. Streaming, two consecutive rate limits, cancellation during backoff and a late stream error used synthetic responses. Mobile was not exercised.

## Gateway 0.22.0 / SillyTavern 0.17.1 (2026-11-17)

Loopback HTTP tests cover Meow fallback and explicit tool policies, recent-floor matching, cutoff metering and long decode. The fixture sends the visible cutoff before releasing its metering tail. Clients receive final usage only when requested. When the 250 ms wait expires without a final receipt, interim counts stay out of the cost log. [Gateway tests](../test/gateway.test.mjs) · [Cutoff tests](../test/tucao-stop.test.mjs)

Headless Edge loaded the packaged extension and server plugin in an isolated Tavern page. Two synthetic Vertex replays placed the last planning fragment alongside the story, or after story fragments. Both displayed the complete plan before the story and preserved the expected floor and selected swipe. An additional run used Tavern's installed `node-fetch` with a loopback proxy to verify OAuth, progressive delivery and cancellation. TauriTavern host errors were tested with recorded-shape fixtures. These release checks used no live inference. [Proxy tests](../test/sillytavern-proxy.test.mjs) · [TT tests](../test/tauritavern.test.mjs)

## SillyTavern 0.16.1 / Gateway 0.19.1 (2026-11-13)

The section test splits the opening story tag across fragments. The loopback HTTP test reads story text from the gateway before sending the planning field from the simulated Vertex upstream. It checks the final tags, stop reason and single end marker. [Section tests](../test/soliumbra.test.mjs) · [Gateway tests](../test/gateway.test.mjs)

## Gateway 0.19.0 / SillyTavern 0.16.0 (2026-11-13)

An offline replay ran Meowssiah 2.1.0’s request script and compared its formatter with unary and character-split results for theater, chat, custom sections and an omitted optional section. Tavern’s Vertex reader received text before the second fragment was sent. Loopback gateway tests exercise the native and compatible endpoints. Regression fixtures cover split closing tags, exempt blocks, missing sections, interrupted streams and token-limit endings. No real model generation was used. [Section tests](../test/soliumbra.test.mjs) · [Gateway tests](../test/gateway.test.mjs)

## Gateway 0.18.0 · Gemini 4 Carbon (2026-11-10)

A loopback HTTP test calls the three public Carbon profiles on an account configured for `us-central1`. It checks the restored text and the `locations/global` URL for compatible and native streaming requests, then calls the legacy model and checks its regional URL. The test uses a simulated upstream. Access to Carbon on a real Vertex project was not tested. [Gateway routing test](../test/gateway.test.mjs)

## Gateway 0.17.0 / SillyTavern 0.12.0 (2026-11-10)

Unicode tests cover the current input, system and developer instructions, conversation history and Continue. They check that tool arguments, tool results, attachments and existing encoded blocks survive. Both image scopes rendered hearts, flags, skin tones and emoji sequences, and the tests decoded the WebP output to check for visible glyphs. The deployed SillyTavern conversion endpoint returned one page for the current turn and three for the full conversation on synthetic input.

An isolated browser loaded the actual extension. A simulated Google HTTP 200 prompt block showed `PROHIBITED_CONTENT` and Google's explanation in the panel. A separate stream delivered text before reporting `429 RESOURCE_EXHAUSTED` to the client. The PayGo 0.6.1-pre1 checks exercised both extension load orders and the Standard, Flex and Priority tiers. Each of eight synthetic requests prepared one ticket, submitted one generation and registered usage once. The deployed Tavern ran the anti-truncation plugin alone. PayGo tests used a simulated upstream. This release check made no paid model requests.

[Unicode tests](../test/unicode-input.test.mjs) · [WebP tests](../test/image-input.test.mjs) · [PayGo tests](../test/paygo.test.mjs) · [Tavern error tests](../test/sillytavern.test.mjs)

## SillyTavern 0.11.0 / TauriTavern tag stop (2026-11-08)

All 288 offline tests passed. The TT cases covered a closing tag split across chunks, cancellation of an open host stream, clipping of full tool arguments and plain text, omitted final usage, and a fresh count on Continue. They also checked client tools before the stop, native thoughts, TT error text, the disabled switch and bypassed requests. [TT tests](../test/tauritavern.test.mjs)

An isolated Chrome page loaded the extension and TT 2.4.0's JavaScript generation route. The fixture saved panel settings in local storage and simulated the native backend's response events. The default rule kept the second `</tucao>`, the custom rule kept the first `</A>`, and disabling the switch delivered the full suffix. Reloading the page preserved the custom rule and the opt-out. Writing settings in the native app, running on mobile and stopping a live model reply still need separate checks. [TT route revision](https://github.com/Darkatse/TauriTavern/blob/fff9af0333be97697be2313981699ab0ce35c236/src/tauri/main/routes/ai-routes.js)

## SillyTavern 0.10.0 — Streaming after text-to-image conversion (2026-11-06)

Two synthetic requests reached the plugin over loopback HTTP using SillyTavern 1.19.0 prompt conversion, credential lookup, Express and compression middleware. The plugin sent lossless WebP pages to Vertex `gemini-4-argon`. The model read back the random ticket numbers present only in the images. Both replies contained streamed function arguments, restored visible text, a `STOP` finish and one `[DONE]`.

| Image mode | WebP pages | HTTP reads with visible text | First visible text | Upstream finish | Lead |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current turn | 1 | 13 | 17.847 s | 23.362 s | 5.515 s |
| All turns | 3 | 12 | 5.326 s | 11.529 s | 6.203 s |

Timings start at each request. The client observed visible text over HTTP while the backend independently recorded the original Google finish event. Offline regression cases also cover client tools alongside rendered text, Continue with no new text to render, non-streaming requests, older servers that buffer, and Gemini 4 output limits.

## Gateway 0.16.1 / SillyTavern 0.9.1 — Multi-tool argument streaming (2026-11-05)

All 284 offline tests passed. Release checks use a clean staging directory containing tracked source and the two new files, excluding existing browser traces that trigger the private-path check in the working directory. All 127 source files passed syntax and sensitive-data checks, and the SillyTavern installer directories packaged successfully.

Nine new offline tests in `test/native-multi-tools.test.mjs` cover progressive text beside client tools, nested objects/arrays/scalars, repeated tool names, valueless string terminators, final-fragment thought signatures, Gemini 4 call IDs, and withholding incomplete calls on truncation or malformed input. Simulated SillyTavern and TT streams deliver the first text before client arguments finish. A loopback gateway HTTP test covers inline images, an aliased model and a second request carrying tool results. TT tests also cover buffered replies, preservation of native history and metadata conversion without `Buffer`/`process`. Tag-stop regression checks that fragmented client-tool strings do not count toward the visible-text boundary.

When only the removed text call has a signature, the first unsigned client call receives Google's `skip_thought_signature_validator` marker for rewritten history. The original signature is never moved to another call, and existing client signatures are retained. This path loses the internal text call's thought context and may affect subsequent performance; see [Google's signature replay rules](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking/thought-signatures).

The protocol follows [Google's argument-streaming documentation](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/tools/function-calling#streaming_function_call_arguments): each call ends according to `willContinue` before the next begins. TT history conversion was reviewed at [`fff9af0`](https://github.com/Darkatse/TauriTavern/commit/fff9af0333be97697be2313981699ab0ce35c236).

On 2026-11-05, the official TT 2.4.0 (`fff9af0`) Rust payload builder, additional-body overrides, Vertex HTTP client and SSE forwarding were compiled into an isolated backend harness. Together with this plugin's request/response adapters, it sent two real `gemini-4-argon` requests using only synthetic text and a red PNG. The first reply contained 17 upstream events and 11 argument fragments; visible text arrived in 6 chunks, starting about 2.83 seconds before the finish event. Two complete fixture calls identified red and requested `17 + 25`. After executing two side-effect-free local tools, TT converted their IDs, arguments, compatibility signatures and results into the second request. The model correctly returned `42` and both tool-only receipt strings in 3 text chunks. TT adds its own compatibility marker to unsigned Gemini 4 history calls; the same Rust converter verified that behavior offline. This did not exercise the WebView, user third-party tools, character/story workflows, mobile devices or long output. The existing TT 2.3.0 installation and user data were untouched; this does not establish older-version compatibility.

## Gateway 0.15.0 / SillyTavern 0.8.0 — Custom tag stop (2026-11-04)

All 275 offline tests pass, covering custom A / 1, tucao / 2, higher counts, split tags, complete pairs, unmatched closings, same-name nesting, case sensitivity, native/compatible upstreams, streaming/buffered replies, per-request resets, validation, legacy opt-outs and package contents. A clean staged-source snapshot passed syntax and sensitive-data checks for 125 release files. Isolated Docker acceptance passed: enabled tucao / 2 defaults, A / 1 settings persistence across container recreation, split-tag pairing in the container, service-name routing, non-root execution, CJK rendering, health checks and graceful shutdown.

An isolated console browser check confirmed the enabled tucao / 2 default and saving/reloading A / 1. The SillyTavern package was regenerated. These are offline and isolated-environment results; no real model was called and preset-specific generation or MVU writeback is not covered.

## Gateway 0.14.0 / SillyTavern 0.7.0 — Optional second-tucao stop (2026-11-04)

271 offline tests passed, covering native and compatible upstreams, streaming and buffered replies, split tags, same-chunk trailing noise, unfinished tool arguments, continuation after the first tag, cutoff after the second, upstream cancellation and no further long-decode hop. The switch defaults off and survives settings save/reload. Isolated Docker acceptance passed. The package installed into a synthetic SillyTavern 1.19.0 directory with dependencies, configuration backup and 49 matching installed-file hashes. Browser validation confirmed default-off, enable/save and persistence after reload.

No real model was called. These results validate cutoff mechanics and deployment compatibility, not the generation quality of a particular preset.

## Gateway 0.13.1 / SillyTavern 0.6.3 — Transport prompt update (2026-11-03)

Tags: `gateway-v0.13.1`, `sillytavern-v0.6.3`; Docker: `0.13.1` / `latest`.

- Clarify that the transport carries the requested reply, preserving language, sections, formatting and markup without unsolicited transport, tool-selection or serialization commentary.
- Finish the call when content is complete; avoid repetitive filler while preserving repetition explicitly requested by the task. Client tools, continuation, stable tool names and decoding remain unchanged.
- Git-installed plugins, the installer ZIP, standalone gateway and Docker include the same core change. Update both Tavern components, restart the server and refresh the page; pull and recreate Docker containers while retaining their data volume.
- No loop detector or user-preset changes. All 257 offline tests passed; real-model effectiveness remains unverified.

## Standalone gateway 0.13.0: weak and keyless access (2026-10-30)

Strict access remains the default. `gatewayKeyMode` / `GATEWAY_KEY_MODE` adds `weak` and `none`; console transitions to either require explicit confirmation, enforced by the server. Keyless mode covers both API and console and clears the stored gateway key. Restoring keyed access revokes other sessions.

Windows / Node.js 24.16.0: an isolated release-source copy passed syntax, credential/path checks and all 257 offline tests. The original workspace scan stopped on a pre-existing untracked `.playwright-cli` recording resource; that directory was preserved, and the copy contains the current contents of Git-tracked files. New coverage includes strict defaults, weak-key validation and authentication, omitted/arbitrary keys in keyless mode, confirmation enforcement, first setup, key clearing, restart/autostart, revocation when restoring keyed access, and console Origin/CSRF checks.

Playwright used temporary settings and a console that rejects real upstream requests. Saving without confirmation was blocked; `123456` saved and worked after logout; keyless mode opened directly after clearing cookies and reloading, and the model list returned 200 without an API key. The new controls were visually checked on light desktop and dark 390px mobile layouts, with no mobile horizontal overflow or browser errors/warnings.

Release verification: the clean source snapshot passed checks on 120 release files and all 257 offline tests again. Docker Desktop / Engine 29.9.2 built the Linux image and passed isolated Compose smoke checks for strict/weak/keyless transitions, confirmation, keyless autostart after container replacement, restoring strict access, service-name routing, non-root operation, settings permissions, CJK WebP rendering, health and graceful shutdown. Only local endpoints were called. Consult this tag's GitHub Actions for cross-platform and multi-architecture publication results.

SillyTavern integration 0.6.2: extracted the installer ZIP, verified 52 file hashes, installed dependencies into a synthetic SillyTavern 1.19.0 directory, checked 48 installed frontend/backend files, configuration backup and plugin enablement, then imported the installed server module and rendered CJK text. Offline tests cover the single-floor Unicode fix; the actual Tavern UI and Termux were not retested. Release verification made no real model calls, daily configuration changes or existing service restarts.

## Standalone gateway 0.12.0: account rotation (2026-10-29)

Windows / Node.js 24.16.0: all 251 offline tests passed. New fixtures use synthetic credentials, temporary configuration directories and local mock upstreams. Coverage includes default-off behavior, sequential/concurrent distribution, failure thresholds and cooldown, all accounts unavailable, success resetting failures, configuration replacement resetting the pool, invalid input without failover, authentication timeout with no submission after late credentials resolve, overall deadlines and client cancellation without retry, stalled response-body failover, no replay after streaming starts, and OAuth-to-Express switching with rebuilt URL, headers and native request body. Console tests cover save/reload, credential redaction, blank retention and account removal.

An isolated console started with rotation off. Adding a synthetic account and saving a 25-second timeout persisted across reload; the credential field was blank with its saved indicator and runtime status listed both accounts. Desktop dark at 1280 pixels and mobile light at 390 pixels showed no horizontal overflow or browser errors. Daily configuration and the running production instance were unchanged.

Release-file syntax and credential/private-path scans passed in a clean release snapshot.

No real inference, multi-account quota or billing validation was performed. Cooldown is local failure scheduling, not a balance check. Retried attempts may already incur upstream charges; estimates do not aggregate failed-attempt usage. Docker and cross-platform verification are recorded by this version's GitHub Actions runs.

## Standalone gateway 0.11.0 and SillyTavern integration 0.6.0: Gemini 4 Argon output limits and long decode (2026-10-20)

All 237 offline tests passed. New and rewritten coverage:

- Caps: Express and full mode on the standalone gateway × normal, buffered and streaming profiles × client streaming on/off × `max_tokens` and `max_completion_tokens`, 24 combinations, each with one upstream request and matching headers and logs; a custom upstream at 32,768 with long decode off and unchanged with it on; the Tavern plugin's connection test (quiet), buffered and image-input requests; TauriTavern at 65,536.
- Long decode: three unary requests joined; two streamed requests joined (with a mid-stream checkpoint token, usage added up and a single finish reason); a failed later request; an interrupted request that is not continued; the no-progress stop. On the gateway, the native API, full mode switched from the compatible endpoint to the native one, and a streamed anti-truncation argument joined across requests; in the Tavern plugin, the URL and limit with the option off and on.
- The streamed anti-truncation cases assume the continued request carries on with the same function argument; that has no live evidence.

Live requests (short requests permitted by the user, reusing the service account from the local environment, credentials unchanged): 3 calls, Gemini 4 Argon, `global`, Standard, LOW thinking, a client limit of 100,000 and a prompt asking for one word.

| Request | Result |
| --- | --- |
| Long decode on, streaming anti-truncation | `v1beta1` streamGenerateContent accepted `maxOutputTokens` 100,000; one request, restored to OK, stop; 181 input and 42 output tokens |
| Long decode on, buffered (full mode switched from the compatible endpoint to native) | `v1beta1` generateContent accepted 100,000; one request, OK, stop; 185 input and 44 output tokens |
| Long decode off, buffered | `v1` compatible endpoint with `max_tokens` 32,768; one request, OK, stop; 185 input and 44 output tokens |

After the fixed tool name was merged, the same 3 requests were sent again with the release code: URLs, limits and finish reasons matched the table, with 140 input and 22 output tokens each (the tool description is shorter). The gateway's built-in prices estimate about USD 0.004 for both rounds. Not covered: a reply that continues across requests, Express/Flex/Priority on `v1beta1`, live Tavern plugin requests, the installed Tavern interface, TauriTavern on a device, and long-form quality.

## Docker gateway 0.8.0 (2026-10-16)

All 206 offline tests passed on Windows and inside a Linux amd64 container. Compose checks cover initial setup, Host/Origin/CSRF and API authentication, published ports, service-name networking, non-root/read-only operation, CJK WebP rendering, persistence across recreation, health and graceful shutdown. The ARM64 image also receives a locally emulated Compose check; this is not an ARM hardware performance test.

Live validation used an isolated amd64 container with a read-only mount of the user-authorized local service account, Gemini 3.7 Flash, global and Standard. Three sequential requests were capped at 512 output tokens each, with prompt retries disabled. Credentials were not copied into the repository or image; the file hash was unchanged and the test containers were removed.

| Path | Result and evidence boundary |
| --- | --- |
| JSON reply | Client checks passed: nonempty content, restored=true, finish_reason=stop |
| Native streaming | Client checks passed: 7 content events/reads, first content at about 50.88 seconds and a 414 ms content span, DONE received, restored=true and stop |
| CJK text rendered as an image, non-stream reply | HTTP 200; the completed gateway event records one encoded page, restored=true, stop and complete nonempty content; about 3.80 seconds |

For the original third request, the temporary harness incorrectly expected the streaming fallback label `tool-transport-buffered-fields` instead of the correct non-stream label `tool-transport`. It failed before reading the body. The exact `DOCKER_OK` reply was not checked at that time, and no automatic retry was made; that request's successful completion was supported only by its gateway event.

### Image reply body follow-up (2026-10-16)

After separate user authorization, the corrected harness was saved as `scripts/docker-image-live.mjs`. It sends exactly one image request, captures the complete response body before assertions, then checks the non-stream transport, reply content and gateway event with the same request ID. Every failure stops without retrying. Five offline regression cases cover success, a wrong transport label, extra reply text, a mismatched event and an HTTP failure, including body retention on failure. The former temporary entry point now delegates to this single-request script.

One live follow-up used the published `ghcr.io/ken050210/vertex-streaming-anti-truncation:0.8.0` image with the same local service account, Gemini 3.7 Flash, global, Standard, a 512-output-token cap and prompt retries disabled. The Chinese prompt was “请只回复英文标记 DOCKER_OK，不要解释。” (reply only with the English marker DOCKER_OK, without explanation).

| Check | Observed result |
| --- | --- |
| Image input | `encoded`, `all` mode, one WebP page, 19,112 bytes |
| Client response | HTTP 200, `tool-transport`, body content exactly `DOCKER_OK` |
| Restoration and completion | `restored=true`, `finish_reason=stop`; `request_complete` event and `complete` integrity |
| Correlation | `416c71b0-4b4f-483b-bc30-c8f3db68b0e1`; exactly one generation event in the isolated gateway, `promptRetried=false` |
| Timing | Completed at 2026-10-15 23:35:18 UTC; 4,082 ms server latency, 4,108 ms client time including event checks |
| Cleanup and credentials | Test container removed; credential mounted read-only with an unchanged file hash |

The full body and event are retained locally in the ignored file `runtime/docker-image-live-result-2026-10-16.json`. Following this harness fix, `npm run verify` passed 115 release-file checks and 211 offline tests. This follow-up validates a short image request and its reply body on the published image; it does not establish long-form quality, browser acceptance or compatibility with every reverse proxy.

To run this check yourself, first pull the image above and explicitly provide credentials. This sends one real request:

```sh
node scripts/docker-image-live.mjs --live --credentials /absolute/private/service-account.json
```

The receipt defaults to a unique file under `runtime/`. Use `--report <path>` to select another receipt path and `--image <reference>` to select an image already present locally. Normal `npm run verify` does not send live requests.

Local fixtures, live standalone requests and historical router checks cover different parts of the system.

## Update experience (2026-10-14, main source update)

From the SillyTavern 1.19.0 source: `enableServerPluginsAutoUpdate` (on by default) runs `git pull` on Git-installed server plugins at every start; third-party UI extensions update automatically only when their manifest sets `auto_update` and Tavern's own version changed. This extension does not set it, so it is only updated by hand.

`npm run verify` passed the check of 101 release files and 203 tests, including a new unit test of the version rule. The real extension entry ran in the Claude desktop app's built-in Chromium browser against a simulated status endpoint: with no server plugin it asked for an install and blocked Continue; 0.3.0 was reported as too old with the update steps for both install methods, and Continue was blocked; 0.3.1, 0.4.0 and 0.5.0 all let Continue through, and a manual check suggested updating the server, reported it ready, or suggested updating the extension respectively. Not observed in a real Tavern.

## TauriTavern (2026-10-14, released in SillyTavern integration 0.4.0)

`npm run verify` passed the check of 101 release files and 202 tests. The 11 new tests in `test/tauritavern.test.mjs` use a simulated Tavern route and cover: the request staying on Tavern's own route with its headers and abort signal, native tool fields in Additional Parameters, merging existing JSON parameters and bypassing YAML ones, piece-by-piece restoration (the first piece arrives before the upstream ends), JSON and buffered-SSE delivery, native finish codes for length limits, five interrupted/malformed/upstream-error cases that neither report success nor echo provider error text, Tavern's own error text, cancellation without an error event, Continue, the Argon output limit before sending, and the absence of Node-only imports in everything the extension loads.

Browser engine: the real extension entry `index.js` was loaded in the Claude desktop app's built-in Chromium browser with stand-ins for the host globals and Tavern's route. The panel offered only off/Unicode input and no plugin check button. Six simulated requests covered streamed restoration, buffered JSON, buffered SSE, an interrupted stream (error event), an interrupted buffered reply (HTTP 502 with the code in the panel) and Tavern's error text.

Local TauriTavern (Windows portable), once on 2.1.1 and once on 2.3.0: after copying the extension into the user's extension folder and starting the app, Tavern's saved settings contained this extension's defaults (removed before the 2.3.0 start and written again after it), so the entry module and its imports evaluated in WebView2 and mounted on the Vertex panel. No generation request was sent there and no credentials or connection settings were changed.

The user confirmed by eye that the transport selector appears on the Vertex panel in TauriTavern 2.3.0.

Live Vertex requests (approved by the user, reusing SillyTavern's saved service account without changing it): six, on Gemini 3.7 Flash, global, Standard, at most 1024 output tokens each, fixed short prompts, no retries, about 6.8k tokens in total. Interception, request shaping and restoration ran this repository's code. TauriTavern's Rust backend was not in the loop: a temporary script built the Vertex body by the rules of its v2.3.0 source (consecutive same-role turns kept separate, ten safety settings, thinking level, Additional Parameters replacing top-level fields) and forwarded Google's events in its route's framing. Google accepted all six bodies; every event carried `role` and fields such as `modelVersion`/`responseId`, and none was mistaken for Tavern's error text.

| Request | Result |
| --- | --- |
| Streaming transport, Tavern streaming | 309 characters identical to the sample; nine argument pieces from Google, eight content-bearing reads, first content at about 2.70 s over about 855 ms; STOP, restored=true |
| Buffered transport, Tavern non-streaming | One complete function call over the streaming route; JSON content identical, stop/STOP, thoughts kept |
| Buffered transport, Tavern streaming | Identical, delivered in one read, STOP |
| Continue (nudge prompt), streaming | Only the suffix (a newline plus the last six lines, equal to the sample when appended), nothing repeated; the panel reported the suffix request |
| Output limit 300, streaming | 329 characters delivered, identical to what the model had written into the arguments and a prefix of the sample; the ending stayed MAX_TOKENS, no STOP |
| Output limit 300, non-streaming | Google returned thoughts and MAX_TOKENS without a function call; the extension returned empty content with `length`/MAX_TOKENS, not a completed reply |

These are single short samples, not benchmarks of speed, long output or open-ended writing.

Read from source, not observed at runtime: TauriTavern v2.1.1, v2.3.0 and `main` (2026-10-10) all apply Additional Parameters after building the upstream body and forward Vertex streaming events unchanged.

Install documentation and install paths (same day): an AI agent that had never seen the repository did a paper exercise from the docs alone, given only "install the anti-truncation plugin from this repository". The first run found no routing between the three products, the only install commands belonging to the gateway, UI-only steps for the extension and for verification, the installer's command-line usage documented only in a code comment, a packaged UI folder that cannot load in TauriTavern, and a Release ZIP sharing its version number with `main`. The docs were revised accordingly. A second run on the revised docs settled the route by the second file, produced commands matching the [install guide (Chinese)](AGENT-INSTALL.md) for all three cases (SillyTavern, TauriTavern, unknown) and did not read source code. The further gaps it reported (inconsistent version wording, handling of existing copies, confirming Tavern is closed) were also closed; no third run followed.

Install paths actually executed: from a fresh clone without `node_modules`, `node scripts/package-sillytavern.mjs` and `node dist/sillytavern/install.mjs <folder> --skip-deps` completed against a simulated Tavern folder without terminal input, with exit code 0, both halves in place and `config.yaml` backed up before server plugins were enabled. On a running SillyTavern 1.19.0 without accounts, `/api/plugins/vertex-anti-truncation/status` returned 0.3.1, ready. After `git clone --depth 1` into the user extension folder of TauriTavern 2.3.0 the extension loaded. Not executed: the installer against a real Tavern, the three commands of the Git route, TauriTavern's in-app **Install extension**, and any install on a phone (SillyTavern in Termux, the TauriTavern app). The automated tests for the installer and the TauriTavern path passed on Linux, macOS and Windows (Node.js 22.9, 22, 24) in GitHub Actions.

Not covered: a live request sent by TauriTavern's own backend (needs Vertex credentials saved there) and its piece-by-piece display on the page, Express/Flex/Priority, installing and updating through TauriTavern's extension manager, Android/iOS/macOS WebViews, and Gemini 4 Argon in TauriTavern (only its `dev` branch listed the model when checked).

## Gemini 4 Argon (2026-10-14; Tavern plugin part released in 0.4.0)

Verification passed 191 local tests. After the documentation update, the pre-commit check passed for 98 release files. New coverage includes thinking-level mapping, explicit config precedence, rejection before inference for numeric budgets/caches/long-decode limits, prefills, native function-call ID/signature round trips, and an Express/OAuth × transport × JSON/SSE mock matrix. The SillyTavern package was generated without installing it into the existing Tavern.

The user authorized at most eight upstream calls, each capped at 512 output tokens, using fixed short prompts and stopping on the first error. All eight passed with HTTP 200 and stop, without retries, on the existing service account, global, Standard. Three exercised this gateway: normal and buffered requests returned OK; the native tool stream restored 454 characters over seven content-bearing reads, with first content at 1.97 s and a 566 ms content span. These are single short samples, not performance or long-context quality benchmarks.

Five calls exercised the parent router through its existing smoke script against a temporary instance of the same source with retries disabled and a shared hard call limit. Its native tool stream delivered seven content-bearing reads over 739 ms and passed restoration audit checks. The daily Docker router was separately rebuilt and checked for health, ownership, loopback binding, controller readiness and the three new model IDs.

Live Express entitlement, Argon Priority/Flex, installed Tavern browser behavior, and long-form quality remain unverified. Continuation-token long decode is not implemented. The Tavern plugin part ships in `sillytavern-v0.4.0`; the gateway part is a `main` source update. See the [setup and update guide](GEMINI4.en.md).

## Standalone package

### SillyTavern integration 0.4.0: TauriTavern and Gemini 4 Argon adaptations (2026-10-14)

At release `npm run verify` passed the check of 101 release files and 202 tests, and the last commit before the release passed GitHub Actions on Linux, macOS and Windows (Node.js 22.9, 22, 24). The code is what the "TauriTavern" and "Gemini 4 Argon" sections above validated; both halves now read 0.4.0.

Package: the ZIP holds 63 entries, all with forward-slash paths; extracted, it matches the `npm run package:sillytavern` output file for file, with both halves at 0.4.0. Its installer ran against a simulated Tavern folder without terminal input: the first run installed the image renderer from the network, backed up `config.yaml` and enabled server plugins, exiting 0; a second run updated in place without touching `config.yaml`, exiting 0.

Not verified: the installer on a real SillyTavern or in Termux, and 0.4.0 loading in a real Tavern; the sections above list the rest.

### SillyTavern integration 0.3.1: Continue support, streaming fix and one-step installer (2026-10-09)

At release, `npm run verify` passes 93 release-file checks and 183 local tests. New fixtures cover explicit `type: "continue"`, both prefill and continuation-nudge request shapes, ordinary assistant prefills staying unchanged, refusal when the plugin version is not ready, retained Unicode status, and a single upstream call across streaming, buffered and image modes. Simulated replies verify unchanged suffix delivery, progressive arrival, preserved reasoning and usage, honest length endings and no retry on 429.

An additional 60 offline cases use the locally installed Tavern's actual `postProcessPrompt`, `convertGooglePrompt` and budget conversion code: three Gemini model IDs, none/merge/strict/single processing, system-prompt on/off, prefill/nudge forms, and image/Unicode paths. The original request stays unchanged, existing text remains in context, and the final user instruction requests only the continuation. All-conversation image mode does not reinsert plaintext to locate the continuation.

Six subsequent live requests used the saved Tavern service account with Gemini 3.7 Flash, global, Standard tier, and a 1024-output-token cap per request. An isolated loopback HTTP backend loaded the changed plugin and Tavern's actual converter. Each fixture supplied a Chinese passage and an existing prefix ending mid-sentence. All six returned HTTP 200 with an exact suffix, no repeated prefix, a `STOP`/`stop` ending and exactly one upstream submission.

| Request | Client response | Observed result |
| --- | --- | --- |
| Continue prefill + buffered anti-truncation | JSON | Restored, suffix only |
| Continuation nudge + buffered anti-truncation | Buffered SSE | Restored, one DONE |
| Continue prefill + streaming anti-truncation | Native stream adapted to SSE | 7 content reads; first at about 1777 ms, content span 545 ms |
| Continuation nudge + streaming anti-truncation | Native stream adapted to SSE | 7 content reads; first at about 1728 ms, content span 553 ms |
| Current-turn image + anti-truncation off | Buffered SSE | No eligible text to render; original text sent with the continuation instruction, one DONE |
| All-conversation image + buffered anti-truncation | JSON | Actual image input, restored, suffix only |

Reported usage totaled 4480 input, 1086 output-text and 1165 thinking tokens, or 6731 tokens overall. SHA-256 checks of Tavern's `config.yaml`, user `settings.json` and `secrets.json` matched before and after. No Tavern installation, restart or chat mutation occurred. These short completion fixtures establish transport compatibility, not open-ended story quality, long-context continuity or overall repetition rates. Live Tavern page interaction remains unverified.

**Streaming fix.** With streaming anti-truncation enabled in a real Tavern, replies still appeared all at once when generation finished. Tavern's global `compression()` compressed the plugin's `text/event-stream` reply and emitted output only when its buffer filled or the reply ended; the six live requests above used a temporary backend without compression, so they did not expose this. With the plugin mounted on Tavern's own `express` and `compression()`, a simulated upstream sending ten pieces over 3 seconds, and a client sending `Accept-Encoding: gzip, deflate, br, zstd`: before the fix the reply was brotli-compressed and read once at 3.2 seconds; with `Cache-Control: no-store, no-transform` on streamed replies it was not compressed and arrived in 11 reads from 26 ms to 3.1 seconds. The installed 0.3.0 copy reproduced the same failure. A regression test checks for `no-transform` on streamed replies.

**Installation and loading.** Both 0.3.1 halves were placed into the existing manual and Git copies of a local SillyTavern 1.19.0; after a restart, `/api/plugins/vertex-anti-truncation/status` reported 0.3.1 ready. A real Vertex long reply streaming in the Tavern page has not been observed yet. The one-step installer is covered by temporary-directory tests and one install-and-update run with `npm ci` against a simulated Tavern folder; it has not been run on a real Tavern.

### Unreleased fixes and refinements (2026-10-07 to 10-08)

At the time of writing, the working tree passes 176 local tests with `node --test test/*.test.mjs` and 88 release-file checks with `node scripts/check.mjs`. Every test uses port 0, a temporary state directory, dummy credentials and a simulated upstream; no real Google, proxy, browser or SillyTavern call was made. New fixtures cover the fields and redaction of provider error details (including the request's own credential, and stream error events from both the compatible and native endpoints), a stalled error body returning the provider status after about 5 seconds with prompt retry on or off, the first save signing out other sessions opened with the setup link, line wrapping that stays inside the page, and WebP page output. In a scratch copy, removing the two error-body timers made the stalled-body fixture time out, and restoring the earlier summed-width line wrapping let ink reach x=1023, past the 988px text edge, so the line-wrapping fixture failed.

Not yet verified: live WebP image requests on the compatible and native endpoints; a real connection through a proxy with `NODE_USE_ENV_PROXY` (the test covers only the `NO_PROXY` direct path); Google's real error envelopes and ErrorInfo reasons, and whether the 240-character cap is useful; what the compatible endpoint sends for stream usage when the request does not set `include_usage`; `MALFORMED_FUNCTION_CALL` on real Flex, Express or streaming traffic; an actual run of the new CI matrix (macOS, Node.js 22.9.0); the console with a screen reader, at narrow widths and in the dark theme; the Tavern panel's new messages, and a WebP image passing through Tavern's own `convertGooglePrompt` to Vertex.

### 0.6.0 Unicode and image input, SillyTavern integration 0.3.0 (2026-10-02 to 10-04)

At the 0.6.0 commit, `npm run verify` passes 85 release-file checks and 135 local tests (rerun on a clean export of that commit). Live evidence is small and shows only deployment and basic request/response compatibility. Unicode input passed short requests with extension UI v0.2.0 (then a separate checkbox): a temporary gateway instance in normal, buffered and streaming anti-truncation modes, and the installed Tavern in off, buffered and streaming modes. Image input had a single PNG-encoded streaming request through a local OpenAI-compatible relay to Vertex (200, stop and DONE, exact transcription), not through this gateway's own authentication path.

These checks do not establish long-context comprehension, fewer truncations, progressive delivery for image requests or reduced filtering, and live import and persistence of the UI 0.3.0 selector remain unverified. See [image input validation](IMAGE-INPUT-VALIDATION.md), the [Unicode input acceptance record](UNICODE-INPUT-AUDIT.md) and the [2026-09-30 review (Chinese)](AUDIT-2026-09-30.md).

### 0.5.2 settings lock, probe tier and code cleanup (2026-09-26)

`npm run verify` passes syntax/credential/private-path checks for 58 release files and 85 local tests. A new fixture covers stale locks: a fresh lock still returns 409, and a lock older than a minute is cleared so the save succeeds. Reverting the fix in a scratch copy made the fixture fail. Local runs confirmed that with an upstream sending a chunk every 300 ms and a 1-second timeout, the stream is cut off after about 1.1 s and logged as `504 upstream_timeout`, and that a console on port 80 answered 403 before the fix and 200 after it. In a browser against a local simulated upstream, the connection test showed `ON_DEMAND_PRIORITY` for streaming and nonstream requests, and a lock conflict showed the Chinese message.

The cleanup was checked old against new. The same SSE inputs (plain streams, partial arguments, comment lines, `\r\n` and `\r` line endings, error events, truncation, malformed JSON, data after DONE, invalid UTF-8) were fed whole, byte by byte and at random split points through every stream stage and the full gateway chain of both implementations. All 768 comparisons matched events, error codes and log metadata, and native request bodies and support decisions matched for six request shapes. The completion check now decodes invalid UTF-8 to U+FFFD like the other stages instead of failing on its own; inside the gateway it only receives text re-encoded by an earlier stage, so request outcomes are unchanged.

Twelve live Gemini 3.7 Flash requests (Standard tier, 512-token cap each) ran through an isolated loopback gateway with credentials held only in memory. Eight, before the cleanup, checked suspected problems: Vertex accepts `stopSequences: [null]` and empty text parts, so neither was changed; the four streamed replies that reached the tool call all started with it, with no plain text first; the compatible endpoint reports the tier only in `usage.extra_properties.google.traffic_type`; and three requests spent all 512 tokens on thinking and ended with `length` and no text. Four, after the cleanup, covered streaming anti-truncation (10 native partial reads), a normal stream, a normal nonstream reply and buffered anti-truncation delivered as SSE. All returned 200 with stop and logged `ON_DEMAND`, and both anti-truncation replies were restored. Express, Flex, Priority and native real-tool streams were not exercised live; the last relies on the comparison above.

### 0.5.1 Priority on the compatible endpoint (2026-09-25)

`npm run verify` passes syntax/credential/private-path checks for 57 release files and 84 local tests. A new fixture covers full-mode Priority: nonstream anti-truncation and normal-mode streams reach the compatible `/chat/completions` endpoint with both Priority headers, "streaming" mode's progressive output still reaches native `streamGenerateContent`, and the log reads the actual tier from `usage.extra_properties.google.traffic_type`. Reverting the tier-reading change in a scratch copy made the new fixture fail.

Two live Gemini 3.7 Flash requests (512-token cap) ran at the Priority tier through an isolated loopback gateway with credentials held only in memory. Nonstream anti-truncation returned 200 with stop and restored text; a normal-mode stream returned 200 with stop and DONE. Both logs recorded `ON_DEMAND_PRIORITY` with integrity outcome `complete`. Express Priority was not exercised live.

### 0.5.0 retry rules, unsupported parameters and timeout (2026-09-25)

`npm run verify` passes syntax/credential/private-path checks for 57 release files and 83 local tests. New fixtures cover refusal rejections in JSON and SSE, custom rules replacing the default, native `promptFeedback` matching, rule validation and environment parsing, documented field removal on both the compatible and native request paths, and a local server showing the dispatcher's header timeout follows its setting (100 ms fails, 5 s succeeds). Reverting each change in a scratch copy made its new tests fail.

One live Gemini 3.7 Flash streaming request (512-token cap) ran through an isolated loopback gateway with existing credentials held only in memory. It sent temperature, top_p, both penalties and SillyTavern's disabled-thinking field: the gateway removed the four documented fields up front, used native progressive streaming (7 reads), returned 200 with stop and DONE, restored the text and logged `ON_DEMAND`. No retry rule was exercised live, and no call longer than 300 s was attempted; those paths rely on the fixtures above.

### 0.4.1 completion diagnostics (2026-09-23)

All 77 local tests pass, with syntax/credential/private-path checks for 56 release files. Regression fixtures failed before the fix and now cover missing/null/wrong-type messages, delta-only non-streaming replies, the failing choice in a multi-candidate response, malformed tool arguments and unknown finish-reason redaction. Normal and buffered gateway requests preserve failure metadata in both client errors and events. Empty/reasoning-only completions retain their empty outcome. No malformed response is accepted as successful, restored or eligible for custom-text recovery.

An independent fixture confirms byte-for-byte preservation of unmatched compatible replies with recovery enabled, including fragmented Unicode, a valid answer quoting the trigger phrase and a response larger than 64 KiB. Each case makes one simulated upstream submission. No live Google inference was performed in this standalone checkout and no daily configuration or credentials were changed. Historical raw failure bodies were not retained; this update does not establish the exact upstream cause of an old `invalid_choice` event or recover absent output.

### 0.4.0 roleplay compatibility (2026-09-23)

`npm run verify` passed syntax/credential/private-path checks for 55 release files and all 74 local tests. Added coverage includes disabled profiles and upstream-401 visibility, transient failures, configuration recovery, protected 3.7/3.8 Flash prefills, JSON/SSE recovery in all three modes over compatible/native protocols, HTTP-200 error objects, fragmented SSE errors, bounded retry/cancellation/body limits, progressive output without late replay, and console persistence of 192000-byte text with JSON escape expansion.

An isolated real console with a mocked upstream verified sign-in, default toggles, a 27625-character save and page reload, disabled-profile hiding, successful recovery and its log indicator. Empty enabled-retry text displayed a validation error. Layout checks at 1280 and 390 pixels and in both themes showed no horizontal overflow; the browser reported no console errors. All credentials and replies were fixtures.

No live Google inference was performed and no daily credentials or runtime configuration were changed. Mock recovery does not establish that long custom text solves real upstream rejection or that prefill conversion preserves roleplay continuation behavior. The 0.3.x live results below are historical.

`npm run verify` runs syntax, credential and local-path checks, followed by local tests covering:

- Split JSON, escapes, Unicode, byte boundaries and parser bounds.
- Native `partialArgs` conversion, plain-text fallback, genuine tools and usage.
- HTTP authentication, model listing, field validation, Google host restrictions and request limits.
- HTTP delivery of text before the simulated upstream is allowed to finish.
- Field-preserving fallback and wrapper bypass for existing tools or structured output.
- Client cancellation, interrupted streams, upstream errors, length endings and no retries after output starts.
- Request-ID correlation and logs that exclude replies, prompts, random tool names and credentials.
- Console session, Host/Origin/CSRF boundaries, write-only credentials, revision conflicts, occupied ports, persistence and key rotation.
- Projectless Express endpoints, full service accounts with explicit target projects, Flex/Priority headers, native regular/streaming responses and actual tier logs.
- Native-only rejection of unsupported fields before inference, without automatic tier fallback.

Version 0.3.1 passes 53 local tests, adding empty/reasoning-only completions, terminal reasons for each candidate, missing DONE, invalid tool arguments, HTTP-200 error wrappers, Schema preflight and structured-output validation. Validation does not repair output; logs contain only fixed states and booleans. A desktop browser preview using the actual event-rendering functions and CSS checked seven integrity outcomes and request IDs. This was a component fixture, not a repeat of the full sign-in/configuration workflow.

Version 0.3.0 adds local tests for catalog authentication/pagination/errors, legacy migration, model persistence, alias routing, and normal/buffered/streaming modes with both JSON and SSE clients. Browser checks used a simulated catalog and upstream to save six profiles for two models, reject duplicate names, discard edits, reload saved profiles and select each mode for testing. Buffered replies arrived together; streaming replies arrived progressively. These checks do not verify real catalog permissions or model access.

The 0.2.0 browser check used isolated fixture credentials and a simulated upstream: Express/Flex save/apply, progressive text restoration, light/dark themes and narrow layouts. This does not prove live credentials, Gemini 3.7 availability or a particular account's Express/Flex/Priority entitlement.

These tests use local fixtures and make no Vertex calls. CI is configured for Node.js 22 and 24 on Linux, Windows and macOS, plus the minimum supported Node.js 22.9.0 on Linux; each job has a 15-minute limit. See [Actions](https://github.com/ken050210/vertex-streaming-anti-truncation/actions) for actual run results.

The standalone CLI was also checked on Windows with Node.js 24.16.0: health returned 200, an unauthenticated model request returned 401, and the authenticated model list was correct. The service bound to loopback. This check used dummy credentials and sent no model requests.

## Live standalone 0.3.1 requests

On 2026-09-22, an isolated loopback instance on Windows / Node.js 24.16.0 used service-account credentials held only in memory for three fixed-text Gemini 3.8 Flash requests, each capped at 512 output tokens:

- Standard normal non-streaming: HTTP 200, nonempty text and `stop`.
- Standard streaming anti-truncation: HTTP 200 and native argument streaming; 454 characters arrived in 7 content-bearing reads over 610 ms, with `restored: true`, `stop`, `[DONE]` and actual tier `ON_DEMAND`.
- Flex native strict Schema: HTTP 200 and a matching closed object. An array without `items` retained both `null` and a nested array; the response ended with `stop` and reported `ON_DEMAND_FLEX`.

All three request IDs matched their log events, with `responseIntegrity.outcome` set to `complete`. No daily settings were written and the temporary listener was closed. Live Express, Priority, other models, Google catalog permissions and SillyTavern UI behavior were outside this check.

## Live requests before extraction

On 2026-09-20, the original router integration tested the same streaming transport core with two fixed-text requests, each capped at 512 output tokens. Both the non-streaming and streaming requests returned HTTP 200, restored text and `stop`. The stream delivered content in 7 reads over 911 ms and ended with `[DONE]`. This shows that the Vertex reply arrived progressively in that run.

Those historical results belong to the original router integration and do not replace standalone checks; see the preceding section for 0.3.1 live standalone results. The default `npm run verify` continues to use only local fixtures. A health check only shows that the process is reachable.

## Check your own setup

After following the README and starting the service, run:

```sh
npm run smoke -- --live
```

This sends two client requests, each capped at 512 output tokens. With prompt recovery enabled, this can make up to four upstream submissions, and retries include the custom input text. It checks restoration for the normal reply, then checks nonempty text, `stop`, `[DONE]` and restoration for the stream. It also requires at least two content-bearing reads spanning at least 100 ms. Finally, it matches the response's `x-request-id` to `/admin/events`. With image input enabled, the command stops before sending any request, because image requests use the buffered fallback and cannot pass the streaming check.

The receipt contains metadata only. Read counts and timing depend on the model, network and buffering; one run cannot guarantee the same delivery pattern for every reply.

## What these checks do not establish

Short requests and simulated streams do not prove that long replies will avoid truncation. The gateway cannot restore content the model never generated or the network never delivered. A model may also return ordinary text directly, in which case the log reports `restored: false`.

Multiple Gemini models can now be configured; this does not establish live compatibility for every model. Compatibility with other providers, public remote deployment and other clients has not been established.
