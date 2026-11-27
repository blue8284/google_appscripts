
const AI_CONFIG = {
  DEFAULT_PRIORITY: ["groq-qwen", "groq-openai-120b"],
  MODELS: {
    // "gemini-pro": {
    //   name: "models/gemini-1.5-pro",
    //   url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent",
    //   provider: "google",
    //   apiKey: "AIzaSyDxYQX2b7u24jcR0lombp-WHZ7_jP8xFGU"
    // },
    // "gemini-flash": {
    //   name: "models/gemini-2.0-flash",
    //   url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent",
    //   provider: "google",
    //   apiKey: "AIzaSyDxYQX2b7u24jcR0lombp-WHZ7_jP8xFGU"
    // },
    "groq-qwen": {
      name: "qwen/qwen3.6-27b",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
      thinking: "disabled",
    },
    "groq-compound": {
      name: "groq/compound",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    },
    "groq-compound-mini": {
      name: "groq/compound-mini",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    },
    "groq-llama-8b": {
      name: "llama-3.1-8b-instant",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    },
    "groq-llama-70b": {
      name: "llama-3.3-70b-versatile",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    },
    "groq-llama-scout": {
      name: "meta-llama/llama-4-scout-17b-16e-instruct",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    },
    "groq-openai-20b": {
      name: "openai/gpt-oss-20b",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    },
    "groq-openai-120b": {
      name: "openai/gpt-oss-120b",
      url: "https://api.groq.com/openai/v1/chat/completions",
      provider: "groq",
      apiKey: GROQ_API_KEY,
    }
  }
}
;

/**
 * Gọi AI linh hoạt (Gemini/Groq)
 * @param {string} prompt - Nội dung yêu cầu
 * @param {string} [modelKey] - (Optional) Key model trong AI_CONFIG
 * @param {string} [systemRole] - (Optional) Chỉ dẫn hệ thống
 */

const SKILL_JSON_FILE_ID = "1y09Qk9IiwAspgkDjnFxh0h3gL15vt0ka";

// ---------- Load mapping ----------
function getSkillMapping() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get("skill_map_v1");
  if (cached) return JSON.parse(cached);

  const content = DriveApp.getFileById(SKILL_JSON_FILE_ID)
                           .getBlob().getDataAsString();
  cache.put("skill_map_v1", content, 600);
  return JSON.parse(content);
}

function clearSkillCache() {
  CacheService.getScriptCache().remove("skill_map_v1");
}

// ---------- Guardrails ----------
function applyGuardrails(text, rules) {
  if (!text) return "[Không có phản hồi]";
  if (!rules) return text.trim();          // fallback: không có guardrails

  // Strip markdown nếu Telegram dùng plain text mode
  if (rules.strip_markdown) {
    text = text
      .replace(/\*\*(.*?)\*\*/g, "$1")   // bold
      .replace(/\*(.*?)\*/g, "$1")        // italic
      .replace(/`{1,3}[^`]*`{1,3}/g, "") // code block
      .replace(/#{1,6}\s/g, "")           // heading
      .replace(/^\s*[-*]\s/gm, "• ");     // bullet → •
  }

  // Chặn từ nhạy cảm nếu có config
  if (rules.block_if_contains?.length) {
    const lower = text.toLowerCase();
    const hit = rules.block_if_contains.find(w => lower.includes(w.toLowerCase()));
    if (hit) return "[Nội dung không phù hợp]";
  }

  // Cắt nếu quá dài
  if (rules.max_chars && text.length > rules.max_chars) {
    text = text.slice(0, rules.max_chars) + "…";
  }

  return text.trim();
}

// ---------- Classifier ----------
function getAiIntent(messageContent, mapping) {
  const cfg = mapping.classifier;
  const validList = cfg.valid_intents.join(", ");

  const prompt = `Phân loại ý định của tin nhắn sau vào đúng một trong: [${validList}].
Tin nhắn: "${messageContent}"
Chỉ trả về duy nhất mã nhóm, không giải thích.`;

  const raw = callAI(prompt, cfg.model_key);
  const intent = (raw || "").trim().toUpperCase();
  return cfg.valid_intents.includes(intent) ? intent : "_default";
}

// ---------- callAI có fallback ----------
function callAIWithFallback(prompt, skill, systemPrompt) {
  const mk = skill ? skill.model_key      : AI_CONFIG.DEFAULT_PRIORITY[0];
  const fb = skill ? skill.fallback_model : AI_CONFIG.DEFAULT_PRIORITY[1];
  const tp = skill ? skill.temperature    : undefined;
  const mx = skill ? skill.max_tokens     : undefined;
  try {
    const res = callAI(prompt, mk, systemPrompt, tp, mx);
    if (res && res.trim().length > 0) return res;
    throw new Error("Empty response");
  } catch (e) {
    Logger.log(`Primary model failed (${mk}): ${e.message} — trying fallback`);
    return callAI(prompt, fb, systemPrompt, tp, mx);
  }
}

// ---------- Handler chính ----------
function handleMessage(messageContent) {
  const mapping = getSkillMapping();
  const intent   = getAiIntent(messageContent, mapping);
  const skill    = mapping.intents[intent] || mapping.intents["_default"];

  Logger.log(`Intent: ${intent} | Model: ${skill.model_key}`);

  const raw      = callAIWithFallback(messageContent, skill, skill.system_prompt);
  const response = applyGuardrails(raw, skill.guardrails);

  return { intent, model: skill.model_key, response };
}

// ---------- Update callAI để nhận thêm params ----------
function callAI(prompt, modelKey, systemPrompt, temperature, maxTokens) {
  const systemRole  = systemPrompt || "Bạn là trợ lý ảo thông minh.";
  const selectedKey = modelKey || AI_CONFIG.DEFAULT_PRIORITY[0];
  const config      = AI_CONFIG.MODELS[selectedKey];
  if (!config) throw new Error("Model key không tồn tại: " + selectedKey);

  if (config.provider === "google") {
    const endpoint = `${config.url}?key=${config.apiKey}`;
    const payload  = {
      systemInstruction: { parts: [{ text: systemRole }] },
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: temperature ?? 0.6,
        maxOutputTokens: maxTokens ?? 1000
      }
    };
    return fetchAndParse(endpoint, payload, "google");
  }

  if (config.provider === "groq") {
    const headers = { "Authorization": "Bearer " + config.apiKey };
    const payload = {
      model: config.name,
      messages: [
        { role: "system", content: systemRole },
        { role: "user",   content: prompt }
      ],
      temperature:           temperature ?? 0.6,
      max_completion_tokens: maxTokens   ?? 1000,
      top_p: 0.95,
      stop: null,
      // thinking:{ type: "enabled" }
    };
      // Chỉ thêm thinking nếu model support
    // if (config.thinking === "enabled") {
    //   payload.thinking = { type: "enabled" };
    // } else if (config.thinking === "disabled") {
    //   payload.thinking = { type: "disabled" };
    // }
    return fetchAndParse(config.url, payload, "groq", headers);
  }
}

function fetchAndParse(url, payload, provider, headers = {}) {
  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    headers: headers,
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(url, options);
  const raw = response.getContentText();
  const data = JSON.parse(raw);

  // Log lỗi từ API nếu có
  if (data.error) return "Error: " + (data.error.message || JSON.stringify(data.error));

  let text = "";
  if (provider === "google") text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  if (provider === "groq")   text = data.choices?.[0]?.message?.content || "";

  // Strip Qwen3 think tags
  text = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();

  if (!text) {
    Logger.log("fetchAndParse empty text | raw: " + raw.substring(0, 300));
    return "Error: Empty response";
  }

  return text;
}
