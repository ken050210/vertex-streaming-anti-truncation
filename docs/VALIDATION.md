# 验收说明

中文 | [English](VALIDATION.en.md)

## 酒馆插件 0.22.5 与网关 0.25.6（2026-12-21）

- 隔离定制酒馆使用 Izumi 1029 和自动选码。修复前，连续对话中首发的两处 `{{lastUserMessage}}` 可能保留玩家原文，重新生成时续写指令又被转码。修复后，四轮发送与重新生成共八次出站检查均保留两处指令，玩家行动已转码。测试包含「的」「输入」和聊天序列化恢复，使用受控回复。
- 在补充短输入和多标签修复前，真实 `gemini-4-argon` 的一次首发和一次重新生成都返回了成对的 `IzumiEnd` 标签。多标签匹配另有自动化回归测试。模型输出长度仍会变化。

## 网关 0.25.5 与酒馆插件 0.22.4 输入转码验收（2026-12-20）

- 在隔离的定制 SillyTavern 中，Izumi 1029 移除工具调用版改写提示后，旧版首发、重新生成和继续都报来源不明。修复后，三种请求的测试正文均已转码，预设校验词保持原文。首发使用自动选出的 GBK，真实 `gemini-4-argon` 返回“飞鸟”并正常结束。重新生成和继续在浏览器出站处核对，使用受控回复。
- 使用同版定制前端，对 99 份预设文件分别关闭、开启脚本测试普通发送。Unicode 模式下，开脚本一轮进入请求的 667 处合成测试词全部转码，预设校验词保留。另抽测 17 份自动选码。批量测试固定了组装阶段的计数，拦截模型请求和外部脚本下载，未覆盖远程模块、长上下文裁剪和真实数据库。
- 共享编码器回归覆盖跨行标签误判、闭合标签与正文重名、首尾空白和 CRLF 换行。定制酒馆的来源识别依赖宿主补丁，不属于独立网关功能。

## 网关 0.25.4 与酒馆 / TT 插件 0.22.3 自定义单字段正文工具验收（2026-12-08）

为兼容仅含单个必填字符串字段的预设正文工具（如 `submit_story_output` 及其必填字段 `response`）及附带辅助工具和单目标 `toolConfig.functionCallingConfig.allowedFunctionNames` 的请求，完成本地全量检查与云端 VPS（`tavern-sg`，隔离 `SillyTavern 1.19.0`，Node `v24.16.0`）实测；临时隔离目录测完即删，未影响生产酒馆进程与数据。

| 验收环境 | 覆盖内容与受控条件 | 实测结果 |
| --- | --- | --- |
| 本地全量检查与单测 | `npm run verify`（503 项单元测试与 172 个发布文件检查）+ `npm run package:sillytavern` | 全部通过（0 失败、0 跳过） |
| VPS 隔离 ST `1.19.0` 实时流式与非流式 | 使用 `install.mjs --skip-deps` 安装打包产物至临时 ST（`127.0.0.1:18088`），经已安装扩展 `createFetchInterceptor` 与插件 `/generate` 实测 `gemini-4-hydrogen`（`full` / `global` / `max_tokens: 4096`）：`submit_story_output(response)` + `fetch_manuscript_reference` + 模拟历史 + `toolConfig` | 通过：流式收到 6 个增量文本帧（139 字符），`restored=true`、无工具泄漏；非流式返回完整正文（61 字符），`restored=true` |
| VPS 隔离 ST 自定义标签截停与回归 | 同上隔离环境实测 `submit_story_output(response)` + `{ tag: "tucao", count: 1 }`，以及 `game_content(content)` 与内置 `router_emit` 流式回归 | 全部通过：在 `</tucao>` 处截停并丢弃后续标记（`vertexStopAfter="</tucao>"`）；`game_content` 与 `router_emit` 均 `restored=true` |
| VPS 隔离环境拒绝与受控断流 | 多字段 schema（`response` + `extra`）请求；向已安装 `restoreSillyTavernResponse` 注入中途关闭的 `$.response` 部分流 | 通过：多字段被扩展跳过并报 `bypass="target-tool-schema"`；中途断流抛出 `anti_truncation_native_stream_interrupted` |

未覆盖边界：本次未在浏览器页面中联合加载第三方破甲脚本实跑 UI 点击，也未单独对 `0.25.4` 独立网关与 Docker 容器执行实连测试（其通用单字段与 `toolConfig` 逻辑已由离线单元测试覆盖；GHCR 镜像随 `gateway-v0.25.4` 标签在 GitHub Actions 构建并先跑 `npm run test:docker`）。

## 网关 0.25.3 与酒馆 / TT 插件 0.22.2 稳定性与全链路回归（2026-12-02）

围绕 2026-12-01 至 2026-12-02 用户反馈的控制台「1 个进行中的请求」卡死、服务端「断联」误报、用户手动停止后残留报错、直连多种压缩编码/异常断流、`gemini-4-argon` 长输出截停重复 `POST` 及 TT Carbon 地区与缓存换区问题完成修复，并在云端 VPS（`tavern-sg`，Ubuntu，Node `v24.16.0`，Docker `29.1.3`，Chromium `1255`，隔离 `SillyTavern 1.19.0`）的独立临时目录完成真实验收；所有临时目录与容器测试后均已清理，未触及生产酒馆目录。

| 验收环境 | 覆盖内容与受控条件 | 实测结果 |
| --- | --- | --- |
| 云端 VPS 隔离全量测试与打包检查 | `npm run verify`（496 项单元测试与 172 个发布文件语法、凭据/路径扫描）+ `npm run package:sillytavern` + `test/package-sillytavern.test.mjs`（3 项） | 全部通过（0 失败、0 跳过） |
| 云端 VPS 隔离 Docker 冒烟 | `docker compose -f compose.yaml -f compose.build.yaml build` 与 `npm run test:docker` | 全部通过（非 root 只读容器、中文 WebP、配置持久化、健康检查与优雅退出） |
| 真实 Chromium 独立网关控制台（Suite B） | `#setup=...` 首次保存与刷新持久化；受控挂起 SSE 触发 `1 个进行中的请求` + 禁用「停止网关」与阶段详情 `stream-response`；CDP 拦截 `/api/events` 返回 HTTP `500` 期间 `/api/status` 正常返回；点击停止网关 | 全部通过：`/api/events` `500` 期间页面仍刷新为 `0 个进行中的请求` 并重新启用停止按钮，停止按钮可关闭网关，零意外浏览器异常 |
| 隔离 ST `1.19.0` + 一键安装包服务端链路（Suite C1 / C3） | 使用真实 `install.mjs --skip-deps` 安装到隔离 ST 副本，启用真实 Express `compression()`（`no-transform`），回放拆包 `0\r\n\r`+`\n` + `gzip`、`br`、`deflate`、`global 429 -> us 200`；并注入 `zstd`、HTTP `101` 与截断 `gzip` | 全部通过：`gzip`/`br`/`deflate`/`429` 均收全 `RIVER-719` 与 `[DONE]`；`zstd` 返回 `502` `unsupported_content_encoding`，HTTP `101` 及时返回 `502`，截断 `gzip` 返回 `vertex_upstream_body_interrupted` 且诊断含 `Z_BUF_ERROR` |
| 真实 Chromium 隔离 ST `1.19.0` UI 交互（Suite C2） | 挂载面板、静默启动无误报、手动检查就绪、流式与截停配置刷新持久化、CDP 注入 `/status` 乱序竞态（慢 `503` 晚于 `200` 到达）、用户手动停止（`cancelled` + 服务端 `disconnected`） | 全部通过：面板保持就绪状态，用户手动停止后隐藏「复制错误报告」，零未捕获异常 |
| 打包产物 TT 扩展与 Argon 长输出单次 POST（Suite D） | 加载 `dist/sillytavern/extension` 中的 `tauritavern.mjs`（Carbon 省略地区及 `cachedContent` 遇 `429`），以及模拟 Argon 长输出续写 + 标签截停 + 客户端重试 | 全部通过：Carbon 省略地区顺序为 `global,eu`，带 `cachedContent` 在 `429` 时固定仅发 `1` 次原区请求；Argon 收到 `[DONE]`，`argonCalls === 1`，结束时 `active === 0` |
| 已发布 Docker `0.25.3` 实时图文 Vertex 验收 | 拉取 `ghcr.io/ken050210/vertex-streaming-anti-truncation:0.25.3`（`sha256:d546d9cd...8854`），执行 `scripts/docker-image-live.mjs --live`（`gemini-3.7-flash-antitruncation` 文字转图，`512` token 上限，禁重试） | 全部通过（`2,182 ms`）：HTTP `200`、返回 `DOCKER_OK`、`imageInput="encoded"`、`transport="tool-transport"`、`restored=true`、`finishReason="stop"`，容器退出清理且凭据只读未改 |
| 独立网关 `0.25.3` 实时 Vertex 与实流取消恢复 | `scripts/smoke.mjs --live --env` 实测 `gemini-3.7-flash-antitruncation` 非流式与流式；控制台真实流式输出期间（`stream-response`）触发客户端中止并调用 `/api/stop` | 全部通过：非流式与流式均 `restored=true`、`finishReason="stop"`（流式 `6` 次渐进读取，跨度 `452 ms`）；实流中止后 `activeRequests` 归零并正常停服（`6,799 ms`） |
| 已发布 `SillyTavern 0.22.2` ZIP 实时 Vertex 验收 | 下载 Release 资产 `vertex-anti-truncation-sillytavern-0.22.2.zip`（校验 SHA-256 `0d10c4d8...68e0`）并通过 `install.mjs --skip-deps` 装入隔离 ST `1.19.0`；实测 `gemini-3.7-flash`（流式/缓冲）、`gemini-4-carbon` 流式及实流中途中止恢复 | 全部通过：`/status` 为 `0.22.2`；`ST_LIVE_FLASH_OK`（`1,473 ms`）、`ST_LIVE_CARBON_OK`（`3,186 ms`）、缓冲 `ST_LIVE_BUFFERED_OK`（`restored=true`，`2,103 ms`）；实流中止记录 `disconnected`（`239` 字节），后续请求返回 `ST_AFTER_STOP_OK` |

本次发布未覆盖边界：Android Termux（`Node 24.22.2`）真机环境与原生 TauriTavern Rust 桌面二进制未直接启动实跑本版 `0.22.2`。

## 内部冗余重构、PayGo 0.6.2 兼容修复与全链路实测（2026-12-02）

将酒馆扩展与服务端的轻量协议常量、版本比较和旁路判断抽离至 [integrations/sillytavern/contract.js](../integrations/sillytavern/contract.js)，合并了传输重试头解析、有界 JSON 读取、表单状态控件、上下文注册段替换及控制台诊断样式等重复实现，并将服务端一键打包脚本改为显式白名单。[打包脚本](../scripts/package-sillytavern.mjs)

联调前在真实环境对照中发现 `ST-Vertex-PayGo` 0.6.2 启动时把 `globalThis.fetch` 包装为 `vertexPayGoFetchBridge`，而原扩展仅识别旧版 `payGoFetch`，导致先装 PayGo 时无法隐藏多区域编辑器且未识别 PayGo 路由。现统一由 [integrations/sillytavern/shared.js](../integrations/sillytavern/shared.js) 的 `hasPayGo()` 识别旧版 `payGoFetch` 与 0.6.2 就绪接口 `STVertexPayGo.getStatus().ready === true`（未就绪或初始化失败时不误判），并在 [integrations/sillytavern/index.js](../integrations/sillytavern/index.js) 监听 `st-vertex-paygo:ready` 事件同步刷新绑定。[PayGo 回归测试](../test/paygo.test.mjs)

| 验收环境 | 覆盖内容与受控条件 | 实测结果 |
| --- | --- | --- |
| 本地单元测试与发布检查 | 472 项离线测试与 172 个发布文件语法、凭据/路径扫描 | 全部通过（0 失败、0 跳过） |
| 本地 Docker（Compose + 实时图片请求） | 镜像构建、隔离 Compose 冒烟及 `scripts/docker-image-live.mjs --live` | 通过（返回 `DOCKER_OK`） |
| 本地独立网关 + 真实浏览器 + 受控断流 | 控制台界面、`scripts/smoke.mjs --live`、受控 `mid-stream-disconnect` 与 `unterminated-done` | 全部通过（真实流式/非流式及断流恢复行为正常） |
| 本地隔离 SillyTavern 1.19.0 | 使用 `install.mjs` 安装本地打包前后端并发起实时流式生成 | 通过（返回 `ST_REAL_OK`） |
| VPS `TauriTavern 2.5.1-linux-x64-portable`（`Xvfb` + WebKitGTK，Ubuntu 24.04 x64） | 完整仓库扩展加载、重启保留 `buffered` + `global` 备用区、实时 `gemini-3.7-flash`（512 token 上限）流式/非流式，以及受控注入 1 次 TT 格式 HTTP 200 SSE 429 后实连 `global` | 通过：`TT_STREAM_OK`（2,992 ms）、`TT_BUFFERED_OK`（1,994 ms）、`TT_429_FALLBACK_OK`（等待 1,197 ms，`us HTTP 429` → `global HTTP 200`，3,442 ms），零 `browserErrors` |
| VPS 隔离 `SillyTavern 1.19.0` + `ST-Vertex-PayGo` 0.6.2（前后端） | 修复后重装前后端，覆盖加载互斥、刷新保留、`gemini-3.7-flash` Standard 流式/非流式/文字转图（当前轮，1 页 WebP）及 Flex 流式，外加 `gemini-4-carbon` 经 `/api/plugins/vertex-paygo/native-gemini/generate` 原生流式/非流式（均限 512 token） | 全部通过：`PAYGO_STREAM_OK`、`PAYGO_JSON_OK`、`PAYGO_IMG_OK`（转图 200）、`PAYGO_FLEX_OK`、`PAYGO_G4_STREAM_OK`、`PAYGO_G4_JSON_OK`（`restored=true`） |

本次未覆盖边界：PayGo `Priority` 与 `PayGo Only`、TT 界面内「Git URL 安装/更新」、TT + Gemini 4 多轮客户端工具签名回传，以及 Android / Termux 移动端 WebView。

## 酒馆插件 0.22.1：直连 Vertex 误报断流（2026-12-01）

在两套 Windows 隔离酒馆上安装插件，通过生成接口读取回复。两套均使用 SillyTavern 1.19.0（`06bde939f`）和 Node 24.22.2。旧版 0.21.1 的服务端指纹为 `8e9eb17dbbc7`，修复版为 `97174caa7b32`。

修复版向 `us` 区域的 `gemini-4-argon` 提交气象提示。客户端收到 55 段、6,961 个字符，以 `RIVER-719` 结尾，随后收到 `STOP` 和 `[DONE]`。保留该次完整的 28,120 字节上游 SSE，供两套酒馆回放同一份内容。

回放时先让 `global` 返回 429，再由 `us` 返回这份完整回复。客户端收到首段后，暂时占用解压线程，并把 HTTP 结束块的五个字节拆成四字节和一字节送达。旧版只交付 2,396 个字符，在已打开的 HTTP 200 流里报告 `vertex_restoration_failed` 和 `ERR_STREAM_PREMATURE_CLOSE`。修复版交付全部 6,961 个字符，正文 SHA-256 和真实生成一致，结束原因为 `STOP`。旧版使用的 node-fetch 3.3.2 在这种条件下会销毁尚有数据的回复流。修复版由 Node 的 HTTP 解析器判断响应边界。[回归用例](../test/sillytavern-proxy.test.mjs)

另一次真实生成中，客户端收到正文后受控关闭上游 TLS 连接。客户端收到 160 个字符和 `vertex_upstream_body_interrupted`，没有收到 `[DONE]`。服务端记录 HTTP 报文不完整、客户端未取消、请求未超时。原始用户反馈缺少发生故障时的 HTTP 分块记录，无法据此确认现场也触发了此次修复的误报。

使用 0.22.1 发布 ZIP 自带的安装器更新同一隔离酒馆，服务端报告版本 0.22.1、构建 `1f6d190d7167`。通过插件生成接口重放相同的分块响应，再次收全 6,961 个字符并核对正文哈希。另一次直连 `us` 区域的真实短请求按要求返回 `WILLOW-438 RIVER-719`、`STOP` 和 `[DONE]`。

## 酒馆插件 0.22.0（2026-11-30）

在独立数据目录的 Windows TT 桌面客户端安装打包后的 UI 扩展，通过 Vertex 面板启用缓冲抗截断，设置首选 `us`、备用 `global`。重新加载后确认设置已保存，再通过 TT 的生成接口提交短提示。测试在首选区注入 TT 格式的 429 流事件，随后 TT 原生后台向 `global` 提交了一次真实 Gemini 4 Carbon 请求。客户端收到了 `TT_REGION_OK`，请求记录为 `us=429,global=200`。流式回复、连续两次限流、取消等待和中途报错使用合成响应验证。未在手机端运行。

## 网关 0.22.0 / 酒馆插件 0.17.1（2026-11-17）

回环 HTTP 测试覆盖小猫普通文本回退、显式工具策略、最近楼层匹配、截停后用量和超长续写。测试上游先发送截停正文，再释放最终用量。客户端先收到正文，只有请求用量时才收到最终用量块。250 毫秒内没有尾包时，请求日志不计入中间用量。[网关测试](../test/gateway.test.mjs) · [截停测试](../test/tucao-stop.test.mjs)

隔离的无头 Edge 加载了打包后的插件前后端，在真实酒馆页面回放两组合成 Vertex 事件。规划尾段和正文同包到达，以及正文先于规划结束到达，两组均先显示完整规划，再显示正文。楼层和选中 swipe 的文字均与预期一致。另用酒馆实际安装的 `node-fetch` 和本机模拟代理验证了令牌交换、逐段读取及取消请求。TT 的宿主错误使用离线帧验证。本次发布验收未调用真实模型。[代理测试](../test/sillytavern-proxy.test.mjs) · [TT 测试](../test/tauritavern.test.mjs)

## SillyTavern 0.16.1 / Gateway 0.19.1 (2026-11-13)

小猫专项回归覆盖跨分片的正文起始标签和晚到的思考字段。独立网关的回环 HTTP 测试先读取可见正文，再向模拟 Vertex 上游送入思考字段，最后核对标签、停止原因和唯一的结束标记。[栏目测试](../test/soliumbra.test.mjs) · [网关测试](../test/gateway.test.mjs)

## 网关 0.19.0 / 酒馆插件 0.16.0（2026-11-13）

离线回放使用 Meowssiah 2.1.0 原始请求脚本和格式化器，比较默认剧场、聊天、动态栏目和缺少可选栏目的整包及逐字分片输出。酒馆的 Vertex 读流函数在第二个分片发送前即可读到第一段。回环网关测试覆盖原生与兼容 API。分片跨越截停标签、豁免块、缺失必填项、连接中断、达到输出上限均有回归用例。真实模型及长篇生成未在本次离线验收中调用。[栏目测试](../test/soliumbra.test.mjs) · [网关测试](../test/gateway.test.mjs)

## 网关 0.18.0 · Gemini 4 Carbon（2026-11-10）

回环 HTTP 测试将账号地区设为 `us-central1`，依次调用 Carbon 的三个公开模型 ID，检查兼容 API 和原生流式 API 的上游地址均含 `locations/global`，并读回还原后的正文。随后调用旧模型，确认仍发往 `us-central1`。这些测试使用模拟上游，项目的真实模型权限需单独验证。[网关路由测试](../test/gateway.test.mjs)

## 网关 0.17.0 / 酒馆插件 0.12.0（2026-11-10）

Unicode 测试覆盖当前输入、系统与开发者提示、历史对话、当前轮和“继续”，并核对工具参数、独立工具结果、附件及已有编码块。两种转图范围都用爱心、旗帜、肤色和组合 emoji 生成了 WebP，并解码检查字形。普通酒馆部署更新后，转码接口对合成消息分别返回 1 页（当前轮）和 3 页（全部会话）。

隔离浏览器加载了实际扩展。模拟 Google 用 HTTP 200 返回 `promptFeedback` 时，面板显示 `PROHIBITED_CONTENT` 和上游说明。另一组响应先返回正文，再返回 `429 RESOURCE_EXHAUSTED`，客户端收到了流式错误。PayGo 0.6.1-pre1 的隔离检查覆盖两种加载顺序以及 Standard、Flex、Priority。8 个合成请求各准备一次票据、提交一次生成并登记一次用量。线上部署只验证了抗截断插件，PayGo 兼容性使用模拟上游验收。本版验收未调用付费模型。

[Unicode 测试](../test/unicode-input.test.mjs) · [WebP 测试](../test/image-input.test.mjs) · [PayGo 测试](../test/paygo.test.mjs) · [酒馆错误处理测试](../test/sillytavern.test.mjs)

## 酒馆集成 0.11.0 · TT 标签截停（2026-11-08）

全部 288 项离线测试通过。TT 用例覆盖了跨分块的结束标签、提前取消响应流、完整工具参数和普通正文裁剪、截停时省略最终用量，以及“继续”重新计数。测试还核对了命中前的客户端工具、原生思考、TT 错误文本、关闭开关和旁路请求。[TT 测试用例](../test/tauritavern.test.mjs)

隔离 Chrome 页面加载了实际扩展和 TT 2.4.0 的前端生成路由。测试页用浏览器本地存储保存面板设置，由模拟原生后端返回固定事件。默认规则在第二个 `</tucao>` 后结束，自定义 `A` 一次在第一个 `</A>` 后结束，关闭开关后收到完整尾部。刷新后能读回自定义规则和关闭状态。TT 原生 App 的设置写回、移动端和真实模型截停仍待验收。[TT 路由修订](https://github.com/Darkatse/TauriTavern/blob/fff9af0333be97697be2313981699ab0ce35c236/src/tauri/main/routes/ai-routes.js)

## 酒馆插件 0.10.0 — 转图后的流式抗截断（2026-11-06）

普通酒馆插件后端通过本机 HTTP 接收两次独立的合成请求，使用 SillyTavern 1.19.0 的提示词转换、凭据读取、Express 和压缩中间件，向 Vertex 的 `gemini-4-argon` 发起真实请求。随机编号只写在转成无损 WebP 的文本中。两次请求的原生正文参数都分片返回，插件还原了正文，模型正确读回图片编号，均以 `STOP` 和一个 `[DONE]` 结束。

| 转图范围 | WebP 页数 | 客户端读到正文的次数 | 正文首段到达 | 收到上游结束标记 | 首段提前 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 当前轮 | 1 | 13 | 17.847 秒 | 23.362 秒 | 5.515 秒 |
| 全部会话 | 3 | 12 | 5.326 秒 | 11.529 秒 | 6.203 秒 |

时间从每次请求开始计算。验收在 HTTP 客户端读取正文，并独立记录 Google 原始流的结束事件。离线回归还覆盖了转图与客户端工具共用、「继续」没有新文本可转图、非流式请求、旧服务端返回缓冲模式，以及 Gemini 4 的流式输出上限。

## 网关 0.16.1 / 酒馆集成 0.9.1 — 多工具参数流（2026-11-05）

全量 284 项离线测试通过。发布检查使用 Git 跟踪源码加本次两个新增文件的干净暂存目录，避免工作区既有的浏览器调试记录触发本机路径检查；127 个源码文件通过语法和敏感信息检查，酒馆安装目录打包通过。

`test/native-multi-tools.test.mjs` 新增 9 项离线测试，覆盖原生正文流与普通工具共用、嵌套对象/数组/标量、同名工具多次调用、无值字符串结束片段、最后片段的思考签名、Gemini 4 调用 ID、截断或损坏时不交付未完成工具。普通酒馆和 TT 的模拟流验证正文首段在工具参数完成前到达；网关回环 HTTP 测试验证图片、别名模型及两轮工具结果回传。TT 同时覆盖缓冲结果、原生历史保留及无 `Buffer`/`process` 的元数据转换。标签截停回归覆盖普通工具的分片字符串不计入正文边界。

签名仅附在已还原的正文工具上时，后续第一个无签名工具使用 Google 的 `skip_thought_signature_validator` 历史兼容标记；原签名不移到别的调用，真实工具已有签名不覆盖。此兼容路径丢失内部正文工具的思考上下文，可能影响后续表现，依据为 [Google 签名回传规则](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking/thought-signatures)。

协议依据为 [Google 参数流说明](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/tools/function-calling#streaming_function_call_arguments)；调用按 `willContinue` 顺序结束，再开始下一次调用。TT 历史转换核对了 [`fff9af0`](https://github.com/Darkatse/TauriTavern/commit/fff9af0333be97697be2313981699ab0ce35c236) 的源码。

2026-11-05 另将官方 TT 2.4.0（`fff9af0`）的 Rust 请求构造、附加参数覆盖、Vertex HTTP 客户端和 SSE 转发代码编译为隔离后端入口，配合本插件的请求与回复适配器发出两轮真实 `gemini-4-argon` 请求。仅发送独立测试内容与红色 PNG：首轮 17 个上游事件含 11 个参数片段，正文分 6 段交付，首段比结束标记早约 2.83 秒；两个完整测试调用分别识别红色和计算 `17 + 25`。执行两个无副作用的本地测试工具后，第二轮通过 TT 原生转换回传调用 ID、参数、签名兼容标记和结果，模型正确读回 `42` 及两条仅由工具提供的回执，正文分 3 段交付。TT 会给无签名的 Gemini 4 历史调用补自己的兼容标记；已用同一 Rust 转换器离线核对。该测试没有操作 WebView，也未测试用户的第三方工具、角色／剧情、移动端或超长输出。TT 2.3.0 原安装和用户数据未改动，旧版兼容性不由此保证。

## 网关 0.15.0 / 酒馆集成 0.8.0 — 自定义标签截停（2026-11-04）

275 项离线测试全部通过。覆盖自定义 A / 1 次、tucao / 2 次、更多次数、标签跨分块、完整标签配对、孤立结束标签、同名嵌套、大小写、原生／兼容上游、流式／非流式、请求间计数重置、参数校验、旧配置关闭状态和安装包文件清单。从干净暂存源码导出的 125 个发布文件通过语法与敏感信息检查。Docker 隔离验收通过：新配置默认开启 tucao / 2，A / 1 设置保存后在容器重建中保留，容器内跨分块配对截停、服务名连接、非 root 运行、CJK 渲染、健康检查和优雅关闭均通过。

隔离控制台的浏览器验证确认：默认开启 tucao / 2 次，修改为 A / 1 次后保存、刷新回读一致。酒馆安装包已重新生成。以上为离线与隔离环境验收，未调用真实模型；不代表特定预设生成或 MVU 写回已经验收。

## 网关 0.14.0 / 酒馆集成 0.7.0 — 可选第二段 tucao 截停（2026-11-04）

271 项离线测试通过，覆盖原生／兼容上游、流式／非流式、标签跨分块、同块尾部噪声、未闭合工具参数、第一段继续、第二段截停、上游取消与 long decode 不再续写；开关默认关闭，保存和回读通过。Docker 隔离验收通过；安装包在合成 SillyTavern 1.19.0 目录完成依赖安装、配置备份和 49 个文件哈希验证。控制台界面验证了默认关闭、开启保存及刷新保留。

未调用真实模型；这些结果验证截停机制与部署兼容性，不代表特定预设的生成质量已验收。

## 网关 0.13.1 / 酒馆集成 0.6.3 — 传输提示词调整（2026-11-03）

标签：`gateway-v0.13.1`、`sillytavern-v0.6.3`；Docker：`0.13.1` / `latest`。

- 共用传输提示词明确工具只承载回复，保留语言、章节、格式及标记；不额外解释传输、工具选择或参数封装。
- 内容完成后结束调用，避免重复填充，同时保留用户明确要求的有意重复。业务工具、续写、固定工具名与解码逻辑保持原行为。
- Git 插件、安装 ZIP、独立网关和 Docker 均包含相同核心修改。升级酒馆时同时更新前后端，重启服务并刷新页面；Docker 用户拉取新镜像并重建容器，保留数据卷。
- 未加入循环检测，也未修改用户预设。257 项离线测试通过；提示词对真实模型异常的改善尚未验证。

## 独立网关 0.13.0：弱密钥与无密钥（2026-10-30）

默认保持强密钥；新增 `gatewayKeyMode` / `GATEWAY_KEY_MODE` 的 `weak` 和 `none`。控制台切换到这两种模式须显式确认，服务端也检查确认字段。无密钥同时用于 API 和控制台，会清除已保存的网关密钥；切回密钥模式会撤销其他会话。

Windows / Node.js 24.16.0：隔离的发布源码副本通过语法、凭据／路径检查及全部 257 项离线测试。原工作目录的检查被此前已有的未跟踪 `.playwright-cli` 录制资源触发，保留该目录，副本只复制 Git 跟踪文件的当前内容。新增测试覆盖默认拒绝空／短密钥、弱密钥格式与鉴权、无密钥和任意占位密钥、服务端风险确认、首次设置、清除旧密钥、保存／重启自动启动、切回密钥后撤销免密会话，以及保留控制台 Origin／CSRF 检查。

Playwright 使用独立临时配置与禁止真实上游请求的控制台：未确认无法保存；`123456` 保存并退出后可重新登录；切到无密钥后清空浏览器 Cookie 再刷新会直接进入，省略 API Key 的模型列表请求返回 200。桌面浅色和 390px 手机深色的新增区域已目视检查，手机无横向溢出，浏览器无错误或警告。

发布复验：干净源码副本的 120 个发布文件检查及全部 257 项离线测试再次通过。Docker Desktop / Engine 29.9.2 的 Linux 镜像构建与隔离 Compose 冒烟通过，覆盖强／弱／无密钥切换、风险确认、容器替换后免密自动启动、恢复强密钥、服务名互访、非 root、配置权限、中文 WebP、健康检查及正常退出。测试只访问本地接口。跨平台与多架构发布结果以本次标签的 GitHub Actions 为准。

酒馆集成 0.6.2：生成安装 ZIP 后重新解压并验证 52 个文件哈希，在模拟 SillyTavern 1.19.0 目录中完成依赖安装、48 个前后端文件校验、配置备份与开启服务端插件，并验证已安装的服务端模块可导入、中文图片可渲染。单楼层卡 Unicode 修复由离线测试覆盖；未在真实酒馆界面或 Termux 中重验。整个发布复验未调用真实模型、修改日常配置或重启现有服务。

## 独立网关 0.12.0：多账号轮询（2026-10-29）

Windows / Node.js 24.16.0：251 项离线测试通过。新增测试使用假凭据、临时配置目录及本机模拟上游，覆盖默认关闭、顺序及并发轮询、失败阈值与冷却、全部账号不可用、成功清零、配置切换后重置、非法输入不切换、鉴权超时与迟到令牌不发起请求、整体超时和客户端取消不重试、响应正文超时切换、流式输出后失败不重放，以及 OAuth 失败后切换到 Express 的地址／标头／原生请求体转换。控制台测试验证了保存、重新加载、凭据不回显、留空保留与删除账号。

隔离网页控制台：默认开关关闭；添加假账号，设置 25 秒超时并保存，重新加载后保持 25 秒，凭据输入框为空且提示已保存，运行状态显示两个账号。1280 像素桌面深色和 390 像素窄屏浅色布局无横向溢出，浏览器没有错误。真实账号配置及日常运行实例未修改。

发布文件的语法及凭据／私人路径扫描在干净的发布副本中通过。

没有真实推理、多账号额度或费用验证；冷却是本地失败调度，不查询账户余额。重试可能已在上游计费，费用估算不汇总失败尝试。Docker 和跨平台验证以本版本 GitHub Actions 结果为准。

## 独立网关 0.11.0 与酒馆集成 0.6.0：Gemini 4 Argon 输出上限与自动续写（2026-10-20）

237 项离线测试通过。新增和改写的覆盖：

- 压低规则：独立网关直连的 Express 与完整模式 × 正常、缓冲、流式版本 × 客户端流式开关 × `max_tokens` 与 `max_completion_tokens`，共 24 种组合，每种只发一次上游请求，响应头与日志一致；自定义上游关闭续写时按 32,768、开启后原样转发；酒馆插件覆盖测试消息（quiet）、缓冲和图片输入；TauriTavern 按 65,536。
- 自动续写：非流式三段拼接；流式两段拼接（含中途的检查点令牌、用量逐次累计、结束原因只出现一次）；后续请求失败；请求中断时不续写；无进展时停止。独立网关覆盖原生接口、完整模式由兼容接口改走原生接口，以及流式抗截断参数流跨请求拼接；酒馆插件覆盖开启前后的地址和额度。
- 流式抗截断跨请求的测试假定续写请求会接着同一个工具参数往下写，这一点没有真实依据。

真实请求（用户许可的短请求，复用本机环境变量中的服务账号，未改动凭据）：3 次，Gemini 4 Argon、global、Standard，思考 LOW，客户端额度 100,000，提示词要求只回复一个词。

| 请求 | 结果 |
| --- | --- |
| 开启续写，流式抗截断 | `v1beta1` 的 streamGenerateContent 接受 `maxOutputTokens` 100,000；1 次请求，还原为 OK，stop；181 输入、42 输出 token |
| 开启续写，缓冲（完整模式由兼容接口改走原生接口） | `v1beta1` 的 generateContent 接受 100,000；1 次请求，OK，stop；185 输入、44 输出 token |
| 关闭续写，缓冲 | `v1` 兼容接口，`max_tokens` 为 32,768；1 次请求，OK，stop；185 输入、44 输出 token |

合并固定工具名修复后，用发布代码把同样 3 次请求再发一遍，地址、额度和结束原因与上表相同，每次 140 输入、22 输出 token（工具说明变短）。两轮按网关内置价格估算共约 0.004 美元。没有覆盖：真正跨请求的续写、Express／Flex／Priority 在 `v1beta1` 上的表现、酒馆插件的真实请求、已安装酒馆中的界面、TauriTavern 实机和长篇质量。

## Docker 网关 0.8.0（2026-10-16）

Windows 和 Linux amd64 容器内的 206 项离线测试通过。Compose 验收覆盖首次设置、Host/Origin/CSRF 与 API 鉴权、宿主机映射端口、容器服务名访问、非 root 和只读根文件系统、中文 WebP 渲染、重建后保留配置、健康检查及正常退出。ARM64 镜像另做本地模拟运行的 Compose 验收；它不是 ARM 实机性能测试。

真实测试在独立 amd64 容器中以只读方式挂载用户授权的本地服务账号，使用 Gemini 3.7 Flash、global、Standard。串行发送 3 次请求，每次最多 512 输出 token，关闭提示词重试；凭据未写入仓库或镜像，文件哈希前后相同，测试容器已移除。

| 路径 | 结果与证据边界 |
| --- | --- |
| 普通 JSON 回复 | 客户端验收通过；正文非空、restored=true、finish_reason=stop |
| 原生流式 | 客户端验收通过；7 次正文事件与读取，首段约 50.88 秒、正文跨度 414 ms，收到 DONE，restored=true、stop |
| 中文文字转图片后非流式回复 | HTTP 200；网关完成记录显示 encoded、1 页、restored=true、stop、正文存在且完整；约 3.80 秒 |

首次第三条请求的临时验收脚本把非流式应有的 `tool-transport` 错误地要求为流式回退标记 `tool-transport-buffered-fields`，在读回正文前断言失败。当时没有逐字核对 `DOCKER_OK`，也没有自动重试；该次的成功依据仅为已完成的请求记录。

### 图片回复正文补验（2026-10-16）

用户另行授权后，修正并保存为 `scripts/docker-image-live.mjs`：只发送一次图片请求，先保存完整响应正文，再核对非流式传输标记、回复内容和同一请求 ID 的网关事件；所有失败均停止，不重试。5 项离线回归覆盖正常回复、错误传输标记、多余正文、错误事件关联和 HTTP 失败，并验证失败时仍保存正文。旧临时入口也改为调用这个单请求脚本。

对已发布的 `ghcr.io/ken050210/vertex-streaming-anti-truncation:0.8.0` 镜像执行一次真实补验，仍使用同一本地服务账号、Gemini 3.7 Flash、global、Standard、512 输出 token 上限及关闭提示词重试。中文提示为“请只回复英文标记 DOCKER_OK，不要解释。”。

| 检查 | 实际结果 |
| --- | --- |
| 图片输入 | `encoded`，`all` 模式，1 页 WebP，19,112 字节 |
| 客户端回复 | HTTP 200，`tool-transport`，正文恰好为 `DOCKER_OK` |
| 还原与完成状态 | `restored=true`、`finish_reason=stop`；事件为 `request_complete`，完整性为 `complete` |
| 请求关联 | `416c71b0-4b4f-483b-bc30-c8f3db68b0e1`；独立网关仅记录 1 次生成，`promptRetried=false` |
| 时间 | 2026-10-15 23:35:18 UTC 完成；服务端 4,082 ms，客户端含事件核对 4,108 ms |
| 清理与凭据 | 测试容器已移除，凭据只读挂载且文件哈希前后相同 |

完整正文与事件保存在本地忽略文件 `runtime/docker-image-live-result-2026-10-16.json`。本轮修正后的 `npm run verify` 通过 115 个发布文件检查和 211 项离线测试。补验确认了发布镜像的短图片请求和回复正文，不代表长篇写作、浏览器操作或任意反向代理环境均已验收。

如需自行执行，会发送一次真实请求；先拉取上述镜像，再显式提供凭据：

```sh
node scripts/docker-image-live.mjs --live --credentials /absolute/private/service-account.json
```

默认回执写入 `runtime/` 下的独立文件；可用 `--report <path>` 指定回执，用 `--image <reference>` 指定已存在于本机的镜像。普通 `npm run verify` 不发送真实请求。

本页区分本地模拟测试、独立网关的真实上游测试，以及提取前的 router 验证。

## 更新体验（2026-10-14，main 源码更新）

依据 SillyTavern 1.19.0 源码：`enableServerPluginsAutoUpdate`（默认开启）让酒馆在每次启动时对用 Git 装的服务端插件执行 `git pull`；第三方 UI 扩展只在清单声明 `auto_update` 且酒馆自身版本变化时自动更新，本扩展没有声明，所以只能手动更新。

`npm run verify` 通过 101 个发布文件检查和 203 项测试，新增版本比较规则的单元测试。在 Claude 桌面应用的内置浏览器（Chromium）中加载真实的扩展入口，模拟服务端插件的状态接口：找不到服务端时提示安装并拦下“继续”；0.3.0 提示太旧及两种装法的更新办法并拦下“继续”；0.3.1、0.4.0、0.5.0 均放行“继续”，手动检查时分别建议更新服务端、显示已就绪、建议更新扩展。未在真实酒馆中观察。

## TauriTavern（2026-10-14，随 SillyTavern 集成 0.4.0 发布）

`npm run verify` 通过 101 个发布文件检查和 202 项测试，其中 `test/tauritavern.test.mjs` 新增 11 项，用模拟的酒馆通道覆盖：请求留在酒馆自己的路由并保留请求头与取消信号、原生工具字段写入附加参数、已有 JSON 附加参数合并与 YAML 旁路、参数流逐段还原（首段先于上游结束到达）、非流式与缓冲 SSE 两种交付形状、长度上限保留原始结束原因、五种中断／损坏／上游错误不报成功且不回显上游错误正文、酒馆自身错误文本原样送达、取消不产生错误事件、“继续”指令与状态、Argon 输出上限在发送前检查，以及扩展加载的全部模块不含 Node 专用导入。

浏览器内核检查：在 Claude 桌面应用的内置浏览器（Chromium）中加载真实的扩展入口 `index.js`，宿主全局对象和酒馆通道为模拟。面板只显示关闭／Unicode 两项输入转码、没有“检查插件连接”按钮；6 次模拟请求覆盖流式逐段还原、非流式 JSON、缓冲 SSE、流式中断（错误事件）、非流式中断（HTTP 502 且面板显示代码）和酒馆错误文本。

本机 TauriTavern（Windows 便携版）2.1.1 与 2.3.0 各一次：把扩展文件复制到该用户的扩展目录后启动，酒馆保存的设置中出现本扩展的默认项（2.3.0 启动前先删去该项，启动后重新出现），说明扩展入口及其模块在 WebView2 中求值完成并挂载到 Vertex 面板。没有在其中发送生成请求，没有更改凭据或连接设置。

用户在 TauriTavern 2.3.0 的 Vertex 面板中目视确认“抗截断传输”已出现。

真实 Vertex 请求（用户批准，复用 SillyTavern 已保存的服务账号，未改动凭据）：6 次，Gemini 3.7 Flash、global、Standard，每次最多 1024 输出 token，固定短提示词，不重试，共约 6.8k token。扩展的拦截、改写和还原使用本仓库代码；TauriTavern 的 Rust 后台没有参与，由临时脚本按其 v2.3.0 源码的规则拼出 Vertex 请求体（连续同角色消息不合并、十项安全设置、思考等级、附加参数覆盖顶层字段），并把 Google 的事件按其路由的帧格式转发。Google 接受了全部 6 个请求体，其事件均带 `role` 与 `modelVersion`／`responseId` 等字段，没有一条被误判为酒馆错误文本。

| 请求 | 结果 |
| --- | --- |
| 流式抗截断，酒馆流式 | 309 字符与样本逐字一致；Google 发来 9 段参数流，客户端 8 次正文读取，首段约 2.70 秒，跨度约 855 ms；STOP、restored=true |
| 非流式抗截断，酒馆非流式 | 上游经流式通道返回 1 个完整函数调用；JSON 正文逐字一致，stop／STOP，思考文本保留 |
| 非流式抗截断，酒馆流式 | 逐字一致，正文一次交付，STOP |
| “继续”（续写提示），流式 | 只返回续文（换行加后 6 行，与前文拼接后等于样本），无重复；面板状态报告已请求续文 |
| 输出上限 300，流式 | 交付 329 字符，与模型已写入的参数逐字一致且是样本的前缀；结束原因保持 MAX_TOKENS，没有 STOP |
| 输出上限 300，非流式 | Google 只返回思考与 MAX_TOKENS，没有函数调用；扩展返回空正文、`length`／MAX_TOKENS，未报告为完成 |

这些是单次短样本，不代表速度、长文或开放剧情的质量。

依据源码而未在运行中验证：TauriTavern v2.1.1、v2.3.0 与 `main`（2026-10-10）都在构建完上游请求体后应用附加参数，并把 Vertex 的流式事件原样转发。

安装文档与安装路径（同日）：请一个没有读过仓库的 AI 助手只读文档做纸面演练，场景是用户只说“帮我安装这个仓库里的抗截断插件”。第一次演练指出没有“装哪一种”的分流、唯一的安装命令属于网关、前端安装和核对只有界面操作、安装程序的命令行用法只写在代码注释里、打包出的前端目录在 TauriTavern 中无法加载、Release 压缩包与 `main` 版本号相同等问题，文档据此修改。修改后的第二次演练在读到第二个文件时即确定装法，三种情况（SillyTavern、TauriTavern、类型未知）给出的命令与[安装指引](AGENT-INSTALL.md)一致，没有阅读源码；它另外指出的版本要求写法不一、已装副本的处理、如何确认酒馆已关闭等缺口也已补上，补上之后没有再演练。

实际执行过的安装路径：全新克隆（没有 `node_modules`）后运行 `node scripts/package-sillytavern.mjs` 和 `node dist/sillytavern/install.mjs <目录> --skip-deps`，在没有终端输入的情况下对模拟的酒馆目录完成安装，退出码 0，两半就位，`config.yaml` 先备份再开启服务端插件。在运行中的 SillyTavern 1.19.0（未开启账号）上，`/api/plugins/vertex-anti-truncation/status` 返回 0.3.1、ready。把仓库 `git clone --depth 1` 到 TauriTavern 2.3.0 的用户扩展目录后，扩展加载。未执行：对真实酒馆运行安装程序、Git 装法的三条命令、TauriTavern 界面里的“安装扩展”，以及手机上的任何安装（Termux 里的 SillyTavern、TauriTavern App）。安装程序与 TauriTavern 路径的自动测试在 GitHub Actions 的 Linux、macOS、Windows（Node.js 22.9、22、24）上通过。

尚未覆盖：由 TauriTavern 自己的后台发出的真实请求（需要在其中保存 Vertex 凭据）及其页面上的逐段显示、Express／Flex／Priority、通过 TauriTavern 的扩展管理器安装和更新、Android／iOS／macOS 的 WebView、TauriTavern 中的 Gemini 4 Argon（核对时仅其 `dev` 分支收录该模型）。

## Gemini 4 Argon（2026-10-14；酒馆插件部分随 0.4.0 发布）

`npm run verify` 通过 191 项测试；提交前补齐文档后，`npm run check` 检查 98 个发布文件通过。新增覆盖思考等级、旧客户端等级别名、显式配置优先、数字预算与缓存的本地拒绝、每次上游输出上限、预填充开关、原生工具 ID/签名往返，以及 Express/OAuth × 三种传输 × 普通/SSE 的模拟请求矩阵。旧酒馆预算适配器不认识 Argon 时仍能生成 LOW/MEDIUM/HIGH。安装包生成完成，未安装进现有酒馆。

用户明确批准最多 8 次上游调用、每次最多 512 输出 token、固定短提示词、错误即停。两个仓库共执行 8 次，均 HTTP 200、stop；硬限额记录为 submitted=8、failed=false，没有重试。均使用现有服务账号、global、Standard，未改变其密钥。

独立网关在临时回环端口完成 3 次真实请求：正常与非流式抗截断均返回 OK；原生流式抗截断还原 16 行文本（454 字符），7 次正文读取，首正文约 1.97 秒，正文跨度约 566 ms，最终 restored=true、stop、DONE。普通与缓冲请求总耗时分别约 2.17/2.25 秒；这些都是单次短样本，不是模型速度或长文质量基准。

母仓库的同源码临时实例完成另外 5 次，调用原有 `Invoke-RouterSmokeTest.ps1`：正常 JSON/SSE、抗截断 JSON、实验性抗截断 JSON/SSE。实验性流式 7 次正文读取、跨度 739 ms，日志还原状态检查通过。临时实例禁用重试并用统一硬限额保护测试；没有把测试写入日常服务的使用记录。日常 Docker 实例已重建，三个模型在实际 `/v1/models` 中可见，健康、所有权、回环绑定与控制台独立核实。

尚未覆盖：真实 Express API key 的 Argon 权限、Priority/Flex 的 Argon 实测、已安装酒馆的浏览器交互、长上下文/长篇输出质量。没有实现超过单次上游上限的 continuation-token 长解码。酒馆插件部分随 `sillytavern-v0.4.0` 发布，独立网关部分为 `main` 源码更新。配置与升级说明见 [Gemini 4](GEMINI4.md)。

## 独立发布包

### SillyTavern 集成 0.4.0：TauriTavern 与 Gemini 4 Argon 适配（2026-10-14）

发布时 `npm run verify` 通过 101 个发布文件检查和 202 项测试；发版前最近一次提交在 GitHub Actions 的 Linux、macOS、Windows（Node.js 22.9、22、24）上通过。代码即上文“TauriTavern”和“Gemini 4 Argon”两节验证的内容，前后端版本号改为 0.4.0。

安装包：ZIP 内 63 个条目，路径都用正斜杠；解压后与 `npm run package:sillytavern` 的输出逐文件一致，前后端均为 0.4.0。在模拟酒馆目录中运行 ZIP 里的安装程序（没有终端输入）：首次安装联网装好图片渲染组件，备份并开启 `enableServerPlugins`，退出码 0；再次运行按更新处理，不改 `config.yaml`，退出码 0。

尚未验证：安装程序在真实 SillyTavern 和 Termux 上的运行，以及 0.4.0 前后端装入真实酒馆后的加载；其余未覆盖项见上文两节。

### SillyTavern 集成 0.3.1：“继续”适配、流式修复与一键安装包（2026-10-09）

发布时 `npm run verify` 通过 93 个发布文件检查和 183 项本地测试。新增覆盖明确的 `type: "continue"`、Continue prefill 与续写提示两种请求形状、普通 assistant 预填充不误判、插件版本未就绪时停止发送、Unicode 状态保留，以及流式／非流式／图片模式的一次上游请求。模拟回复检查新增正文原样交付、逐段到达、思考与用量保留、长度上限不伪装为正常结束、429 不重试。

另外，使用本机 SillyTavern 的实际 `postProcessPrompt`、`convertGooglePrompt` 和预算转换代码完成 60 组离线检查：三个 Gemini 模型 ID、无后处理／merge／strict／single、system 提示词开关、预填充／续写提示，以及图片和 Unicode 路径。检查原请求不被改写、已有正文保留、最终为 user 续写指令；图片全部会话模式不为定位续写重新插入原文。

随后复用酒馆保存的服务账号，在临时回环 HTTP 后端加载本次插件代码和酒馆真实提示词转换器，使用 Gemini 3.7 Flash、global、Standard 档完成 6 次真实请求，每次最多 1024 输出 tokens。测试给出一段中文稿件及半句结尾的已输出前缀，要求补齐；六次均返回 HTTP 200，新增正文与预期逐字一致、没有重复前缀，结束原因为 `STOP`／`stop`，每次只有一次上游提交。

| 请求 | 客户端响应 | 实测结果 |
| --- | --- | --- |
| Continue prefill + 非流式抗截断 | JSON | 正文还原成功，仅返回新增续文 |
| 续写提示 + 非流式抗截断 | 缓冲 SSE | 正文还原成功，一个 DONE |
| Continue prefill + 流式抗截断 | 原生流式转 SSE | 7 次正文到达，首段约 1777 ms，正文到达跨度 545 ms |
| 续写提示 + 流式抗截断 | 原生流式转 SSE | 7 次正文到达，首段约 1728 ms，正文到达跨度 553 ms |
| 图片·当前轮 + 抗截断关闭 | 缓冲 SSE | 本轮无待转换文本，正文按原文送入；续写指令生效，一个 DONE |
| 图片·全部会话 + 非流式抗截断 | JSON | 实际图片输入，正文还原成功，仅返回新增续文 |

总计输入 4480、输出正文 1086、思考 1165，合计 6731 tokens。测试前后酒馆 `config.yaml`、用户 `settings.json` 和 `secrets.json` 的 SHA-256 一致；未安装、重启酒馆或修改聊天记录。该实测验证短文本补齐与传输兼容，不能代表开放剧情、长上下文衔接或总体重复率；运行中酒馆的页面交互尚待验证。

**流式修复。** 在真实酒馆中开启流式抗截断后，回复仍在生成结束时一次出现。原因是酒馆全局启用的 `compression()` 按 `text/event-stream` 压缩插件回复，压缩器攒满缓冲区或回复结束才输出；上面的 6 次真实请求使用不带压缩的临时后端，因此没有暴露这个问题。使用酒馆自带的 `express` 与 `compression()` 挂载插件，模拟上游在 3 秒内分 10 段发送，客户端声明 `Accept-Encoding: gzip, deflate, br, zstd`：修复前回复以 brotli 压缩、3.2 秒时一次读到；流式回复加上 `Cache-Control: no-store, no-transform` 后不再压缩，从 26 毫秒起分 11 次读到，到 3.1 秒结束。0.3.0 安装副本复现结果相同。回归测试检查流式回复带有 `no-transform`。

**安装与加载。** 0.3.1 前后端已装入本机 SillyTavern 1.19.0 原有的手动／Git 副本，重启后 `/api/plugins/vertex-anti-truncation/status` 返回 0.3.1 就绪。真实 Vertex 长回复在酒馆页面中的逐段显示尚未观察。一键安装程序经临时目录测试，并在模拟酒馆目录中完成一次含 `npm ci` 的安装与更新，尚未在真实酒馆上运行。

### 未发布：修复与改进（2026-10-07 至 10-08）

撰写时的工作区通过 `node --test test/*.test.mjs` 的 176 项本地测试和 `node scripts/check.mjs` 的 88 个发布文件检查。所有测试使用端口 0、临时状态目录、虚拟凭据和模拟上游，没有调用真实 Google、代理、浏览器或 SillyTavern。新增用例覆盖：上游错误详情的字段与脱敏（包括本次请求的凭据，以及兼容接口和原生接口的流式错误事件）；错误正文卡住时约 5 秒后返回上游状态（重试开启或关闭都是如此）；首次保存后，通过设置链接登录的其他会话会退出；图片换行不超出页面；图片页以 WebP 输出。在临时副本中去掉两处错误正文计时器后，错误正文超时用例会超时失败；换回早先按字宽累加的换行算法后，文字墨迹延伸到 x=1023，超出 988px 的文字边界，图片换行用例失败。

尚未验证：WebP 图片在兼容接口和原生接口上的真实请求；经 `NODE_USE_ENV_PROXY` 代理的真实连接（测试只覆盖 `NO_PROXY` 直连）；Google 真实的错误格式、ErrorInfo 原因码，以及 240 字符上限是否够用；兼容接口在请求未设置 `include_usage` 时的流式用量；真实 Flex、Express 或流式流量中的 `MALFORMED_FUNCTION_CALL`；新 CI 矩阵（macOS、Node.js 22.9.0）的实际运行；控制台的读屏、窄屏和深色主题显示；酒馆面板的新提示，以及 WebP 图片经酒馆自带 `convertGooglePrompt` 发往 Vertex 的完整路径。

### 0.6.0 Unicode 与图片输入、SillyTavern 集成 0.3.0（2026-10-02 至 10-04）

0.6.0 提交时 `npm run verify` 通过 85 个发布文件检查及 135 项本地测试（从该提交导出的干净副本重新运行确认）。真实请求很少，只说明部署和基本收发正常。Unicode 输入在插件 UI v0.2.0（当时为独立勾选框）时完成短请求验收：临时网关实例的普通、非流式抗截断和流式抗截断三种模式，以及已安装酒馆的关闭、非流式和流式三种模式。图片输入只有一条经本地 OpenAI 兼容中转发往 Vertex 的 PNG 图片请求（流式，返回 200、stop 和 DONE，转写准确），没有走本网关自己的鉴权路径。

这些检查不证明长上下文理解、截断减少、图片请求的渐进输出或过滤减少；UI 0.3.0 下拉框在实际酒馆中的导入与持久化也尚未验证。详见[图片输入验收](IMAGE-INPUT-VALIDATION.md)和 [Unicode 输入验收](UNICODE-INPUT-AUDIT.md)（均为英文），以及 [2026-09-30 检查记录](AUDIT-2026-09-30.md)。

### 0.5.2 锁文件、测试页档位与代码整理（2026-09-26）

`npm run verify` 通过 58 个发布文件的语法/凭据/本机路径检查及 85 项本地测试。新增用例覆盖残留锁：刚创建的锁仍返回 409，超过 1 分钟的锁被清除后保存成功；在临时副本中撤回修复，该用例失败。本机模拟确认：上游每 300 毫秒正常输出、超时设为 1 秒时，流在约 1.1 秒被切断并记为 `504 upstream_timeout`；控制台监听 80 端口时，修复前返回 403，修复后返回 200。在浏览器中用本机模拟上游操作连接测试页，流式和非流式都显示 `ON_DEMAND_PRIORITY`，锁冲突时显示中文提示。

代码整理用新旧实现对照检查：同一批 SSE 输入（正常流、分段参数、注释行、`\r\n` 与 `\r` 换行、错误事件、截断、非法 JSON、DONE 之后的数据、非法 UTF-8）按整段、逐字节和随机位置切分，分别送入旧实现和新实现的各个流处理环节及网关完整链路。768 组的事件内容、错误码和日志状态全部一致，原生请求体与“能否翻译”的判断在 6 类请求上也一致。完整性检查现在与其他环节一样把非法 UTF-8 替换为 U+FFFD，不再单独报错；它在网关中只接收前一环节重新编码的文本，因此请求结果不受影响。

另经隔离的本机网关实例发送 12 次 Gemini 3.7 Flash 真实请求（Standard 档，每次上限 512 tokens），凭据只在内存中使用。整理前的 8 次用于核实疑似问题：Vertex 接受 `stopSequences: [null]` 和空文本段，因此没有修改；4 次拿到工具调用的流式回复都直接开始工具调用，没有出现先输出普通文字的情况；兼容接口只在 `usage.extra_properties.google.traffic_type` 中报告档位；另有 3 次在 512 tokens 内全部用于思考，以 `length` 结束且没有正文。整理后的 4 次覆盖流式抗截断（原生分段 10 次到达）、普通流式、普通非流式和非流式抗截断转流式，均返回 200 与 stop，日志档位为 `ON_DEMAND`，两项抗截断的正文均还原成功。Express、Flex、Priority 和原生工具流本次没有真实请求，后者以对照检查为准。

### 0.5.1 Priority 走兼容接口（2026-09-25）

`npm run verify` 通过 57 个发布文件的语法/凭据/本机路径检查及 84 项本地测试。新增用例覆盖完整模式 Priority：非流式抗截断和普通模式流式都发往兼容接口 `/chat/completions` 并带两个 Priority 请求头，“流式”模式的逐步输出仍发往原生 `streamGenerateContent`，日志从 `usage.extra_properties.google.traffic_type` 读出实际档位。在临时副本中撤回档位读取改动，新用例会失败。

另经隔离的本机网关实例以 Priority 档发送 2 次 Gemini 3.7 Flash 真实请求（上限 512 tokens），凭据只在内存中使用：非流式抗截断返回 200、stop，正文还原成功；普通模式流式返回 200、stop 与 DONE。两次日志实际档位均为 `ON_DEMAND_PRIORITY`，响应完整性均为 `complete`。Express 下的 Priority 未做真实请求。

### 0.5.0 重试规则、不支持参数与超时（2026-09-25）

`npm run verify` 通过 57 个发布文件的语法/凭据/本机路径检查及 83 项本地测试。新增覆盖：JSON 与 SSE 中的拒答触发重试、自定义规则取代默认规则、原生 `promptFeedback` 匹配、规则校验与环境变量解析、兼容与原生两种请求路径按文档去掉字段，以及用本地服务验证超时设置生效（100 毫秒会超时，5 秒可以等到回复）。在临时副本中逐项撤回改动，对应的新测试都会失败。

另经隔离的本机网关实例发送 1 次 Gemini 3.7 Flash 真实流式请求（上限 512 tokens），凭据只在内存中使用。请求带有 temperature、top_p、两个惩罚参数和酒馆的关闭思考字段：网关在发送前去掉了文档列明的四个字段，走原生逐步输出（7 次读取），返回 200、stop 与 DONE，正文还原成功，日志档位为 `ON_DEMAND`。重试规则未做真实触发，也没有进行超过 300 秒的真实调用，这两部分以上述本地测试为准。

### 0.4.1 响应诊断修复（2026-09-23）

通过全部 77 项本地测试，以及 56 个发布文件的语法/凭据/本机路径检查。回归用例在修复前失败，现覆盖缺失/null/错误类型消息、非流式接口收到 delta 片段、多候选中失败项的结束原因、不完整工具参数及未知结束原因脱敏。普通和缓冲模式均在客户端错误与事件中保留诊断信息，只思考或空回复保留“没有有效输出”分类。异常回包仍不计为成功或已还原，也不触发自定义文本重试。

另以模拟回包确认开启重试后，未命中的数据保持逐字节一致，覆盖分段 Unicode、正文引用触发短语及超过 64 KiB 的回复；每例只提交一次模拟请求。独立仓库未调用真实 Google 推理，未改日常配置或凭据。历史异常回包原文未保存，本次修复不能确定旧 `invalid_choice` 的具体上游成因，也无法恢复缺失正文。

### 0.4.0 角色扮演兼容功能（2026-09-23）

通过 `npm run verify`：55 个发布文件的语法/凭据/本机路径检查及 74 项本地测试。新增覆盖模型启用与 401 隐藏、临时失败保留、重载恢复、3.7/3.8 Flash 预填充保护、原生/兼容协议下三种模式的 JSON/SSE 重试、200 错误对象、分段 SSE 错误、第二次失败停止、取消、体积上限、输出后不重试，以及 192000 字节文本经 JSON 转义后的 GUI API 保存。

隔离的真实控制台与模拟上游完成了登录、默认开关、27625 字符文本保存与页面重载、停用版本隐藏、一次恢复请求和日志标记检查。空文本在已启用重试时显示错误；检查了 1280 和 390 像素宽度及深浅主题，没有横向溢出，浏览器未报告控制台错误。所有凭据和回复均为测试数据。

本次未发送真实 Google 推理请求，未修改日常凭据和运行配置。模拟成功不证明自定义长文本能解决真实上游的提交限制，也不证明角色扮演续写效果。以下 0.3.x 的真实结果属于历史验收。

`npm run verify` 包含语法、凭据和本机路径检查，以及本地测试，覆盖：

- JSON 分段、转义字符、Unicode、跨字节边界，以及解析大小限制。
- 原生 `partialArgs` 转换、普通文本回退、真实工具和 usage 保留。
- HTTP 鉴权、模型目录、字段校验、Google 地址限制及请求大小限制。
- 在模拟上游结束前，通过 HTTP 将正文交付给客户端。
- 不支持字段时保留参数并回退，已有工具和结构化输出跳过包装。
- 客户端取消、中途断流、上游错误、长度结束，以及输出开始后不自动重试。
- 请求 ID 与验收日志对应，日志排除正文、提示词、随机工具名和凭据。
- GUI 会话、Host / Origin / CSRF 边界、凭据不回显、版本冲突、端口占用、保存/重启持久化和密钥轮换。
- Express API Key 的无项目端点、完整服务账号与项目覆盖、Flex/Priority 请求标头、原生普通/流式翻译和实际档位日志。
- 原生专用模式遇到不能保留的字段时在本地拒绝；不会自动降档或触发推理。
- 多模型别名与三种模式的普通/SSE 路由、上游 ID 与响应别名、非流式还原后转 SSE、真实工具及 JSON 绕过。
- 目录鉴权与分页、重复项、失败脱敏、循环页令牌和页数上限；旧配置迁移、多模型持久化及重启。

0.3.1 通过 53 项本地测试，新增空回复/仅思考、各候选的结束原因、缺失 DONE、错误工具参数、200 内含错误对象、Schema 参数预检与输出校验。结构化响应校验不修补正文，日志只保留固定状态和布尔值。使用实际事件渲染函数和 CSS 的桌面浏览器预览检查了七类完整性状态及请求编号；这是模拟组件检查，未重新验收完整登录/配置流程。

0.3.0 使用模拟目录在浏览器中批量保存两个上游的六个版本，验证重名拒绝、放弃修改、重载持久化及按版本测试。非流式抗截断一次性交付正文，流式抗截断分段交付，正常版本无包装。真实 Google 目录权限和各模型调用能力尚未通过这些模拟测试验证。

0.2.0 的浏览器验收使用独立临时配置和模拟上游：完成 Express/Flex 的保存应用、正文分段到达和还原状态显示，检查深浅主题和窄屏布局。它不证明真实 Express 凭据、Gemini 3.7 或某个账户的 Flex/Priority 权限有效。

测试使用本地模拟数据，不会调用 Vertex。CI 配置在 Linux、Windows 和 macOS 上分别运行 Node.js 22、24，并在 Linux 上额外运行最低支持版本 22.9.0；每个任务限时 15 分钟。实际运行结果以仓库的 [Actions](https://github.com/ken050210/vertex-streaming-anti-truncation/actions) 为准。

独立启动入口也已在 Windows / Node.js 24.16.0 上检查：健康接口返回 200，未鉴权的模型请求返回 401，鉴权后模型列表正确，监听地址为本机回环地址。该检查使用虚拟凭据，没有发送模型请求。

## 独立网关 0.3.1 的真实请求

2026-09-22，在 Windows / Node.js 24.16.0 上使用临时回环实例和内存中的服务账号凭据，对 Gemini 3.8 Flash 发送三条固定文本请求，每条最多 512 个输出 token：

- Standard 普通非流式回复：HTTP 200、非空正文和 `stop`。
- Standard 流式抗截断：HTTP 200，原生参数流，454 个正文字符分 7 次读取到达，跨度 610 ms；`restored: true`、`stop`、`[DONE]`，实际档位 `ON_DEMAND`。
- Flex 原生严格 Schema：HTTP 200，输出符合封闭对象约束；未指定 `items` 的数组保留了 `null` 和嵌套数组，结束原因为 `stop`，实际档位 `ON_DEMAND_FLEX`。

三条请求的编号均与日志对应，`responseIntegrity.outcome` 都为 `complete`。测试未写入日常配置，临时监听已关闭。真实 Express、Priority、其他模型、Google 目录权限与 SillyTavern 界面不在本轮验收范围。

## 提取前的真实请求

2026-09-20，原 router 集成对同一流式传输核心运行了两条固定文本请求，各限制 512 个输出 token。非流式和流式均返回 HTTP 200、已还原正文和 `stop`。流式请求记录到 7 次带正文的读取，正文到达跨度为 911 ms，并收到 `[DONE]`。这些记录说明当时的 Vertex 请求确实分段到达。

上述历史结果来自原 router 集成，不能替代独立网关测试；0.3.1 的独立真实请求见上一节。默认 `npm run verify` 始终只使用本地模拟数据。服务的健康检查只说明进程可访问。

## 在自己的环境验收

完成 README 中的设置并启动服务后，运行：

```sh
npm run smoke -- --live
```

该命令会发送两条客户端请求，每次最多 512 个输出 token；开启提示词重试时最多提交 4 次上游请求，重试额外包含自定义文本。它检查普通回复的还原状态，以及流式回复的非空正文、`stop`、`[DONE]` 和还原标志；还要求至少两次带正文的读取，时间跨度至少 100 ms。最后用响应中的 `x-request-id` 核对 `/admin/events`。图片输入开启时，命令在发送任何请求前停止，因为图片请求走缓冲回退，无法通过流式检查。

验收日志只包含元数据。输出片段的到达次数受模型、网络和缓冲行为影响，单次结果不能保证每一条回复都以相同速度分段。

## 尚未证明的效果

短请求和模拟测试不能证明长篇内容不会截断。网关无法恢复模型未生成或网络未收到的内容。模型也可能直接返回普通文本，此时日志会显示 `restored: false`。

当前支持保存多个 Gemini 模型，不代表这些模型都已经过真实推理验收。没有为其他服务商、远程公开部署或不同客户端做兼容性保证。
