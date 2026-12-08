---
trigger: always_on
description: Workspace-wide strict verification gates, toolchain boundaries, and single-source-of-truth invariants for RoadCast.
---

# RoadCast Workspace Enforcement Rules

Root engineering invariants live in `AGENTS.md` at the repository root, with stack-specific rules in `frontend/AGENTS.md` and `backend/AGENTS.md`.

## Mandatory Execution & Toolchain Rules

0. **Explicit User Permission Gate (Architecture, Settings & Configs)**:
   - **Never** modify `ARCHITECTURE.md` decisions/parameters (route counts, grid steps, thresholds, timeouts, REST contracts, or providers) or project settings/configs/dependencies (`backend/config/settings.py`, `backend/.env.example`, `backend/pyproject.toml`, `backend/Dockerfile`, `frontend/package.json`, `frontend/tsconfig*.json`, `frontend/.oxlintrc.json`, `frontend/.prettierrc`, `frontend/vite.config.ts`, `docker-compose.yml`, `.vscode/settings.json`, `AGENTS.md`, `.agents/rules/*`) without first explaining the proposed change + tradeoff and getting explicit user permission.
   - If a feature or bug reveals a need to adjust a setting, dependency, or architectural parameter, **stop, propose the exact change and reason, and wait for confirmation** before editing.
1. **Python / Backend (`backend/`)**:
   - Always use **`uv`** (`uv add`, `uv sync`, `uv run`). Never invoke global `python`, `pip`, `poetry`, or `pipenv`.
   - Enforce `mypy --strict` and `ruff` (`uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest`) before completing any backend task.
2. **TypeScript / Frontend (`frontend/`)**:
   - Enforce zero `any`, strict `tsconfig` flags (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`), the 3-layer `schema -> api -> hook` pattern, and 60fps `setPaintProperty` WebGL updates.
   - Run `oxlint --deny-warnings src`, `prettier --check src`, `tsc -b`, and `vitest run` before completing any frontend task.
3. **Rule Maintenance**:
   - Keep `frontend/AGENTS.md` and `backend/AGENTS.md` as the canonical rule texts; `.agents/rules/10-typescript-react.md` and `.agents/rules/20-python-django.md` include them directly via `@[...]` so rules never drift across AI coding tools.
