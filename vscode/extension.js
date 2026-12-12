"use strict";
const vscode = require("vscode");
const { client, expand } = require("./client");
const { window, env, commands, workspace, Uri } = vscode;

async function login(hub) {
  const username = await window.showInputBox({ title: "登录 " + hub.origin, prompt: "ContextHub 用户名" });
  if (!username?.trim()) return;
  const password = await window.showInputBox({ title: "登录 " + hub.origin, password: true, prompt: "密码仅用于本次登录" });
  if (!password) return;
  const { user } = await hub.login(username.trim(), password);
  window.showInformationMessage("已登录 " + user.username);
  return user.username;
}
async function pick(hub) {
  const scope = await window.showQuickPick([
    { label: "全部可见", key: "all" }, { label: "我的收藏", key: "starred" },
    { label: "我的提示词", key: "mine" }, { label: "本周热门", key: "hot" }
  ], { title: "ContextHub · " + hub.origin, placeHolder: "选择提示词范围" });
  if (!scope) return;
  if (["starred", "mine"].includes(scope.key) && !(await hub.account()) && !(await login(hub))) return;
  const q = await window.showInputBox({ title: "搜索" + scope.label, placeHolder: "标题、正文或标签，直接回车浏览列表" });
  if (q === undefined) return;
  const packs = await hub.list(scope.key, q.trim());
  if (!packs.length) { window.showInformationMessage("没有找到匹配的提示词。"); return; }
  const selected = await window.showQuickPick(packs.map(pack => ({
    label: pack.title, description: pack.author + " · v" + pack.version_count + " · ★ " + pack.stars,
    detail: pack.prompt.excerpt.replace(/\s+/g, " "), pack
  })), { matchOnDetail: true, matchOnDescription: true, title: "选择固定版本" });
  return selected?.pack;
}
async function reuse(hub, mode) {
  const editor = window.activeTextEditor;
  if (mode === "insert" && !editor) throw new Error("请先打开要插入提示词的文件。");
  const version = editor?.document.version;
  const range = editor?.selection;
  const selected = editor && !range.isEmpty ? editor.document.getText(range) : "";
  const pack = await pick(hub);
  if (!pack) return;
  if (mode === "browse") {
    const query = new URLSearchParams({ package: pack.id, version: pack.head_version_id });
    return env.openExternal(Uri.parse(hub.origin + "/?" + query));
  }
  const content = await expand(await hub.read(pack), async name => {
    if (selected) {
      const action = await window.showQuickPick(["使用编辑器选区", "手动输入"], { title: "填写 " + name });
      if (!action) return;
      if (action === "使用编辑器选区") return selected;
    }
    return window.showInputBox({ title: "填写 " + name, validateInput: s => s.trim() ? undefined : "请填写变量" });
  });
  if (content === undefined) return;
  if (mode === "copy") {
    await env.clipboard.writeText(content);
    window.showInformationMessage("已复制 " + pack.title + " · v" + pack.version_count);
    return;
  }
  if (selected && await window.showWarningMessage("用填好的提示词替换原选区？", { modal: true }, "替换") !== "替换") return;
  if (editor !== window.activeTextEditor || editor.document.version !== version || !editor.selection.isEqual(range)) {
    throw new Error("编辑器、选区或文档已改变，已取消插入。");
  }
  if (!await editor.edit(edit => edit.replace(range, content))) throw new Error("插入失败，请检查文件是否可编辑。");
}
async function saveSelection(hub) {
  const editor = window.activeTextEditor;
  const content = editor && editor.document.getText(editor.selection);
  if (!content?.trim() || content.length > 100000) throw new Error("请选中 1–100000 个字符。");
  const account = await hub.account() || await login(hub);
  if (!account) return;
  const title = await window.showInputBox({ prompt: "提示词标题", validateInput: s => s.trim() && s.length <= 200 ? undefined : "标题须为 1–200 字符" });
  if (!title) return;
  const labels = await window.showInputBox({ prompt: "标签（可选，用逗号分隔）" });
  if (labels === undefined) return;
  const tags = labels.split(/[,，]/).map(t => t.trim()).filter(Boolean);
  if (tags.length > 12 || tags.some(t => t.length > 32)) throw new Error("最多 12 个标签，每个最多 32 字符。");
  const message = "将选中的 " + content.length + " 个字符保存到 " + hub.origin + " 的 " + account + " 私有库？";
  if (await window.showWarningMessage(message, { modal: true, detail: "只上传选区、标题和标签。请确认选区不含密钥或敏感内容。" }, "私有保存") !== "私有保存") return;
  if (account !== await hub.account()) throw new Error("账号已改变，请重试。");
  await hub.save(title.trim(), content, tags);
  window.showInformationMessage("已保存私有提示词「" + title.trim() + "」。");
}
function activate(context) {
  const actions = { login, save: saveSelection, logout: async hub => {
    await hub.logout(); window.showInformationMessage("已退出 ContextHub。");
  }};
  for (const name of ["insert", "copy", "browse", "login", "logout", "save"]) {
    context.subscriptions.push(commands.registerCommand("contexthub." + name, async () => {
      try {
        const origin = workspace.getConfiguration("contexthub").get("origin");
        const hub = client(origin, context.secrets);
        if (actions[name]) await actions[name](hub);
        else await reuse(hub, name);
      } catch (error) { window.showErrorMessage("ContextHub · " + error.message); }
    }));
  }
}
module.exports = { activate };
