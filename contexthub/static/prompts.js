"use strict";

const promptLibrary = { request: 0, tag: "" };
function isPrompt(data) {
  return data?.library_source?.kind === "contexthub_prompt_v1";
}
function parsePromptTags(value) {
  return value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean);
}
function promptTags(tags, filter = false) {
  const box = node("div", "platform-badges");
  for (const tag of tags) {
    box.append(filter ? action(tag, "platform-badge", () => {
      promptLibrary.tag = tag;
      perform(loadPrompts);
    }) : node("span", "platform-badge", tag));
  }
  return box;
}
function resetPromptLibrary() {
  resetEvaluation();
  promptLibrary.request++;
  promptLibrary.tag = "";
  $("prompt-filters").reset();
  $("prompt-list").replaceChildren();
  $("prompt-workbench").replaceChildren();
  $("prompt-form").reset();
  $("draft-prompt-content").value = $("draft-prompt-tags").value = "";
}
function starButton(pack) {
  const button = action("", "button button-small prompt-favorite", () => perform(async () => {
    if (!state.user) { openAuth("star"); state.authIntent.starId = pack.id; return; }
    button.disabled = true;
    try { await toggleStar(pack.id, !pack.starred); }
    finally { button.disabled = false; }
  }));
  button.append(uiIcon("star"), (pack.starred ? "已收藏 " : "收藏 ") + (pack.stars || 0));
  button.setAttribute("aria-pressed", String(Boolean(pack.starred)));
  return button;
}
async function toggleStar(id, starred) {
  const owner = state.user.id;
  const result = await api("/api/packages/" + encodeURIComponent(id) + "/star", { method: "POST", json: { starred } });
  if (owner !== state.user?.id) return;
  if (state.view === "prompts") return loadPrompts();
  if (state.view === "reader" && state.reader?.id === id && isPrompt(state.reader)) {
    Object.assign(state.reader, result);
    $("prompt-star").replaceChildren(starButton(state.reader));
  }
}

async function loadPrompts() {
  const request = ++promptLibrary.request;
  const list = $("prompt-list");
  const q = $("prompt-search").value.trim(), scope = $("prompt-scope").value, tag = promptLibrary.tag;
  const sort = $("prompt-sort").value;
  const params = new URLSearchParams({ kind: "prompt", q, tag, sort });
  if (scope === "1") params.set("mine", "1");
  if (scope === "starred") params.set("starred", "1");
  $("prompt-order").textContent = $("prompt-sort").selectedOptions[0].textContent;
  $("prompt-ranking").hidden = sort !== "hot";
  $("prompt-tag-filter").hidden = !tag;
  $("prompt-tag-filter").textContent = tag + "  ×";
  $("prompt-count").textContent = "…";
  list.replaceChildren();
  const { packages } = await api("/api/packages?" + params);
  if (request !== promptLibrary.request || state.view !== "prompts") return;
  $("prompt-count").textContent = packages.length === 200 ? "最近 200 条" : packages.length;
  if (!packages.length) {
    const filtered = q || tag || scope !== "0" || sort !== "recent";
    if (!filtered) {
      showPromptStarters(list);
      return;
    }
    empty(list, sort === "hot" ? "暂无符合条件的热门提示词" : scope === "starred" ? "没有匹配的收藏" : "没有匹配的提示词",
      "试试其他关键词，或清空筛选条件。", "清空筛选", () => {
        promptLibrary.tag = ""; $("prompt-filters").reset(); perform(loadPrompts);
      });
    return;
  }
  for (const [index, pack] of packages.entries()) {
    const card = node("article", "prompt-card");
    const header = node("div", "prompt-row");
    const privatePrompt = pack.visibility === "private";
    if (sort === "hot") header.append(node("span", "prompt-rank", "#" + (index + 1) + " · 本周 +" + pack.weekly_stars));
    header.append(node("span", "prompt-owner", pack.author),
      node("span", privatePrompt ? "visibility-badge private" : "visibility-badge", privatePrompt ? "私有" : "公开"), starButton(pack));
    const title = node("h3");
    title.append(action(pack.title, "card-title", () => perform(() => loadPackage(pack.id))));
    card.append(header, title);
    if (pack.description) card.append(node("p", "prompt-description", pack.description));
    const excerpt = node("pre", "prompt-excerpt");
    const parts = pack.prompt.excerpt.split(/(\{\{[^{}\n]{1,80}\}\})/g);
    parts.forEach((part, i) => excerpt.append(i % 2 ? node("mark", "", part) : part));
    card.append(excerpt, promptTags(pack.prompt.tags, true));
    const footer = node("div", "prompt-row");
    footer.append(node("span", "subtle", "v" + pack.version_count + " · " + formatDate(pack.updated_at)),
      action("使用模板 →", "text-button", () => perform(() => loadPackage(pack.id, pack.head_version_id))));
    card.append(footer);
    list.append(card);
  }
}

const promptExamples = {
  review: {
    title: "审查代码变更", tags: "代码审查，质量",
    content: "请审查下面的 {{语言}} 代码变更，重点检查 {{关注点}}。\n按严重程度列出问题，每项给出位置、触发条件、实际影响和最小修复建议。标记需要验证的推测。如果没有发现问题，请说明还缺哪些测试。\n\n{{代码变更}}"
  },
  debug: {
    title: "定位故障原因", tags: "调试，故障排查",
    content: "运行环境：{{环境}}\n预期行为：{{预期}}\n实际现象和日志：\n{{现象}}\n\n先归纳已知事实，再按可能性排序列出原因。为每个原因提供最小验证步骤和判断依据。信息不足时，先询问最关键的缺失信息。"
  },
  test: {
    title: "补充回归测试", tags: "测试，回归",
    content: "请使用 {{测试框架}} 为下面的代码补充测试。\n先列出正常流程、边界值和异常输入的预期结果，再给出可运行的测试及执行命令。沿用现有接口，避免依赖真实网络或外部服务。\n\n{{待测代码}}"
  }
};
function showPromptStarters(list) {
  $("prompt-order").textContent = "从模板开始";
  $("prompt-count").textContent = "";
  const starters = [
    ["review", "code", "检查代码变更，按严重程度列出问题和修复建议。"],
    ["debug", "debug", "结合运行环境和日志，定位原因并验证。"],
    ["test", "test", "生成覆盖正常、边界和异常情况的测试。"],
  ];
  for (const [key, icon, summary] of starters) {
    const card = action("", "starter-card", () => openPrompt("", key));
    card.dataset.starter = key;
    const symbol = node("span", "card-icon");
    symbol.append(uiIcon(icon));
    const link = node("span", "starter-link", "使用模板");
    link.append(uiIcon("arrow"));
    card.append(symbol, node("strong", "", promptExamples[key].title), node("span", "starter-summary", summary), link);
    list.append(card);
  }
  list.append(node("p", "starter-hint", "也可以在对话中选择「存为提示词」，保存常用指令。"));
}
function applyPromptExample(key) {
  const example = promptExamples[key];
  if (["title", "content", "tags"].some(field => $("prompt-" + field).value.trim())
    && !window.confirm("用示例替换当前标题、正文和标签？")) return;
  for (const [field, value] of Object.entries(example)) $("prompt-" + field).value = value;
  $("prompt-content").focus();
}

function openPrompt(content = "", example = null) {
  if (!state.user) {
    openAuth("prompt");
    state.authIntent.promptContent = content;
    state.authIntent.example = example;
    return;
  }
  $("prompt-form").reset();
  $("prompt-error").hidden = true;
  $("prompt-heading").textContent = content ? "存为提示词" : "新建提示词";
  $("prompt-examples").hidden = Boolean(content);
  $("prompt-content").value = content;
  $("prompt-hint").textContent = content
    ? "仅复制这条消息的正文。请先检查并编辑，再保存到自己的提示词库。"
    : "新建仓库默认仅自己可见。保存后可在设置中公开分享。";
  $("prompt-dialog").showModal();
  if (example) applyPromptExample(example);
}
async function createPrompt(event) {
  event.preventDefault();
  const dialog = $("prompt-dialog");
  if (dialog.inert) return;
  $("prompt-error").hidden = true;
  const json = { title: $("prompt-title").value.trim(), description: $("prompt-description").value.trim(),
    content: $("prompt-content").value, tags: parsePromptTags($("prompt-tags").value) };
  dialog.inert = true;
  try {
    await busy($("create-prompt"), "正在保存…", async () => {
      const data = await api("/api/prompts", { method: "POST", json });
      dialog.close();
      $("prompt-form").reset();
      openReader({ ...data, kind: "hub" });
      showStatus("已保存到私有提示词库。可填写变量试用，或编辑并提交下一版。");
    });
  } catch (error) { inlineError("prompt-error", error); }
  finally { dialog.inert = false; }
}

// Treat both template and values as literal text. Never expand nested inputs.
function renderPromptWorkbench(template, preserveInputs = false) {
  const panel = $("prompt-workbench");
  const previous = new Map();
  if (preserveInputs) {
    for (const field of panel.querySelectorAll("textarea")) previous.set(field.dataset.variable, field.value);
  }
  const pattern = /\{\{[ \t]*([\p{L}_][\p{L}\p{N}_.-]{0,63})[ \t]*\}\}/gu;
  const names = new Map();
  for (const [, name] of template.matchAll(pattern)) {
    names.set(name, (names.get(name) || 0) + 1);
    if (names.size > 32) break;
  }
  const fields = node("div", "prompt-variables");
  const output = node("pre", "prompt-output");
  const status = node("p", "field-help");
  status.setAttribute("role", "status");
  const inputs = new Map();
  const copy = action("复制提示词", "button button-primary", async () => {
    try { await copyText(output.textContent); status.textContent = "已复制到剪贴板。"; }
    catch (error) { status.textContent = errorMessage(error); }
  });
  copy.id = "copy-prompt";
  const heading = node("div", "prompt-row");
  heading.append(node("h2", "", names.size ? "填写变量" : "提示词正文"),
    action("复制原文", "button button-small", async () => {
      try { await copyText(template); status.textContent = "已复制模板原文。"; }
      catch (error) { status.textContent = errorMessage(error); }
    }));
  panel.replaceChildren(heading);
  if (names.size > 32) {
    panel.append(node("p", "notice warning", "试填最多支持 32 个不同变量。可复制原文或减少变量。"),
      node("pre", "prompt-output", template), status);
    return;
  }
  function preview() {
    let length = template.length, missing = 0;
    for (const [name, input] of inputs) {
      if (!input.value.trim()) missing++;
      length += input.value.length * names.get(name);
    }
    const large = length > 1000000;
    copy.disabled = large || missing > 0 || !template.trim();
    status.textContent = large ? "展开后内容过长，请缩短变量值。" : missing ? "还需填写 " + missing + " 个变量" : "";
    output.textContent = large ? "" : template.replace(pattern, (token, name) => {
      const value = inputs.get(name).value;
      return value.trim() ? value : token;
    });
  }
  if (names.size) {
    const form = node("div", "prompt-inputs");
    form.append(heading, node("p", "subtle", "试填内容仅在本页使用，不上传、不写入版本。"), fields);
    panel.append(form);
    for (const name of names.keys()) {
      const label = node("label", "field-label", name);
      const input = node("textarea", "text-input");
      input.dataset.variable = name;
      input.value = previous.get(name) || "";
      input.placeholder = "填写" + name;
      input.rows = 2; input.maxLength = 100000; input.autocomplete = "off"; input.spellcheck = false;
      input.addEventListener("input", preview);
      label.append(input); fields.append(label); inputs.set(name, input);
    }
  } else heading.lastChild.remove();
  const result = node("div", "prompt-preview");
  result.append(names.size ? node("h2", "", "实时预览") : heading);
  const footer = node("div", "prompt-row");
  footer.append(status);
  if (state.reader.kind === "hub") {
    footer.append(action("对比模型", "button button-secondary", () => openEvaluation(copy.disabled ? "" : output.textContent)));
  }
  footer.append(copy);
  result.append(output, footer);
  panel.append(result);
  preview();
}

// Highlight changed words and whole placeholders. Bound the LCS table for large pastes.
function promptDiff(before, after) {
  const sides = diffSides(before, after, true);
  if (!before || !after || before.content === after.content) return sides;
  const tokens = text => text.match(/\{\{[^{}\n]{1,80}\}\}|[a-zA-Z0-9_]+|\s+|./gu) || [];
  const a = tokens(before.content), b = tokens(after.content);
  if (a.length + b.length > 5000 || a.length * b.length > 1000000) return sides;
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i][j] = a[i] === b[j] ? lengths[i + 1][j + 1] + 1
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }
  const [left, right] = sides.querySelectorAll("pre");
  left.replaceChildren(); right.replaceChildren();
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      left.append(a[i++]); right.append(b[j++]);
    } else if (j === b.length || (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])) {
      left.append(node("del", "", a[i++]));
    } else {
      right.append(node("ins", "", b[j++]));
    }
  }
  return sides;
}

function configurePromptReader(data) {
  resetEvaluation();
  const prompt = isPrompt(data);
  $("reader-view").classList.toggle("prompt-reader", prompt);
  $("prompt-star").hidden = !prompt || data.kind !== "hub";
  $("prompt-star").replaceChildren();
  if (!$("prompt-star").hidden) $("prompt-star").append(starButton(data));
  $("prompt-workbench").hidden = !prompt;
  $("prompt-workbench").replaceChildren();
  $("code-browser-panel").hidden = prompt;
  $("prompt-draft-fields").hidden = !prompt;
  const tab = document.querySelector('[data-repository-section="conversation-section"]');
  tab.querySelector("span").replaceChildren(uiIcon(prompt ? "spark" : "chat"));
  tab.lastChild.textContent = prompt ? " 提示词" : " 对话";
  document.querySelector('label[for="draft-title"]').textContent = prompt ? "提示词标题" : "对话库标题";
  $("history-hint").textContent = prompt ? "选择版本试用历史模板，或比较两次提交的内容。" : "每个版本保存同一份代码与对话。选择版本阅读，或比较两个版本的变化。";
  $("fork-title").textContent = $("fork-package").textContent = prompt ? "Fork 到我的提示词库" : "Fork 到我的对话库";
  $("edit-package").textContent = prompt ? "编辑提示词" : "编辑副本";
  if (!prompt) return;
  $("messages").replaceChildren();
  $("reader-back").textContent = "← 返回提示词库";
  $("download-package").textContent = "下载提示词包";
  $("reader-description").textContent = data.description || "";
  const conversation = data.conversations[0];
  $("reader-metadata").replaceChildren(promptTags(conversation.tags));
  const template = conversation.messages[0].content;
  $("draft-prompt-tags").value = conversation.tags.join("，");
  $("draft-prompt-content").value = template;
  renderPromptWorkbench(template);
}

function updatePromptDraft() {
  if (!isDraft() || !isPrompt(state.reader)) return;
  const conversation = currentConversation();
  conversation.title = $("draft-title").value.trim();
  conversation.tags = parsePromptTags($("draft-prompt-tags").value);
  conversation.messages[0].content = $("draft-prompt-content").value;
  $("reader-metadata").replaceChildren(promptTags(conversation.tags));
  renderPromptWorkbench(conversation.messages[0].content, true);
  draftChanged();
}
function restorePromptFields(source) {
  const old = source.conversations[0];
  $("draft-title").value = source.title;
  $("draft-description").value = source.description;
  $("draft-prompt-tags").value = old.tags.join("，");
  $("draft-prompt-content").value = old.messages[0].content;
  $("version-message").value = "恢复 v" + source.version.number + " 的提示词";
  updatePromptDraft();
  showStatus("历史内容已载入最新版本的私有草稿。请预览差异，确认后另存为新版本。");
}
function bindPromptEvents() {
  bindEvaluationEvents();
  for (const button of $("prompt-examples").querySelectorAll("button")) {
    button.addEventListener("click", () => applyPromptExample(button.dataset.example));
  }
  for (const id of ["new-prompt", "new-prompt-home"]) $(id).addEventListener("click", () => openPrompt());
  $("prompt-filters").addEventListener("submit", event => { event.preventDefault(); perform(loadPrompts); });
  $("prompt-sort").addEventListener("change", () => perform(loadPrompts));
  $("prompt-scope").addEventListener("change", () => {
    if (!state.user && $("prompt-scope").value !== "0") {
      const scope = $("prompt-scope").value;
      $("prompt-scope").value = "0";
      openAuth("my-prompts");
      state.authIntent.scope = scope;
      return;
    }
    perform(loadPrompts);
  });
  $("prompt-tag-filter").addEventListener("click", () => { promptLibrary.tag = ""; perform(loadPrompts); });
  $("prompt-form").addEventListener("submit", createPrompt);
  $("prompt-dialog").addEventListener("cancel", event => { if ($("prompt-dialog").inert) event.preventDefault(); });
  $("restore-prompt").addEventListener("click", () => perform(() => startDraft(state.reader)));
  for (const id of ["draft-prompt-content", "draft-prompt-tags", "draft-title"]) {
    $(id).addEventListener("input", updatePromptDraft);
  }
}
