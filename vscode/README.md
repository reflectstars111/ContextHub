# ContextHub 提示词库

在 VS Code 的命令面板搜索 **ContextHub**。支持插入、复制、打开固定版本、登录、退出，以及将选中的文本保存到私有提示词库。无需安装 ctx。

1. 在 [ContextHub](https://contexthub.reflectstars.dev/?view=prompts) 注册账号，使用「ContextHub: 登录」登录。公开提示词可以匿名浏览。
2. 运行「插入提示词」或「复制提示词」，选择全部可见、我的收藏、我的提示词或本周热门。输入关键词，或留空直接回车。
3. 选择版本后逐个填写变量。如已选中文本，可以直接用选区填写。重复变量只需填一次。插入会在当前编辑器光标处写入纯文本，替换选区前会提示确认。
4. 右键选区可保存为私有提示词。保存时只上传选区、标题和标签，请先检查是否包含密钥。

默认使用 https://contexthub.reflectstars.dev 。在用户设置中修改 `contexthub.origin` 可连接自部署的 HTTPS 根地址或本机 HTTP 服务。请仅连接你信任的 Hub。会话通过 VS Code SecretStorage 按站点保存，密码只用于登录。关键词搜索请求发送到所选 Hub，试填值只在编辑器进程中替换。

## 从源码打包

在 vscode 目录运行 `npx @vscode/vsce@4.1.1 package --no-dependencies --out ../contexthub/static/contexthub-prompts.vsix`。在扩展视图的「…」菜单中选择「从 VSIX 安装」。
