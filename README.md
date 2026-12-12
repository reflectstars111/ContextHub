# ContextHub · 提示词与 AI 对话的版本管理

> 把常用提示词保存成可复用的模板，也可以将开发对话与对应代码一起保存、分享和 Fork。

写完一个功能，用 ContextHub 保存这段开发对话和当前代码。以后可以回看为什么这样写、恢复保存过的版本，也可以分享给别人，让对方在自己的 Codex 里继续。

网页用来整理、阅读和分享；配套终端工具 **`ctx`** 用来保存和同步。你仍然可以照常使用 Git。

[打开网站](https://contexthub.reflectstars.dev/) · [安装 ctx](https://contexthub.reflectstars.dev/cli) · [完整命令说明](docs/cli.md)

## 管理提示词

[启动本地 Hub](docs/deployment/local.md) 后，打开 [提示词库](http://127.0.0.1:8765/?view=prompts)。只管理提示词时不需要安装 Codex CLI。

1. **创建**。登录后点「新建提示词」，可从代码审查、排查故障、补充测试三个示例开始。也可在对话库打开一条用户消息，点「存为提示词」。提取只复制该条正文，请先移除密钥等敏感内容。网页新建默认私有。
2. **复用**。在正文中写入 `{{语言}}`、`{{代码}}` 等变量，打开模板填写后复制。重复变量只填一次。试填值只在当前网页使用，刷新或切换版本会清空。可点「复制原文」保留占位符。
3. **查找**。按标题、说明、正文和标签搜索，点击标签可精确筛选。列表按最新版本时间排序，最多显示 200 条匹配结果。切换「我的提示词」只看自己的仓库。
4. **提交**。点「编辑提示词」修改标题、说明、标签或正文，填写保存说明后先「预览变化」，再保存新版本。编辑中的私有草稿自动保存到 Hub。切换到历史版本可点「恢复此版到草稿」，审阅后另存为新版本。已有草稿须先处理，避免覆盖。
5. **协作**。「设置」中改为公开会开放该仓库的全部历史，请逐版检查。其他用户可从固定版本 Fork。公开的直接 Fork 可向上游提交贡献请求。下载的 `.contextpack` 可通过「上传对话包」导回 Hub，包含所选快照，不含整个版本链。

每条模板用一个独立仓库保存。提示词支持最多 12 个标签，每个 1–32 字符。变量名以字母、汉字或下划线开头，后续也可用数字、点或连字符，总长至多 64 字符。试填最多支持 32 个不同变量，内容按纯文本替换，不执行表达式。

登录后可收藏提示词，在「本周热门」中查看近七天被其他用户收藏的公开模板。点「对比模型」可用同一输入比较两个模型的回答，支持导出用例后用 `ctx eval` 在本机运行。操作和接口见 [提示词开发说明](docs/prompts.md)。

[下载 VS Code 扩展](https://contexthub.reflectstars.dev/contexthub-prompts.vsix) 后，在扩展视图中选择「从 VSIX 安装」。在命令面板中搜索 ContextHub 即可插入或复制提示词，也支持右键保存选区。详见 [扩展使用说明](vscode/README.md)。

## 先看看界面

对话按日期和轮次整理，不用在一整页聊天记录里来回翻。

![按日期查看 TaskFlow 项目的开发对话](docs/images/conversation.png)

截图使用演示项目，展示的是实际运行的界面。

## 1. 安装工具

需要 **Python 3.12+** 和 **Git**。要读取或导入本机 Codex 对话，还需要安装 **Codex CLI**。

<details>
<summary>Linux / 远程服务器：展开安装命令</summary>

```bash
mkdir -p ~/.local/bin
curl -fS https://contexthub.reflectstars.dev/ctx.pyz -o ctx.pyz
curl -fS https://contexthub.reflectstars.dev/ctx.pyz.sha256 -o ctx.pyz.sha256
sha256sum -c ctx.pyz.sha256 && install -m 755 ctx.pyz ~/.local/bin/ctx
export PATH="$HOME/.local/bin:$PATH"
ctx --version
```

把上面的 `export PATH=...` 一行加入 `~/.bashrc`，新终端也能使用 `ctx`。升级时重新下载、校验并安装即可。

</details>

Windows 用户按[安装页面](https://contexthub.reflectstars.dev/cli#windows)操作，无需 WSL；目前仍为预览版。

接着在[网站](https://contexthub.reflectstars.dev/)注册账号。网页登录和终端登录各自保存，终端只需先登录一次：

```bash
ctx auth login --username 你的用户名
```

## 2. 第一次保存项目

在项目的 **Git 根目录**打开终端：

```bash
ctx init --title "我的项目"        # 初始化一次即可
ctx add --codex                    # 读取 Codex 对话，连同当前代码一起暂存
ctx diff --staged                  # 检查这次要保存的内容
ctx commit -m "保存第一版"         # 保存到本地
ctx push                          # 上传到网站，默认私有
ctx remote                        # 查看项目的网页链接
```

代码中还没执行 `git commit` 的修改也会保存。只有 `add` 会采集新内容，`commit` 和 `push` 使用已经暂存、提交的内容。

如果检测到多段 Codex 对话，先运行 `ctx codex list`，再用 `ctx add --codex --thread 会话ID` 选择要保存的那一段。

`ctx` 会生成自己的管理文件，建议[按指南加入 `.gitignore`](docs/cli.md#直接跟踪-codex-对话)。上传前检查内容，避免把密码或不想分享的对话传上去。

## 3. 以后这样保存

继续开发后，在同一个目录执行：

```bash
ctx add .
ctx diff --staged
ctx commit -m "完成任务筛选功能"
ctx push
```

`ctx add .` 会更新已绑定的 Codex 对话和当前代码。登录、初始化和选择会话不用每次重复；也可以先离线保存，联网后再上传。

## 4. 在网页回看、分享

打开项目后，可以按日期找对话、浏览代码、比较版本，或复制链接分享当前轮次和代码文件。

点击消息下的 **“采集时的代码”**，就能看到关联的代码快照，再返回来源消息。

![查看对话对应的代码文件](docs/images/code.png)

- **公开项目**：任何人可以阅读；下载、上传和 Fork 等操作需要登录。
- **私有项目**：只有所有者可以查看。新项目默认私有，可在设置中修改。
- **复用别人的项目**：点击 Fork，保存到自己的账户后继续修改。

只能恢复已经保存过的代码；没有关联记录的旧消息会显示“未记录当时代码”。关联记录的是保存时的代码，不代表这条消息单独改了哪些文件。

想知道前后改了什么，选择两个版本，查看对话和代码的差异。

![比较两个版本的变化](docs/images/version-compare.png)

想保留一份自己的副本，点击 Fork，再选择公开或私有。

![选择 Fork 副本的可见性](docs/images/fork.png)

## 5. 带到自己的 Codex 继续

1. 在网页选中对话轮次或代码快照，点击 **“在本机 Codex 中继续”**。
2. 填一个尚不存在的本机目录，选择 Bash 或 PowerShell，点击“复制导入命令”。
3. 到**运行 Codex 的电脑或服务器终端**粘贴执行。
4. 完成后，终端会显示 `codex resume` 命令，运行它即可继续。

![填写本机目录并复制 Codex 导入命令](docs/images/codex-import.png)

生成的 `ctx open` 命令会下载选定版本、恢复代码并创建新的 Codex 会话。文件会放在目标目录的 `code/`，完整对话包保存在 `conversations/`，不覆盖原项目。

首次需在终端登录，并更新到支持 `ctx open` 的工具版本，可用 `ctx open --help` 检查。当前轮次没关联代码时，可先到“代码”标签选择已保存快照。

默认是**上下文注入**，不保证在 Codex 中完整显示历史聊天。需要重建文本时间线时可切换模式，目前仅支持 Codex 0.153.4。[详细说明](docs/cli.md#从网页一步导入本机-codex)

## 已经有导出的对话？

直接在网页点击 **“上传对话包”**，选择文件，预览后保存。支持 `.contextpack`，也支持 Codex、ChatGPT、Claude、DeepSeek 的部分导出格式；具体格式见[导入指南](docs/import-formats.md)。

![上传前预览内容并选择公开或私有](docs/images/upload-preview.png)

也可以在已初始化的项目中用终端导入：

```bash
ctx add ./claude-export.json --platform claude
ctx diff --staged
ctx commit -m "加入之前的讨论"
ctx push
```

需要离线传给别人，用 `ctx export ../project.contextpack` 导出已提交的版本。只有对话、没有代码的包，也可以存储和分享；导入 Codex 时需要[指定已有项目目录](docs/cli.md#codex-导出与导入)。

## 自己运行网站

安装 Python 3.12+ 和 Git 后：

```bash
git clone https://github.com/reflectstars111/ContextHub.git
cd ContextHub
python3 -m contexthub serve --port 8765
```

打开 <http://127.0.0.1:8765> 即可使用，数据默认保存在 `.context-data/`。网站本身不运行模型，也不需要 GPU。

## 更多说明

- [终端命令](docs/cli.md)：分支、合并、恢复、与普通 Git 交换。
- [网页操作](docs/web-guide.md)：编辑、版本历史、Fork 和贡献请求。
- [本地部署](docs/deployment/local.md) / [公网部署](docs/deployment/public-cloudflare.md)：常驻运行、备份与升级。
- [参与开发](CONTRIBUTING.md) · [截图复现](docs/images/README.md)

项目源码采用 [MIT 许可证](LICENSE)。上传内容的许可由原作者决定。
