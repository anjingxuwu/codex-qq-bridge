#Requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateSet('Check', 'Install', 'Unregister')]
    [string] $Mode = 'Check',
    [string] $NodePath
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw '需要 Windows 和 PowerShell 7。' }
if (-not $NodePath) {
    $nodeCommand = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $nodeCommand) { throw '请安装 Node.js 22.18+ 或用 -NodePath 指定 DSH 自带的 node.exe。' }
    $NodePath = $nodeCommand.Source
}
$NodePath = (Get-Item -LiteralPath $NodePath).FullName
if ([IO.Path]::GetFileName($NodePath) -ine 'node.exe') { throw '请指定 node.exe 的完整路径。' }
$setup = Join-Path $PSScriptRoot 'setup.mjs'

function Invoke-BridgeSetup {
    param([hashtable] $Request)
    # Keep private input off the process command line and out of console history.
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $Request | ConvertTo-Json -Depth 4 -Compress | & $NodePath $setup
    if ($LASTEXITCODE -ne 0) { throw '操作未完成，请根据上方信息处理。' }
}
$oldOptions = $env:NODE_OPTIONS
$oldPath = $env:NODE_PATH
try {
    $env:NODE_OPTIONS = $null
    $env:NODE_PATH = $null
    & $NodePath -e 'const [major,minor]=process.versions.node.split(/\./).map(Number); process.exit(major>22 || major===22&&minor>=18 ? 0 : 1)'
    if ($LASTEXITCODE -ne 0) { throw '需要 Node.js 22.18 或更高版本。' }
    if ($Mode -eq 'Unregister') {
        Invoke-BridgeSetup @{ mode = 'unregister' }
        return
    }
    $systemPS = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $location = & $systemPS -NoProfile -NonInteractive -Command '$env:PSModulePath=$PSHOME+''\Modules''; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'
    if (-not $location) { throw '请先为本用户安装并打开一次 Windows 版 Codex 桌面端。' }
    $codex = Join-Path $location 'app\resources\codex.exe'
    if (-not (Test-Path -LiteralPath $codex -PathType Leaf)) { throw '在 Codex 桌面安装包中找不到 codex.exe。' }
    Invoke-BridgeSetup @{ mode = 'check'; codex = $codex }
    if ($Mode -eq 'Check') { return }
    if (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue) {
        throw '请先在 QQ 私聊发送 /bot-me 记下自己的 OpenID，完全退出 DSH 后再安装。'
    }
    Write-Host '安装将接管这个机器人的私聊。请先关闭其他电脑上同一机器人的网关。'
    Write-Host '将仅停用 DSH 中的 QQ 插件，写入当前用户的桥接目录和 4 个异步 Hook。'
    Write-Host '所有项目的最终答复、项目名、过滤后的工作目录和模型名可能发送到绑定的 QQ。'
    Write-Host '该私聊可以提交任务，进入桌面队列时沿用原会话权限，包括原会话已经授予的高权限。'
    if ((Read-Host '同意上述操作请输入 YES') -cne 'YES') { throw '已取消。' }
    $protectedId = Read-Host '私聊 /bot-me 返回的本人 OpenID（请勿输入 QQ 号或 AppSecret）' -AsSecureString
    try {
        $request = @{ mode = 'install'; codex = $codex; confirmed = $true
                      peer = [Net.NetworkCredential]::new('', $protectedId).Password.Trim() }
        if (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue) { throw '请先完全退出 DSH。' }
        Invoke-BridgeSetup $request
    } finally {
        $request = $null
        $protectedId.Dispose()
    }
} finally {
    $env:NODE_OPTIONS = $oldOptions
    $env:NODE_PATH = $oldPath
}
