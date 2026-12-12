"use strict";

function hubOrigin(value) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      !(url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) {
    throw new Error("请在用户设置中配置 HTTPS 服务根地址，或本机回环地址。");
  }
  return url.origin;
}

function client(origin, secrets) {
  origin = hubOrigin(origin);
  const key = "contexthub.session." + origin;
  async function request(path, body) {
    const saved = path === "/login" ? null : await secrets.get(key);
    const session = saved && JSON.parse(saved);
    const headers = { "User-Agent": "ContextHub-VSCode/0.1.0", Accept: "application/json" };
    if (session) headers.Cookie = session.cookie;
    if (body) {
      headers.Origin = origin;
      headers["Content-Type"] = "application/json";
      if (session) headers["X-CSRF-Token"] = session.csrf;
    }
    const response = await fetch(origin + "/api" + path, {
      method: body ? "POST" : "GET", headers, redirect: "error", signal: AbortSignal.timeout(20000),
      body: body ? JSON.stringify(body) : undefined
    });
    if (response.status === 401) throw new Error("请运行 ContextHub 的登录命令。");
    if (!response.ok) throw new Error("请求失败（HTTP " + response.status + "），请核对登录信息、输入和访问权限。");
    const result = await response.json();
    if (path === "/login") {
      const cookie = (response.headers.get("set-cookie") || "").match(/(?:^|,\s*)((?:__Host-)?ch_session=[\w-]+);/);
      if (!cookie || !result.csrf_token || !result.user) throw new Error("登录响应不完整。");
      await secrets.store(key, JSON.stringify({ cookie: cookie[1], csrf: result.csrf_token, name: result.user.username }));
    }
    return result;
  }
  return {
    origin,
    login: (username, password) => request("/login", { username, password }),
    async logout() {
      try { if (await secrets.get(key)) await request("/logout", {}); }
      finally { await secrets.delete(key); }
    },
    async account() {
      const data = await secrets.get(key);
      return data ? JSON.parse(data).name : null;
    },
    async list(scope, q) {
      const query = new URLSearchParams({ kind: "prompt", q });
      if (scope === "mine" || scope === "starred") query.set(scope, "1");
      if (scope === "hot") query.set("sort", "hot");
      const data = await request("/packages?" + query);
      return data.packages.filter(p => p.prompt);
    },
    async read(pack) {
      const result = await request("/packages/" + encodeURIComponent(pack.id) + "?version=" + encodeURIComponent(pack.head_version_id));
      if (result.library_source?.kind !== "contexthub_prompt_v1" || result.version?.id !== pack.head_version_id ||
          result.id !== pack.id) throw new Error("无法核对所选提示词版本。");
      return result.conversations[0].messages[0].content;
    },
    save: (title, content, tags) => request("/prompts", { title, content, tags, visibility: "private" })
  };
}

async function expand(template, ask) {
  const pattern = /\{\{[ \t]*([\p{L}_][\p{L}\p{N}_.-]{0,63})[ \t]*\}\}/gu;
  const values = new Map();
  let size = template.length;
  for (const [, name] of template.matchAll(pattern)) {
    if (!values.has(name)) {
      if (values.size >= 32) throw new Error("变量超过 32 个，请在网页查看原文。");
      const answer = await ask(name);
      if (answer === undefined) return;
      values.set(name, answer);
    }
    size += values.get(name).length;
    if (size > 1000000) throw new Error("内容过长，请缩短变量值。");
  }
  return template.replace(pattern, (_, name) => values.get(name));
}
module.exports = { client, expand, hubOrigin };
