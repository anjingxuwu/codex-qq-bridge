#Requires -Version 7.0
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
if(-not $IsWindows){throw '需要 Windows。'}
$source=Join-Path $PSScriptRoot '..\skills\codex-qq-bridge'
$dir=Join-Path $HOME '.codex\skills'
$dest=Join-Path $dir 'codex-qq-bridge'
if(Test-Path -LiteralPath $dest){throw '同名 Skill 已存在，未覆盖。'}
if(-not (Test-Path -LiteralPath "$source\SKILL.md")){throw '缺少完整 Skill。'}
if(-not (Test-Path -LiteralPath $dir)){New-Item -ItemType Directory -Path $dir | Out-Null}
Copy-Item -LiteralPath $source -Destination $dest -Recurse -ErrorAction Stop
Write-Output "已安装 Skill 指引 $dest 。重新打开 Codex 后生效。未接管机器人。"
