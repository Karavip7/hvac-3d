# hvac-3d

Навык (Agent Skill) для AI-агентов: инженерный 3D-проект частного дома по чертежу или описанию.

- Интерактивная 3D-модель в стиле Revit (Three.js, один HTML-файл): тёплый пол, радиаторы, настенные фанкойлы, котельная, коллекторы в нишах, все трубы в полу.
- Автопроверки трасс: нет труб под потолком и над проёмами, коллекторы заподлицо, петли ТП ≤ 90 м и т. д.
- PDF «Инженерное предложение» для заказчика с планами систем.
- Оборудование и цены берутся только из источника, который укажет пользователь (опросник в начале).

Формат — открытый стандарт [Agent Skills](https://agentskills.io) (`SKILL.md` + папки), поэтому навык работает в Claude, Claude Code, Codex, Gemini CLI, GitHub Copilot, Cursor, OpenCode, Antigravity, Amp и других агентах.

## Установка

### Вариант 1. Одной командой для всех агентов (рекомендуется)

macOS / Linux / Git Bash / WSL:

```bash
curl -fsSL https://raw.githubusercontent.com/Karavip7/hvac-3d/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/Karavip7/hvac-3d/main/install.ps1 | iex
```

Скрипт кладёт навык в:

| Папка | Кто читает |
|---|---|
| `~/.agents/skills/hvac-3d` | Codex, Gemini CLI, GitHub Copilot, Cursor, OpenCode, Amp и др. |
| `~/.claude/skills/hvac-3d` | Claude Code (Copilot и Cursor тоже её видят) |
| `~/.gemini/config/skills/hvac-3d` | Antigravity (если установлен) |

Флаги: `--all` / `-All` — ещё в `~/.copilot`, `~/.cursor`, `~/.gemini`, `~/.codex` (для старых версий агентов); `--project` / `-Project` — только в текущий проект; `--uninstall` / `-Uninstall` — удалить.
Из клона репозитория: `sh install.sh` или `powershell -ExecutionPolicy Bypass -File install.ps1`.

Обновить — запустить ту же команду ещё раз.

### Вариант 2. Через skills CLI (40+ агентов, сам находит установленные)

```bash
npx skills add Karavip7/hvac-3d -g
```

### Вариант 3. Вручную

Скопировать папку репозитория (без `.git`) как `hvac-3d` в папку навыков агента:

| Агент | Глобально | В проекте |
|---|---|---|
| Codex | `~/.agents/skills/` | `.agents/skills/` |
| Claude Code | `~/.claude/skills/` | `.claude/skills/` |
| Gemini CLI | `~/.gemini/skills/` или `~/.agents/skills/` | `.gemini/skills/` |
| GitHub Copilot (CLI, VS Code) | `~/.copilot/skills/` или `~/.agents/skills/` | `.github/skills/` |
| Cursor | `~/.cursor/skills/` или `~/.agents/skills/` | `.cursor/skills/` |
| Antigravity | `~/.gemini/config/skills/` | `.agents/skills/` |

### Чат-приложения (Claude, ChatGPT)

Скачать `hvac-3d.zip` со страницы [Releases](https://github.com/Karavip7/hvac-3d/releases/latest) и загрузить в настройках навыков (Skills). В чатах без доступа к коду и файлам навык работать не будет — нужен агент, который умеет запускать Node и Python.

## Вызов

- Claude / Claude Code / Copilot / Cursor / Gemini: `/hvac-3d <запрос>`
- Codex: `$hvac-3d <запрос>`
- Или просто описать задачу («сделай 3D-проект отопления по этому чертежу») — агент подхватит навык сам.

## Требования для полной работы

Node ≥ 18, Python ≥ 3.9, `pip install playwright pillow numpy && python -m playwright install chromium` (рендер, автопроверки, PDF). Без них агент соберёт модель, но не прогонит проверки и PDF.

## Структура

- `SKILL.md` — инструкции навыка
- `references/` — схема LAYOUT, расчёт нагрузок, правила трассировки и UI, структура PDF
- `scripts/` — рендер-харнесс, проверки правил, сборка PDF
- `templates/` — исходники 3D-модели (Three.js) и сборщики
- `install.sh`, `install.ps1` — установщики
