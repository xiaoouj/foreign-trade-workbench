(function () {
  "use strict";

  const PRESETS = {
    magpie: {
      apiBaseUrl: "http://127.0.0.1:3425/v1",
      model: ""
    },
    deepseek: {
      apiBaseUrl: "https://api.deepseek.com/v1/chat/completions",
      model: "deepseek-chat"
    },
    custom: {
      apiBaseUrl: "",
      model: ""
    }
  };

  const presetEl = document.getElementById("preset");
  const apiBaseUrlEl = document.getElementById("apiBaseUrl");
  const modelEl = document.getElementById("model");
  const modelListEl = document.getElementById("modelOptions");
  const refreshModelsBtn = document.getElementById("refreshModelsBtn");
  const apiKeyEl = document.getElementById("apiKey");
  const businessContextEl = document.getElementById("businessContext");
  const saveBtn = document.getElementById("saveBtn");
  const testBtn = document.getElementById("testBtn");
  const statusEl = document.getElementById("status");
  const memCountEl = document.getElementById("memCount");
  const exportMemBtn = document.getElementById("exportMemBtn");
  const clearMemBtn = document.getElementById("clearMemBtn");

  function setStatus(msg, isError = false) {
    statusEl.textContent = msg;
    statusEl.classList.toggle("err", isError);
  }

  async function refreshMemoryCount() {
    const { localChatMemories } = await chrome.storage.local.get(["localChatMemories"]);
    const count = localChatMemories && typeof localChatMemories === "object"
      ? Object.keys(localChatMemories).length
      : 0;
    memCountEl.textContent = count + " 个会话";
  }

  async function load() {
    const stored = await chrome.storage.local.get([
      "preset",
      "apiBaseUrl",
      "model",
      "apiKey",
      "businessContext"
    ]);
    const preset = stored.preset && PRESETS[stored.preset] ? stored.preset : "magpie";
    const p = PRESETS[preset];
    presetEl.value = preset;
    apiBaseUrlEl.value = stored.apiBaseUrl || p.apiBaseUrl;
    modelEl.value = stored.model || p.model;
    apiKeyEl.value = stored.apiKey || "";
    businessContextEl.value = stored.businessContext || "";
    await refreshMemoryCount();
    if (preset === "magpie") refreshModels(true);
  }

  presetEl.addEventListener("change", () => {
    const key = presetEl.value;
    const p = PRESETS[key];
    if (!p) return;
    if (key === "custom") {
      // 切换到自定义时，清掉其他预设的默认值，方便直接输入
      const cur = apiBaseUrlEl.value.trim();
      if (!cur || Object.values(PRESETS).some((x) => x.apiBaseUrl && x.apiBaseUrl === cur)) {
        apiBaseUrlEl.value = "";
      }
      const curModel = modelEl.value.trim();
      if (Object.values(PRESETS).some((x) => x.model && x.model === curModel)) {
        modelEl.value = "";
      }
    } else {
      apiBaseUrlEl.value = p.apiBaseUrl;
      modelEl.value = p.model;
    }
    if (key === "magpie") refreshModels(true);
  });

  function collectForm() {
    return {
      preset: presetEl.value,
      apiBaseUrl: apiBaseUrlEl.value.trim(),
      model: modelEl.value.trim(),
      apiKey: apiKeyEl.value.trim(),
      businessContext: businessContextEl.value.trim()
    };
  }

  async function refreshModels(silent) {
    const form = collectForm();
    if (!form.apiBaseUrl) {
      if (!silent) setStatus("请先填写 API 地址。", true);
      return;
    }
    refreshModelsBtn.disabled = true;
    if (!silent) setStatus("正在读取模型列表…");
    try {
      const res = await chrome.runtime.sendMessage({ type: "wa-list-models", override: form });
      if (!res || !res.ok) {
        if (!silent) setStatus("读取失败：" + ((res && res.error) || "未知错误"), true);
        return;
      }
      const models = Array.isArray(res.models) ? res.models : [];
      modelListEl.textContent = "";
      for (const m of models) {
        const opt = document.createElement("option");
        opt.value = m.id;
        if (m.display_name && m.display_name !== m.id) opt.label = m.display_name;
        modelListEl.append(opt);
      }
      if (!modelEl.value.trim() && models.length) modelEl.value = models[0].id;
      if (!silent) {
        setStatus(
          models.length
            ? "已读取 " + models.length + " 个模型，选择后点“仅保存”即可。"
            : "接口没有返回模型，请手动填写模型名称。"
        );
      }
    } catch {
      if (!silent) setStatus("读取失败，请确认接口地址，或 Magpie 是否正在运行。", true);
    } finally {
      refreshModelsBtn.disabled = false;
    }
  }

  saveBtn.addEventListener("click", async () => {
    const form = collectForm();
    if (!form.apiBaseUrl) {
      setStatus("请填写 API 地址。", true);
      return;
    }
    await chrome.storage.local.set(form);
    setStatus("已保存！刷新 WhatsApp Web 页面即可生效。");
  });

  testBtn.addEventListener("click", async () => {
    const form = collectForm();
    if (!form.apiBaseUrl) {
      setStatus("请先填写 API 地址。", true);
      return;
    }
    await chrome.storage.local.set(form);
    testBtn.disabled = true;
    saveBtn.disabled = true;
    setStatus("正在测试连接…");
    try {
      const res = await chrome.runtime.sendMessage({ type: "wa-test-connection", override: form });
      if (res && res.ok) {
        setStatus("连接成功！示例译文：\n" + res.sample);
      } else {
        setStatus("连接失败：" + ((res && res.error) || "请检查 API Key 与网络"), true);
      }
    } catch {
      setStatus("测试失败，请刷新扩展后重试。", true);
    } finally {
      testBtn.disabled = false;
      saveBtn.disabled = false;
    }
  });

  refreshModelsBtn.addEventListener("click", () => refreshModels(false));

  exportMemBtn.addEventListener("click", async () => {
    const { localChatMemories } = await chrome.storage.local.get(["localChatMemories"]);
    const blob = new Blob([JSON.stringify(localChatMemories || {}, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "wa-translate-local-memory.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    setStatus("已导出本地记忆 JSON 文件。");
  });

  clearMemBtn.addEventListener("click", async () => {
    await chrome.storage.local.remove(["localChatMemories", "memoryEnabledChats"]);
    await refreshMemoryCount();
    setStatus("已清空全部本地记忆与开关记录。");
  });

  load();
})();
