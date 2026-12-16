#!/usr/bin/env sh
# hvac-3d — установка навыка для всех AI-агентов (macOS / Linux / Git Bash / WSL)
#   curl -fsSL https://raw.githubusercontent.com/Karavip7/hvac-3d/main/install.sh | sh
#   sh install.sh [--all] [--project] [--uninstall]
#     (без флагов)  ~/.agents/skills (Codex, Gemini CLI, Copilot, Cursor, OpenCode, Amp…)
#                   + ~/.claude/skills (Claude Code), + Antigravity, если установлен
#     --all         ещё ~/.copilot, ~/.cursor, ~/.gemini, ~/.codex (для старых версий агентов)
#     --project     в текущий проект: ./.agents/skills и ./.claude/skills
#     --uninstall   удалить из всех этих папок
set -e
NAME=hvac-3d
REPO=Karavip7/hvac-3d
ALL=0; PROJECT=0; UNINSTALL=0
for a in "$@"; do case "$a" in
  --all) ALL=1;; --project) PROJECT=1;; --uninstall) UNINSTALL=1;;
  *) echo "Неизвестный флаг: $a"; exit 1;; esac; done

if [ "$PROJECT" = 1 ]; then
  ROOTS="./.agents/skills ./.claude/skills"
else
  ROOTS="$HOME/.agents/skills $HOME/.claude/skills"
  [ -d "$HOME/.gemini/config" ] && ROOTS="$ROOTS $HOME/.gemini/config/skills"
  [ "$ALL" = 1 ] && ROOTS="$ROOTS $HOME/.copilot/skills $HOME/.cursor/skills $HOME/.gemini/skills $HOME/.codex/skills"
fi

if [ "$UNINSTALL" = 1 ]; then
  for r in $ROOTS; do [ -d "$r/$NAME" ] && rm -rf "$r/$NAME" && echo "удалено: $r/$NAME"; done
  exit 0
fi

# источник: папка скрипта (если запущен из клона) или свежая копия с GitHub
SRC=""
case "$0" in */install.sh|install.sh) D=$(cd "$(dirname "$0")" && pwd); [ -f "$D/SKILL.md" ] && SRC="$D";; esac
if [ -z "$SRC" ]; then
  T=$(mktemp -d)
  if command -v git >/dev/null 2>&1; then
    git clone -q --depth 1 "https://github.com/$REPO" "$T/$NAME"
  else
    curl -fsSL "https://codeload.github.com/$REPO/tar.gz/main" | tar -xz -C "$T"
    mv "$T/$NAME-main" "$T/$NAME"
  fi
  SRC="$T/$NAME"
fi

for r in $ROOTS; do
  mkdir -p "$r"
  rm -rf "$r/$NAME"
  mkdir -p "$r/$NAME"
  (cd "$SRC" && tar -cf - --exclude=.git --exclude=dist . ) | (cd "$r/$NAME" && tar -xf -)
  echo "установлено: $r/$NAME"
done
echo "Готово. Перезапусти агента. Вызов: /hvac-3d <запрос> (Codex: \$hvac-3d) или просто опиши задачу."
