#Requires -Version 7.0
[CmdletBinding()]
param([string]$NodePath, [switch]$Check)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw '仅适用于 Windows。' }
$base = Join-Path $HOME '.codex\qq-notify'
$hook = Join-Path $base 'hooks\startup.mjs'
if (-not (Test-Path -LiteralPath $hook -PathType Leaf)) { throw '请先安装桥接。' }
if (-not $NodePath) {
    $manifest = Join-Path $base 'config\installer.json'
    if (Test-Path -LiteralPath $manifest) { $NodePath = (Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).node }
    else { $NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
}
$node = (Get-Item -LiteralPath $NodePath).FullName
if ([IO.Path]::GetFileName($node) -ine 'node.exe') { throw '请选择 node.exe。' }
$ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$family = (& $ps -NoProfile -NonInteractive -Command '$env:PSModulePath=$PSHOME+''\Modules''; (Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).PackageFamilyName')
if ($family -ne 'OpenAI.Codex_2p2nqsd0c76g0') { throw '无法核实 Codex 应用包。' }
$appId = "$family!App"
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
$shortcut = Join-Path $desktop 'Codex + QQ.lnk'
if (Test-Path -LiteralPath $shortcut) { throw '桌面已有同名快捷方式，未覆盖。' }
$quotedNode = $node.Replace("'","''")
$quotedHook = $hook.Replace("'","''")
# Both tasks run only when the user opens this shortcut. No background logon task.
$cmd = "Start-Process -FilePath (Join-Path `$env:SystemRoot 'explorer.exe') -ArgumentList 'shell:AppsFolder\$appId'; `$env:NODE_OPTIONS=`$null; `$env:NODE_PATH=`$null; & '$quotedNode' '$quotedHook'"
$arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $cmd + '"'
$parseErrors = $null
[void][Management.Automation.Language.Parser]::ParseInput($cmd, [ref]$null, [ref]$parseErrors)
if ($parseErrors) { throw '启动命令无法解析。' }
if ($Check) { Write-Output '启动入口检查通过。'; return }
$wsh = New-Object -ComObject WScript.Shell
$link = $wsh.CreateShortcut($shortcut)
$link.TargetPath = $ps
$link.Arguments = $arguments
$link.WorkingDirectory = $base
$link.Description = '启动 Codex 和 QQ 桥接，保留手动暂停状态'
$link.IconLocation = "$env:SystemRoot\System32\shell32.dll,13"
$link.Save()
$test = $wsh.CreateShortcut($shortcut)
if ($test.Arguments -cne $arguments -or $test.TargetPath -ine $ps) { throw '快捷方式验证未通过。' }
Write-Output $shortcut
