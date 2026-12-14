# 维护与排查

发送一条新的完成通知前，桥接先清空旧的接续目标。等全部分段发送成功并保存新会话后，QQ 才能继续下发任务。发送中或发送失败时请等待，必要时在桌面目标项目再完成一轮，然后用 /状态 确认。

在 PowerShell 7 中执行以下命令。查看状态和本地校验不会向 QQ 发消息。

```powershell
$qq = "$HOME\.codex\qq-notify\notify.cmd"
& $qq status
& $qq check text
Get-Content "$HOME\.codex\qq-notify\logs\events.jsonl" -Tail 15
```

| 现象 | 处理 |
| --- | --- |
| DISABLED 或 NOT_RUNNING | 确认另一台电脑已经停用，再执行 `& $qq start`。stop 是持续暂停，重新打开桌面也不会解除。 |
| CONNECTING 或 RECONNECTING | 等待后再查。READY 表示接收网关已连接，hasThread 表示本地存在接续记录。 |
| DSH_OWNS_GATEWAY | 退出 DSH 前用其插件管理停用 QQ 插件。桥接只在原插件停用后才接收。 |
| 100016 | 只在腾讯后台和 DSH 界面核对原机器人凭据。更换密钥后确保原 DSH 插件仍停用。 |
| 11255 或 BINDING_MISMATCH | 原用户标识可能属于另一只机器人。核对相同 AppID 下的私聊 /bot-me 身份和 DSH 访问模式，切勿自动更换接收者。 |
| QQ_ACCEPTED | 腾讯返回了消息 ID。检查 delivered 和 parts 是否一致，回执不代表已读。 |
| DESKTOP_QUEUED | 已提交原桌面会话，留意桌面审批请求。已受理时避免重复提交。 |
| NO_CONFIRMED_FAILURE | 某次模型请求失败，仍可能重试。暂不发送失败通知。 |

**停用与恢复**　`stop` 写入暂停标记，切断网关。首次安装在当前用户目录创建日志、设置、随机签名密钥和已验证的接收者指纹。如要完全移除，先等任务结束，确认 stop 完成，再运行 `setup.ps1 -Mode Unregister`。它保留本地数据、其他 Hook 与 DSH 配置，无法接管其他安装器安装的版本。若需恢复原收件方式，再在 DSH 插件管理中手动启用 QQ。若需永久删除本地数据，请先确认不再使用、核对安装目录以及用户 Hook 注册情况。

**运行环境**　桥接只监听 127.0.0.1:38761。默认使用已有 DSH 桌面 profile、腾讯官方 Node SDK 和 Windows x64 的 Codex AppX。DSH 无需常驻，卸载 DSH 或升级其插件可能导致内部路径变化。安装器拒绝覆盖既有 qq-notify。普通启动使用 [SessionStart](https://developers.openai.com/codex/hooks/)，具体执行时机取决于客户端加载会话的时点。只有打开窗口的需求可用专用快捷方式。

**结果与任务**　Stop 只处理主线程，Interrupt 处理手动中断。PostModelRequest 在主线程请求失败后，仅核对同一会话末尾的终态记录，无法判定时不把重试当成失败。客户端强退、缺失事件、平台限流和断网均可能导致漏报。手动暂停、挂起或关闭电脑时不会继续接收。失败与中断不会改变最后一次成功任务的项目。每分钟至多发 16 段，失败时不盲目重发。

**回归检查**　在仓库根目录运行 `node tools/test.mjs`。测试使用临时目录、虚构账号与内存替身，不触碰本机机器人或真实项目。安装后可执行 `& $qq test text`，此命令会向已绑定的私聊真实发送一条测试消息。
