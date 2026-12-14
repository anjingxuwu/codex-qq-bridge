---
name: codex-qq-bridge
description: 在 Windows 上安装、检查或维护 Codex 与腾讯官方 QQ 机器人之间的双向桥接。用于从 QQ 延续最近通知的项目会话、接收完整结果、配置启动联动、迁移电脑或排查断连与重复消息。
---

# Codex QQ Bridge

先识别目标电脑与当前状态。区分已经接管、准备首次安装、从另一台电脑接手。不要把操作手册当成用户对新机器的授权。

## 现有安装

在 PowerShell 中以当前 Windows 用户检查 `$HOME\.codex\qq-notify\notify.cmd`。存在时，优先使用 `& "$HOME\.codex\qq-notify\notify.cmd" status`。只报告状态、回执、段数和网关错误。不要输出凭据、原始私聊 ID、配置文件、对话或进程参数。

- RUNNING 是 HTTP 服务状态，BINDING_MATCHED 是固定身份校验，READY 是接收网关。QQ_ACCEPTED 代表腾讯给出了发送回执。区分这四个结果。
- QQ 普通文字（包括“继续”）接续最近一条已完整发送的主会话任务通知，完成、失败和中断都适用。新通知发送前先清除旧目标。发送不完整或会话信息无效时，停止接续，不回退到旧项目。手动消息、测试和本地检查不改变目标。多个项目交替通知时，可先发 /状态 核对当前项目。失败或中断不会自动重试。
- 用户要求启动或暂停时执行同一命令的 start 或 stop。停止会保留暂停标记。不要自动恢复另一台已暂停的桥接。
- 已获准发测试消息时使用 test text 或 test markdown。仅检查本地用 check text。验证真实收件时让本人向机器人发无敏感信息的简短任务，核对同一会话的完成事件和唯一回执。不要替用户编造接收确认。
- 收不到时只查看 logs/events.jsonl 最近的状态字段。检查本机 SessionStart、Stop、Interrupt、PostModelRequest 是否异步、已启用且受信任。不要注册 SubagentStop 或绕过信任机制。

## 首次安装与换机

以本文件所在目录为基准运行脚本。需要 Windows x64 上的 Codex 桌面端、PowerShell 7、Node.js 22.18+ 和本机已绑定的 DeepSeek Harness 桌面版 QQ 插件。只用腾讯官方 SDK。预检命令为 `./scripts/setup.ps1 -Mode Check`，必要时传 `-NodePath` 指定已安装的 node.exe。若存在旧安装，不要覆盖，转到现有安装流程。

1. 换机时先在旧机执行 stop，等 STOPPED 或 ALREADY_STOPPED，再让新机接管。/停止 只处理任务。同一机器人只运行一条接收连接。不要复制旧机的 .codex、.dsh、local.key、会话标识或日志。项目和 Codex 会话不会随 Skill 同步。通过已有 Git 远端或脱敏备份交接项目与进度说明。下发任务前请用 /状态 核对。
2. 在新机由本人在 DSH 绑定已有机器人，私聊普通文本一轮，再发 /bot-me 获取本机验证需要的 OpenID。此信息只在安装脚本本地输入。退出 DSH，完成绑定后再运行 Check。
3. 说明将停用 DSH 内 QQ 插件、安装本机桥接、合并四个用户 Hook、转发所有项目的最终答复，允许绑定的私聊用户以原会话权限发任务。由本人在交互式 PowerShell 7 中执行 `./scripts/setup.ps1 -Mode Install` 并确认，勿代填 YES 或要求把凭据发到对话里。
4. 在 Codex 设置的 Hooks 或 CLI /hooks 中只审阅新增的四个命令。新建会话或执行 start。等 READY 后在本机项目完成首个任务，确保新机有可延续的会话。SessionStart 依赖会话启动。如需打开窗口即接收，可按用户要求运行 `./scripts/New-CodexShortcut.ps1` 添加桌面联动快捷方式。

## 失败处理与退出

100016 时在 DSH 内核对原机器人凭据。11255 或 BINDING_MISMATCH 时确认 OpenID 对应当前 AppID。不得放开所有私聊或改用最近来信者。桌面已有写入者时应走官方队列。不要自动重交已受理的任务，不要替用户批准额外权限。

如要求撤销，先 stop。只有安装器创建的安装才用 `./scripts/setup.ps1 -Mode Unregister`。保留用户文件、其他 Hook 和 DSH 设置。交还收件权时确认桥接已停，再恢复 DSH 端 QQ 插件。
