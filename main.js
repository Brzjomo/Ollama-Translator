import { resolveLanguage } from "./languages.js";
import { parseCustomPrompts, resolvePrompt } from "./prompts.js";

const DEFAULT_BASE_URL = "http://127.0.0.1:11434";
const DEFAULT_TARGET_LANGUAGE = "简体中文";
const DEFAULT_TEMPERATURE = 0.2;
const DEFAULT_NUM_PREDICT = 2048;

function stringValue(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function numberValue(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function booleanValue(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off"].includes(normalized)) return false;
  }
  return fallback;
}

function makeError(manggo, type, message) {
  if (manggo?.ServiceError) {
    return new manggo.ServiceError(type, message);
  }
  const err = new Error(message);
  err.type = type;
  return err;
}

/**
 * Normalize local or remote Ollama base URL.
 * Strips trailing slashes and common accidental API suffixes (/api/chat, /api/generate, /api/tags, /v1, /api).
 */
export function normalizeBaseUrl(rawUrl, manggo) {
  const value = stringValue(rawUrl, DEFAULT_BASE_URL);
  let parsed;
  try {
    parsed = new URL(value);
  } catch (_) {
    throw makeError(manggo, "param", `无效的 Ollama 服务地址：${value}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw makeError(manggo, "param", "Ollama 服务地址必须使用 HTTP 或 HTTPS 协议。");
  }

  let pathname = parsed.pathname.replace(/\/+$/, "");
  pathname = pathname.replace(/\/(api\/chat|api\/generate|api\/tags|api|v1)$/i, "");
  pathname = pathname.replace(/\/+$/, "");

  return `${parsed.origin}${pathname}`;
}

function buildHeaders(config) {
  const headers = {
    "Content-Type": "application/json",
  };
  const apiKey = stringValue(config?.apiKey);
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

async function readErrorBody(response) {
  try {
    const raw = await response.text();
    if (!raw) return "";
    try {
      const parsed = JSON.parse(raw);
      return parsed?.error?.message || parsed?.error || raw;
    } catch (_) {
      return raw;
    }
  } catch (_) {
    return "";
  }
}

/**
 * Query GET /api/tags to discover available models on the Ollama server.
 */
export async function fetchAvailableModels(baseUrl, headers, fetchFn, signal, manggo) {
  const url = `${baseUrl}/api/tags`;
  const response = await fetchFn(url, {
    method: "GET",
    headers,
    signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw makeError(manggo, "secretKey", "Ollama 服务鉴权失败，请检查 API Key。");
  }

  if (!response.ok) {
    const detail = await readErrorBody(response);
    const err = makeError(
      manggo,
      "api",
      `获取模型列表失败 (HTTP ${response.status})${detail ? `：${detail}` : ""}`
    );
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const list = Array.isArray(data?.models) ? data.models : [];
  return list
    .map((item) => stringValue(item?.name || item?.model))
    .filter(Boolean);
}

/**
 * Pick the best model automatically when auto-discovery is requested.
 */
export function pickPreferredModel(models) {
  if (!Array.isArray(models) || models.length === 0) return "";
  const lower = models.map((name) => ({ name, l: name.toLowerCase() }));

  return (
    lower.find((m) => m.l.includes("hy-mt"))?.name ||
    lower.find((m) => m.l.includes("hunyuan"))?.name ||
    lower.find((m) => m.l.includes("translate") || m.l.includes("mt-"))?.name ||
    models[0]
  );
}

function modelMatches(target, availableModels) {
  const normalized = target.toLowerCase();
  return availableModels.some((name) => {
    const candidate = name.toLowerCase();
    return (
      candidate === normalized ||
      (!normalized.includes(":") && candidate === `${normalized}:latest`)
    );
  });
}

async function resolveModel(config, baseUrl, headers, fetchFn, signal, manggo) {
  const configured = stringValue(config?.model);
  const wantsAuto =
    booleanValue(config?.autoModel, false) ||
    !configured ||
    configured.toLowerCase() === "auto";

  if (!wantsAuto) {
    return configured;
  }

  let models;
  try {
    models = await fetchAvailableModels(baseUrl, headers, fetchFn, signal, manggo);
  } catch (err) {
    throw makeError(
      manggo,
      err?.type || "network",
      `无法自动获取可用模型，请在配置中手动指定模型名称。（${err?.message || err}）`
    );
  }

  const selected = pickPreferredModel(models);
  if (!selected) {
    throw makeError(
      manggo,
      "api",
      "已连接到 Ollama 服务，但未检测到任何可用模型，请先拉取模型（如 ollama pull hy-mt1.5:7b）。"
    );
  }

  manggo?.log?.info?.(`Ollama auto-selected model: ${selected}`);
  return selected;
}

function resolveApiMode(config) {
  return stringValue(config?.apiMode, "chat").toLowerCase() === "generate"
    ? "generate"
    : "chat";
}

function buildPayload(config, model, apiMode, prompt, stream) {
  const temperature = numberValue(config?.temperature, DEFAULT_TEMPERATURE);
  const numPredict = Math.trunc(numberValue(config?.numPredict, DEFAULT_NUM_PREDICT));

  const ollamaOptions = { temperature };
  if (numPredict > 0) {
    ollamaOptions.num_predict = numPredict;
  }

  if (apiMode === "generate") {
    const payload = {
      model,
      prompt: prompt.user,
      stream,
      options: ollamaOptions,
    };
    if (prompt.system) {
      payload.system = prompt.system;
    }
    return payload;
  }

  const messages = [];
  if (prompt.system) {
    messages.push({ role: "system", content: prompt.system });
  }
  messages.push({ role: "user", content: prompt.user });

  return {
    model,
    messages,
    stream,
    options: ollamaOptions,
  };
}

function extractChunkText(chunk, apiMode) {
  if (!chunk || typeof chunk !== "object") return "";
  if (apiMode === "generate") {
    return typeof chunk.response === "string" ? chunk.response : "";
  }
  return typeof chunk.message?.content === "string" ? chunk.message.content : "";
}

function processNdjsonLine(line, apiMode, manggo, onDelta) {
  const trimmed = line.trim();
  if (!trimmed) return;

  let chunk;
  try {
    chunk = JSON.parse(trimmed);
  } catch (_) {
    return;
  }

  if (chunk?.error) {
    throw makeError(manggo, "api", `Ollama 返回错误：${chunk.error}`);
  }

  const delta = extractChunkText(chunk, apiMode);
  if (delta) {
    onDelta(delta);
  }
}

async function readStreamingResponse(response, apiMode, options, manggo) {
  let result = "";
  const emit = (delta) => {
    result += delta;
    options.setResult?.(delta);
  };

  if (!response.body?.getReader) {
    const raw = await response.text();
    for (const line of raw.split(/\r?\n/)) {
      processNdjsonLine(line, apiMode, manggo, emit);
    }
    const text = result.trim();
    if (!text) {
      throw makeError(manggo, "api", "Ollama 响应中未包含译文内容。");
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";

      for (const line of lines) {
        processNdjsonLine(line, apiMode, manggo, emit);
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      processNdjsonLine(buffer, apiMode, manggo, emit);
    }
  } finally {
    try {
      reader.releaseLock?.();
    } catch (_) {
      // ignore
    }
  }

  const text = result.trim();
  if (!text) {
    throw makeError(manggo, "api", "Ollama 流式响应中未包含译文内容。");
  }
  return text;
}

async function readNonStreamingResponse(response, apiMode, manggo) {
  const payload = await response.json();
  if (payload?.error) {
    throw makeError(manggo, "api", `Ollama 返回错误：${payload.error}`);
  }
  const text = extractChunkText(payload, apiMode).trim();
  if (!text) {
    throw makeError(manggo, "api", "Ollama 响应中未包含译文内容。");
  }
  return text;
}

function getEffectiveLanguages(from, to, options) {
  const config = options?.config || {};
  const defaultTarget = stringValue(config.defaultTargetLanguage, DEFAULT_TARGET_LANGUAGE);
  const forceTarget = booleanValue(config.overrideTargetLanguage, false);

  const detectedSource = stringValue(options?.detect);
  const rawFrom =
    stringValue(from) && stringValue(from).toLowerCase() !== "auto"
      ? from
      : detectedSource || "auto";

  const rawTo = forceTarget ? defaultTarget : stringValue(to) || defaultTarget;

  return {
    fromInfo: resolveLanguage(rawFrom, { isSource: true }),
    toInfo: resolveLanguage(rawTo, { isSource: false, fallback: defaultTarget }),
  };
}

/**
 * Manggo native translation entry point.
 */
export async function translate(text, from, to, options = {}) {
  const sourceText = String(text ?? "");
  if (!sourceText.trim()) {
    return "";
  }

  const config = options.config || {};
  const manggo = options.manggo || globalThis.manggo;
  const fetchFn = options.utils?.fetch || globalThis.fetch;
  const signal = options.signal;

  const baseUrl = normalizeBaseUrl(config.baseUrl, manggo);
  const headers = buildHeaders(config);
  const model = await resolveModel(config, baseUrl, headers, fetchFn, signal, manggo);
  const apiMode = resolveApiMode(config);
  const stream = booleanValue(config.stream, true);

  const { fromInfo, toInfo } = getEffectiveLanguages(from, to, options);
  const prompt = resolvePrompt(config, sourceText, fromInfo, toInfo);

  const endpoint = `${baseUrl}/api/${apiMode}`;
  const payload = buildPayload(config, model, apiMode, prompt, stream);

  const response = await fetchFn(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (response.status === 401 || response.status === 403) {
    throw makeError(manggo, "secretKey", "Ollama 服务鉴权失败，请检查 API Key。");
  }

  if (!response.ok) {
    const detail = await readErrorBody(response);
    throw makeError(
      manggo,
      "api",
      `Ollama 翻译请求失败 (HTTP ${response.status})${detail ? `：${detail}` : ""}`
    );
  }

  return stream
    ? await readStreamingResponse(response, apiMode, options, manggo)
    : await readNonStreamingResponse(response, apiMode, manggo);
}

/**
 * Manggo configuration validator ("测试连接").
 */
export async function validate(options = {}) {
  const config = options.config || {};
  const manggo = options.manggo || globalThis.manggo;
  const fetchFn = options.utils?.fetch || globalThis.fetch;
  const signal = options.signal;

  const baseUrl = normalizeBaseUrl(config.baseUrl, manggo);

  const { error: promptError } = parseCustomPrompts(config.customPrompts);
  if (promptError) {
    throw makeError(manggo, "param", promptError);
  }

  if (
    booleanValue(config.overrideTargetLanguage, false) &&
    !stringValue(config.defaultTargetLanguage)
  ) {
    throw makeError(manggo, "param", "已开启强制使用自定义目标语言，请填写目标语言名称。");
  }

  const headers = buildHeaders(config);
  const configuredModel = stringValue(config.model);
  const wantsAuto =
    booleanValue(config.autoModel, false) ||
    !configuredModel ||
    configuredModel.toLowerCase() === "auto";

  let models;
  try {
    models = await fetchAvailableModels(baseUrl, headers, fetchFn, signal, manggo);
  } catch (err) {
    if (err?.status === 404 && !wantsAuto && configuredModel) {
      manggo?.log?.warn?.(
        "Ollama /api/tags returned 404; skipping model list verification for manual model."
      );
      return true;
    }
    throw err;
  }

  if (models.length === 0) {
    throw makeError(
      manggo,
      "api",
      "已连接到 Ollama 服务，但暂无可用模型。请先运行 ollama pull 下载模型。"
    );
  }

  if (wantsAuto) {
    const picked = pickPreferredModel(models);
    manggo?.log?.info?.(`测试成功，自动选择模型：${picked}（共 ${models.length} 个可用）`);
    return true;
  }

  if (!modelMatches(configuredModel, models)) {
    const preview = models.slice(0, 12).join("、");
    const suffix = models.length > 12 ? ` 等共 ${models.length} 个模型` : "";
    throw makeError(
      manggo,
      "param",
      `已连接到 Ollama，但未找到模型「${configuredModel}」。可用模型：${preview}${suffix}`
    );
  }

  manggo?.log?.info?.(`测试成功，模型「${configuredModel}」可用。`);
  return true;
}

export default {
  translate,
  validate,
};
