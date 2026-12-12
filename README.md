# Myuri 服务适配

这个仓库提供 Myuri 随包发布的离线适配。`plugins/` 下的服务适配只包含声明与合成回放数据。Myuri 读取 JSON，负责网络、凭据、权限、计费边界、任务查询、媒体处理和原生界面。服务适配没有文件、进程或脚本执行权限。

`apps/` 另放需要在原应用内安装的扩展源码。Chromium 扩展通过原生消息转交用户点选的文字。VS Code 扩展用 `myuri.executable` 指定的程序处理选区，只有「润色」支持确认后应用改稿。两个扩展各自运行在原应用的扩展环境中，解压 Myuri 不会自动安装或注册它们。

## 在本地改一份适配

1. 在 Myuri 设置的「本地适配」页选中一个适配，点「本地编辑」。第一次会复制一份清单到 `plugins/local/<id>/manifest.json`，再次打开会保留已有改动。
2. 保存后点「刷新」，选择「本地副本」，检查版本、访问范围和离线请求预览，再点「确认并启用」。修改已启用副本中的参数后，新请求可读取新映射。认证、路径和权限发生变化时要重新确认。停用不会删除本地副本、渠道或凭据。
3. 需要保留多份版本时，把版本目录放入用户资料目录中的 `plugins/versions/<id>/<版本>/`，刷新并选择要固定的版本。选择「恢复随包版本」可切回安装包内的那份。

## 新增渠道

选择接近的清单，修改 `id`、`name`、`version`，确保目录名和 ID 相同。ID 使用小写英文、数字、下划线和短横线。当前契约版本为 `schema: 1`，清单上限 256 KiB。文件使用 UTF-8。渠道地址、账号和密钥仅在 Myuri 内设置。

| 场景 | 可复用的示例 |
| --- | --- |
| 标准聊天、同步生图、上传参考图、语音 | [OpenAI](plugins/openai/1.0.0/manifest.json) |
| 服务账号、项目与区域、分页 | [Vertex](plugins/vertex/1.0.0/manifest.json) |
| 分型号生图参数、内联图片 | [Gemini](plugins/gemini/1.0.0/manifest.json) |
| 单张、多张参考图及张数限制 | [xAI](plugins/xai/1.0.0/manifest.json) |
| 异步任务及结果列表 | [EvoLink](plugins/evolink/1.0.0/manifest.json)、[WaveSpeed](plugins/wavespeed/1.0.0/manifest.json) |
| 合成、转写上传、建单、查询及清理 | [Soniox](plugins/soniox/1.0.0/manifest.json) |
| 音色目录、可调语速及格式 | [ElevenLabs](plugins/elevenlabs/1.0.0/manifest.json) |

聊天格式使用 `chat_completions`、`responses`、`anthropic`、`gemini`。例如在现有清单根部加入以下映射，选择 `local-model` 后会使用对应的上游 ID 和请求参数。

```json
{
  "models": {
    "local-model": {
      "alias": "upstream-model",
      "parameters": { "generationConfig.thinkingConfig.thinkingLevel": "high" }
    }
  }
}
```

参数值只支持标量，不能覆写消息、工具、保存策略和系统提示。模型还可声明 `efforts` 或 `budget` 两种思考控制方式之一。前者是从低到高的强度列表，后者是最小与最大词元数。可选的 `vision`、`tool_call`、`context`、`output` 和 `temperature` 会覆盖同名模型的目录提示。`examples` 下的名字用于检查合成请求，不代表实际订阅可用。

模型列表可以复用标准解析，也可以指定 JSON Pointer。以下示例从 `results` 数组中取每一项的 `code`，再取 `page.next` 作为下一页的查询参数。服务返回的链接不会成为新的目标地址。

```json
{
  "discovery": {
    "path": "/catalog",
    "list": "/results",
    "id": "/code",
    "next": "/page/next",
    "cursor": "after",
    "authoritative": false
  }
}
```

只有可以证明目录完整时才设置 `authoritative: true`。分页过多、重复游标、多把可用密钥、筛选同步都会限制删除。跨主机发送凭据必须得到宿主预先许可，只有受控的 Google 服务账号认证可以使用签名换票。

## 离线回放和发布

每个版本带一份 `replay.json`，使用虚构的模型名、任务号和极短的示例内容。修改后更新 `plugins/lock.json` 中的来源目录、版本、`manifest.json` 和 `replay.json` 的 SHA-256。校验按文件原始字节进行，换行用 LF。适配仓和主仓使用同一份离线回放测试。以下命令从本仓目录运行，假定两个源码仓同级。

```powershell
$env:MYURI_ADAPTER_REPLAYS = (Resolve-Path -LiteralPath './plugins').Path
cargo test --manifest-path ../myuri/Cargo.toml -p myuri-core shipped_adapter_replays
```

发布时将锁定版本及锁文件同步到 Myuri 主仓的 `plugins/`，保留许可证。默认 ZIP 从已锁定的快照打包，生成时会重新校验每份文件的摘要。适配仓的提交不会直接更新用户机器。

## 从 New API 迁移聊天参数

本仓的 [离线转换器](tools/import-newapi.mjs) 复用了 New API 源码版本 `008958b` 中经过审核的 17 份 `plugins/<id>/<版本>/plugin.js`。输入还包括 `tools/plugin-shared/` 下的 `provider-common.js`、`messages.js` 和 `sse-thinking.js`。每份输入的相对路径、版本和 SHA-256 固定在转换器源码中。文件统一使用 UTF-8 和 LF 计算摘要。新版本先人工审核，再改对应的固定值。

生成的 `*-native` 目录共包含 158 个渠道内模型条目。同一型号在不同渠道具有不同规则，分开计数。名称沿用原插件 ID，适用范围仅为 Chat Completions 请求参数。

| 渠道 | 条目数 | 可独立修改的行为 |
| --- | ---: | --- |
| Featherless | 19 | 思考开关、保留思考的模板选项、默认最大输出长度 |
| Fireworks | 5 | 按型号归并或保留思考档位 |
| Groq | 6 | 分开处理 `include_reasoning` 与 `reasoning_format`，保留各自档位 |
| Hugging Face Router | 6 | 调整 `reasoning_effort`，保持原始模型 ID |
| K-EXAONE | 1 | 始终开启思考的档位和保留选项 |
| Mercury | 3 | 即时响应档位，默认档显式温度限于 0.5 到 1 |
| MiniMax | 7 | `reasoning_split`、M3 自适应开关、其他型号的思考档位。显式温度 0 改为 0.01，0.001 保留，大于 1 限为 1 |
| ModelScope | 9 | 流式请求的 `enable_thinking` 选项 |
| Moonshot | 6 | K3、K2.7 与 K2.6 的思考差异，默认档显式温度固定为 1 |
| Nebius | 7 | GPT-OSS 档位、双模板字段和默认最大输出长度 |
| NVIDIA NIM | 6 | 模板开关、思考预算和特定档位 |
| Ollama | 6 | GPT-OSS 与其他型号的思考档位 |
| Poolside | 3 | `chat_template_kwargs.enable_thinking` |
| Sarvam | 2 | 用 JSON 空值表达关闭思考，以及默认最大输出长度 |
| SubQ | 2 | 常开思考的 low、high、max 三档。仅当显式温度等于 1 时保留温度字段 |
| TokenRhythm | 22 | 按型号映射 `thinking.type` 和思考档位 |
| Vercel AI Gateway | 48 | 按型号映射嵌套的 `reasoning.effort` |

### 复现

使用 Node.js 24，无需安装依赖。先在 PowerShell 里将 `$source` 设为自己审核过的 New API 源码根目录，再从本仓根目录运行以下命令。权限仅覆盖两个源目录、转换器目录及本仓的服务适配目录。

```powershell
$read = @(
  '--experimental-vm-modules', '--permission',
  '--allow-fs-read=./tools', '--allow-fs-read=./plugins',
  "--allow-fs-read=$source/plugins", "--allow-fs-read=$source/tools/plugin-shared"
)
node @read ./tools/import-newapi.mjs $source --check
```

要生成尚未落盘的审核版本，用下列命令补齐文件。现有文件内容或锁定摘要发生冲突时会停止，保留本地改动。

```powershell
node @read --allow-fs-write=./plugins ./tools/import-newapi.mjs $source --write
```

脚本先核对所有输入，然后只从已核对的内存文本加载模块。依赖仅限固定的共享纯函数模块。Node 的 VM 用于隔离状态，不能用它执行陌生代码。运行时和发行包只需要生成的声明与回放。

转换器使用空的服务端配置，向 `convertRequest` 传入合成流式请求。对未指定强度及 `none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max` 八种输入，分别比较单轮、多轮、含图片、声明工具、带工具回执五种消息形态。若修改消息、工具、流式标志、模型、路由或请求头，或者同档参数依赖消息内容，转换立即停止。默认档另检查九个温度采样点。每个型号保存八档原始输出及三个显式温度样例，MiniMax 和 SubQ 另存 0.001 和 1 两个边界样例，共 1756 个用例。主仓回放可用上节命令执行。

### 承诺范围

`efforts` 负责菜单去重，`by_effort` 保留八种输入的逐项映射。修改时使用点路径指向参数。未发布的本地改动放在 Myuri 的用户副本里，保留锁定版本以便回退。

这些结果说明指定输入在两套请求映射中可以比较。它们不能证明上游仍提供这些型号、接受相同参数、支持工具或视觉，也不代表已经测试真实账户。未迁移服务端配置、认证与路由改写、计费、余额、专用响应清洗、额外工具策略、非流式行为、语音、向量、排序、OCR、决策、媒体任务及任意新协议。

这次排除了 16 个非标准聊天用途条目和 5 个没有独立参数差异的条目。Mistral 的工具 ID 处理、Cohere 和 Cloudflare 的特殊路径、SenseNova 的历史清洗等需要单独验证。MiniMax 的业务错误解码和 SubQ 的强制工具选择改写不在转换范围内。用户自行加的脚本、其他插件目录和未经审核的版本不会被发现或运行。
