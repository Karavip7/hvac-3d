# hvac-3d — установка навыка для всех AI-агентов (Windows PowerShell)
#   irm https://raw.githubusercontent.com/Karavip7/hvac-3d/main/install.ps1 | iex
#   .\install.ps1 [-All] [-Project] [-Uninstall]
#     (без флагов)  ~\.agents\skills (Codex, Gemini CLI, Copilot, Cursor, OpenCode, Amp…)
#                   + ~\.claude\skills (Claude Code), + Antigravity, если установлен
#     -All          ещё ~\.copilot, ~\.cursor, ~\.gemini, ~\.codex (для старых версий агентов)
#     -Project      в текущий проект: .\.agents\skills и .\.claude\skills
#     -Uninstall    удалить из всех этих папок
param([switch]$All, [switch]$Project, [switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$Name = 'hvac-3d'; $Repo = 'Karavip7/hvac-3d'

if ($Project) {
  $Roots = @("$PWD\.agents\skills", "$PWD\.claude\skills")
} else {
  $Roots = @("$HOME\.agents\skills", "$HOME\.claude\skills")
  if (Test-Path "$HOME\.gemini\config") { $Roots += "$HOME\.gemini\config\skills" }
  if ($All) { $Roots += "$HOME\.copilot\skills", "$HOME\.cursor\skills", "$HOME\.gemini\skills", "$HOME\.codex\skills" }
}

if ($Uninstall) {
  foreach ($r in $Roots) { if (Test-Path "$r\$Name") { Remove-Item -Recurse -Force "$r\$Name"; "удалено: $r\$Name" } }
  return
}

$Src = $null
if ($PSScriptRoot -and (Test-Path "$PSScriptRoot\SKILL.md")) { $Src = $PSScriptRoot }
if (-not $Src) {
  $T = Join-Path ([IO.Path]::GetTempPath()) ("hvac3d_" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $T | Out-Null
  $Zip = "$T\src.zip"
  Invoke-WebRequest -UseBasicParsing "https://codeload.github.com/$Repo/zip/refs/heads/main" -OutFile $Zip
  Expand-Archive $Zip -DestinationPath $T -Force
  $Src = "$T\$Name-main"
}

foreach ($r in $Roots) {
  $Dst = "$r\$Name"
  if (Test-Path $Dst) { Remove-Item -Recurse -Force $Dst }
  New-Item -ItemType Directory -Force $Dst | Out-Null
  Get-ChildItem -Force $Src | Where-Object { $_.Name -notin @('.git', 'dist') } |
    ForEach-Object { Copy-Item -Recurse -Force $_.FullName $Dst }
  "установлено: $Dst"
}
'Готово. Перезапусти агента. Вызов: /hvac-3d <запрос> (Codex: $hvac-3d) или просто опиши задачу.'
