# Codex QQ Bridge

**电脑跑 Codex，手机用 QQ 接着聊。** 在 QQ 收到最终答复后，直接回复下一条任务，Codex 会回到刚才的项目和会话。

![手机发来“接着上次的结果乘 2”，Codex 沿用前一轮的 7，算出 14](docs/cover.svg)

[下载完整安装包](https://github.com/anjingxuwu/codex-qq-bridge/archive/refs/heads/main.zip) · [安装](#安装) · [换机](docs/home.md) · [隐私与权限](SECURITY.md) · [常见问题](docs/operations.md) · [公众号与赞助](#关注与赞助)

**想直接用 Skill？** 下载上面的完整包，在解压后的仓库根目录用 PowerShell 7 运行 `.\tools\install-skill.ps1`，重新打开 Codex，输入「使用 $codex-qq-bridge 检查环境，指导我绑定 QQ」。Skill 会引导你完成下方的配置。

## 它记得上一条结果吗？

我们在同一个 Windows 桌面会话做了两轮测试。第一轮让 Codex 算出 `3+4=7`，第二轮只在 QQ 输入“把上次算式的结果乘 2，只回复算式”。原会话输出 `7×2=14`，腾讯返回了消息回执。

收到任务失败或中断通知后，直接回复“继续”就能接着处理这个任务。无需输入 `/codex`。如果多个项目接连发来通知，可先发 `/状态` 核对当前项目。

- **保留上下文**　回复会发往最近一条完整送达的任务通知所对应的会话。新通知发送不完整时，桥接暂停接收任务，避免误投到旧项目。桌面端正在持有会话时，使用 Codex 自带的消息队列。
- **收完整答复**　最终文字按顺序分段发送，过滤常见凭据。工作日志、工具输出和整段聊天记录不会作为附件发出。
- **只认一个私聊**　机器人和用户身份一起锁定。群聊和其他账号无法分派任务。
- **留在本机**　使用腾讯官方 QQ Bot SDK，本地 HTTP 仅监听回环地址。运行时不需要打开 DSH，无需额外的第三方推送服务。

## 安装

当前版本面向 Windows x64 和默认 Codex 用户目录。需要 Codex 桌面版、PowerShell 7、Node.js 22.18 以上，以及已有的 [DeepSeek Harness QQ 插件](https://github.com/tencent-connect/dsh-qqbot) 和官方机器人绑定。开发时验证的组合包括 Codex CLI 0.177.4、DSH 0.2.2、插件 0.5.5 和腾讯 SDK 1.0.5。版本更新可能改变接口。

**安装前请先读 [权限说明](SECURITY.md)。** 全局通知覆盖所有本机项目，私聊消息可以让原会话实际修改项目文件。不要在无权转发项目结果的电脑上启用。

1. 下载并解压完整仓库。在 DSH 中连接已有机器人。先正常私聊一轮，再发 `/bot-me`，把当前私聊 OpenID 留在本机。完全退出 DSH。若从旧电脑迁移，先按[换机指南](docs/home.md)停掉旧网关。
2. 用 PowerShell 7 在仓库根目录运行下方命令。安装器会提示确认接管，并隐藏输入 OpenID。无需输入 AppSecret。已有桥接时会停止安装，避免覆盖。

```powershell
$setup = '.\skills\codex-qq-bridge\scripts\setup.ps1'
& $setup -Mode Check
& $setup -Mode Install
```

3. 在 Codex 设置的 Hooks 页或 CLI 的 `/hooks` 审阅这四个异步命令。SessionStart 执行 startup.mjs，其余 Stop、Interrupt 和 PostModelRequest 执行 notify.mjs。只信任核对过的本地命令。
4. 启动服务，稍等几秒再查状态。出现 `READY` 后，在目标项目完成一轮普通任务，收到 QQ 通知后直接回复。你的第一条任务可以是“把刚才的结果再解释一下”。

```powershell
$qq = "$HOME\.codex\qq-notify\notify.cmd"
& $qq start
& $qq status
```

**可选的桌面入口**　运行 `.\skills\codex-qq-bridge\scripts\New-CodexShortcut.ps1`，双击生成的“Codex + QQ”即可同时打开两者。不设置 Windows 登录启动项。普通入口依赖 Codex 启动会话，停留在首页未必会触发。

**作为 Skill 使用**　在仓库根目录运行 `.\tools\install-skill.ps1`，或复制整个 `skills/codex-qq-bridge` 目录到 `%USERPROFILE%\.codex\skills\`。重新打开 Codex 后说“使用 $codex-qq-bridge 检查我的 QQ 连接”。Skill 提供安装和维护指引，消息收发由本机桥接进程执行。只复制 SKILL.md 不会启动机器人。

## 日常使用

| 想做什么 | 操作 |
| --- | --- |
| 在 QQ 发任务 | 直接发私聊文字，暂不接收附件 |
| 当前项目是哪一个 | QQ 发 `/状态` |
| 停止桥接本地等待任务 | QQ 发 `/停止`，已交给桌面的任务请在桌面停止 |
| 停用自动唤醒和收发 | PowerShell 运行 `& "$HOME\.codex\qq-notify\notify.cmd" stop` |
| 恢复使用 | 再运行同一命令，最后一个参数改为 `start` |
| 移除本安装器添加的 Hook | 用安装时的 setup.ps1 执行 `-Mode Unregister`，随后按需在 DSH 手动恢复 QQ 插件 |

[查看测试和故障处理](docs/operations.md) · [Codex Hooks](https://developers.openai.com/codex/hooks/) · [Codex App Server](https://developers.openai.com/codex/app-server/) · [腾讯官方 SDK](https://github.com/tencent-connect/qqbot-nodejs)

## 参与项目

如果这套流程帮你少守了一次电脑，欢迎点个 Star，或提交一条兼容性报告。提问题时请写清系统与组件版本、触发步骤和错误码。请勿上传密钥、完整日志或对话截图。

<!-- creator:start -->
## 关注与赞助

我是 [@anjingxuwu](https://github.com/anjingxuwu)。微信搜 **道在AI**，和我一起试用 AI 编程工具，看看哪些能用进日常工作。

<table>
<tr><th>微信公众号 · 道在AI</th><th>自愿赞助</th></tr>
<tr><td align="center" valign="middle"><a href="docs/wechat-channel.png"><img src="docs/wechat-channel.png" width="460" alt="微信搜索道在AI，或扫码关注公众号"></a></td><td align="center" valign="middle"><a href="docs/support.md"><img src="docs/wechat-support.jpg" width="170" alt="微信赞助码，点击查看大图"></a></td></tr>
</table>

点击图片可放大。欢迎用 Star、反馈或[自愿赞助](docs/support.md)支持维护。使用本项目无需付费。

<!-- creator:end -->

本项目是独立的社区工具，未获得 OpenAI、腾讯或 DeepSeek 的官方背书。
