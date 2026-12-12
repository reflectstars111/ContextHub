"use strict";
const assert = require("node:assert/strict");
const { client, expand, hubOrigin } = require("../client");

async function run() {
  if (process.versions.electron) {
    const vscode = require("vscode");
    const extension = vscode.extensions.getExtension("reflectstars111.contexthub-prompts");
    await extension.activate();
    const registered = await vscode.commands.getCommands(true);
    for (const { command } of extension.packageJSON.contributes.commands) assert(registered.includes(command));
    console.log("ContextHub VS Code commands active");
  }
  assert.throws(() => hubOrigin("http://invalid.example"));
  assert.throws(() => hubOrigin("https://invalid.example/path"));
  let calls = 0;
  assert.equal(await expand("{{变量}} {{变量}}", async () => { calls++; return "$&{{变量}}"; }), "$&{{变量}} $&{{变量}}");
  assert.equal(calls, 1);
  assert.equal(await expand("{{变量}}", async () => undefined), undefined);
  const url = process.env.CONTEXTHUB_TEST_URL;
  if (!url) return;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const secrets = new Map();
  secrets.store = secrets.set.bind(secrets);
  const hub = client(url, secrets);
  const user = { username: "extensiontest", password: "temporary-fixture-only" };
  const response = await fetch(url + "/api/register", { method: "POST", body: JSON.stringify(user) });
  assert.equal(response.status, 201);
  await hub.login(user.username, user.password);
  assert.equal(await hub.account(), user.username);
  assert(![...secrets.values()].join().includes(user.password));
  const text = "审查 {{语言}} 代码";
  const prompt = await hub.save("审查", text, ["开发"]);
  assert.equal(prompt.visibility, "private");
  const [item] = await hub.list("mine", "开发");
  assert.equal(item.id, prompt.id);
  assert.equal(await hub.read(item), text);
  await hub.logout();
  assert.equal(secrets.size, 0);
  assert.deepEqual(await hub.list("all", "开发"), []);
  console.log("ContextHub client checks passed");
}
module.exports = { run };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
