/**
 * Language code normalization and bilingual name mapping for Manggo -> Ollama / HY-MT.
 * Supports Manggo BCP-47 tags (e.g. zh-Hans, en-US), legacy compat codes (e.g. zh, zh-TW),
 * and arbitrary custom language names (e.g. "文言文", "美式英语").
 */

const LANGUAGE_TABLE = [
  ["zh-Hans", "简体中文", "Simplified Chinese", true],
  ["zh-Hant", "繁体中文", "Traditional Chinese", true],
  ["zh-CN", "简体中文", "Simplified Chinese", true],
  ["zh-SG", "简体中文", "Simplified Chinese", true],
  ["zh-TW", "繁体中文", "Traditional Chinese", true],
  ["zh-HK", "繁体中文（香港）", "Traditional Chinese (Hong Kong)", true],
  ["zh-MO", "繁体中文（澳门）", "Traditional Chinese (Macau)", true],
  ["zh", "简体中文", "Simplified Chinese", true],
  ["yue-Hant", "粤语", "Cantonese", true],
  ["yue", "粤语", "Cantonese", true],
  ["wuu-Hans", "吴语", "Wu Chinese", true],
  ["wuu", "吴语", "Wu Chinese", true],
  ["en-US", "英语", "English", false],
  ["en-GB", "英式英语", "British English", false],
  ["en", "英语", "English", false],
  ["ja-JP", "日语", "Japanese", false],
  ["ja", "日语", "Japanese", false],
  ["ko-KR", "韩语", "Korean", false],
  ["ko", "韩语", "Korean", false],
  ["fr-FR", "法语", "French", false],
  ["fr", "法语", "French", false],
  ["de-DE", "德语", "German", false],
  ["de", "德语", "German", false],
  ["es-ES", "西班牙语", "Spanish", false],
  ["es", "西班牙语", "Spanish", false],
  ["ru-RU", "俄语", "Russian", false],
  ["ru", "俄语", "Russian", false],
  ["it-IT", "意大利语", "Italian", false],
  ["it", "意大利语", "Italian", false],
  ["pt-BR", "葡萄牙语（巴西）", "Portuguese (Brazil)", false],
  ["pt-PT", "葡萄牙语（葡萄牙）", "Portuguese (Portugal)", false],
  ["pt", "葡萄牙语", "Portuguese", false],
  ["ar-Arab", "阿拉伯语", "Arabic", false],
  ["ar", "阿拉伯语", "Arabic", false],
  ["vi-VN", "越南语", "Vietnamese", false],
  ["vi", "越南语", "Vietnamese", false],
  ["th-TH", "泰语", "Thai", false],
  ["th", "泰语", "Thai", false],
  ["nl-NL", "荷兰语", "Dutch", false],
  ["nl", "荷兰语", "Dutch", false],
  ["pl-PL", "波兰语", "Polish", false],
  ["pl", "波兰语", "Polish", false],
  ["tr-TR", "土耳其语", "Turkish", false],
  ["tr", "土耳其语", "Turkish", false],
  ["uk-UA", "乌克兰语", "Ukrainian", false],
  ["uk", "乌克兰语", "Ukrainian", false],
  ["id-ID", "印度尼西亚语", "Indonesian", false],
  ["id", "印度尼西亚语", "Indonesian", false],
  ["ms-MY", "马来语", "Malay", false],
  ["ms", "马来语", "Malay", false],
  ["hi-IN", "印地语", "Hindi", false],
  ["hi", "印地语", "Hindi", false],
  ["sv-SE", "瑞典语", "Swedish", false],
  ["sv", "瑞典语", "Swedish", false],
  ["da-DK", "丹麦语", "Danish", false],
  ["da", "丹麦语", "Danish", false],
  ["fi-FI", "芬兰语", "Finnish", false],
  ["fi", "芬兰语", "Finnish", false],
  ["nb-NO", "挪威语", "Norwegian Bokmål", false],
  ["nn-NO", "挪威尼诺斯克语", "Norwegian Nynorsk", false],
  ["no", "挪威语", "Norwegian", false],
  ["cs-CZ", "捷克语", "Czech", false],
  ["cs", "捷克语", "Czech", false],
  ["el-GR", "希腊语", "Greek", false],
  ["el", "希腊语", "Greek", false],
  ["he-IL", "希伯来语", "Hebrew", false],
  ["he", "希伯来语", "Hebrew", false],
  ["hu-HU", "匈牙利语", "Hungarian", false],
  ["hu", "匈牙利语", "Hungarian", false],
  ["ro-RO", "罗马尼亚语", "Romanian", false],
  ["ro", "罗马尼亚语", "Romanian", false],
  ["bg-BG", "保加利亚语", "Bulgarian", false],
  ["bg", "保加利亚语", "Bulgarian", false],
  ["sk-SK", "斯洛伐克语", "Slovak", false],
  ["sk", "斯洛伐克语", "Slovak", false],
  ["sl-SI", "斯洛文尼亚语", "Slovenian", false],
  ["sl", "斯洛文尼亚语", "Slovenian", false],
  ["hr-HR", "克罗地亚语", "Croatian", false],
  ["hr", "克罗地亚语", "Croatian", false],
  ["sr-Cyrl", "塞尔维亚语", "Serbian", false],
  ["sr", "塞尔维亚语", "Serbian", false],
  ["fa-IR", "波斯语", "Persian", false],
  ["fa", "波斯语", "Persian", false],
  ["ur-PK", "乌尔都语", "Urdu", false],
  ["ur", "乌尔都语", "Urdu", false],
  ["bn-BD", "孟加拉语", "Bangla", false],
  ["bn", "孟加拉语", "Bangla", false],
  ["ta-IN", "泰米尔语", "Tamil", false],
  ["ta", "泰米尔语", "Tamil", false],
  ["te-IN", "泰卢固语", "Telugu", false],
  ["te", "泰卢固语", "Telugu", false],
  ["bo-Tibt", "藏语", "Tibetan", false],
  ["bo", "藏语", "Tibetan", false],
  ["ug-CN", "维吾尔语", "Uyghur", false],
  ["ug", "维吾尔语", "Uyghur", false],
  ["km-KH", "高棉语", "Khmer", false],
  ["km", "高棉语", "Khmer", false],
  ["lo-LA", "老挝语", "Lao", false],
  ["lo", "老挝语", "Lao", false],
  ["my-MM", "缅甸语", "Burmese", false],
  ["my", "缅甸语", "Burmese", false],
  ["tl-PH", "菲律宾语", "Filipino", false],
  ["tl", "菲律宾语", "Filipino", false],
  ["ca-ES", "加泰罗尼亚语", "Catalan", false],
  ["ca", "加泰罗尼亚语", "Catalan", false],
  ["et-EE", "爱沙尼亚语", "Estonian", false],
  ["et", "爱沙尼亚语", "Estonian", false],
  ["lv-LV", "拉脱维亚语", "Latvian", false],
  ["lv", "拉脱维亚语", "Latvian", false],
  ["lt-LT", "立陶宛语", "Lithuanian", false],
  ["lt", "立陶宛语", "Lithuanian", false],
  ["is-IS", "冰岛语", "Icelandic", false],
  ["is", "冰岛语", "Icelandic", false],
  ["ka-GE", "格鲁吉亚语", "Georgian", false],
  ["ka", "格鲁吉亚语", "Georgian", false],
  ["kk-KZ", "哈萨克语", "Kazakh", false],
  ["kk", "哈萨克语", "Kazakh", false],
  ["uz-UZ", "乌兹别克语", "Uzbek", false],
  ["uz", "乌兹别克语", "Uzbek", false],
  ["mn-Cyrl", "蒙古语", "Mongolian", false],
  ["mn", "蒙古语", "Mongolian", false],
  ["eo-Latn", "世界语", "Esperanto", false],
  ["eo", "世界语", "Esperanto", false],
  ["la-VA", "拉丁语", "Latin", false],
  ["la", "拉丁语", "Latin", false],
];

const BY_CODE = new Map();
const BY_NAME = new Map();

for (const [code, zh, en, isChinese] of LANGUAGE_TABLE) {
  const entry = { code, zh, en, isChinese };
  BY_CODE.set(code.toLowerCase(), entry);
  BY_NAME.set(zh.toLowerCase(), entry);
  BY_NAME.set(en.toLowerCase(), entry);
}

const CHINESE_HINT_RE = /(中文|汉语|文言|粤语|吴语|简体|繁体|chinese|mandarin|cantonese)/i;

/**
 * Resolve a language code or custom language name into display names.
 * @param {string} raw
 * @param {{ isSource?: boolean, fallback?: string }} [opts]
 */
export function resolveLanguage(raw, { isSource = false, fallback = "zh-Hans" } = {}) {
  const cleaned = String(raw ?? "").trim();

  if (!cleaned || cleaned.toLowerCase() === "auto") {
    if (isSource) {
      return {
        code: "auto",
        zh: "原文",
        en: "the source language",
        isChinese: false,
        isAuto: true,
      };
    }
    return resolveLanguage(fallback || "zh-Hans", { isSource: false, fallback: "zh-Hans" });
  }

  const normalizedCode = cleaned.replace(/_/g, "-").toLowerCase();
  const byCode = BY_CODE.get(normalizedCode);
  if (byCode) {
    return { ...byCode, isAuto: false };
  }

  const byName = BY_NAME.get(cleaned.toLowerCase());
  if (byName) {
    return { ...byName, isAuto: false };
  }

  const prefix = normalizedCode.split("-")[0];
  const byPrefix = BY_CODE.get(prefix);
  if (byPrefix && normalizedCode.includes("-")) {
    return { ...byPrefix, code: cleaned, isAuto: false };
  }

  return {
    code: cleaned,
    zh: cleaned,
    en: cleaned,
    isChinese: CHINESE_HINT_RE.test(cleaned),
    isAuto: false,
  };
}
