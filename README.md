# Ollama Translator (HY-MT) — Manggo 原生翻译插件

基于 [Manggo 原生插件开发规范](https://github.com/Pylogmon/manggo-plugin)（`moejs` / `manggo.plugin.v1`）开发的 Ollama 翻译插件，支持本地与远程 Ollama 服务。

## 功能特性

- **本地 & 远程 Ollama 接入**：默认连接 `http://127.0.0.1:11434`，支持 HTTPS 远程地址及可选的 `Bearer` API Key 鉴权；自动兼容去除末尾 `/api`、`/api/chat`、`/api/generate`、`/v1` 后缀。
- **内置 HY-MT 系列默认提示词**：
  - `hy-mt`（默认，智能模式）：中译外/外译中自动使用官方中文指令，非中文互译自动使用官方英文指令，且不发送多余的 `system` 提示词。
  - `hy-mt-zh`：始终使用 HY-MT 中文指令。
  - `hy-mt-en`：始终使用 HY-MT 英文指令。
- **多提示词管理与自由切换**：
  - 内置 7 套常用模板：`hy-mt`、`hy-mt-zh`、`hy-mt-en`、`general`、`technical`、`academic`、`literal`。
  - 支持通过「自定义提示词库」自由添加多条命名模板（JSON 或 `名称 => 模板` 简写），在「当前提示词模板」中输入名称即可切换。
  - 支持选择 `custom` 后使用独立的 System / User 编辑器。
- **流式输出**：默认开启，基于 Ollama NDJSON 流（`/api/chat` 或 `/api/generate`）通过 `options.setResult(delta)` 实时推送译文片段。
- **自动获取可用模型 + 手动指定**：
  - 开启「自动获取可用模型」，或将模型名留空 / 设为 `auto`，插件会自动请求 `GET /api/tags` 并优先选择 `hy-mt` / `hunyuan` / 翻译类模型。
  - 也可直接从预设下拉框选择或手动输入任意 Ollama 模型名。
  - 点击「测试连接」会验证服务连通性、校验模型是否存在，并在未找到模型时列出服务端当前可用的模型列表。
- **目标语言默认简体中文，支持自定义**：
  - 未指定目标语言时默认翻译为「简体中文」。
  - 可填写任意语言代码或自定义语言名称（如 `英语`、`日语`、`文言文`、`台湾繁体中文`）。
  - 可开启「强制使用自定义目标语言」覆盖宿主界面选择的目标语言。

## 安装方法

1. 从 `dist/` 目录获取生成的 `top.brzjomo.ollama-translator.mplugin` 文件。
2. 打开 Manggo → **插件管理** → **安装插件**，选择 `.mplugin` 文件。
3. 前往 **服务设置** → 添加 **Ollama 翻译** 服务，填写服务地址与模型信息。
4. 点击 **测试连接** 确认本地/远程 Ollama 服务及模型可用。

> 注意：Manggo 安装和调用插件需要 Pro 授权，运行环境已内置 `moejs`，无需安装 Node.js 或 Bun。

## 提示词模板占位符

自定义提示词支持以下占位符（单次替换，原文中的大括号不会被二次展开）：

| 占位符 | 说明 |
| --- | --- |
| `{{text}}` 或 `{source_text}` | 待翻译原文 |
| `{{from}}` / `{{from_zh}}` | 源语言中文名（自动检测时为「原文」） |
| `{{from_en}}` | 源语言英文名（自动检测时为 `the source language`） |
| `{{to}}` / `{{to_zh}}` / `{target_language}` | 目标语言中文名或自定义名称 |
| `{{to_en}}` | 目标语言英文名或自定义名称 |

### 添加自定义提示词示例

方式一：**简写格式**（每行一条，`#` 开头为注释，可用 `\n` 表示换行）：

```text
口语化 => 请用自然的{{to_zh}}口语表达以下内容，仅输出译文：\n{{text}}
新闻风 => 将以下文本翻译为正式严谨的{{to_zh}}新闻报道风格：\n{{text}}
```

方式二：**JSON 数组格式**（支持独立的 `system` 字段）：

```json
[
  {
    "name": "文学翻译",
    "system": "你是一名资深文学译者，注重语境与文采，仅输出译文。",
    "template": "请将以下{{from_zh}}文学片段译为{{to_zh}}：\n\n{{text}}"
  },
  {
    "name": "HY-MT 术语",
    "template": "参考下面的翻译：\nTransformer 翻译成Transformer\n将以下文本翻译为{{to_zh}}，注意只需要输出翻译后的结果，不要额外解释：\n{{text}}"
  }
]
```

添加后，在「当前提示词模板」中输入对应名称（如 `口语化` 或 `文学翻译`）即可直接切换。

## HY-MT 官方默认模板说明

腾讯混元翻译模型（`HY-MT` / `HY-MT1.5`）推荐使用无 `system` prompt 的指令格式：

- **中译外 / 外译中**：
  ```text
  将以下文本翻译为{target_language}，注意只需要输出翻译后的结果，不要额外解释：
  {source_text}
  ```
- **非中文互译（XX ⇔ XX）**：
  ```text
  Translate the following segment into {target_language}, without additional explanation.
  {source_text}
  ```

如使用自定义 GGUF Modelfile，可在「接口模式」中切换 `/api/chat`（默认）或 `/api/generate`。

## 本地开发、测试与打包

运行自动化测试（需要 Node.js 18+）：

```bash
node --test tests/plugin.test.mjs
```

打包为 `.mplugin`：

- Windows (PowerShell)：
  ```powershell
  .\package.ps1
  ```
- macOS / Linux：
  ```bash
  ./package.sh
  ```

输出文件：`dist/top.brzjomo.ollama-translator.mplugin`
