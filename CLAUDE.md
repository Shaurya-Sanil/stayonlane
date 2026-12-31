<!-- stayonlane:start (generated: edit .team/ instead) -->
@AGENTS.md
<!-- stayonlane:end -->

# stayonlane

A git-native CLI that lets a team build with different AIs in separate lanes.
- Why: docs/BRIEF.md
- What (data format, commands, errors): docs/SPEC.md
- Where we are: docs/PLAN.md

## Working agreement
- One phase at a time. Plan first, build after approval, and never start the next phase unasked.
- End each phase with: what was built (3-5 bullets), exact commands to try it, and 3-5 concepts explained in plain language.
- Shaurya is learning. Prefer readable code over clever code, small functions, and comments that explain *why*.
- Ask before adding any dependency, or before any design decision SPEC.md doesn't cover.
- Commit after each working step with a clear message. Never force-push or rewrite history.
- We dogfood: each step is a stayonlane task (`start`, commits `T-00x: ...`, `done`). Then merge it into main yourself (`git merge --no-ff`, push) and check CI; no need to stop between tasks.
- Don't trust memory about AI tools: check their current docs first.

## Code layout
- `src/core/`: all logic. No printing, no `process.exit`. It throws errors that carry a fix.
- `src/cli/`: argument parsing and output only. `main.ts` stays import-free (Node version guard).
- `src/web/`: the React app (browser only, own tsconfig). `src/ui/`: the localhost server for `ui`. Both reuse core.
- `templates/`: generated-file templates.
- `test/`: Vitest. `smoke.test.ts` runs the built CLI.

## Rules of thumb
- Must work on Windows: POSIX paths in data, LF output, git via `execFile` (never a shell).
- Runtime dependencies: only `yaml`. React and Vite are dev-only: the pages are built into `dist/web`. Prefer `node:` built-ins.
- CLI text is ASCII; color only on a terminal, never when piped. Errors are `Error: <what>` then `Fix: <command>`.
- Generated files are deterministic: stable order, no timestamps.
- Keep this file under 40 lines. Put long material in docs/.

## Commands
`npm run build` | `npm test` (builds first) | `npm run lint` | `npm run typecheck` | `npm run format` | `npm run verify` (everything) | `npm run bench` (brief/status timing)
