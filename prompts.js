/**
 * Built-in prompt presets (including official HY-MT templates) and custom prompt management.
 */

export const HY_MT_ZH_TEMPLATE =
  "将以下文本翻译为{{to_zh}}，注意只需要输出翻译后的结果，不要额外解释：\n{{text}}";

export const HY_MT_EN_TEMPLATE =
  "Translate the following segment into {{to_en}}, without additional explanation.\n{{text}}";

export const BUILTIN_PROMPTS = [
  {
    id: "hy-mt",
    name: "HY-MT 智能模板",
    mode: "hy-mt-auto",
    system: "",
    template: HY_MT_ZH_TEMPLATE,
  },
  {
    id: "hy-mt-zh",
    name: "HY-MT 中文指令",
    system: "",
    template: HY_MT_ZH_TEMPLATE,
  },
  {
    id: "hy-mt-en",
    name: "HY-MT 英文指令",
    system: "",
    template: HY_MT_EN_TEMPLATE,
  },
  {
    id: "general",
    name: "通用精准翻译",
    system:
      "你是一名专业翻译引擎。请忠实、自然地翻译文本，保留原文格式与换行，仅输出译文，不要添加任何解释、引号或多余内容。",
    template: "请将以下{{from_zh}}文本翻译为{{to_zh}}：\n\n{{text}}",
  },
  {
    id: "technical",
    name: "技术文档翻译",
    system:
      "你是一名资深技术文档翻译专家。准确翻译文本，保留代码块、命令行、变量名、URL 和常见英文技术术语，保留原有 Markdown 与换行格式，仅输出译文。",
    template: "请将以下技术内容翻译为{{to_zh}}：\n\n{{text}}",
  },
  {
    id: "academic",
    name: "学术论文翻译",
    system:
      "你是一名学术翻译专家。译文需严谨、准确、符合学术表达习惯，保留专业术语与引用编号，仅输出译文，不要额外解释。",
    template: "请将以下学术文本翻译为{{to_zh}}：\n\n{{text}}",
  },
  {
    id: "literal",
    name: "直译模式",
    system:
      "你是一名严谨的直译引擎。尽可能贴近原文句式与词汇进行翻译，不意译、不删减、不润色，仅输出译文。",
    template: "请将以下文本直译为{{to_zh}}：\n\n{{text}}",
  },
];

const PLACEHOLDER_RE = /\{\{\s*(\w+)\s*\}\}|\{(source_text|target_language)\}/g;

/**
 * Single-pass template substitution so source text containing braces is never re-expanded.
 */
export function renderTemplate(template, vars) {
  return String(template ?? "").replace(PLACEHOLDER_RE, (match, doubleKey, singleKey) => {
    const key = (doubleKey || singleKey || "").toLowerCase();
    switch (key) {
      case "text":
      case "source_text":
        return vars.text;
      case "from":
      case "from_zh":
        return vars.fromZh;
      case "from_en":
        return vars.fromEn;
      case "to":
      case "to_zh":
      case "target_language":
        return vars.toZh;
      case "to_en":
        return vars.toEn;
      default:
        return match;
    }
  });
}

function normalizePromptEntry(item, index) {
  if (!item || typeof item !== "object") {
    throw new Error(`第 ${index + 1} 条自定义提示词不是有效对象`);
  }
  const id = String(item.id ?? item.name ?? item.label ?? "").trim();
  const name = String(item.name ?? item.label ?? item.id ?? "").trim();
  const template = String(item.template ?? item.userPrompt ?? item.prompt ?? "").trim();
  const system = String(item.system ?? item.systemPrompt ?? "").trim();

  if (!id || !name) {
    throw new Error(`第 ${index + 1} 条自定义提示词缺少 name 或 id 字段`);
  }
  if (!template) {
    throw new Error(`自定义提示词「${name}」缺少 template 字段`);
  }

  return { id, name, system, template };
}

/**
 * Parse user-defined custom prompts from config.customPrompts.
 * Supports:
 * 1) JSON array (or single JSON object): [{ name, system?, template }]
 * 2) Line shorthand: "名称 => 模板" or "名称::模板" (ignore empty lines and # comments)
 *
 * @param {unknown} raw
 * @returns {{ prompts: Array<{id: string, name: string, system: string, template: string}>, error: string | null }}
 */
export function parseCustomPrompts(raw) {
  const text = String(raw ?? "").trim();
  if (!text) {
    return { prompts: [], error: null };
  }

  if (text.startsWith("[") || text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const prompts = list.map((item, index) => normalizePromptEntry(item, index));
      return { prompts, error: null };
    } catch (err) {
      return {
        prompts: [],
        error: `自定义提示词库 JSON 解析失败：${err?.message || String(err)}`,
      };
    }
  }

  const prompts = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;

    const arrowIdx = line.indexOf("=>");
    const colonIdx = line.indexOf("::");
    let sepIdx = -1;
    let sepLen = 0;

    if (arrowIdx !== -1 && (colonIdx === -1 || arrowIdx < colonIdx)) {
      sepIdx = arrowIdx;
      sepLen = 2;
    } else if (colonIdx !== -1) {
      sepIdx = colonIdx;
      sepLen = 2;
    }

    if (sepIdx === -1) {
      return {
        prompts: [],
        error: `自定义提示词库第 ${i + 1} 行格式无效，请使用 JSON 或「名称 => 模板」格式`,
      };
    }

    const name = line.slice(0, sepIdx).trim();
    const template = line.slice(sepIdx + sepLen).replace(/\\n/g, "\n").trim();

    if (!name || !template) {
      return {
        prompts: [],
        error: `自定义提示词库第 ${i + 1} 行名称或模板为空`,
      };
    }

    prompts.push({ id: name, name, system: "", template });
  }

  return { prompts, error: null };
}

function findPreset(list, selector) {
  const key = selector.toLowerCase();
  return (
    list.find(
      (item) =>
        item.id.toLowerCase() === key || item.name.toLowerCase() === key
    ) || null
  );
}

/**
 * Resolve final { system, user, presetId, presetName } for a translation request.
 */
export function resolvePrompt(config, text, fromInfo, toInfo) {
  const cfg = config || {};
  const selector = String(cfg.promptPreset ?? "hy-mt").trim() || "hy-mt";
  const vars = {
    text: String(text ?? ""),
    fromZh: fromInfo.zh,
    fromEn: fromInfo.en,
    toZh: toInfo.zh,
    toEn: toInfo.en,
  };

  if (selector.toLowerCase() === "custom") {
    const customSystem = String(cfg.customSystemPrompt ?? "").trim();
    const customTemplate = String(cfg.customPromptTemplate ?? "").trim();
    const effectiveTemplate =
      customTemplate ||
      (fromInfo.isChinese || toInfo.isChinese ? HY_MT_ZH_TEMPLATE : HY_MT_EN_TEMPLATE);

    return {
      presetId: "custom",
      presetName: "自定义提示词",
      system: customSystem ? renderTemplate(customSystem, vars) : "",
      user: renderTemplate(effectiveTemplate, vars),
    };
  }

  const { prompts: customList } = parseCustomPrompts(cfg.customPrompts);
  const preset =
    findPreset(customList, selector) ||
    findPreset(BUILTIN_PROMPTS, selector) ||
    BUILTIN_PROMPTS[0];

  let template = preset.template;
  if (preset.mode === "hy-mt-auto") {
    template = fromInfo.isChinese || toInfo.isChinese ? HY_MT_ZH_TEMPLATE : HY_MT_EN_TEMPLATE;
  }

  return {
    presetId: preset.id,
    presetName: preset.name,
    system: preset.system ? renderTemplate(preset.system, vars) : "",
    user: renderTemplate(template, vars),
  };
}
