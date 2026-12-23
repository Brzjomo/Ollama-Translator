import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveLanguage } from "../languages.js";
import { parseCustomPrompts, resolvePrompt } from "../prompts.js";
import {
  normalizeBaseUrl,
  pickPreferredModel,
  translate,
  validate,
} from "../main.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

class MockServiceError extends Error {
  constructor(type, message, options = {}) {
    super(message);
    this.type = type;
    this.troubleshootingLink = options.troubleshootingLink;
    this.addition = options.addition;
  }
}

function createMockManggo() {
  const logs = [];
  return {
    ServiceError: MockServiceError,
    log: {
      debug: (...args) => logs.push(["debug", ...args]),
      info: (...args) => logs.push(["info", ...args]),
      warn: (...args) => logs.push(["warn", ...args]),
      error: (...args) => logs.push(["error", ...args]),
    },
    logs,
  };
}

function makeNdjsonResponse(chunks, splitByteSize = 7) {
  const encoder = new TextEncoder();
  const payload = encoder.encode(chunks.map((c) => JSON.stringify(c) + "\n").join(""));
  let offset = 0;

  const stream = new ReadableStream({
    pull(controller) {
      if (offset >= payload.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + splitByteSize, payload.length);
      controller.enqueue(payload.slice(offset, end));
      offset = end;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson" },
  });
}

test("manifest structure matches Manggo native plugin v1 spec", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, "manggo.plugin.json"), "utf8")
  );
  assert.equal(manifest.manifestVersion, 1);
  assert.equal(manifest.runtime.kind, "moejs");
  assert.equal(manifest.runtime.api, "manggo.plugin.v1");
  assert.equal(manifest.runtime.main, "main.js");
  assert.ok(manifest.permissions.includes("network"));
  assert.ok(fs.existsSync(path.join(rootDir, manifest.icon)));

  const svc = manifest.services[0];
  assert.equal(svc.kind, "translation");
  assert.equal(svc.entry, "translate");
  assert.equal(svc.validate, "validate");

  const validControls = new Set([
    "text",
    "password",
    "textarea",
    "select",
    "integer",
    "decimal",
    "boolean",
  ]);
  for (const field of svc.config) {
    assert.ok(field.key && field.label, "config field must have key and label");
    assert.ok(validControls.has(field.control), `invalid control: ${field.control}`);
    if (field.control === "select") {
      assert.ok(Array.isArray(field.options) && field.options.length > 0);
      for (const opt of field.options) {
        assert.ok("label" in opt && "value" in opt);
      }
    }
  }
});

test("normalizeBaseUrl strips API suffixes and validates protocol", () => {
  const manggo = createMockManggo();
  assert.equal(normalizeBaseUrl("", manggo), "http://127.0.0.1:11434");
  assert.equal(normalizeBaseUrl("http://localhost:11434/", manggo), "http://localhost:11434");
  assert.equal(normalizeBaseUrl("https://ollama.example.com/api/chat", manggo), "https://ollama.example.com");
  assert.equal(normalizeBaseUrl("https://ollama.example.com/proxy/v1/", manggo), "https://ollama.example.com/proxy");
  assert.equal(normalizeBaseUrl("https://ollama.example.com/api/generate", manggo), "https://ollama.example.com");

  assert.throws(() => normalizeBaseUrl("ftp://example.com", manggo), { type: "param" });
  assert.throws(() => normalizeBaseUrl("not a url", manggo), { type: "param" });
});

test("resolveLanguage supports BCP-47, compat codes, and custom names", () => {
  const zh = resolveLanguage("zh-Hans");
  assert.equal(zh.zh, "简体中文");
  assert.equal(zh.isChinese, true);

  const en = resolveLanguage("en");
  assert.equal(en.zh, "英语");
  assert.equal(en.en, "English");
  assert.equal(en.isChinese, false);

  const custom = resolveLanguage("文言文");
  assert.equal(custom.zh, "文言文");
  assert.equal(custom.isChinese, true);

  const fallback = resolveLanguage("", { fallback: "简体中文" });
  assert.equal(fallback.zh, "简体中文");
  assert.equal(fallback.isChinese, true);
});

test("HY-MT prompt templates adapt to Chinese and non-Chinese pairs without system prompt", () => {
  const en = resolveLanguage("en-US", { isSource: true });
  const zh = resolveLanguage("zh-Hans");
  const ja = resolveLanguage("ja-JP");

  const enToZh = resolvePrompt({ promptPreset: "hy-mt" }, "Hello world", en, zh);
  assert.equal(enToZh.system, "");
  assert.equal(
    enToZh.user,
    "将以下文本翻译为简体中文，注意只需要输出翻译后的结果，不要额外解释：\nHello world"
  );

  const zhToEn = resolvePrompt({ promptPreset: "hy-mt" }, "你好", zh, en);
  assert.equal(zhToEn.system, "");
  assert.equal(
    zhToEn.user,
    "将以下文本翻译为英语，注意只需要输出翻译后的结果，不要额外解释：\n你好"
  );

  const enToJa = resolvePrompt({ promptPreset: "hy-mt" }, "Good morning", en, ja);
  assert.equal(enToJa.system, "");
  assert.equal(
    enToJa.user,
    "Translate the following segment into Japanese, without additional explanation.\nGood morning"
  );
});

test("custom prompts support JSON, line shorthand, switching, and single-pass substitution", () => {
  const jsonPrompts = JSON.stringify([
    { name: "文学", system: "文学译者", template: "译为{{to_zh}}：\n{{text}}" },
  ]);
  const parsedJson = parseCustomPrompts(jsonPrompts);
  assert.equal(parsedJson.error, null);
  assert.equal(parsedJson.prompts.length, 1);

  const from = resolveLanguage("en", { isSource: true });
  const to = resolveLanguage("zh-Hans");
  const res1 = resolvePrompt(
    { promptPreset: "文学", customPrompts: jsonPrompts },
    "Literal {{to_zh}} token",
    from,
    to
  );
  assert.equal(res1.system, "文学译者");
  assert.equal(res1.user, "译为简体中文：\nLiteral {{to_zh}} token");

  const shorthand = "# 注释\n口语化 => 自然译为{{to_zh}}：\\n{{text}}";
  const parsedShort = parseCustomPrompts(shorthand);
  assert.equal(parsedShort.error, null);
  const res2 = resolvePrompt(
    { promptPreset: "口语化", customPrompts: shorthand },
    "How are you?",
    from,
    to
  );
  assert.equal(res2.system, "");
  assert.equal(res2.user, "自然译为简体中文：\nHow are you?");

  const bad = parseCustomPrompts("[{invalid json");
  assert.ok(bad.error);
});

test("pickPreferredModel prioritizes hy-mt, hunyuan, translate models", () => {
  assert.equal(pickPreferredModel(["llama3.2:latest", "qwen2.5:7b", "hy-mt1.5:7b"]), "hy-mt1.5:7b");
  assert.equal(pickPreferredModel(["llama3.2:latest", "hunyuan-mt:7b"]), "hunyuan-mt:7b");
  assert.equal(pickPreferredModel(["llama3.2:latest", "translategemma:4b"]), "translategemma:4b");
  assert.equal(pickPreferredModel(["llama3.2:latest", "qwen2.5:7b"]), "llama3.2:latest");
  assert.equal(pickPreferredModel([]), "");
});

test("translate streams NDJSON from /api/chat and sends Bearer auth when configured", async () => {
  const manggo = createMockManggo();
  const captured = [];
  const deltas = [];

  const mockFetch = async (url, init) => {
    captured.push({ url, init });
    return makeNdjsonResponse([
      { message: { role: "assistant", content: "你" }, done: false },
      { message: { role: "assistant", content: "好，" }, done: false },
      { message: { role: "assistant", content: "世界！" }, done: true },
    ]);
  };

  const result = await translate("Hello, world!", "en-US", "zh-Hans", {
    config: {
      baseUrl: "https://remote.ollama.example/api",
      apiKey: "secret-token",
      model: "hy-mt1.5:7b",
      promptPreset: "hy-mt",
      stream: true,
      temperature: 0.1,
      numPredict: 512,
    },
    utils: { fetch: mockFetch },
    manggo,
    setResult: (d) => deltas.push(d),
  });

  assert.equal(result, "你好，世界！");
  assert.deepEqual(deltas, ["你", "好，", "世界！"]);
  assert.equal(captured[0].url, "https://remote.ollama.example/api/chat");
  assert.equal(captured[0].init.headers.Authorization, "Bearer secret-token");

  const body = JSON.parse(captured[0].init.body);
  assert.equal(body.model, "hy-mt1.5:7b");
  assert.equal(body.stream, true);
  assert.equal(body.messages.length, 1); // HY-MT sends no system prompt
  assert.equal(body.messages[0].role, "user");
  assert.equal(body.options.temperature, 0.1);
  assert.equal(body.options.num_predict, 512);
});

test("translate supports auto model discovery and /api/generate non-stream mode", async () => {
  const manggo = createMockManggo();
  const calls = [];

  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/api/tags")) {
      return new Response(
        JSON.stringify({
          models: [{ name: "qwen2.5:7b" }, { name: "hy-mt1.5:1.8b" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return new Response(
      JSON.stringify({ response: "吾好", done: true }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const result = await translate("I am good", "en", "fr", {
    config: {
      baseUrl: "http://127.0.0.1:11434",
      autoModel: true,
      apiMode: "generate",
      stream: false,
      defaultTargetLanguage: "文言文",
      overrideTargetLanguage: true,
    },
    utils: { fetch: mockFetch },
    manggo,
  });

  assert.equal(result, "吾好");
  assert.equal(calls[0].url, "http://127.0.0.1:11434/api/tags");
  assert.equal(calls[1].url, "http://127.0.0.1:11434/api/generate");

  const body = JSON.parse(calls[1].init.body);
  assert.equal(body.model, "hy-mt1.5:1.8b");
  assert.ok(body.prompt.includes("文言文"));
});

test("validate verifies connectivity, model availability, and prompt syntax", async () => {
  const manggo = createMockManggo();
  const tagsFetch = async () =>
    new Response(
      JSON.stringify({ models: [{ name: "hy-mt1.5:7b" }, { name: "qwen2.5:7b" }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );

  assert.equal(
    await validate({
      config: { baseUrl: "http://127.0.0.1:11434", model: "hy-mt1.5:7b" },
      utils: { fetch: tagsFetch },
      manggo,
    }),
    true
  );

  assert.equal(
    await validate({
      config: { baseUrl: "http://127.0.0.1:11434", autoModel: true },
      utils: { fetch: tagsFetch },
      manggo,
    }),
    true
  );

  await assert.rejects(
    validate({
      config: { baseUrl: "http://127.0.0.1:11434", model: "missing-model" },
      utils: { fetch: tagsFetch },
      manggo,
    }),
    (err) => err.type === "param" && err.message.includes("hy-mt1.5:7b")
  );

  await assert.rejects(
    validate({
      config: { baseUrl: "http://127.0.0.1:11434", customPrompts: "{bad" },
      utils: { fetch: tagsFetch },
      manggo,
    }),
    { type: "param" }
  );

  const authFailFetch = async () => new Response("Unauthorized", { status: 401 });
  await assert.rejects(
    validate({
      config: { baseUrl: "https://remote.ollama.example", model: "hy-mt1.5:7b" },
      utils: { fetch: authFailFetch },
      manggo,
    }),
    { type: "secretKey" }
  );
});
