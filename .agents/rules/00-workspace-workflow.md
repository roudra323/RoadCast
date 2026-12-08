---
trigger: always_on
description: Workspace-wide strict verification gates, toolchain boundaries, and single-source-of-truth invariants for RoadCast.
---

# RoadCast Workspace Enforcement Rules

Root engineering invariants live in `AGENTS.md` at the repository root, with stack-specific rules in `frontend/AGENTS.md` and `backend/AGENTS.md`.

## Mandatory Execution & Toolchain Rules

1. **Python / Backend (`backend/`)**:
   - Always use **`uv`** (`uv add`, `uv sync`, `uv run`). Never invoke global `python`, `pip`, `poetry`, or `pipenv`.
   - Enforce `mypy --strict` and `ruff` (`uv run ruff check . && uv run ruff format --check . && uv run mypy . && uv run pytest`) before completing any backend task.
2. **TypeScript / Frontend (`frontend/`)**:
   - Enforce zero `any`, strict `tsconfig` flags (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`), the 3-layer `schema -> api -> hook` pattern, and 60fps `setPaintProperty` WebGL updates.
   - Run `oxlint --deny-warnings src`, `prettier --check src`, `tsc -b`, and `vitest run` before completing any frontend task.
3. **Rule Maintenance**:
   - Keep `frontend/AGENTS.md` and `backend/AGENTS.md` as the canonical rule texts; `.agents/rules/10-typescript-react.md` and `.agents/rules/20-python-django.md` include them directly via `@[...]` so rules never drift across AI coding tools.
