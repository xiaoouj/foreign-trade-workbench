(function () {
  "use strict";

  const LANGS = {
    zh: "中文",
    en: "英语",
    nl: "荷兰语",
    es: "西班牙语",
    pt: "葡萄牙语",
    fr: "法语",
    de: "德语",
    ru: "俄语",
    ar: "阿拉伯语",
    ja: "日语",
    ko: "韩语"
  };

  const MAGPIE_DEFAULT_ENDPOINT = "http://127.0.0.1:3425/v1/chat/completions";
  const MAGPIE_DEFAULT_KEY = "magpie-wa-translate";

  const DEFAULT_SETTINGS = {
    preset: "deepseek",
    apiBaseUrl: "https://api.deepseek.com/v1/chat/completions",
    model: "deepseek-chat",
    apiKey: "",
    businessContext: "",
    incomingLanguage: "zh",
    outgoingLanguage: "en"
  };

  const MAX_MESSAGES_PER_CHAT = 80;
  const inflight = new Map();

  const isValidLang = (t) => typeof t === "string" && Object.hasOwn(LANGS, t);
  const isValidDir = (t) =>
    typeof t === "string" &&
    (t === "en-zh" || (t.split("-").length === 2 && /^(zh|auto)-/.test(t) && isValidLang(t.split("-")[1])));

  function normalizeEndpoint(raw) {
    const url = (raw || "").trim().replace(/\/+$/, "");
    if (!url) return "";
    if (/\/chat\/completions$/i.test(url)) return url;
    if (/\/v1$/i.test(url) || /\/compatible-mode\/v1$/i.test(url)) return url + "/chat/completions";
    // Bare host such as http://127.0.0.1:3425 -> assume the common /v1 path.
    if (/^https?:\/\/[^/]+$/i.test(url)) return url + "/v1/chat/completions";
    return url;
  }

  function isLocalEndpoint(url) {
    return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url);
  }

  function isMagpieEndpoint(url) {
    return /^http:\/\/(127\.0\.0\.1|localhost):3425(\/|$)/i.test((url || "").trim());
  }

  // Magpie accepts any key; use a stable app id so usage is attributed nicely.
  function authKey(settings) {
    if (settings.apiKey) return settings.apiKey;
    if (isMagpieEndpoint(settings.apiBaseUrl)) return MAGPIE_DEFAULT_KEY;
    return "";
  }

  function deriveModelsEndpoint(raw) {
    let url = normalizeEndpoint(raw);
    if (!url) return "";
    if (/\/chat\/completions$/i.test(url)) url = url.slice(0, -"/chat/completions".length);
    return url.replace(/\/+$/, "") + "/models";
  }

  async function listModels(settings, signal) {
    const endpoint = deriveModelsEndpoint(settings.apiBaseUrl);
    if (!endpoint) throw new Error("请先填写 API 地址");
    const headers = {};
    const key = authKey(settings);
    if (key) headers.Authorization = "Bearer " + key;
    const res = await fetch(endpoint, {
      method: "GET",
      headers,
      signal,
      credentials: "omit",
      cache: "no-store"
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error("API Key 无效或无权限 (" + res.status + ")");
      if (res.status === 404) throw new Error("模型列表接口不存在，请手动填写模型名称 (404)");
      throw new Error("获取模型列表失败 (" + res.status + ")");
    }
    const data = await res.json();
    const arr = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
    return arr
      .map((m) => (typeof m === "string" ? { id: m, display_name: m } : { id: m?.id, display_name: m?.display_name || m?.id }))
      .filter((m) => typeof m.id === "string" && m.id);
  }

  async function resolveModel(settings, signal) {
    if (typeof settings.model === "string" && settings.model.trim()) return settings.model.trim();
    const models = await listModels(settings, signal);
    if (!models.length) throw new Error("未获取到可用模型，请手动填写模型名称");
    return models[0].id;
  }

  async function getSettings() {
    const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
    const preset = typeof stored.preset === "string" ? stored.preset : DEFAULT_SETTINGS.preset;
    const defaultEndpoint = preset === "magpie" ? MAGPIE_DEFAULT_ENDPOINT : DEFAULT_SETTINGS.apiBaseUrl;
    const defaultModel = preset === "deepseek" ? "deepseek-chat" : "";
    return {
      preset,
      apiBaseUrl: typeof stored.apiBaseUrl === "string" && stored.apiBaseUrl.trim()
        ? stored.apiBaseUrl.trim()
        : defaultEndpoint,
      model: typeof stored.model === "string" && stored.model.trim()
        ? stored.model.trim()
        : defaultModel,
      apiKey: typeof stored.apiKey === "string" ? stored.apiKey.trim() : "",
      businessContext: typeof stored.businessContext === "string" ? stored.businessContext.trim() : "",
      incomingLanguage: isValidLang(stored.incomingLanguage) ? stored.incomingLanguage : "zh",
      outgoingLanguage: isValidLang(stored.outgoingLanguage) ? stored.outgoingLanguage : "en"
    };
  }

  async function callChatCompletion({ settings, messages, temperature = 0.2, maxTokens = 800, signal }) {
    const endpoint = normalizeEndpoint(settings.apiBaseUrl);
    if (!endpoint) throw new Error("请先在插件设置中填写 API 地址");
    const local = isLocalEndpoint(endpoint);
    const key = authKey(settings);
    if (!local && !key) {
      throw new Error("请先点击右上角插件图标配置 API Key");
    }

    const headers = { "Content-Type": "application/json" };
    if (key) {
      headers.Authorization = "Bearer " + key;
    }

    const model = await resolveModel(settings, signal);

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        stream: false
      }),
      signal,
      credentials: "omit",
      cache: "no-store"
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error("API Key 无效或无权限 (" + res.status + ")");
      if (res.status === 402) throw new Error("API 余额不足 (402)");
      if (res.status === 404) throw new Error("接口地址或模型名错误 (404)");
      if (res.status === 429) throw new Error("请求过于频繁，请稍后重试 (429)");
      throw new Error("模型接口暂不可用 (" + res.status + ")");
    }

    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("模型返回格式异常");
    }
    return content.trim();
  }

  function buildTranslateMessages(text, direction) {
    const [srcCode, tgtCode] = direction.split("-");
    const targetName = LANGS[tgtCode] || "中文";
    const sourceHint = srcCode === "zh" ? "中文" : "原文";
    return [
      {
        role: "system",
        content:
          `你是一名专业的外贸商务翻译助手。请将用户的${sourceHint}消息自然、地道、简洁地翻译为${targetName}。` +
          "要求：1. 保留原有语气、数字、型号、货币符号和换行；2. 符合外贸 WhatsApp 日常商务沟通习惯；3. 只输出译文正文，不要加任何解释、引号或前缀。"
      },
      { role: "user", content: text }
    ];
  }

  function extractJsonPayload(raw) {
    const trimmed = raw.trim();
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced ? fenced[1].trim() : trimmed;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    return JSON.parse(candidate);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const isExtPage = sender.url?.startsWith("chrome-extension://");
    const isWhatsApp = !!sender.tab?.id && sender.url?.startsWith("https://web.whatsapp.com/");
    if (!isExtPage && !isWhatsApp) return;

    if (msg?.type === "wa-test-connection") {
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
          const settings = {
            ...(await getSettings()),
            ...(msg.override || {})
          };
          const out = await callChatCompletion({
            settings,
            messages: buildTranslateMessages("你好，请问这款产品的起订量是多少？", "zh-en"),
            temperature: 0.1,
            maxTokens: 120,
            signal: controller.signal
          });
          sendResponse({ ok: true, sample: out });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : "连接测试失败" });
        } finally {
          clearTimeout(timer);
        }
      })();
      return true;
    }

    if (msg?.type === "wa-list-models") {
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
          const settings = {
            ...(await getSettings()),
            ...(msg.override || {})
          };
          const models = await listModels(settings, controller.signal);
          sendResponse({ ok: true, models });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : "获取模型列表失败" });
        } finally {
          clearTimeout(timer);
        }
      })();
      return true;
    }

    if (!isWhatsApp) return;

    if (msg?.type === "wa-config") {
      getSettings().then((s) => {
        sendResponse({
          configured: !!s.apiKey || isLocalEndpoint(normalizeEndpoint(s.apiBaseUrl)),
          incomingLanguage: s.incomingLanguage,
          outgoingLanguage: s.outgoingLanguage
        });
      });
      return true;
    }

    if (msg?.type === "wa-languages" && isValidLang(msg.incomingLanguage) && isValidLang(msg.outgoingLanguage)) {
      chrome.storage.local
        .set({ incomingLanguage: msg.incomingLanguage, outgoingLanguage: msg.outgoingLanguage })
        .then(() => sendResponse({ ok: true }));
      return true;
    }

    if (msg?.type === "wa-memory-get" && typeof msg.chatKey === "string" && msg.chatKey) {
      chrome.storage.local.get(["memoryEnabledChats"]).then(({ memoryEnabledChats }) => {
        const map = memoryEnabledChats && typeof memoryEnabledChats === "object" ? memoryEnabledChats : {};
        sendResponse({ enabled: !!map[msg.chatKey] });
      });
      return true;
    }

    if (
      msg?.type === "wa-memory-set" &&
      typeof msg.chatKey === "string" &&
      msg.chatKey &&
      typeof msg.enabled === "boolean"
    ) {
      chrome.storage.local.get(["memoryEnabledChats"]).then(({ memoryEnabledChats }) => {
        const map = memoryEnabledChats && typeof memoryEnabledChats === "object" ? { ...memoryEnabledChats } : {};
        if (msg.enabled) {
          map[msg.chatKey] = {
            chatName: typeof msg.chatName === "string" ? msg.chatName : "",
            updatedAt: Date.now()
          };
        } else {
          delete map[msg.chatKey];
        }
        return chrome.storage.local.set({ memoryEnabledChats: map }).then(() => {
          sendResponse({ ok: true, enabled: msg.enabled });
        });
      });
      return true;
    }

    // Pure local memory ingestion (stored in chrome.storage.local per chat)
    if (
      msg?.type === "wa-memory-ingest" &&
      typeof msg.chatId === "string" &&
      msg.chatId &&
      Array.isArray(msg.messages) &&
      msg.messages.length > 0
    ) {
      (async () => {
        try {
          const { localChatMemories } = await chrome.storage.local.get(["localChatMemories"]);
          const all = localChatMemories && typeof localChatMemories === "object" ? { ...localChatMemories } : {};
          const existing = all[msg.chatId] && typeof all[msg.chatId] === "object"
            ? {
                chatName: all[msg.chatId].chatName || "",
                updatedAt: all[msg.chatId].updatedAt || Date.now(),
                messages: Array.isArray(all[msg.chatId].messages) ? [...all[msg.chatId].messages] : []
              }
            : { chatName: "", updatedAt: Date.now(), messages: [] };

          if (typeof msg.chatName === "string" && msg.chatName) {
            existing.chatName = msg.chatName;
          }

          const byId = new Map(existing.messages.map((m) => [m.msgId, m]));
          let added = 0;
          for (const m of msg.messages) {
            if (!m || typeof m.msgId !== "string" || !m.msgId || typeof m.text !== "string" || !m.text.trim()) {
              continue;
            }
            const prev = byId.get(m.msgId);
            if (!prev) {
              const entry = {
                msgId: m.msgId,
                direction: m.direction === "out" ? "out" : "in",
                sender: typeof m.sender === "string" ? m.sender : "",
                timestamp: typeof m.timestamp === "string" ? m.timestamp : "",
                text: m.text.trim().slice(0, 1200),
                translation: typeof m.translation === "string" ? m.translation.trim().slice(0, 1200) : ""
              };
              existing.messages.push(entry);
              byId.set(m.msgId, entry);
              added++;
            } else if (m.translation && !prev.translation) {
              prev.translation = m.translation.trim().slice(0, 1200);
            }
          }

          if (existing.messages.length > MAX_MESSAGES_PER_CHAT) {
            existing.messages = existing.messages.slice(-MAX_MESSAGES_PER_CHAT);
          }
          existing.updatedAt = Date.now();
          all[msg.chatId] = existing;

          await chrome.storage.local.set({ localChatMemories: all });
          sendResponse({ ok: true, syncedCount: added });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : "本地记忆保存失败" });
        }
      })();
      return true;
    }

    // AI Reply Suggestions powered by user's own API + local chat memory
    if (msg?.type === "wa-memory-suggest" && typeof msg.chatId === "string" && msg.chatId) {
      (async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        try {
          const settings = await getSettings();
          const { localChatMemories, memoryEnabledChats } = await chrome.storage.local.get([
            "localChatMemories",
            "memoryEnabledChats"
          ]);

          const isMemEnabled = !!(memoryEnabledChats && memoryEnabledChats[msg.chatId]);
          const storedChat = isMemEnabled && localChatMemories ? localChatMemories[msg.chatId] : null;
          const storedMsgs = Array.isArray(storedChat?.messages) ? storedChat.messages : [];
          const recentMsgs = Array.isArray(msg.recentMessages) ? msg.recentMessages : [];

          // Merge stored local memory + current screen messages (deduped by msgId)
          const mergedMap = new Map();
          for (const m of storedMsgs.slice(-30)) {
            if (m?.msgId) mergedMap.set(m.msgId, m);
          }
          for (const m of recentMsgs.slice(-15)) {
            if (m?.msgId) mergedMap.set(m.msgId, m);
          }
          const conversation = [...mergedMap.values()].slice(-30);
          const hasMemory = isMemEnabled && storedMsgs.length > 0;

          const targetCode = isValidLang(msg.targetLang) ? msg.targetLang : settings.outgoingLanguage;
          const targetName = LANGS[targetCode] || "英语";
          const chatTranscript = conversation.length
            ? conversation
                .map((m) => {
                  const role = m.direction === "out" ? "我方" : "客户";
                  const time = m.timestamp ? `[${m.timestamp}] ` : "";
                  return `${time}${role}: ${m.text}`;
                })
                .join("\n")
            : "（当前聊天窗口暂无可读历史消息）";

          const bizHint = settings.businessContext
            ? `\n【我方业务背景】\n${settings.businessContext}\n`
            : "";

          const prompt = [
            {
              role: "system",
              content:
                `你是一名经验丰富的外贸业务顾问。请根据以下 WhatsApp 客户对话记录，为我方起草 3 条不同策略的高质量回复建议（使用地道、简洁、自然的${targetName}），并附带对应的中文翻译。` +
                "必须严格返回合法的 JSON 对象，不要包含 Markdown 代码块之外的多余文字，格式如下：\n" +
                '{"suggestions":[{"label":"直接推进","text":"...","translation":"..."},{"label":"专业解答","text":"...","translation":"..."},{"label":"温和跟进","text":"...","translation":"..."}]}'
            },
            {
              role: "user",
              content:
                `【客户名称】${msg.chatName || "客户"}${bizHint}\n【对话记录】\n${chatTranscript}\n\n请生成 3 条适合直接发送给客户的${targetName}回复建议。`
            }
          ];

          const raw = await callChatCompletion({
            settings,
            messages: prompt,
            temperature: 0.5,
            maxTokens: 1200,
            signal: controller.signal
          });

          const parsed = extractJsonPayload(raw);
          const suggestions = Array.isArray(parsed?.suggestions)
            ? parsed.suggestions
                .filter((s) => s && typeof s.text === "string" && s.text.trim())
                .slice(0, 3)
                .map((s) => ({
                  label: typeof s.label === "string" && s.label.trim() ? s.label.trim() : "推荐回复",
                  text: s.text.trim(),
                  translation: typeof s.translation === "string" ? s.translation.trim() : ""
                }))
            : [];

          sendResponse({ ok: true, hasMemory, suggestions });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : "生成建议回复失败" });
        } finally {
          clearTimeout(timer);
        }
      })();
      return true;
    }

    const key = sender.tab.id + ":" + msg?.id;
    if (msg?.type === "wa-cancel") {
      inflight.get(key)?.abort();
      inflight.delete(key);
      return;
    }

    if (
      msg?.type !== "wa-translate" ||
      typeof msg.id !== "string" ||
      msg.id.length > 100 ||
      typeof msg.text !== "string" ||
      msg.text.length > 5000 ||
      !isValidDir(msg.direction)
    ) {
      return;
    }

    (async () => {
      const controller = new AbortController();
      inflight.set(key, controller);
      const timer = setTimeout(() => controller.abort(), 16000);
      try {
        const settings = await getSettings();
        const translation = await callChatCompletion({
          settings,
          messages: buildTranslateMessages(msg.text, msg.direction),
          temperature: 0.15,
          maxTokens: 1200,
          signal: controller.signal
        });
        sendResponse({ translation });
      } catch (err) {
        sendResponse({ error: err instanceof Error ? err.message : "翻译失败" });
      } finally {
        clearTimeout(timer);
        inflight.delete(key);
      }
    })();
    return true;
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    for (const [key, controller] of inflight) {
      if (key.startsWith(tabId + ":")) {
        controller.abort();
        inflight.delete(key);
      }
    }
  });
})();

/* 侧边栏 + 网页内嵌抽屉（适配 PWA / Web 应用窗口）与工作台网络代理：
   - 普通浏览器标签页点击工具栏图标优先打开原生 sidePanel；
   - Web 应用（PWA 独立窗口）不支持 sidePanel 时自动回退为网页内嵌右侧抽屉；
   - 当 sidepanel.html 嵌入在 https://web.whatsapp.com 的 iframe 中时，经由 Service Worker 代理访问
     内网工作台（本机或自定义工作台地址），避免浏览器 Mixed Content / PNA 拦截。 */
(function () {
  "use strict";

  const OWN_EXT_PREFIX = "chrome-extension://" + chrome.runtime.id + "/";

  function configureActionBehavior() {
    if (!chrome.sidePanel || !chrome.sidePanel.setPanelBehavior) return;
    const hasOpen = typeof chrome.sidePanel.open === "function";
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: !hasOpen })
      .catch(() => {});
  }
  configureActionBehavior();
  if (chrome.runtime && chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(configureActionBehavior);
  }
  if (chrome.runtime && chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(configureActionBehavior);
  }

  if (chrome.action && chrome.action.onClicked) {
    chrome.action.onClicked.addListener((tab) => {
      if (!tab || typeof tab.id !== "number") return;
      if (chrome.sidePanel && typeof chrome.sidePanel.open === "function") {
        chrome.sidePanel.open({ tabId: tab.id }).catch(() => {
          chrome.tabs.sendMessage(tab.id, { type: "WA_DRAWER_TOGGLE" }).catch(() => {});
        });
      } else {
        chrome.tabs.sendMessage(tab.id, { type: "WA_DRAWER_TOGGLE" }).catch(() => {});
      }
    });
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string") return;
    if (!sender.url || !sender.url.startsWith(OWN_EXT_PREFIX)) return;

    if (msg.type === "WB_PROBE" && typeof msg.url === "string") {
      (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Number(msg.timeoutMs) || 1500);
        try {
          const res = await fetch(msg.url.replace(/\/+$/, "") + "/api/version", {
            method: "GET",
            signal: ctrl.signal,
            cache: "no-store"
          });
          sendResponse({ ok: res.ok });
        } catch {
          sendResponse({ ok: false });
        } finally {
          clearTimeout(timer);
        }
      })();
      return true;
    }

    if (msg.type === "WB_FETCH" && typeof msg.url === "string") {
      (async () => {
        try {
          const res = await fetch(msg.url, {
            method: msg.method || "GET",
            headers: msg.headers || {},
            credentials: "include",
            body: msg.body === undefined ? undefined : msg.body
          });
          let json = null;
          try { json = await res.json(); } catch {}
          if (!res.ok) {
            sendResponse({
              ok: false,
              status: res.status,
              data: json,
              error: (json && json.error) || "HTTP " + res.status
            });
          } else {
            sendResponse({ ok: true, status: res.status, data: json });
          }
        } catch (err) {
          sendResponse({
            ok: false,
            networkError: true,
            error: err instanceof Error ? err.message : "网络请求失败"
          });
        }
      })();
      return true;
    }

    if (msg.type === "WB_OPEN_OPTIONS") {
      try {
        chrome.runtime.openOptionsPage(() => {
          if (chrome.runtime.lastError) {
            chrome.tabs.create({ url: chrome.runtime.getURL("options.html") }).catch(() => {});
          }
        });
      } catch {
        chrome.tabs.create({ url: chrome.runtime.getURL("options.html") }).catch(() => {});
      }
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === "WB_OPEN_TAB" && typeof msg.url === "string" && /^https?:\/\//i.test(msg.url)) {
      chrome.tabs.create({ url: msg.url }).then(
        () => sendResponse({ ok: true }),
        (err) => sendResponse({ ok: false, error: String(err) })
      );
      return true;
    }
  });
})();
