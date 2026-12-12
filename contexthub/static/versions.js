"use strict";

// Published versions are immutable; private drafts use server revision checks.
const versionState = { original: null, versions: [], request: 0, preview: null, candidate: null, candidateRequest: 0, saving: false, forkTarget: null };
function isDraft() { return Boolean(state.reader && state.reader.kind === "draft"); }
function versionOwner(data = state.reader) {
  return Boolean(data && state.user && (data.owner_id === state.user.id || (typeof data.author === "object" ? data.author.username : data.author) === state.user.username));
}
function versionURL(id, version) {
  const url = new URL(window.location.href);
  url.search = ""; url.hash = "";
  url.searchParams.set("package", id);
  if (version) url.searchParams.set("version", version);
  return url;
}
const READER_TABS = Object.freeze({ conversation: "conversation-section", code: "code-browser-panel", history: "version-history-panel", contributions: "package-contributions-panel", settings: "library-settings" });
const readerLocationState = { request: 0, lastURL: null };
function readerLocationURL() {
  const data = state.reader;
  if (state.mode !== "hub" || !data || data.kind !== "hub" || !data.id || !(data.version && data.version.id)) return null;
  const url = versionURL(data.id, data.version.id);
  const tab = Object.keys(READER_TABS).find((name) => READER_TABS[name] === $("reader-view").dataset.repositoryTab) || "conversation";
  if (tab !== "conversation") url.searchParams.set("tab", tab);
  const conversation = currentConversation();
  if (conversation && !isPrompt(data)) {
    url.searchParams.set("conversation", conversation.id);
    if (state.turnKey !== null) url.searchParams.set("turn", state.turnKey);
    if (state.turnPage > 0) url.searchParams.set("page", String(state.turnPage + 1));
  }
  if (typeof codeBrowser !== "undefined" && codeBrowser.snapshot) {
    url.searchParams.set("snapshot", codeBrowser.snapshot);
    const path = codeBrowser.file || codeBrowser.directory;
    if (path) url.searchParams.set("path", path);
    if (codeBrowser.tab === "diff") url.searchParams.set("codeview", "diff");
    if (codeBrowser.origin && conversation && codeBrowser.origin.conversation_id === conversation.id) url.searchParams.set("message", codeBrowser.origin.message_id);
  }
  return url;
}
function updateReaderLocation({ replace = false } = {}) {
  if (state.view !== "reader") return;
  const url = readerLocationURL();
  if (!url) return;
  // A user selection supersedes an older asynchronous file/location restoration.
  readerLocationState.request++;
  readerLocationState.lastURL = url.href;
  if (url.href !== window.location.href) window.history[replace ? "replaceState" : "pushState"](null, "", url);
}
async function applyReaderLocation(parameters) {
  const data = state.reader;
  if (!data || data.kind !== "hub") return;
  const request = ++readerLocationState.request;
  const params = new URLSearchParams(parameters);
  const warnings = [];
  for (const name of ["tab", "conversation", "turn", "page", "snapshot", "path", "codeview", "message"]) {
    if (params.getAll(name).length > 1) warnings.push("链接含有重复的位置参数，已使用第一项。");
  }
  $("turn-search").value = "";
  const conversations = data.conversations || [];
  const index = params.has("conversation") ? conversations.findIndex((conversation) => conversation.id === params.get("conversation")) : 0;
  state.conversationIndex = index >= 0 ? index : 0;
  if (params.has("conversation") && index < 0) warnings.push("链接指定的对话不在此版本中，已显示可用对话。");
  const turns = conversationTurns(currentConversation() || { messages: [] });
  const selected = params.has("turn") ? turns.find((turn) => turn.key === params.get("turn")) : turns.at(-1);
  const turn = selected || turns.at(-1);
  if (params.has("turn") && !selected) warnings.push("链接指定的轮次不在当前对话中，已显示最后一轮。");
  state.turnKey = turn ? turn.key : null;
  state.turnPage = 0;
  if (params.has("page")) {
    const value = params.get("page"), page = Number(value);
    const pages = turn ? Math.ceil(turn.entries.length / 20) : 0;
    if (/^[1-9]\d*$/.test(value) && Number.isSafeInteger(page) && page <= pages && (!params.has("turn") || selected)) state.turnPage = page - 1;
    else warnings.push("链接指定的消息页不存在，已显示本轮第一页。");
  }
  if (!isPrompt(data)) { renderConversationTabs(); renderConversation(); }
  const tab = params.has("tab") ? params.get("tab") : "conversation";
  if (!Object.hasOwn(READER_TABS, tab) || !setRepositorySection(READER_TABS[tab])) {
    setRepositorySection(READER_TABS.conversation);
    warnings.push("链接指定的页面不可用，已返回对话页面。");
  }
  if (typeof applyCodeLocation === "function") warnings.push(...await applyCodeLocation(params));
  if (request !== readerLocationState.request || state.reader !== data || state.view !== "reader") return;
  if (typeof renderRepositoryRestore === "function") renderRepositoryRestore();
  updateReaderLocation({ replace: true });
  if (warnings.length) showStatus([...new Set(warnings)].join(" "), "warning");
}
function updateVersionURL(data, replace = false) {
  if (state.mode !== "hub" || !data.id) return;
  const url = versionURL(data.id, data.version && data.version.id);
  if (url.href !== window.location.href) window.history[replace ? "replaceState" : "pushState"](null, "", url);
}
function leaveDraft() {
  if (!isDraft()) return true;
  if (versionState.saving) { showStatus("正在保存，请等待保存结果。", "warning"); return false; }
  if (!draftSynced() && !window.confirm("本页还有未同步的草稿修改，离开会丢失这些修改。服务器上已保存的草稿仍可恢复。是否继续？")) return false;
  state.reader = versionState.original;
  clearDraftState();
  return true;
}
function clearDraftState() {
  resetDraftStorage();
  versionState.original = null;
  versionState.preview = null;
  versionState.candidate = null;
  versionState.candidateRequest++;
  $("draft-panel").hidden = true;
  $("draft-comparison").hidden = true;
  $("draft-comparison").replaceChildren();
  clearCandidate();
}
function draftChanged() {
  if (!isDraft()) return;
  if (typeof renderRepository === "function") renderRepository(state.reader);
  versionState.preview = null;
  $("save-version").disabled = true;
  $("draft-status").textContent = "草稿已更新，请重新预览";
  $("draft-comparison").hidden = true;
  scheduleDraftSave();
}
function renderVersionWorkspace(data) {
  const hub = data.kind === "hub" || data.kind === "draft";
  $("version-workspace").hidden = !hub;
  renderPackageContributions(data);
  renderLibrarySettings(data);
  if (typeof renderRepository === "function") renderRepository(data);
  if (!hub) return;
  const draft = isDraft();
  const version = data.version || {};
  $("version-select").disabled = draft;
  $("copy-version-link").disabled = draft;
  $("compare-versions").disabled = draft;
  $("fork-package").hidden = draft;
  $("edit-package").hidden = draft || !versionOwner(data) || version.id !== data.head_version_id;
  $("restore-prompt").hidden = draft || !versionOwner(data) || !isPrompt(data) || version.id === data.head_version_id;
  $("draft-panel").hidden = !draft;
  $("download-package").disabled = draft;
  $("delete-package").hidden = draft || !versionOwner(data);
  $("version-position").textContent = draft ? "未保存草稿" : version.id === data.head_version_id ? "最新版本" : "历史版本";
  $("version-description").textContent = version.id ? `v${version.number} · ${version.message || "初始导入"} · ${version.author || data.author || ""} · ${formatDate(version.created_at)}` : "正在读取版本历史…";
  const upstream = $("upstream-info");
  upstream.replaceChildren(); upstream.hidden = !data.upstream;
  if (data.upstream) {
    const source = data.upstream;
    upstream.append(node("span", "", "Fork 自 "));
    upstream.append(action(`${source.author || ""} / ${source.title || "源对话库"} · v${source.number || "?"}`, "text-button", () => perform(() => loadPackage(source.package_id, source.version_id))));
    upstream.append(node("span", "subtle", " · 编辑会保留这条来源关系"));
  }
  if (!draft) {
    $("compare-panel").hidden = true;
    $("version-comparison").replaceChildren();
    perform(() => loadVersions(data));
    perform(() => checkStoredDraft(data));
  }
}
async function loadVersions(data) {
  const request = ++versionState.request;
  const response = await api(`/api/packages/${encodeURIComponent(data.id)}/versions`);
  if (request !== versionState.request || !state.reader || state.reader.id !== data.id || isDraft()) return;
  versionState.versions = response.versions || [];
  renderRepositoryHistory(data, versionState.versions);
  for (const id of ["version-select", "compare-from", "compare-to"]) {
    const select = $(id); select.replaceChildren();
    for (const version of versionState.versions) {
      const option = node("option", "", `v${version.number} · ${version.message || "初始导入"}`);
      option.value = version.id;
      select.append(option);
    }
  }
  const current = data.version && data.version.id;
  $("version-select").value = current || "";
  $("compare-to").value = current || "";
  const previous = versionState.versions.find((version) => version.id === (data.version && data.version.parent_id));
  $("compare-from").value = previous ? previous.id : (versionState.versions.at(-1) || {}).id || "";
  $("compare-versions").disabled = versionState.versions.length < 2;
}
async function startDraft(restore = null) {
  if (!state.reader || !versionOwner() || !requireSavedEditor()) return;
  let base = state.reader;
  if (restore) {
    const request = ++state.readerRequest;
    const latest = await api(`/api/packages/${encodeURIComponent(restore.id)}`);
    if (request !== state.readerRequest || state.reader !== restore || !versionOwner(latest)) return;
    if (!isPrompt(latest)) throw new Error("最新版本已不是提示词，无法恢复。");
    base = { ...latest, kind: "hub" };
  }
  const loaded = await loadDraftForEditing(base);
  if (!loaded) return;
  const { original, draft } = loaded;
  if (restore && draft) {
    $("draft-recovery").hidden = false;
    throw new Error("已有私有草稿。请先恢复并处理该草稿，避免覆盖。");
  }
  if (!draft && original.version.id !== original.head_version_id) throw new Error("请先切换到最新版本再创建编辑副本。");
  versionState.original = original;
  versionState.preview = null;
  $("draft-title").value = draft ? draft.title : original.title || "";
  $("draft-description").value = draft ? draft.description : original.description || "";
  $("version-message").value = draft ? draft.message : "";
  $("draft-status").textContent = "尚未预览";
  $("save-version").disabled = true;
  $("save-version").textContent = original.visibility === "public" ? "发布新版本" : "保存新版本";
  $("draft-boundary").textContent = "草稿自动保存到服务器，仅你可见。" + (original.visibility === "public" ? "发布后，任何人都能阅读新版本，登录后可下载。" : "保存的新版本也仅你可见。") + "历史版本保持不变。";
  clearCandidate();
  openReader({ ...structuredClone(original), ...(draft ? { conversations: structuredClone(draft.conversations), code_checkpoint: structuredClone(draft.code_checkpoint || null),
    ...(Object.hasOwn(draft, "code") ? { codeReplacement: structuredClone(draft.code), code: portableCodeSummary(draft.code) } : {}) } : {}), kind: "draft" });
  if (restore) {
    restorePromptFields(restore);
    return;
  }
  if (draft) {
    draftStorage.signature = JSON.stringify(privateDraftPayload());
    draftStorageStatus("已恢复服务器草稿，仅你可见");
  } else scheduleDraftSave();
  showStatus(draft ? "已恢复服务器草稿。发布权限以当前对话库设置为准，请检查可见性并重新预览；若基准已更新，草稿仍会保留。" : "已创建私有编辑副本；修改会自动保存，发布前请预览变化。");
}
async function discardDraft() {
  if (!isDraft() || versionState.saving || !window.confirm("丢弃当前草稿并移除对应的服务器草稿？已发布版本不会改变。")) return;
  const original = versionState.original, epoch = draftStorage.epoch, owner = state.user && state.user.id;
  const current = () => isDraft() && draftStorage.epoch === epoch && state.reader.id === original.id && state.user && state.user.id === owner;
  clearTimeout(draftStorage.timer);
  versionState.saving = true; $("reader-view").inert = true;
  try {
    while (draftStorage.pending) { try { await draftStorage.pending; } catch (_) { break; } }
    if (!current()) return;
    await api(`/api/packages/${encodeURIComponent(original.id)}/draft`, { method: "DELETE", json: { expected_revision: draftStorage.revision } });
    if (!current()) return;
    clearDraftState(); openReader(original);
    showStatus("草稿已丢弃，正在阅读已保存的版本。");
  } finally {
    versionState.saving = false; $("reader-view").inert = false;
  }
}
function versionPayload() {
  if (!isDraft()) throw new Error("请先创建编辑副本。");
  if (!requireSavedEditor()) throw new Error("请先完成当前消息的编辑。");
  const title = $("draft-title").value.trim();
  const message = $("version-message").value.trim();
  if (!title) { $("draft-title").focus(); throw new Error("请填写对话库标题。"); }
  if (!message) { $("version-message").focus(); throw new Error("请填写本次保存说明。"); }
  return { base_version: versionState.original.version.id, expected_visibility: versionState.original.visibility,
    title, description: $("draft-description").value.trim(), conversations: state.reader.conversations,
    code_checkpoint: state.reader.code_checkpoint || null,
    ...(Object.hasOwn(state.reader, "codeReplacement") ? { code: state.reader.codeReplacement } : {}), message };
}
async function previewDraft() {
  versionState.preview = null;
  $("save-version").disabled = true;
  try { await busy($("preview-version"), "计算变化中…", async () => {
    const payload = versionPayload();
    const signature = JSON.stringify(payload);
    const id = state.reader.id;
    const response = await api(`/api/packages/${encodeURIComponent(id)}/preview`, { method: "POST", json: payload });
    if (!isDraft() || state.reader.id !== id || JSON.stringify(versionPayload()) !== signature) return;
    const comparison = response.comparison || response;
    renderComparison($("draft-comparison"), comparison);
    if (response.compatibility) {
      const warnings = node("div"); renderWarnings(warnings, response); $("draft-comparison").append(warnings);
    }
    const changed = (comparison.library_changes || []).length || (comparison.changes || []).length || comparison.conversation_order_changed || codeComparisonChanged(comparison.code);
    versionState.preview = changed ? signature : null;
    $("save-version").disabled = !changed;
    $("draft-status").textContent = changed ? "变化已预览，确认后保存" : "没有内容变化，无需保存新版本";
    $("draft-comparison").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }); } catch (error) {
    if (error.status !== 409) throw error;
    $("draft-status").textContent = "版本或可见性已改变，草稿已保留";
    showStatus("另一处已保存了新版本，当前草稿已保留。请复制需要保留的修改，再丢弃草稿并打开最新版本。", "warning");
  }
}
async function saveDraft() {
  if (!isDraft() || versionState.saving) return;
  const payload = versionPayload();
  if (payload.expected_visibility === "public" && !window.confirm("发布后任何人都能阅读本次修改，登录后可下载。确认公开发布新版本？")) return;
  if (versionState.preview !== JSON.stringify(payload)) { draftChanged(); throw new Error("内容已改变，请重新预览后保存。"); }
  versionState.saving = true;
  $("reader-view").inert = true;
  try {
    await busy($("save-version"), "保存中…", async () => {
      await flushDraftSave();
      const data = await api(`/api/packages/${encodeURIComponent(state.reader.id)}/versions`, { method: "POST", json: { ...payload, draft_revision: draftStorage.revision } });
      clearDraftState();
      openReader({ ...data, kind: "hub" });
      await loadPackages();
      showStatus(`v${data.version.number} 已${data.visibility === "public" ? "发布" : "保存"}，可下载或分享这个固定版本。`);
    });
  } catch (error) {
    if (error.status === 409) {
      versionState.preview = null;
      $("save-version").disabled = true;
      $("draft-status").textContent = "版本或可见性已改变，草稿已保留";
      showStatus("另一处已保存了新版本。你的私有草稿仍被保留；可下载草稿备份，再打开最新版本整理修改。", "warning");
    } else throw error;
  } finally {
    versionState.saving = false;
    $("reader-view").inert = false;
    if (isDraft()) $("save-version").disabled = !versionState.preview;
  }
}
function renderDraftConversation(conversation) {
  if (!isDraft() || !conversation) return;
  const box = node("div", "conversation-edit-fields");
  const titleLabel = node("label", "field-label", "对话标题"); titleLabel.htmlFor = "draft-conversation-title";
  const title = node("input", "text-input"); title.id = "draft-conversation-title"; title.value = conversation.title || "";
  title.addEventListener("input", () => { conversation.title = title.value; $("conversation-title").textContent = title.value || "未命名对话"; renderConversationTabs(); draftChanged(); });
  const contextLabel = node("label", "field-label", "上下文说明"); contextLabel.htmlFor = "draft-context";
  const context = node("textarea", "text-input"); context.id = "draft-context"; context.rows = 3; context.value = conversation.context || "";
  context.addEventListener("input", () => { conversation.context = context.value; draftChanged(); });
  box.append(titleLabel, title, contextLabel, context);
  $("conversation-provenance").prepend(box);
  const controls = node("div", "new-message-actions");
  controls.append(node("span", "subtle", "继续整理这段对话"));
  for (const role of ["user", "assistant"]) controls.append(action(role === "user" ? "＋ 用户消息" : "＋ 助手消息", "button button-secondary", () => {
    if (!requireSavedEditor()) return;
    const message = { id: typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `message-${Date.now()}-${Math.random().toString(36).slice(2)}`, role, content: "", provenance: "human_authored", transformations: [] };
    conversation.messages.push(message);
    selectConversationMessage(conversation, message.id);
    draftChanged(); renderConversationTabs(); renderConversation();
    const section = $("messages").querySelector(".message:last-of-type");
    editMessage(section, section.querySelector(".message-content"), conversation, message, section.querySelector(".message-actions"));
  }));
  $("messages").after(controls);
}
function moveDraftMessage(conversation, index, direction) {
  if (!requireSavedEditor()) return;
  const target = index + direction;
  if (target < 0 || target >= conversation.messages.length) return;
  [conversation.messages[index], conversation.messages[target]] = [conversation.messages[target], conversation.messages[index]];
  selectConversationMessage(conversation, conversation.messages[target].id);
  draftChanged(); renderConversation();
}
function clearCandidate() {
  versionState.candidate = null;
  versionState.candidateRequest++;
  $("version-file").value = "";
  $("candidate-preview").hidden = true;
  $("candidate-preview").replaceChildren();
  $("candidate-actions").hidden = true;
}
async function inspectCandidate() {
  const file = $("version-file").files[0];
  if (!file || !isDraft()) return;
  const request = ++versionState.candidateRequest;
  versionState.candidate = null;
  $("candidate-actions").hidden = true;
  $("candidate-preview").hidden = false;
  $("candidate-preview").replaceChildren(node("p", "subtle", "正在检查对话包内容…"));
  try {
    validatePackageFile(file);
    const response = await api("/api/inspect", { method: "POST", headers: { "Content-Type": "application/zip" }, body: file });
    if (!isDraft() || request !== versionState.candidateRequest) return;
    versionState.candidate = response;
    renderInspection($("candidate-preview"), response);
    $("candidate-preview").prepend(node("p", "notice warning", "应用此候选会替换整份草稿，包括标题、描述与所有对话。请检查内容，再点击“使用此包替换草稿”。"));
    $("candidate-actions").hidden = false;
  } catch (error) {
    if (request !== versionState.candidateRequest) return;
    $("candidate-preview").replaceChildren(node("p", "notice error", errorMessage(error)));
  }
}
function applyCandidate() {
  if (!isDraft() || !versionState.candidate || !requireSavedEditor()) return;
  const candidate = versionState.candidate;
  state.reader.conversations = structuredClone(candidate.conversations);
  state.reader.code_checkpoint = structuredClone(candidate.library.code_checkpoint || null);
  state.reader.codeReplacement = structuredClone(candidate.code || null);
  state.reader.code = portableCodeSummary(candidate.code);
  $("draft-title").value = candidate.library.title || "";
  $("draft-description").value = candidate.library.description || "";
  state.conversationIndex = 0; state.turnKey = null; state.turnPage = 0; $("turn-search").value = "";
  clearCandidate(); draftChanged(); renderConversationTabs(); renderConversation();
  showStatus("候选内容已替换草稿。请填写保存说明并预览变化，原有版本仍然保留。");
}
function openForkDialog(source = state.reader) {
  if (!source || source.kind !== "hub" || isDraft()) return;
  if (!state.user) { openAuth("fork", null, structuredClone(source)); return; }
  versionState.forkTarget = source;
  $("fork-form").reset();
  $("fork-description").textContent = `从「${source.title}」的 v${source.version.number} 创建你的独立副本。`;
  const privateSource = source.visibility === "private";
  const publicRadio = document.querySelector('input[name="fork-visibility"][value="public"]');
  publicRadio.disabled = privateSource;
  $("fork-public-option").hidden = privateSource;
  $("fork-boundary").textContent = privateSource ? "私有来源只能 Fork 为私有副本。后续编辑保留来源关系，原库不会改变。" : "Fork 保留所选版本的来源；后续编辑只产生你自己的新版本。";
  $("fork-error").hidden = true;
  updateForkLabel();
  $("fork-dialog").showModal();
}
function updateForkLabel() {
  $("fork-submit").textContent = new FormData($("fork-form")).get("fork-visibility") === "public" ? "确认创建公开 Fork" : "创建私有 Fork";
}
async function submitFork(event) {
  event.preventDefault(); $("fork-error").hidden = true;
  try {
    await busy($("fork-submit"), "创建中…", async () => {
      const visibility = new FormData($("fork-form")).get("fork-visibility");
      const original = versionState.forkTarget;
      if (!original) return;
      const data = await api(`/api/packages/${encodeURIComponent(original.id)}/fork`, { method: "POST", json: { version_id: original.version.id, visibility } });
      $("fork-dialog").close();
      const unchanged = state.reader && state.reader.id === original.id && state.reader.version.id === original.version.id && !isDraft();
      if (unchanged) openReader({ ...data, kind: "hub" });
      await loadPackages();
      showStatus(`已创建${visibility === "public" ? "公开" : "私有"} Fork。${unchanged ? "可以编辑、导出并持续保存新版本。" : "可在对话库列表中找到，当前页面内容已保留。"}`);
    });
  } catch (error) { inlineError("fork-error", error); }
  updateForkLabel();
}
function changeName(kind) { return { added: "新增", removed: "删除", modified: "修改", reordered: "重排", moved: "重排" }[kind] || kind || "变化"; }
function fieldName(field) { return { title: "标题", description: "描述", context: "上下文", source: "来源", tags: "标签", annotations: "编辑记录", provenance: "消息来源", transformations: "消息处理记录" }[field] || field; }
function comparisonValue(value) { return typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "（无）"; }
function diffSides(before, after, message = false) {
  const sides = node("div", "diff-sides");
  for (const [label, value, className] of [["之前", before, "diff-before"], ["之后", after, "diff-after"]]) {
    const side = node("div", className);
    side.append(node("h4", "", label));
    if (value === null || value === undefined) side.append(node("p", "subtle", "（无）"));
    else {
      if (message) side.append(node("span", "diff-role", roleLabel(value.role)));
      side.append(node("pre", "", message ? value.content || "" : comparisonValue(value)));
    }
    sides.append(side);
  }
  return sides;
}
function diffMetadata(field) {
  const technical = ["annotations", "source", "provenance", "transformations"].includes(field.field);
  const box = node(technical ? "details" : "div", technical ? "diff-metadata" : "");
  box.append(node(technical ? "summary" : "h4", "diff-field", `${fieldName(field.field)}${technical ? "有变化 · 展开查看" : ""}`), diffSides(field.before, field.after));
  return box;
}
function codeComparisonChanged(code) {
  return Boolean(code && (code.changed || code.before_snapshot !== code.after_snapshot || (code.files || []).length));
}
function renderComparison(container, comparison) {
  container.replaceChildren(); container.hidden = false;
  const prompt = isPrompt(state.reader) && ["draft-comparison", "version-comparison"].includes(container.id);
  const summary = comparison.summary || {};
  const labels = { conversations_added: "新增对话", conversations_removed: "删除对话", conversations_modified: "修改对话", messages_added: "新增消息", messages_removed: "删除消息", messages_modified: "修改消息", messages_reordered: "重排消息" };
  const counts = node("div", "diff-summary");
  for (const [key, label] of Object.entries(labels)) counts.append(node("span", "pill", `${label} ${summary[key] || 0}`));
  if (!prompt) container.append(counts);
  if (comparison.truncated) container.append(node("p", "notice warning", "变化过多，当前预览已截断。请下载两个完整版本检查全部内容；本页未显示的内容仍会保存在新版本中。"));
  if (comparison.conversation_order_changed) container.append(node("p", "diff-order", "↕ 包内对话顺序已改变"));
  for (const field of comparison.library_changes || []) {
    const box = node("details", "diff-change"); box.open = true;
    box.append(node("summary", "", (prompt ? "提示词" : "对话库") + fieldName(field.field)), diffSides(field.before, field.after)); container.append(box);
  }
  for (const change of comparison.changes || []) {
    const box = node("details", "diff-change"); box.open = true;
    box.append(node("summary", "", `${changeName(change.kind)} · ${change.title || change.conversation_id}`));
    if (change.order_changed) box.append(node("p", "diff-order", "↕ 消息顺序已改变"));
    for (const metadata of change.metadata || []) {
      box.append(diffMetadata(metadata));
    }
    for (const message of change.messages || []) {
      const item = node("div", `diff-message diff-${message.kind}`);
      if (prompt) {
        item.append(node("h4", "", "提示词正文"), promptDiff(message.before, message.after));
      } else item.append(node("h4", "", `${changeName(message.kind)}消息 · ${message.id}`), diffSides(message.before, message.after, true));
      if (message.moved && message.kind !== "moved") item.append(node("p", "diff-order", "↕ 这条消息的位置也已改变"));
      for (const metadata of message.metadata || []) item.append(diffMetadata(metadata));
      box.append(item);
    }
    container.append(box);
  }
  if (comparison.code) {
    const code = comparison.code, counts = code.summary || {}, box = node("details", "diff-change code-version-comparison");
    box.open = codeComparisonChanged(code);
    box.append(node("summary", "", `代码 · 新增 ${counts.files_added || 0} · 修改 ${counts.files_modified || 0} · 删除 ${counts.files_removed || 0} 个文件`));
    if (typeof renderCodeComparison === "function") renderCodeComparison(box, code);
    container.append(box);
  }
  if (!(comparison.changes || []).length && !(comparison.library_changes || []).length && !comparison.conversation_order_changed && !codeComparisonChanged(comparison.code)) container.append(node("p", "subtle", "这两个快照没有内容差异。"));
}
async function compareVersions() {
  const from = $("compare-from").value;
  const to = $("compare-to").value;
  if (!from || !to) return;
  const id = state.reader.id;
  await busy($("run-comparison"), "比较中…", async () => {
    const comparison = await api(`/api/packages/${encodeURIComponent(id)}/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    if (state.reader && state.reader.id === id && !isDraft() && $("compare-from").value === from && $("compare-to").value === to) renderComparison($("version-comparison"), comparison.comparison || comparison);
  });
}
function bindVersionEvents() {
  bindDraftStorageEvents();
  bindLibrarySettingsEvents();
  $("version-select").addEventListener("change", () => perform(() => loadPackage(state.reader.id, $("version-select").value)));
  $("copy-version-link").addEventListener("click", () => perform(async () => { await copyText(versionURL(state.reader.id, state.reader.version.id).href); showStatus("固定版本链接已复制；私有版本仍需拥有者登录。 "); }));
  $("edit-package").addEventListener("click", () => perform(startDraft));
  $("discard-draft").addEventListener("click", () => perform(discardDraft));
  ["draft-title", "draft-description", "version-message"].forEach((id) => $(id).addEventListener("input", () => {
    if (id !== "draft-title" || !isPrompt(state.reader)) draftChanged();
  }));
  $("preview-version").addEventListener("click", () => perform(previewDraft));
  $("save-version").addEventListener("click", () => perform(saveDraft));
  $("version-file").addEventListener("change", inspectCandidate);
  $("apply-candidate").addEventListener("click", applyCandidate);
  $("cancel-candidate").addEventListener("click", clearCandidate);
  $("fork-package").addEventListener("click", () => openForkDialog());
  $("fork-form").addEventListener("submit", submitFork);
  document.querySelectorAll('input[name="fork-visibility"]').forEach((radio) => radio.addEventListener("change", updateForkLabel));
  $("compare-versions").addEventListener("click", () => { setRepositorySection("version-history-panel", { history: true }); $("compare-panel").hidden = false; perform(compareVersions); });
  $("close-comparison").addEventListener("click", () => { $("compare-panel").hidden = true; });
  $("run-comparison").addEventListener("click", () => perform(compareVersions));
  window.addEventListener("beforeunload", (event) => { if ($("messages").querySelector("textarea") || isDraft() && !draftSynced()) { event.preventDefault(); event.returnValue = ""; } });
  window.addEventListener("popstate", () => perform(async () => {
    if (state.mode !== "hub") return;
    const current = state.reader;
    const wasDraft = isDraft();
    if (!requireSavedEditor() || !leaveDraft()) {
      const previous = readerLocationState.lastURL;
      if (state.view === "reader" && previous) window.history.pushState(null, "", previous);
      else if (contributionState.current && state.view === "contribution") updateContributionURL(contributionState.current.id);
      return;
    }
    state.readerRequest++;
    readerLocationState.request++;
    const parameters = new URLSearchParams(window.location.search);
    if (parameters.has("contribution")) await loadContribution(parameters.get("contribution"));
    else if (parameters.has("package")) {
      if (!wasDraft && state.view === "reader" && current && current.kind === "hub" && parameters.get("package") === current.id && parameters.get("version") === (current.version || {}).id) await applyReaderLocation(parameters);
      else await loadPackage(parameters.get("package"), parameters.get("version"), { location: parameters, replace: true });
    }
    else navigate(parameters.get("view") === "prompts" ? "prompts" : "library");
  }));
}
