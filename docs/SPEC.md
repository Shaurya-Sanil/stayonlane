# stayonlane spec

> Status: **draft v0.1 for approval** (Phase 0, 2026-12-04).
> The *why* is in [BRIEF.md](BRIEF.md). This file is the *what*: data format, commands, errors, budgets.
> Decisions that refine the brief are marked **[refines brief]**.

## 1. Glossary

| Term | Meaning |
|---|---|
| Member | A person on the team. Identified by one or more git emails. |
| Leader | A member with `role: leader`. Creates lanes, tasks and contracts. A team may have several. |
| Lane | A named part of the codebase (path globs) owned by one or more members. |
| Task | One unit of work inside one lane. One file in `.team/tasks/`. |
| Contract | An agreement between lanes (API shape, shared type, component props). One file in `.team/contracts/`. |
| Shared file | A file every lane may need to touch (`package.json`, lockfile, router). Listed in `team.yml`. Edited using the shared-file protocol (§9). |
| Board | All tasks with their live status: main's files with the teammates' task branches laid over them (§5.3). |

## 2. Data format

### 2.1 Layout

```
.team/
  team.yml                    project, lanes, shared files, settings   (leaders edit)
  members/<id>.yml            one file per member                      [refines brief]
  PROJECT.md                  what we're building, stack, goals (short prose)
  ARCHITECTURE.md             Mermaid diagram + folder map
  RULES.md                    conventions, one "## Section" per topic
  contracts/<name>.md         agreements between lanes
  tasks/T-012-login-page.md   one file per open task
  archive/T-009-signup.md     finished tasks; agents never read these
  inbox/<member>-<slug>.md    ideas and requests waiting for a decision (§14.5)
  prototypes/<round>.md       prototype rounds: who's in, the brief, the pick (§16)
  plan.yml, plan-request.md   drafts from `plan`, never committed (§13)
AGENTS.md                     generated block between markers + your own text
prototypes/<round>/<id>/      one person's prototype; only they edit it (§16)
TODO.md                       generated block: each person's tasks and the prompt for their AI (§18.3)
.github/workflows/stayonlane.yml   generated: checks every push, merges what passes (§18.6)
<lane home>/AGENTS.md         tiny generated lane block (lanes with `notes` only)
.github/CODEOWNERS, .github/pull_request_template.md   generated (§3.5)
.agents/rules/stayonlane-lane-<id>.md   generated for Antigravity (§3.6)
```

Per-clone state lives in `<git common dir>/stayonlane/state.json` and is never committed **[refines brief: replaces `.team/state/`]**. It holds `lastUpdateAt` (written by `update`, §15.1). Next to it, `news.json` holds the team news (§17).

### 2.2 `team.yml`

```yaml
version: 1
project: Campus Eats
lanes:
  - id: auth
    owners: [riya]
    paths: [src/pages/login/**, src/components/auth/**]
    home: src/components/auth   # optional; where the lane AGENTS.md goes
    rules: [Frontend, Naming]   # optional; RULES.md sections brief points to
    notes: Use the useAuth() hook for all session access.
  - id: layout
    owners: [arjun]
    paths: [src/components/layout/**]
shared: [package.json, package-lock.json, src/router.tsx]
settings:
  mainBranch: main
  remote: origin
  strict: false                 # true: lane violations block instead of warn
  quietAfter: 3d                # an in-progress task with no commit for this long is "quiet" (§14.1)
  command: npx stayonlane       # how generated files tell agents to run us
  agents: [claude]              # the AI tools the group uses (§3.3)
  budgets: {}                   # override any limit in §8, e.g. { brief: 600 }
```

| Field | Required | Rules |
|---|---|---|
| `version` | yes | `1` |
| `project` | yes | 1-60 characters |
| `lanes[].id` | yes | `a-z0-9-`, unique |
| `lanes[].owners` | yes | 1 or more member ids |
| `lanes[].paths` | yes | 1 or more POSIX globs, relative to repo root |
| `lanes[].home` | no | folder; default = literal folder prefix of the first path; no lane AGENTS.md if that is the repo root |
| `lanes[].rules` | no | names of `## ` sections in RULES.md |
| `lanes[].notes` | no | max 150 tokens (§8) |
| `shared` | no | globs |
| `settings.*` | no | defaults as shown above |

Lane ownership lives **only** here (`owners`). It is never copied into member files, so there is one place to change it.

### 2.3 `members/<id>.yml` [refines brief]

One file per member, so `join` and `member add` never touch the same file as anyone else, and two people joining at once can't conflict.

```yaml
name: Riya Sharma
role: member          # leader | member
emails: [riya@example.com, 1234+riya@users.noreply.github.com]
github: riya-s        # GitHub username, used for CODEOWNERS (Phase 4)
```

- The file name is the member id: `a-z0-9-`.
- Emails are compared in lowercase. One email belongs to at most one member.

### 2.4 Task files

The file name is `tasks/<id>-<slug>.md`. The slug is the title in lowercase, with runs of non-alphanumerics turned into `-`, capped at 40 characters.

```markdown
---
id: T-012
title: Login page
lane: auth
owner: riya
status: in-progress
depends_on: [T-009]
contracts: [api-auth]
---
Goal: Email + password login form that calls POST /api/login.
Acceptance:
- Shows validation errors inline
- Stores token per contracts/api-auth.md
```

| Field | Required | Rules |
|---|---|---|
| `id` | yes | `T-` followed by 3 or more digits. Unique across `tasks/`, `archive/` and task branches. New id = highest seen + 1 (on collision, `check` reports it). |
| `title` | yes | 1-80 characters |
| `lane` | yes | an existing lane id |
| `owner` | no | member id. Empty means unassigned. |
| `status` | yes | `todo`, `in-progress` or `done` **[refines brief]**. "In review" is *shown*, not stored (§5.3). |
| `depends_on` | no | task ids |
| `contracts` | no | contract names |
| `from` | no | the member whose idea this task was (§14.5). Set by `inbox accept`. |
| `prototype` | no | the prototype round this task is for (§16). Set by `prototype new`. |

The whole file must stay within 300 tokens. There are no dates or authors in it, because git records those (`from` is whose idea it was, not who wrote the file).

### 2.5 Contracts and RULES.md

A contract is `contracts/<name>.md`, with frontmatter fields `name`, `provider` (lane id), `consumers` (lane ids) and `summary` (at most 80 characters, which `brief` prints), followed by a short body. Leaders edit contracts. Everyone else asks for the change with `request` (§21).

`RULES.md` uses one `## ` heading per topic, each at most 400 tokens. `brief` refers to sections by heading (`RULES.md sections Frontend, Naming`), so agents read one section, not the whole file.

### 2.6 Determinism (no merge conflicts, no noise)

- **Writing:** UTF-8 without BOM, LF line endings, exactly one trailing newline. YAML keys in the order shown above. Generated lists sorted by id. No timestamps in any committed file.
- **Reading:** CRLF and BOM are accepted, so Windows edits never break parsing.
- **Rewriting** a YAML file keeps the human's comments (`yaml` Document API).
- **Paths** in data are POSIX (`src/a/b.ts`) and relative to the repo root. They are converted with `node:path` only when touching the disk.
- **Line endings:** a generated `.gitattributes` block pins `.team/**`, `AGENTS.md` and `CLAUDE.md` to `eol=lf`.

## 3. Generated files

Generated files come from `.team/` only, so the same input always gives the same bytes. stayonlane only writes between its markers, and everything outside them belongs to the user. `init` and `generate` write them, as does any command that changes their inputs. `check` reports generated files that are out of date.

The tool was called `stayinlane` until 0.1.0. Repos set up then have that name in their marker blocks, commit hook, Antigravity rule files (`stayinlane-lane-<id>.md`) and site marker (`.stayinlane-site`). Those still count as ours: `generate` replaces the blocks and removes the old rule files, `hooks install` replaces the hook, and `site` replaces the folder (`src/core/legacy.ts`).

### 3.1 Root `AGENTS.md` block (max 600 tokens)

The block only mentions commands that exist in the installed version. This is the Phase 7 version (§15.3) with the team news (§17), at about 560 tokens:

```markdown
<!-- stayonlane:start (generated: edit .team/ instead) -->
# Team workflow
This repo is built by a team. Each person and their AI owns a lane.
You keep the team's records for your person, without asking first. After each
stayonlane command, tell them in one or two plain sentences what it did and what's next.

When a session starts:
1. Run `npx stayonlane sync` (offline? carry on), then `npx stayonlane brief`
   and follow it. Don't read the whole .team/ folder.
   Tell your person what changed for them.
2. Run `npx stayonlane start <task>` yourself for the task brief names,
   and say which and why. Nothing fits what your person asked?
   Say so: a leader adds tasks.

While you work:
3. Only edit files in your lane (brief lists them). Need a change elsewhere?
   Run `npx stayonlane request <lane> "<what>"` yourself, and tell your person.
4. Never edit .team/contracts/ or .team/RULES.md. If they need to change,
   run `npx stayonlane propose "<what>"` yourself, and tell your person.
5. Shared files (brief lists them): smallest possible edit, append instead of reordering,
   and add "shared: <file>" to the commit message.
6. Commit as you go and push (`git push`), so the team sees your progress.
   Start every commit message with the task ID, e.g. `T-012: add login form`.
7. "Team news from stayonlane" may show up by itself: tell your person what matters
   to them. If it never does, run `npx stayonlane news` after each push. SAME FILE means
   a teammate changed that file too: stop editing it, and tell your person first.

When the task is finished (it does what its goal and acceptance say, and passes the
checks brief names; with no Checks line, the repo's own checks, if it has any):
8. Run `npx stayonlane done` (it pushes and opens the pull request, or says how),
   then `npx stayonlane update`. Show your person the update as it is, so they can
   paste it into the group chat.
   Stopping before that (blocked, or the session ends)? Commit, push, run
   `npx stayonlane update` and show it, and say what's left.

The team's decisions are for people: don't run assign, task new, inbox accept or
decline, member add or remove, lane add, prototype new or pick, or merge pull
requests, unless your person asks you to.
Rules: .team/RULES.md. Read the sections brief names, or the ones your change needs.
<!-- stayonlane:end -->
```

`npx stayonlane` comes from `settings.command`. (Claude Code strips HTML comments before loading, so the markers cost it nothing.)

### 3.2 Lane `AGENTS.md` (max 150 tokens)

This is written to `<lane home>/AGENTS.md` for each lane that has `notes`. Agents read the nearest `AGENTS.md`, so these rules load only while the agent works in that folder.

```markdown
<!-- stayonlane:start (generated: edit .team/team.yml instead) -->
Lane: auth (owner: Riya). Use the useAuth() hook for all session access.
<!-- stayonlane:end -->
```

### 3.3 Pointer files (only for tools listed in `settings.agents`)

Pointers are one-line imports, never copies, so nothing is loaded twice. See §11 for the evidence.

| `agents` value | File | Content |
|---|---|---|
| `claude` | `CLAUDE.md` at the root, plus next to every lane `AGENTS.md` | a marker block containing `@AGENTS.md` (inserted at the top if the file already exists) |
| `gemini` | `.gemini/settings.json` | sets `context.fileName` to `["AGENTS.md", "GEMINI.md"]` and keeps every other key |
| `antigravity` | `.agents/rules/stayonlane-lane-<id>.md` | one rule file per lane (§3.6), because Antigravity skips `AGENTS.md` files in subfolders |
| anything else | nothing | the tool reads `AGENTS.md` natively |

### 3.4 `.gitattributes` block

```
# stayonlane:start (generated)
.team/** text eol=lf
AGENTS.md text eol=lf
CLAUDE.md text eol=lf
# stayonlane:end
```

### 3.5 GitHub files (Phase 4)

**`.github/CODEOWNERS`**:
- GitHub asks a lane's owners to review any pull request that touches it.
- It's written only when at least one member has a `github` username, and between `# stayonlane:` markers like `.gitattributes`.
- There's one line per lane path, in `team.yml` order, then one per shared file (shared files belong to the leaders). GitHub lets later lines win, so the leaders win on shared files.
- Owners without a `github` username are left out (never emails: they would put private addresses in the repo). A line with no owner left is skipped.
- Every pattern starts with `/`. In CODEOWNERS a pattern without a slash matches at any depth, so `package.json` alone would also catch `server/package.json`.
- `{a,b}` in a glob is written as two lines, because GitHub's docs don't list braces. Patterns CODEOWNERS can't express (`[ ]` ranges, `!`, `#`, spaces) become a comment line saying so; GitHub would skip such a line anyway.
- **Which file:** GitHub reads only the first CODEOWNERS it finds in `.github/`, the root, then `docs/`. So the block goes into whichever of those already exists, after the team's own lines; only if none exists is `.github/CODEOWNERS` created. A second file would silently switch off the team's own.
- GitHub only asks people with write access to the repo, and reads CODEOWNERS from the pull request's base branch (checked in GitHub's docs, 2026-12-06).

```
# stayonlane:start (generated: edit .team/team.yml instead)
/src/pages/** @riya-s
/server/** @shaurya
/package.json @shaurya
# stayonlane:end
```

**`.github/pull_request_template.md`** is a short block between HTML-comment markers, at the top: the task id, what changed, how to check it, and files outside your lane (so their owners review them). The hints are HTML comments, so they don't show in the pull request. If the team already has a single template (`pull_request_template.md` in `.github/`, the root or `docs/`, either case), the block goes into it instead. GitHub fills the template into new pull requests once it's on the default branch.

```markdown
<!-- stayonlane:start (generated: add your own text outside this block) -->
**Task:** T-
<!-- the task id from .team/tasks/, like T-012 -->

**What changed**
<!-- one or two lines -->

**How to check it**
<!-- the steps a reviewer follows -->

**Files outside my lane**
<!-- none, or which ones and why: their owners should review them -->
<!-- stayonlane:end -->
```

`generate` prints the files it removed apart from the ones it updated (a lane or tool went away, or nobody has a GitHub username any more).

### 3.6 Antigravity lane rules (Phase 4)

Antigravity reads the root `AGENTS.md`, so `brief` works there. It doesn't load `AGENTS.md` files from subfolders, even when its agent edits files in them (§11).

So when `settings.agents` includes `antigravity`, every lane gets `.agents/rules/stayonlane-lane-<id>.md`, a rule Antigravity loads only while its agent works on matching files:

```markdown
---
trigger: glob
globs: "src/pages/**, src/components/auth/**"
description: "Lane web, owned by Riya"
---
<!-- stayonlane: generated from .team/team.yml; edit that instead -->
These files are lane web (owner: Riya). Edit them only if web is your lane (`npx stayonlane brief` says).
Otherwise run `npx stayonlane request web "<what>"` yourself, and tell your person.
Use the useAuth() hook for all session access.
```

- **`globs`** is one quoted, comma-separated string. A `{a,b}` in a path is written out as separate patterns.
- **The last line** is the lane's `notes`, if it has any.
- **The `laneAgents` budget (§8)** applies to each file.
- **`generate` owns every `stayonlane-lane-*.md`** in that folder, so a removed lane's file is removed too (and all of them when `antigravity` leaves `settings.agents`). Your own rule files are never touched.
- **The frontmatter matters:** Antigravity silently ignores a rule file with a missing or wrong frontmatter, and tests pin it.

## 4. Identity

`git config user.email` is lowercased and matched against the `emails` in `members/*.yml`. Once `join` has stored your email, every command knows who you are and never asks again.

| Situation | Message |
|---|---|
| git has no email | `Error: git doesn't know your email yet.` / `Fix: git config --global user.email "you@example.com"` |
| email not linked | `Error: your git email (x@y.com) isn't linked to a team member.` / `Fix: npx stayonlane join` |
| email on 2 members | `Error: x@y.com is listed for both riya and arjun.` / `Fix: remove it from one of .team/members/riya.yml or arjun.yml` |

## 5. Git model

### 5.1 Branches

Each task gets one branch, `lanes/<id>-<slug>` (e.g. `lanes/T-012-login-page`), created from the tip of `<remote>/<mainBranch>`.

### 5.2 Who commits where

**Team changes** (`init`, `member add`, `lane add`, `task new`, `assign`, `join`) produce one commit that contains only the `.team/` and generated files they changed. The commit message starts with `team:`.

1. The commit is built on top of the latest main (fetched first) with git plumbing and a temporary index, so your working files, staged work and current branch are never touched. If main is checked out, it then fast-forwards to the new commit.
2. It is pushed to main. If someone pushed first (or at the same moment: git reports a failed ref lock or "incorrect old value", and whatever the wording, a refused push is retried if main moved on the remote meanwhile), the change is recomputed on the new main and pushed again, up to 3 times. If main is protected, the same commit is pushed to `lanes/team-<what>` instead and the PR link is printed. Your local main never diverges, because it only moves forward to what the remote accepted.
3. With no remote or no network, the commit stays local and the next `sync` pushes it.

`join` reads the team from the freshly fetched main, not from your files, so it works in a clone made before `init` or before the leader added you. Without an id and with no terminal to ask in, it exits with code 2 and lists the members not linked yet.

**Task progress** (`start`, `done`) is a normal commit of the task file on the task branch, followed by `git push -u`. This is how teammates see claims without anything being pushed to main **[refines brief]**.

### 5.3 The board: main plus task branches

`status` and `brief` work out each task's live state with no network call. The first matching source in this list wins:

1. The task is in `archive/` on main: **done**.
2. A task branch `lanes/<id>-*` exists, either local or fetched from the remote. Its copy of the task file is the live state. If it says `done`, the board shows **in review**, because the PR isn't merged yet.
3. The task file on main.

Some consequences:

- Merging the PR archives the task. No follow-up commit is needed **[refines brief]**.
- If a PR is closed and its branch deleted, the task goes back to `todo` on its own.
- Two different members' branches for one task are shown as a warning on the board.

Reads take three rounds of git processes: `rev-parse`; then `config`, `for-each-ref` and an `ls-tree` of each copy of main, side by side; then one `cat-file --batch` for every file content. A `merge-base` is added only when the local and remote main differ. On Windows each git process costs about 30-40 ms to start, so rounds matter more than the process count. `npm run bench` measures it.

### 5.4 Staleness

Teammate data is only as fresh as the last fetch. `brief` and `status` always print its age, for example `as of last fetch: 2h ago; refresh: npx stayonlane sync`, or `never fetched`. The age is the modification time of `FETCH_HEAD` in the git common dir. That's one `fs.stat` with no git process, and it also counts fetches done by your IDE. Git touches that file even when a fetch fails, so ours run with `--no-write-fetch-head`, and we set the time only after a download that worked: offline, the board never says "just now".

### 5.5 Safety rules

- stayonlane never force-pushes, rebases, amends, runs `reset`, deletes branches, or discards uncommitted changes.
- Pulls are `--ff-only`. When one fails, the tool explains why and prints a safe fix (a merge, never a rebase).
- A commit contains only the files the command changed.
- `--dry-run` on any command that writes prints the files it would change and the git commands it would run, then stops.

## 6. Commands

The general form is `stayonlane <command> [args] [--dry-run] [--json] [-h|--help]`, plus `stayonlane -v|--version`. Interactive questions use `node:readline`, and every one of them has a flag so tests and scripts can skip the question. Rows marked "L" are for leaders.

### 6.1 Phase 1: the collaboration loop

| Command | Who | What it does | Commits / pushes |
|---|---|---|---|
| `init [--yes] [--project X] [--member id --name N] [--github G] [--agents a,b] [--main B]` | L | Creates `.team/` (team.yml, your leader member file, PROJECT/ARCHITECTURE/RULES starter files, empty contracts/tasks/archive) and the generated files. Asks for the project, you, and your AI tools ("Which AI tools does your group use? (e.g. antigravity, claude, codex, cursor)", default `claude`). It doesn't ask about lanes: lanes need owners, so the flow is `init`, then `member add`, then `lane add`, and `init` prints those next commands. Shared files default to the package/lock files that exist. | team change |
| `member add <id> --name N [--email E] [--github G] [--leader]` | L | Writes `members/<id>.yml`. | team change |
| `member remove <id>` | L | Takes someone off the team (Phase 8): deletes `members/<id>.yml`, takes them out of lanes they share, and leaves their to-do tasks with no owner. Refuses, with a fix, while they have a task in progress (main's owner counts over an old branch claim) or are a lane's only owner, and for yourself. Git history keeps their commits. | team change |
| `lane add <id> --paths "a/**,b/**" --owner riya [--notes T] [--rules A,B]` | L | Adds the lane to team.yml, warns if it overlaps another lane, then regenerates. | team change |
| `task new "<title>" --lane L [--owner M] [--goal T] [--depends T-009] [--contracts C]` | L | Writes `tasks/T-NNN-slug.md` with a Goal/Acceptance template and prints its path. | team change |
| `assign <task> <member> [--force]` | L | Sets `owner`. Fetches task branches first, then refuses if the task is in progress on someone else's branch, unless `--force`. Warns if the member doesn't own the lane. | team change |
| `join [<member-id>] [--new --name N]` | all | Links your git email to a member: picks from a list, or creates your own member file with `--new`. The list ends with "I'm not on the list (add me)", which asks your name and does the same as `--new`. When your git name matches one member who hasn't joined (the full name, or else a first name only one of them has), Enter picks them. Running it again does nothing and is safe. Prints your lanes, your tasks, and the next command, then points to the board (§6.4). | team change |
| `start <task>` | all | Fetches (`--prune`). Checks the task is yours or unassigned and isn't claimed by anyone else. Creates the task branch from the newest main, sets `in-progress` and `owner`, then commits `T-012: start` (only the task file) and pushes with `-u`. If the branch is already yours, it switches to it. If someone else claimed it but the leader has since assigned it to you (`assign --force`), it continues their branch with `T-012: start (taking over from <id>)`. Uncommitted changes come along when git allows it, and it says so. Warns about unfinished `depends_on`, a lane that isn't yours, and an offline start. Accepts `T-012`, `t-12` or `12`. | task branch |
| `brief [--json]` | all, mainly AIs | Prints this person's context in at most 500 tokens (§6.2). Read-only, no network. | none |
| `status [--all] [--json]` | all | Prints the board grouped as todo / in progress / in review, plus a done count, the staleness line, and warnings. | none |
| `sync` | all | Runs `git fetch --prune`. On main it fast-forwards. On a task branch it only fast-forwards your local main, and tells you if main changed something your task depends on (`Fix: git merge origin/main`). Prints what's new since you last heard, at most 10 lines (§17), and pushes any pending team commits. If main changed on both sides, it changes nothing and prints the merge fix (`git pull --no-rebase && git push`). Being offline is an error (exit 1), since nothing was synced. | maybe pushes |
| `done [<task>] [--no-pr]` | task owner | Requires a clean working tree. Sets `status: done`, moves the file to `archive/`, commits `T-012: done` and pushes. Opens the PR with `gh` if it's installed and logged in (only tried for GitHub remotes); otherwise prints the compare URL, or for other hosts says to open a PR by hand. Untracked files count as uncommitted. Warns if the branch has no commits besides the claim. Running it again re-pushes and re-checks the PR. Lists the tasks that waited on this one, and ends with the `update` hint (§15.2). | task branch |
| `generate [--check]` | all | Rewrites the generated files from `.team/` and lists what changed. Doesn't commit. With `--check` it writes nothing and exits 1 if anything is out of date. **[refines brief: new command]** | none |

Phase 2 added two commands for the web UI, both specified in §12: `ui [--port N] [--no-open]` serves the pages on this computer, with buttons that make the same commits as the commands above, and `site [--out _site]` exports them as a read-only website.

Phase 3 adds `plan`, `plan check` and `plan apply [--yes]`, specified in §13: the leader describes the app and the group, their AI splits the work, and stayonlane checks the split and applies it.

### 6.2 `brief` output (target at most 500 tokens; this one is about 220)

```
You: Riya (riya) | lanes: auth | branch: lanes/T-012-login-page
Task T-012 Login page [in-progress]
  Goal: Email + password login form that calls POST /api/login.
  Acceptance: shows validation errors inline; stores token per api-auth
  Depends on: T-009 Signup API [done]
Your files: src/pages/login/**, src/components/auth/**
Shared files (minimal edits, add "shared: <file>" to commit): package.json, src/router.tsx
Contracts: api-auth (POST /api/login -> { token }) at .team/contracts/api-auth.md
Rules: .team/RULES.md sections Frontend, Naming. Lane notes: src/components/auth/AGENTS.md
Teammates (as of last fetch: 2h ago; refresh: npx stayonlane sync):
  Arjun T-010 Navbar [in-progress] | Meera T-014 Dashboard [in review]
News from your team: RULES.md (Naming); new task T-015 for you
Next: commit as "T-012: <what>"; when finished run `npx stayonlane done`.
```

How the current task is chosen: the task named by the current `lanes/<id>-*` branch; otherwise your only in-progress task; otherwise a list of your todo tasks with `Fix: npx stayonlane start T-013`. When you have no tasks, it lists the unassigned tasks in your lanes. "News from your team" is what changed in the last 24 hours, from the news log (§17), so `brief` needs no network. When your task and a teammate's both change a file, a `SAME FILE:` line says so, and it's never cut. A leader also gets a `BEFORE YOU MERGE:` line when two teammates' tasks do (§17.3).

### 6.3 Later phases (specified in detail when each phase starts)

| Command | Purpose |
|---|---|
| `check` | Validates `.team/`, budgets (§8), out-of-date generated files, lane violations (§9), and duplicate task ids (§14.2). |
| `check --commit <file>` | What the commit hook runs on the staged files and the message (§14.3). |
| `hooks install` / `hooks uninstall` | The commit hook, in git's own hooks folder [refines: was pre-commit through `core.hooksPath`, §14.3]. |
| `report [--md] [--member <id> \| --me]` | Per-member evidence from git and task files, and "your part, for the demo" (§14.4). |
| `request`, `inbox` | Asking for something new or for a change in someone's part, one file each in `.team/inbox/`, and the answers (§14.5, §21). |
| `check --ci` | Phase 5, with the GitHub Action that checks pull requests. |

### 6.4 Getting the group in: `invite` (Phase 6)

The first 10 minutes of a team: the leader sets up and plans, and everyone else joins. Two things keep anyone from getting lost.

**The invite.** `invite` (anyone, read-only) prints the message to send the group, plain ASCII so it pastes anywhere. [Since Phase 11 it's one message per person that holds everything, and it refuses while it's too early: §19.2.]

```
You're in the Campus Eats team on stayonlane. To join (about 5 minutes):
1. Install Node.js 22.20 or newer (https://nodejs.org) and git.
2. Get the repo:   git clone https://github.com/campus/campus-eats.git
3. Join the team:  cd campus-eats   then   npx stayonlane join
It shows your part and your first task. To see the team's board:  npx stayonlane ui
```

- It's preceded by `Send this to your group:`, and on GitHub by `First give each teammate access on GitHub ("Add people"): https://github.com/<owner>/<repo>/settings/access`.
- The clone link comes from the `settings.remote` URL. A GitHub remote (https or SSH) becomes its https link, since friends rarely have SSH keys. A user name, password or token in an https link is removed: git can keep a token there, and the message goes into group chats. Other links are kept as they are.
- With no remote, step 2 says to get the repo from the leader, and a warning says how to put it online.
- `plan apply` prints the invite after a plan that adds teammates. `init` lists `invite` in its next steps.
- The same message is in the snapshot (§12.1), for the page's "Copy the invite".

**The board.** `join` and `plan apply` end with `See your team's board in your browser:  <command> ui`. In a terminal they ask `Open it now? (y/N)`, and a yes runs `ui`. [Since Phase 11 it opens by itself: §19.3.]

## 7. Errors and output

- Output text is plain ASCII, which works in every Windows console and costs fewer tokens.
- **Color, only on a terminal [refines §7]:** people skip walls of text, so the parts that matter get color:
  - `Error:` bold red, `Warning:` bold yellow;
  - `Fix:`, `Next:` and `Then:` (what you must do yourself) a bold cyan label, with the command after it in bold;
  - success lines green, headings bold, hints dim.

  Color is added (with Node's `util.styleText`) only when that output stream is a terminal. `NO_COLOR` or `NODE_DISABLE_COLORS` turns it off, and `FORCE_COLOR` turns it on. AI tools, pipes and CI get plain text, so tokens don't change. Core never colors anything: the CLI does.
- An error is always two lines and exits with code 1:
  ```
  Error: T-012 is already in progress by Arjun (branch lanes/T-012-login-page).
  Fix: npx stayonlane status   (then pick another task, or ask your leader to reassign it)
  ```
- Warnings start with `Warning:` and exit with code 0. Bad usage prints the command's usage and exits with code 2. `check --commit` exits with 3 when a strict lane violation blocks a commit (§14.3).
- No stack traces, unless `STAYONLANE_DEBUG=1` is set.
- **Node version guard:** the entry file checks `process.versions.node` before loading anything else. On Node older than 22.20 it prints:
  ```
  Error: stayonlane needs Node.js 22.20.0 or newer, but this computer has 18.17.0.
  Fix: install the LTS version from https://nodejs.org, then open a new terminal.
  ```
- Core functions never print or exit. They return values or throw `LanesError { message, fix }`, and the CLI does the formatting.

## 8. Token budgets

Tokens are estimated as `ceil(characters / 4)`, measured on the exact file or output. `check` warns when a budget is exceeded (in strict mode it's an error). Every budget can be overridden in `settings.budgets`.

| Key | What | Default |
|---|---|---|
| `agentsBlock` | the root `AGENTS.md` block | 600 |
| `brief` | `brief` output | 500 |
| `task` | one task file | 300 |
| `laneAgents` | one lane `AGENTS.md` block | 150 |
| `rulesSection` | one `## ` section of RULES.md | 400 |
| `pointer` | one pointer file | 20 |

## 9. Lanes, shared files, enforcement

- **Matching:** `path.posix.matchesGlob(file, glob)` (built into Node 22.20+) runs on the repo-relative POSIX paths git reports. `**` matches any depth, `*` matches within one folder, and `{a,b}` is supported.
- **Ownership:** a file belongs to every lane whose globs match it. If two lanes overlap, `check` warns the leader.
- **Unowned files** match no lane and aren't shared. Anyone may edit them, and `check` lists them so the leader can assign them.
- **Violation:** a changed file belongs to a lane the committer doesn't own and isn't shared. By default this is a **warning**. With `strict: true`, `check` exits 1 and the hook blocks the commit.
- **Shared-file protocol:**
  1. Make the smallest possible edit.
  2. Append. Don't reorder or reformat existing lines.
  3. Never hand-merge lockfiles: take main's version, then rerun the install.
  4. Add `shared: <file>` to the commit message, so reviewers notice: one per line, or a list (`shared: package.json, CLAUDE.md`). `check` warns when one is missing.

  In CODEOWNERS, shared files belong to the leaders.

## 10. Core library API (sketch)

The CLI, the site builder and the local UI all call the same functions in `src/core/`. Core functions do no printing and call no `process.exit`.

```ts
loadTeam(repoRoot): Team                    // team.yml + members + validation
resolveMe(team, email): Member
loadBoard(repo, team): Board                // tasks with the §5.3 overlay + staleness
renderBrief(board, me): string
renderStatus(board): string
generateFiles(team): GeneratedFile[]        // pure: [{ path, content }]
lanesForPath(team, path): Lane[]
estimateTokens(text): number
buildSnapshot(view, mode): Snapshot          // everything the web UI shows, as plain JSON (§12)
checkPlan(plan, team): PlanCheck             // a plan.yml against the team: summary, warnings, problems (§13)
applyPlan(repo): TeamChangeOutcome           // the checked plan as one team change (§13)
checkTeam(repo): CheckResult                 // errors, warnings and notes for `check` (§14.2)
checkCommit(root, messageFile): CommitCheck  // the staged files and message, for the hook (§14.3)
buildReport(repo, team, board, inbox): Report // per-member evidence from git (§14.4)
propose / request / acceptItem / declineItem // the inbox, each a team change (§14.5)
loadInbox(repo): InboxView                   // the items on main, for `inbox` (§14.5)
```

## 11. Agent compatibility (verified 2026-12-04)

| Tool | Reads `AGENTS.md` natively | Nested `AGENTS.md` | Pointer needed |
|---|---|---|---|
| Codex | yes. Concatenates root to cwd; 32 KiB default cap | yes | no |
| GitHub Copilot (cloud agent, CLI, VS Code) | yes | yes, nearest file wins (VS Code marks nested support experimental) | no |
| Cursor | yes | yes, but forum reports say nested loading is unreliable, so `brief` also names the lane file | no |
| Windsurf / Devin Desktop | yes. Root is always on; subfolders are glob-scoped | yes | no |
| Cline, Jules, Amp, Zed, Aider, Junie, Factory, others on agents.md | yes | varies | no |
| Antigravity: IDE, app and CLI (the CLI replaced Gemini CLI for individual users in June 2026; checked 2026-12-06) | yes: `AGENTS.md`, `GEMINI.md` and `.agents/rules/*.md`, from the workspace folder and its parents up to the repo root; all combined | **no**: "doesn't load rules from subfolders below the workspace folder, even when the agent reads or edits files there" | per-lane glob rules, `antigravity` (§3.6) |
| Gemini CLI | **no**: GEMINI.md by default; configurable via `context.fileName` | yes, for configured names | yes, `gemini` |
| Claude Code | v2.1.277+, but **only when no CLAUDE.md** exists in cwd or above (default "Project instructions" setting) | loads on demand, only where no CLAUDE.md applies | yes, `claude` |

Notes for Claude Code (official memory docs):

- `@path` imports resolve relative to the importing file, nest at most 4 hops, and are ignored inside code spans and fences.
- A `CLAUDE.md` that imports `@AGENTS.md` never makes Claude read `AGENTS.md` twice.
- On Windows, the docs recommend the import over a symlink, since symlinks need admin rights or Developer Mode and git may check them out as plain text.
- The docs suggest keeping each CLAUDE.md under 200 lines.

Verified by hand (2026-12-04):

1. **The per-lane `CLAUDE.md` pointer is needed.** Test: Claude Code 2.1.118, a team made with `init` and `lane add --notes`, a root `CLAUDE.md` importing `@AGENTS.md`, and a different "secret word" in the root `AGENTS.md` and the lane notes. Claude was allowed one Read, of `src/auth/login.ts`, then asked which secret words were in its instructions. With `src/auth/CLAUDE.md` (the generated pointer) it named both words. Without it, only the root word: the lane `AGENTS.md` never loaded. This matches the docs: subfolder `CLAUDE.md` files load on demand when Claude touches a file there, and nested `AGENTS.md` files load only where no `CLAUDE.md` applies.
2. **Gemini CLI's project settings are `.gemini/settings.json` in the project root** (user settings: `~/.gemini/settings.json`). `context.fileName` takes a string or a list, as `generate` writes it. Checked in the docs only: Gemini CLI isn't installed on the test machine. The docs also say Gemini CLI was replaced by Antigravity CLI for unpaid-tier and Google One users on 2026-06-18.

Sources:
- [Claude Code memory docs](https://code.claude.com/docs/en/memory)
- [agents.md](https://agents.md/)
- [Codex AGENTS.md guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- [Copilot repository instructions](https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions)
- [VS Code custom instructions](https://code.visualstudio.com/docs/agents/reference/custom-instructions-reference)
- [Gemini CLI context files](https://geminicli.com/docs/cli/gemini-md/)
- [Gemini CLI configuration](https://geminicli.com/docs/reference/configuration)
- [Devin Desktop AGENTS.md](https://docs.devin.ai/desktop/cascade/agents-md)
- [Cline rules](https://docs.cline.bot/customization/cline-rules.md)
- [Cursor forum: nested AGENTS.md](https://forum.cursor.com/t/nested-agents-md-files-not-being-loaded/138411)
- [Antigravity CLI](https://docs.flutter.dev/ai/antigravity-cli)
- [Antigravity rules](https://antigravity.google/docs/rules.md)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks), [Codex hooks](https://learn.chatgpt.com/docs/hooks), [Antigravity hooks](https://antigravity.google/docs/hooks) (all read 2026-12-24)
- [Node path.matchesGlob](https://nodejs.org/api/path.html)

## 12. Web UI (Phase 2) [refines brief §8]

One React app, built ahead of time with Vite into `dist/web/`. React and Vite are dev dependencies: people who install stayonlane still get only `yaml`. The brief planned a vanilla-JS site and a separate local UI. Instead, both are the same app:

| Command | What it does |
|---|---|
| `ui [--port N] [--no-open]` | Serves the app at `http://127.0.0.1:<port>` (4848, or a free port if that's taken), opens the browser, and runs until Ctrl+C. You can read and make changes. |
| `site [--out _site]` | Writes the app plus a snapshot of the data into one `index.html`, read-only. Open it from disk, or publish it with GitHub Pages or any static host. |

### 12.1 Snapshot

Everything the page shows comes from one JSON object, built by `buildSnapshot` in core: `version`, `project`, `mode` (`local` or `site`), `me`, `branch`, `members` (id, name, role, github, lanes, and `joined`: whether they've run `join`, as true or false, never the email), `lanes`, `shared`, `tasks` (id, title, lane, owner, state, branch, file, goal, acceptance, dependsOn, contracts, lastCommitAt and lastCommitSubject: the time and first line of the newest commit on the task branch), `brief` (the same data as `brief --json`), `fetchedAt`, `warnings`, `command`, `invite` (§6.4: `message`, `cloneUrl`, `accessUrl`; null on the site, which is for people outside the team), `about` and `stack` (what `.team/PROJECT.md` says we're building, and its Stack lines; §14.4), `report` (§14.4: per member, out-of-lane commits, each task's start and finish times, and the first and last commit), `lastUpdateAt` (§15.4; null on the site), and `prototypes` (§16.7).

- It never contains emails, because the site is public.
- In `site` mode, `me` and `brief` are null and the page shows no buttons.
- The browser code imports the snapshot's types from a file with no imports of its own, so no Node code can end up in the page.

### 12.2 Pages

- **Lanes** (the home page, `#/lanes`, and the first tab): first what needs a person and what you do next, then the team drawn as a transit map. A first-look test (a fresh AI shown the page cold) shaped it: every shape has its word on screen, problems come before decoration, and each problem says who should act.
  - Under the title, one line says what this is: each person owns one part of the project (a lane) and builds it with their own AI.
  - **Getting your group going**, while the team sets up (no task done yet, and a step left): a checklist that answers "who are we waiting for?". The current step is outlined in ink; each step says who acts:
    1. Team set up (done).
    2. Plan the work: lanes and first tasks. The leader gets `<command> plan` with a Copy button (or adds them by hand); members read who plans it.
    3. Everyone joins: N of M, "Waiting for …", with "Copy the invite" and "See the message" (§6.4).
    4. Everyone with work starts a task: N of M (people who own a lane or a task), "Waiting for … Each presses Start on their own My work page."

    "You" comes first in those names. Meanwhile a next step with nothing of your own in it ("add a task", "ask for a task") stays hidden, so it doesn't compete with the checklist. The checklist is also on My work, and not in Tiles.
  - **Needs attention**, most urgent first, each with what's going on, who should act and one button or link:
    - changes in someone else's lane from the last 7 days (one item per lane);
    - quiet tasks (§14.1);
    - ideas and requests waiting (one item, naming who decides);
    - tasks in review;
    - teammates who haven't joined, once the first task is done ("Copy the invite", §6.4; before that, the setup checklist says it);
    - lanes with no tasks (leaders get "Add a task");
    - tasks in a lane that isn't on the team.

    "You" replaces your name. The first 5 show, then "Show N more". With nothing to show, it says "Nothing needs attention right now." On the site there is no button that changes anything.
  - **Your next step** (`ui`, once you've joined): the same order as `brief`'s "Next:" line, as a sentence and a button with its command: Start, Switch to its branch, or Done. With nothing to pick up, a leader gets "Add a task" and a member is told to ask the leader.
  - **A key**, always shown: the four stop shapes (done, in review, in progress, to do), solid track (built so far), hollow track (still to build), and what a contract is.
  - **Each lane** is a line in its own color, in team order. On the left: its name, owners, and its status in words, such as "Working on Menu page · 4h ago", "No commits for 4 days on Login API", "Waiting for review", "Nothing in progress · next: …" (with "(waits on T-004)" when it still waits on another task, which its stop also says instead of "next up"), "No tasks yet" or "All done". Under those, more quietly, its notes and folders.
  - **Along the line:**
    - a "N done" stop;
    - the tasks in review, then in progress, each with its state in words and its last commit, quoted (last commit "wip") or in words ("started the task");
    - a quiet warning that names who to check in with;
    - the next three tasks to do, then "+N more";
    - for leaders, "Add task" at the end.

    The line ends at its last stop.
  - **Under the line:** the latest recent change by someone outside the lane, the ideas and requests waiting for it, and the contracts it gives or uses.
  - **Below the lanes:** the shared files, tasks in a lane that no longer exists, and the members who own no lane. With no lanes yet, the page shows `plan`.
  - A second view, **Tiles**, is for a projector: one panel per lane in its color, sized to fill the screen (a panel grows when its words need more room, so nothing is cut off). A problem comes first, as a band in its warning color; then the work now (title large, its state and last commit under it), what's next, and "N of M tasks done". Beside them, a rail shows Needs attention, then the ideas and requests, the contracts and the shared files. The choice of view is remembered per browser (`localStorage`), not shared with the team.
- **Board:** columns To do / In progress / In review / Done (§5.3), filters by lane, person and "mine", a staleness bar (§5.4) with a Sync button, and board warnings.
- **Task details:** goal, acceptance, depends-on with their states, contracts, branch and file.
- **My work** (`ui` only): your `brief` as a page. It starts with **Needs you** (the Needs attention items that are yours to act on, or "Nothing needs you right now") and **Your next step** with its button, then your task, what changed at your last sync, your teammates with their last commit (a quiet one says who to check in with), your files and the rules.
- **Ideas:** the ideas inbox (§14.7), with the count of items you can decide on its tab.
- **Team:** members with their role, lanes and current task, and "hasn't joined yet" for those who haven't. "Invite your group" opens the invite (§6.4) with a Copy button, and for leaders on GitHub, the link to give access. Lanes and shared files are on the Lanes page.
- **Which one are you?** (`ui`, when your git email isn't linked yet), at the top of every page: one row per member (those who haven't joined first, "already joined" on the others) with "This is me", and "Not on the list? Your name" with "Add me". It's `join <id>` or `join --new --name "<name>"` (`POST /api/join`), and it also installs the lane check, like `join`.
- **The header** says who the page thinks you are ("You: Riya Sharma"), since that decides which buttons you see.
- **The hand-in report** (`#/hand-in`, also in `site`; Phase 6): Report's "Make the hand-in report" opens it. It has no tab of its own (Report stays lit). The same facts as `report --hand-in` (§14.4), from `handIn(snapshot)` in core, drawn as a document: a sheet with the title block, then What we built, Who owned what (a table with each lane's bullet), How the parts fit together, Each person's part, Timeline and How we worked, ending with the "Made from the repo's git history" line. With PROJECT.md still empty, What we built says how to fill it. Above the sheet:
  - **Save as PDF:** the browser's print window. Print styles show only the sheet, black on white whatever the theme, keep headings and a person's name with what follows, and the page title (so the PDF's name) is "<project> - hand-in report";
  - **Copy for Google Docs or Word:** puts HTML (headings, lists, tables with borders written inline, no lane-bullet letters, the title block as "Team: ..." lines) and the markdown as plain text on the clipboard, so it pastes formatted. If the browser refuses, it says to select and copy by hand;
  - in `ui` only, the command for the same text: `report --hand-in --out hand-in.md`.
- **Tabs,** from daily to occasional: Lanes · My work · Board · Ideas · Team · Report.
- **The same words everywhere:**
  - task states are To do, In progress, In review and Done, drawn as pills with the state's shape inside;
  - a commit message is quoted;
  - a quiet task says "No commits for N days", and who to check in with;
  - the header says "Synced with the team 1h ago", next to a "Sync now" button.

### 12.3 Actions (`ui` only)

| Button | Who sees it | Same as |
|---|---|---|
| New task | leaders | `task new` |
| Assign | leaders | `assign` (asks before using `--force`) |
| Add member | leaders | `member add` |
| Add lane | leaders | `lane add` |
| Start | when `start` would allow it | `start` (the page warns that it switches your folder's branch) |
| Done | the task's owner | `done` (needs a clean working tree) |
| Sync now | everyone | `sync` |
| This is me, Add me | someone not joined yet | `join <id>`, `join --new --name "<name>"` (and the lane check, like `join`) |
| Copy the invite | everyone on the team | `invite` (copies its message; nothing is committed) |
| Start a round, Pick this direction | leaders, on Prototypes (§16.7) | `prototype new`, `prototype pick` |

- Each button calls the same core function as its command. So it makes the same commit, gives the same errors, and the page shows the error's message and its fix.
- Each action also shows the equivalent command, so the UI teaches the CLI.
- The forms cover the everyday options. The rarer ones (`task new --contracts`, `member add --email`, `lane add --rules` and `--home`) stay in the CLI.
- There's no free drag-and-drop yet [refines brief]: a card's column comes from git (a branch exists, the file is archived), so only some moves have a meaning.

### 12.4 Local server

- `node:http`, bound to 127.0.0.1 only. There's no file watching (P4): the page reloads the snapshot when the window gets focus, after every action, and on Sync. While you look at it, it also checks for teammates' work by itself (§17.1).
- API: `GET /api/snapshot`, plus `POST` to `/api/tasks`, `/api/tasks/<id>/assign`, `/api/tasks/<id>/start`, `/api/tasks/<id>/done`, `/api/members`, `/api/lanes`, `/api/sync`, `/api/refresh` (§17.1) and `/api/join` (`member` or `name`), and the inbox routes (§14.7). `ui` tells the server where its own script is, so joining from the page can install the lane check (the hook runs that script).
  - JSON in and out.
  - Success returns `{ result, snapshot }`. `result` says what happened in the CLI's words: `message`, `details`, `warnings` (each with its fix) and a `link`, such as the pull request.
  - A `LanesError` returns 400 `{ error, fix }`, and anything else returns 500.
- Writes run one at a time. The repo is reopened for every request, because `start` switches branches.
- Safety, because this server can commit and push:
  - The `Host` header must be `127.0.0.1:<port>` or `localhost:<port>`. That blocks "DNS rebinding", where a website points its own name at your computer.
  - A random token, made fresh on every run and written into the served `index.html`, must come back as the `X-Stayonlane-Token` header on every `/api` request. Other websites can't read it. A custom header also makes the browser ask our server for permission first, and we never give it.
  - JSON bodies only, at most 64 KB.

### 12.5 Static export

- The output is one `index.html` with everything inside: the snapshot as `<script type="application/json">` (`<` is escaped, so the data can't end the tag early), and the JavaScript and CSS in `<script>` and `<style>` tags (with `</script` and `<!--` escaped the same way). It loads no other files, so it works opened from disk (`file://`) and under any GitHub Pages sub-path.
- `site` leaves a marker file, `.stayonlane-site`, and refuses to write into an existing folder without one, so it never overwrites your files.
- If the folder is inside the repo and not in `.gitignore`, `site` says so: git would see it as new files, and `done` would wait for them.
- The snapshot includes `fetchedAt`. It's build output and never committed, so the no-timestamps rule (§2.6) doesn't apply.

## 13. Plan the work with your AI (Phase 3) [refines brief §5: `init` asked for lanes]

The leader describes the app and the group. The leader's own AI (whichever one they use) splits the work into lanes and tasks, and stayonlane checks the split and applies it. stayonlane still calls no AI: it asks the questions, gives the AI an exact format, checks the answer, and makes the commit. A person can write the plan by hand just as well.

```
plan          the leader answers questions  -> .team/plan.yml (idea + people) and .team/plan-request.md
(your AI)     reads plan-request.md          -> fills in lanes, contracts and tasks in plan.yml
plan check    the AI runs it until it's OK   -> prints the summary or what's wrong; writes nothing
plan apply    the leader reads the summary   -> one team change: members, lanes, contracts, tasks
```

### 13.1 Commands

| Command | Who | What it does | Writes |
|---|---|---|---|
| `plan` | leader | Asks the questions in §13.2, then writes the two drafts. It needs a terminal: without one it exits 2, with the fix to run it in a terminal or to write `plan.yml` by hand. If a `plan.yml` draft exists already, it asks before starting over. | drafts only |
| `plan check` | all | Reads `.team/plan.yml` and checks it (§13.4) against main as last fetched: it downloads nothing, so it is quick to run after every fix. Prints the summary (§13.5) and any warnings, then `OK`, or the problems with their fix. Exit 0 or 1. | none |
| `plan apply [--yes]` | leader | Runs the check, prints the summary and asks `Apply this plan? (y/N)`. `--yes` skips the question; with no terminal, `--yes` is required (exit 2 without it). Then it makes one team change (§5.2) and deletes the two drafts. | main |

`init` ends by offering `Plan lanes and tasks for your group with your AI now? (y/N)` when it runs in a terminal; otherwise it prints `plan` as the first next step.

### 13.2 The questions

1. `What are you building? (a sentence or two)`. Required: asked again if empty.
2. For each member already on the team (at least the leader): `What kind of work suits <name>? (e.g. frontend, backend, design, testing; Enter to skip)`.
3. `Add a teammate (press Enter when everyone is in)`, repeated until the name is empty. For each one: name, member id (default: their first name as an id, e.g. `riya`, or the whole name if that is taken), GitHub username (optional), and the kind of work that suits them (optional). A bad or taken id is asked again.

"Kind of work" is what a person is good at or wants to practise. The AI uses it to give each person a lane that suits them. It's free text, at most 80 characters, and it isn't saved after `plan apply`: lane ownership shows who does what from then on.

### 13.3 The drafts

Both drafts live in `.team/` and are never committed: `plan apply` turns them into the real files and deletes them. Until then, git sees them as new files.

**`.team/plan-request.md`** is written from `templates/plan-request.md`. It tells the AI:

- what to do: fill in `stack`, `lanes`, `shared`, `contracts` and `tasks` in `.team/plan.yml`, and leave `idea`, `size` and `members` alone
- the idea, the project's size (§18.1), and each person with their kind of work
- the project's tracked folders and top-level files (from `git ls-files`: two levels deep, at most 60 lines), so lanes match real folders
- what the team already has (lanes, open tasks, contracts), so the plan only adds
- the format below, with a short example
- what makes a good split:
  - every person owns a lane that suits them
  - lanes don't overlap
  - files that every lane edits (package files, the router) go in `shared`
  - tasks are as long as the size says (§18.1) and have a goal and acceptance lines
  - nobody's first task waits on someone else's (§18.2), and there's no scaffold task
  - no testing, review or CI steps beyond what the size's Checks line says
  - where two lanes meet (an API, a shared type), there's a contract that both follow
- to build the skeleton on main before the plan is applied (§18.2)
- the last step: run `<command> plan check` and fix `plan.yml` until it prints OK. Don't run `plan apply`: the leader does, after reading the summary.

**`.team/plan.yml`**, after the AI has filled it in:

```yaml
version: 1
idea: A food ordering app for our campus canteen. Students order ahead and pick up.
size: normal
stack: React + Vite, Express, PostgreSQL
members:
  - { id: shaurya, name: Shaurya Sanil, work: backend }
  - { id: riya, name: Riya Sharma, github: riya-s, work: "frontend, design" }
lanes:
  - id: web
    owners: [riya]
    paths: [src/pages/**, src/components/**]
    notes: Call the API only through src/api/client.ts.
  - id: api
    owners: [shaurya]
    paths: [server/**]
shared: [package.json, package-lock.json]
contracts:
  - name: api-menu
    provider: api
    consumers: [web]
    summary: GET /api/menu returns the day's dishes
    body: |
      GET /api/menu -> 200 [{ id, name, price, available }]
tasks:
  - ref: menu-api
    title: Menu API
    lane: api
    owner: shaurya
    goal: GET /api/menu returns today's dishes from the database.
    acceptance: [Returns JSON as in contracts/api-menu.md]
    contracts: [api-menu]
  - ref: menu-page
    title: Menu page
    lane: web
    owner: riya
    goal: A page that lists today's dishes with their prices.
    acceptance: [Shows a loading state, Shows the dishes from GET /api/menu]
    contracts: [api-menu]
```

| Field | Required | Rules |
|---|---|---|
| `version` | yes | `1` |
| `idea` | yes | not empty. Written by `plan`. |
| `size` | no | `quick`, `normal` or `careful` (§18.1). Written by `plan` when the team has no size yet; `plan apply` saves it as `settings.size`. |
| `stack` | no | one line |
| `members[]` | yes | `id`, `name`, and optionally `github` and `work` (at most 80 characters). Ids follow §2.3. A member already on the team is left as it is; a new one is added with role `member` and no email (`join` links their email). |
| `lanes[]` | no | `id`, `owners`, `paths`, and optionally `home` and `notes`, with the rules of §2.2. The id must be new. |
| `shared` | no | globs, added to `team.yml` (ones already there are skipped) |
| `contracts[]` | no | `name` (`a-z0-9-`, new), `provider` (a lane), `consumers` (lanes), `summary` (at most 80 characters), `body` (text). Written as `contracts/<name>.md` (§2.5). |
| `tasks[]` | no | `ref` (`a-z0-9-`, unique in the plan), `title` (1-80 characters), `lane`, `goal`, `acceptance` (1 or more lines), and optionally `owner`, `depends_on` and `contracts`. |

Lanes, owners and contracts may be in the plan or already on the team. A task's `depends_on` names the `ref` of a task listed *above* it, or the id of a task that already exists, so dependencies can't go round in a circle. `plan apply` gives each task the next free id (§2.4) in the order listed, and turns refs into those ids.

### 13.4 Checks

`plan check` and `plan apply` find every problem, not just the first. Each one names its line in `plan.yml`, for example `line 34: task "Menu page": lane "webb" doesn't exist (lanes: api, web).` They're shown as one error [refines §7]:

```
Error: .team/plan.yml has 2 problems:
  line 12: lane "api": owner "arjun" isn't a member (members: riya, shaurya).
  line 34: task "Menu page": lane "webb" doesn't exist (lanes: api, web).
Fix: correct them in .team/plan.yml, then run: npx stayonlane plan check
```

- **Problems** (nothing is applied):
  - YAML that doesn't parse, a missing required field, a field of the wrong kind, or an unknown field (so a typo like `depends:` is never dropped quietly)
  - an id, name or ref that's badly formed, used twice, or (for lanes and contracts) already on the team
  - a lane with no owner or no paths, or a path that isn't a relative POSIX glob (no `\`, no leading `/`, no `..`)
  - an owner, lane or contract that doesn't exist
  - a `depends_on` that isn't a task above it or an existing task
  - a person's first task waiting on someone else's (§18.2)
  - a `size` that isn't quick, normal or careful
  - text over its length limit
  - no lanes and no tasks at all ("your AI hasn't filled in the plan yet")
- **Warnings** (shown, and the plan can still be applied):
  - lanes that may overlap (§9)
  - someone in the plan who owns no lane, or who has no tasks
  - a task whose owner doesn't own its lane
  - a task file or lane notes over their token budget (§8)
  - `PROJECT.md` that has your own text already, so `plan apply` leaves it alone
  - a lane's folder that isn't on main yet, so the skeleton is missing (§18.2)

### 13.5 Applying

The summary that `plan check` and `plan apply` print, in the plan's order (parts with nothing new are left out). Warnings follow it:

```
Plan for Campus Eats: 1 new member, 2 lanes, 1 contract, 2 tasks
New members
  riya   Riya Sharma
Lanes
  web   riya      src/pages/**, src/components/**
  api   shaurya   server/**
Shared: package-lock.json
Contracts
  api-menu   api -> web   GET /api/menu returns the day's dishes
Tasks
  T-001   Menu API    api   shaurya
  T-002   Menu page   web   riya
```

`plan check` ends with `OK: the plan is ready. Your leader applies it with: <command> plan apply`. `plan apply` asks `Apply this plan? It's one commit, pushed to main. (y/N)`; after a yes it says where the commit went (as every team change does) and what's next: when the plan adds teammates, the invite to send them (§6.4), otherwise that everyone sees the tasks after `sync`. Then it points to the board (§6.4). After a no, nothing changes and the plan stays in `.team/plan.yml`.

`plan apply` is one team change (§5.2), with the message `team: apply plan (1 new member, 2 lanes, 1 contract, 2 tasks)`. Inside it:

- the new member files
- the lanes and shared files in `team.yml`
- the contracts
- the task files, with status `todo`
- `PROJECT.md`, with the idea and the stack, but only if it's still the file `init` wrote
- the generated files

The plan is checked again against the freshly fetched main, so a lane or task that someone added in the meantime is caught. It uses the same steps as `member add`, `lane add` and `task new`, so the files come out exactly as those commands would write them. Then each teammate runs `join`, and their `brief` shows their first task.

## 14. Everyone builds their part, and it shows (Phase 4) [refines §6.3]

Phase 4 answers the problems real student groups report:
- people skip terminal text;
- files clash, and one person's AI breaks another's code;
- nobody knows who's doing what, or who's stuck;
- one person does everything and nobody else's ideas get used;
- git confuses beginners;
- at the demo, nobody can show who built what.

| Problem | What answers it | Where |
|---|---|---|
| People skip terminal text | color for errors, fixes and next steps | §7 |
| Who's doing what, who's stuck | `status`: progress, people, quiet tasks | §14.1 |
| Clashes, AIs editing other lanes | `check` and the commit hook | §14.2, §14.3 |
| Who built what | `report` and "your part, for the demo" | §14.4 |
| Everyone's ideas used | the ideas inbox: `propose`, `request`, `inbox` | §14.5 |
| PRs touching your lane | `CODEOWNERS` and a PR template | §3.5 |
| Antigravity skips lane `AGENTS.md` files | per-lane Antigravity rules | §3.6 |
| Git confuses beginners | an Error and a Fix wherever they get stuck | §14.6 |

### 14.1 Progress, people and quiet tasks (`status`)

```
Campus Eats (as of last fetch: 2h ago; refresh: npx stayonlane sync)
Progress: 4 of 11 tasks done | api 2/4, web 1/5, design 1/2

In progress (2)
  T-005  Order API   api  arjun   no commits for 4 days: ask if they're stuck
  T-006  Cart page   web  riya    last commit 3h ago
In review (1)
  T-003  Menu API    api  shaurya
To do (4)
  ...
Done: 4 tasks (add --all to list them)

People
  Shaurya (leader)   api      T-003 in review
  Riya               web      T-006 in progress, last commit 3h ago
  Arjun              api      T-005 in progress, no commits for 4 days
  Meera              design   nothing in progress (1 to do)
```

- **Last commit** is the committer date of the task branch's tip: the newest of the local and remote copies. It comes from the `for-each-ref` that the board already runs (`%(committerdate:unix)`), so `status` makes no extra git call.
- **Quiet:** an in-progress task whose last commit is older than `settings.quietAfter` (default `3d`; `<n>h` or `<n>d`, so a hackathon can use `6h`). It's a nudge to talk, never a verdict.
- **`--json` fields:**
  - each task gains `lastCommitAt` (ISO time, or null) and `quiet`;
  - the top level gains `progress` (`done`, `total`, `lanes`) and `people`.
- **The snapshot (§12.1)** carries the same fields, so the board can show them.

### 14.2 `check`

`check` (anyone; read-only and offline) looks at the team and at your branch, then prints `OK: no problems.` or what's wrong. It exits 1 only when there's an error.

| Kind | What |
|---|---|
| error | a `.team/` file doesn't parse or breaks §2; duplicate task ids (§2.4); generated files out of date (Fix: `generate`) |
| warning (error with `strict: true`) | a budget exceeded (§8); files on your branch, committed or not, in a lane you don't own (§9) |
| warning | lanes that overlap; shared files changed with no `shared:` note in the branch's commits |
| note | how many files belong to no lane (at most 5 are named), and whether the commit hook (§14.3) is installed |

"Your branch" means `git diff --name-only <main>...HEAD` plus uncommitted changes. `done` runs the same lane check and prints its warnings, so they show up before the PR does.

### 14.3 The commit hook

`hooks install` also sets up the team news for your AI, and `hooks uninstall` removes it (§17.2). This section is about the lane check.

`hooks install` writes a `commit-msg` hook into git's hooks folder (`git rev-parse --git-path hooks`). `hooks uninstall` removes it if it's ours.

`join` and `init` install it by default and say so, with how to remove it. `--no-hooks` skips that.

**[refines §6.3, which said pre-commit through `core.hooksPath`]**:
- `commit-msg` also sees the message, for the task id and the `shared:` note.
- Setting `core.hooksPath` would silently switch off hooks people already have.
- A `commit-msg` hook that isn't ours is never overwritten. Instead you get a warning, and a Fix with the line to add to it yourself.

```sh
#!/bin/sh
# stayonlane:hook (generated; remove it with: npx stayonlane hooks uninstall)
# It never blocks a commit because stayonlane or node is missing.
cli='C:/Users/riya/AppData/Local/npm-cache/_npx/1a2b/node_modules/stayonlane/dist/cli/main.js'
command -v node >/dev/null 2>&1 || exit 0
[ -f "$cli" ] || exit 0
node "$cli" check --commit "$1"
[ $? -eq 3 ] && exit 1
exit 0
```

- **The path** is the absolute path of the CLI that installed the hook. `sync` re-points it when that file has moved.
- **What `check --commit <message file>` looks at:** the staged files (`git diff --cached --name-only -z`) and `git config user.email`. It runs both git calls side by side, reads `.team/` from the working tree, and loads only the small `commit-check` module. **[refines brief P4 "under ~100 ms"]** Measured on a Windows laptop: about 150-175 ms. Most of that is Node starting (about 55 ms) and loading the YAML parser (about 40 ms). A cached copy of the parsed team that skips the parser is part of the Phase 5 speed work, which also speeds up `brief` and `status`.
- **It warns about:**
  - a staged file in a lane you don't own, naming the lane and its owner. Fix: `git restore --staged <file>`, or ask the owner with `request`.
  - a staged shared file with no `shared: <file>` in the message.
  - a message that doesn't start with a task id (`T-012: ...`).
  - a non-leader changing `.team/team.yml`, `.team/members/`, `.team/contracts/` or `.team/RULES.md`. Fix: `request`.
- **Strict mode:** with `strict: true`, a lane violation prints `Error: commit blocked: ...` and exits **3**, the only code the hook turns into a refusal.
- **Never blocks by accident:** any other problem, such as an unknown email or a broken `team.yml`, is printed as a warning, and the commit goes ahead.
- **Skipped:** merges, cherry-picks and reverts, because they bring in other people's work legitimately. The hook skips the commit when `MERGE_HEAD`, `CHERRY_PICK_HEAD` or `REVERT_HEAD` sits next to the message file in the git dir. No git call is needed for that.
- **Who sees it:** the hook's output goes to whoever ran `git commit`. When an AI commits, the AI reads the warning.

### 14.4 `report`

`report [--md]` shows the evidence from git, per member (BRIEF §7). It's never a ranking. Lines of code are a small stat, never the headline.

```
Campus Eats: who built what (from git, as of last fetch: 2h ago)

Riya Sharma (riya), lanes: web
  Tasks: 3 done, 1 in progress, 1 to do
  Commits: 18 (17 in own lanes, 1 in shared files), +1204 / -310 lines
  Ideas: 1 became a task, 1 waiting
Arjun Mehta (arjun), lanes: api
  ...
Shaurya (shaurya, leader), lanes: none
  Tasks: none yet
  Commits: none yet
  Team changes: 12 (members, lanes, tasks, plans)

Commits in someone else's lane (for the lane's owner to look at):
  a1b2c3d  arjun  src/pages/Menu.tsx  (lane web, owner Riya Sharma)

Commits from emails no member has: dev@laptop.local (3)
Fix: ask that person to run: npx stayonlane join   (already joined? run npx stayonlane sync, then report again)
```

- **Source:** one `git log --no-merges --numstat` over the main branch and every task branch, local and remote. Each commit is counted once.
  - Only commits since `.team/team.yml` was created count: code from before had no lanes to stay in.
  - `team:` commits are counted apart, as "team changes". Commits that only touch `.team/` (like `T-012: start`) are bookkeeping and aren't counted.
  - A commit is "in own lanes" if every file is in your lanes or in no lane, "in shared files" if it touches a shared file, and "in other lanes" if any file is in a lane you don't own. The out-of-lane list shows one line per lane per commit, at most 10.
  - Authors are matched by email (§4). The team comes from the files on disk, so run `sync` first: a teammate who joined since your last sync shows as an unknown email.
- **Tasks** come from the board (§5.3). **Ideas** come from tasks with `from:` (§2.4) and from the items waiting in the inbox.
- **`--member <id>`** (or `--me`) prints "your part, for the demo":
  - your lanes, with their paths and notes;
  - what you built: finished tasks with their goal;
  - what's in progress;
  - the contracts you provide, and who uses them;
  - your ideas that became tasks;
  - the numbers.

  Facts only: nothing in it is written by a machine.
- **`--md`** prints the same as markdown, to paste into slides or a README.
- **`--hand-in`** (Phase 6) prints the report a group hands in at the end, as markdown. It's built by `handIn(snapshot)` in core from the site's snapshot (no emails), so the browser's hand-in page shows the same facts. Sections, in order:
  1. the title block: the project, the team (team order), the dates (first to last commit since the team was set up), "N of M tasks done", and "Code:" with the repo's page when the remote is on GitHub (built from the owner and name only, so never a token), then "Facts from the project's git history. People are listed in team order, not ranked, and counts show activity, not effort or quality." (at the top, where it's read: a first-look test missed it at the bottom);
  2. **What we built:** the text under PROJECT.md's title, and "Built with:" from its `## Stack` lines. Still the file `init` wrote? It says how to fill it;
  3. **Who owned what:** one table row per lane: part, owners, folders, "N of M" tasks done;
  4. **How the parts fit together:** each contract, e.g. "**menu-api**: api provides it to web. GET /api/menu returns today's menu";
  5. **Each person's part**, in team order: what they built (each finished task with the day it was finished and its goal, in the order they were finished), in progress, their ideas that became tasks, their team changes (`team:` commits: members, parts, tasks and plans, so the leader's planning shows) and their numbers;
  6. **Timeline:** finished tasks by week (weeks start on Monday), oldest first. A task without a `done` commit isn't on it;
  7. **How we worked:** commits in their own part, in shared files and in another person's part; ideas that became tasks and ideas waiting. Which commits were in another person's part isn't listed: a teacher would read it as blame (Report lists them for the owner).

  It ends with "Made by stayonlane on <day>, from the repo's git history." (the day on the calendar of the computer that made it). No percentages, no rankings.
- **Task dates** come from the commits `start` and `done` make (`T-012: start`, `T-012: start (taking over from riya)`, `T-012: done`, touching only `.team/`), in the same `git log`: a task's start is its first start, its finish its last done. Days are the committer's own day, written "7 Dec 2026" on every computer.
- **`--out <file>`** saves any report as markdown to a file, in UTF-8 with LF line endings (PowerShell's `>` would save UTF-16). The file's first line is `<!-- Made by stayonlane report. Running it again replaces this file. -->`: running it again replaces a file with that line, and any other existing file is refused (`Error: notes.md already exists and report didn't make it, so it wasn't replaced.`). Only one of `--me`, `--member` and `--hand-in`.

### 14.5 The ideas inbox: `propose`, `request`, `inbox`

(Since Phase 11, §21 says how asking and answering work, and `request "<what>"` replaces `propose`. The files and who decides are still as below.)

| Command | Who | What it does |
|---|---|---|
| `propose "<idea>" [--lane <lane>] [--details "<text>"]` | anyone | Suggests work. `--lane` defaults to your lane if you have exactly one. |
| `request <lane> "<what>" [--details "<text>"]` | anyone | Asks another lane for a change, instead of editing it. |
| `inbox` | anyone | Lists the items, and marks the ones you can act on. |
| `inbox accept <item> [--owner <id>] [--lane <lane>]` | leaders; for an item about a lane, also that lane's owners | Turns the item into a task. |
| `inbox decline <item> [--reason "<text>"]` | the same people, plus whoever proposed it | Removes it. The reason goes in the commit message. |

`<item>` is the item's id (its file name without `.md`), or any start of it that matches only one item: `inbox accept riya-dark`.

- **Each item is one file**, `.team/inbox/<member>-<slug>.md` (`-2`, `-3`... if that name is taken). People never write the same file, so two items can't conflict. It's a team change (§5.2) made by whoever runs the command, with the message `team: idea from riya: <title>` or `team: request to auth from arjun: <title>`.

  ```markdown
  ---
  kind: idea            # idea | request
  from: riya
  lane: web             # optional for ideas
  title: Dark mode toggle
  ---
  A switch in the header that remembers the choice.
  ```

- **`accept`** makes one commit:
  - it adds a task with `from: <member>`, the item's title, and its details as the goal;
  - it deletes the item.

  The task's owner is `--owner`. Without it, an idea goes to whoever proposed it, and a request stays open. The details become the goal, on one line. The commit message is `team: accept <item> as T-0xx`. A decline's is `team: decline <item>`, plus `Reason: <text>` when there is one.
- **`inbox`** reads the items on main (the newer of your main and the last fetched one), so it works on a task branch too. Like `status` it's offline: `sync` first for the latest.

  ```
  Inbox: 2 items (as of last fetch: 5m ago; refresh: npx stayonlane sync)

  arjun-add-avatar-url: Add avatar_url to the user API
    request from Arjun to lane auth; you can accept or decline it
    The navbar shows the picture.
  riya-dark-mode-toggle: Dark mode toggle
    idea from Riya, for lane web; Shaurya or Riya decides

  Next: npx stayonlane inbox accept <item>   (it becomes a task; add --owner <id> to choose who builds it)
  Or: npx stayonlane inbox decline <item> --reason "<why>"
  ```

  The Next lines appear only when you can decide at least one item. After `propose`, an owner of the idea's lane is told they can accept it themselves; everyone else is told whom to tell.
- **`brief`** gains a line for leaders and lane owners: `Inbox: 2 items for you (npx stayonlane inbox)`. It's the first line cut when over budget. `brief --json` gains `inbox` (that count) and `command`. brief reads the inbox from the files on disk and skips it if a file there doesn't parse; `check` reports that file.
- **`report`** shows `Ideas: 1 became a task, 1 waiting` per member (an Ideas column in `--md`), and `--member` lists "your ideas that became tasks" with who builds each.
- **The root `AGENTS.md` block (§3.1)** now says: "Need a change elsewhere? Stop and ask the user to run `<command> request <lane> "<what>"`", and "Never edit .team/contracts/ or .team/RULES.md. If they need to change, ask the user to run `<command> propose "<what>"`". Since Phase 7 the AI runs both itself and tells its person (§15.3).

### 14.6 Plain git help

Every place a git beginner gets stuck ends in an Error and a Fix with commands they can copy. The fixes only ever merge: they never rebase, reset or force anything (§5.5).

| Situation | Where | What it says |
|---|---|---|
| A merge half done (`MERGE_HEAD`) | `start`, `done`, `sync` (and their buttons) | Error: `a merge isn't finished yet: src/a.ts still has conflicts.` Fix: `in each file, keep the right lines and delete the <<<<<<< ======= >>>>>>> markers; then git add -A && git commit --no-edit   (or undo it: git merge --abort), then run: <the command>`. Once nothing conflicts, the error drops the file part and the fix starts at `git add -A`. A rebase, cherry-pick or revert half done gets the same, with its own `--continue` and `--abort`. |
| Your task branch would conflict with main | `sync`, `done` | Warning: `origin/main has 2 new commits, and your branch would conflict with it in: src/a.ts.` Fix: `git merge origin/main, fix those files, then: git add -A && git commit --no-edit` (`done` adds `; then run: <cmd> done`). `done` still finishes: it's a warning, so the pull request can also be fixed on GitHub. |
| Main moved on, with no conflict | `sync` (on a task branch) | `origin/main has 3 new commits; your branch merges cleanly (nothing to do).` |
| Uncommitted work blocks a switch | `start` | (already there) commit, or `git stash` |
| Not on a task branch | `done` | (already there) `start <task>`. A detached HEAD is named: `you're not on any branch (git calls this a "detached HEAD").` |
| A leader has no tasks to do | `brief`, `join` | `Next: add a task: <cmd> task new "<title>" --lane <lane>   (or plan the work: <cmd> plan)`, not "ask Shaurya" when you are Shaurya. Members are told to ask the *other* leaders. |

- The half-done check runs first, so `done` never commits conflict markers and `start` never switches branches in the middle of a merge. It's one `git rev-parse --git-path` call, so each worktree's own merge is found.
- "Would conflict" compares with the remote's main as last downloaded (`sync` downloads it first). It's worked out with `git merge-tree --write-tree` (git 2.38+), which merges in memory and changes nothing. On an older git, the check is skipped and `sync` only says how many commits main has.

### 14.7 Web UI additions [refines §12]

- **Board:** a progress bar (overall and per lane, "web 1 of 2"), a "last commit 3h ago" line on in-progress cards, and a "no commits for N days" badge on quiet ones (§14.1).
- **Team:** each person's current task and their last commit. A quiet task adds who to check in with ("check in with Arjun"; "commit what you have" when it's yours): a nudge, not blame.
- **Ideas** (its own tab since T-040, also in `site`). The tab shows a count of the inbox items *you* can decide. One line under the title says what it's for: anyone can suggest an idea or ask another lane for a change, and a leader or the lane's owner makes each one a task or declines it.
  - **Inbox:** each item with its kind, lane, who sent it and its details. In `ui`:
    - anyone who has joined can add an idea or a request ("Propose an idea"; the form can also ask another lane);
    - "Make it a task" for whoever may accept it (§14.5), with a lane and an owner to pick (an idea defaults to whoever had it);
    - "Decline" (or "Withdraw", for your own item) with an optional reason.

    `site` shows it read-only.
- **Report** (also in `site`):
  - **Who built what:** the table from `report` (§14.4), the out-of-lane commits for their owners to look at, and, in `ui` only, the emails no member has.
  - **Your part, for the demo:** one card per person, yours first. Each card shows the lanes and their paths, finished tasks with their goals, the task in progress, ideas that became tasks, contracts, and the numbers. It ends with the command for the same text (`report --me --md`).
- **My work:** the inbox items waiting for you, in Needs you (§12.2).
- **The snapshot (§12.1) gains:**
  - `tasks[].from`;
  - `contracts` (name, provider, consumers, summary);
  - `inbox`, read from main like the `inbox` command, so an idea added from a task branch still shows. Each item has `canAccept` and `canDecline`, always false on the site;
  - `report` (`members`, `outOfLane`, `unknownAuthors`). `unknownAuthors` is always empty on the site, because it holds emails. Each `outOfLane` commit has `at`, its commit time, from the same `git log` (`%cI`): the Lanes page flags only the last 7 days, and the Report keeps them all.
- **New API routes** (§12.4), each the same as its command:
  - `POST /api/inbox` with `kind` `idea` or `request` (`propose`, `request`);
  - `POST /api/inbox/<item>/accept` with optional `owner` and `lane` (`inbox accept`);
  - `POST /api/inbox/<item>/decline` with optional `reason` (`inbox decline`).

  `<item>` is an id or its unique start, lowercase letters, digits and dashes.
- **Every page works on a phone screen** (360 px wide): the board scrolls sideways one column at a time, and the report table becomes one card per person.

## 15. The AI keeps the records, and tells its person (Phase 7)

People forget `start`, `sync` and `done`; their AI doesn't. In Phase 7 the AI does the bookkeeping and tells its person what it did, and each person gets a short update about their part to paste into the group chat.

### 15.1 `update [--json]`

Prints your update for the group, since your last one. The first time it covers the last 24 hours. Read-only for the repo, no network (run `sync` first for the latest):

```
Riya Sharma (web), update for Campus Eats since 10:30 today:
- Done: T-002 Menu page.
- Now: T-005 Order page (last commit "T-005: order form", 2h ago).
- Next: T-006 Profile page; T-007 Help page; and 1 more.
- Waiting on: T-004 Orders API (Arjun Mehta, in progress).
- Ready for others: Arjun Mehta can start T-009 Menu search (it waited on T-002).
- Waiting for a decision: my idea "Dark mode".

Paste it into your group chat. Your next update starts from here.
```

- Each line appears only when it has something; with nothing at all, one line says "Nothing finished or in progress yet."
- **Done:** your tasks that are done or in review, finished inside the window, in the order they were finished. The finish time is the latest `T-012: done` commit (the report's task dates, §14.4), so a task waiting to merge counts and says "(waiting to merge)".
- **Now:** your in-progress tasks, with the newest commit on the branch. **Next:** your todo tasks by number, two named.
- **Waiting on:** unfinished tasks that your open tasks list in `depends_on`.
- **Ready for others:** someone else's todo task that waited on a task you finished in the window, once all of its dependencies are done or in review. While one of them still waits to merge, it says "can start T-005 Order emails once T-004 is merged", as `done` does.
- **Waiting for a decision:** your ideas and requests still in the inbox.
- The window starts at `lastUpdateAt` in `state.json` (§2.1), which `update` writes after printing, so it's kept per computer and never committed. A time in the future (a changed clock) is ignored. `sync` and `update` each keep the other's field.
- `--json` prints the same as data (`project`, `member`, `since`, `firstTime`, `done`, `now`, `next`, `waitingOn`, `readyForOthers`, `asked`) and adds no hint line.
- The logic is pure (`src/core/update.ts`), so the board shows the same text.

### 15.2 "It's ready" lines

- **`done`** reads the board before it changes anything and lists the unfinished tasks that wait on yours:
  - "Arjun Mehta's T-009 Menu search was waiting on this: it can go ahead once this is merged."
  - "Your T-010 ..." when it's yours, and "T-010 Reviews (no owner yet)" when nobody has it.
  - "... waits on this and on T-004." when something else still holds it back.

  It always ends with `Share your update: <command> update   (paste it into your group chat)`.
- **The team news** (§17: `sync`, the AI hooks, brief and My work) say who finished a task, "T-001 Signup API is done (Riya Sharma)", so an AI passing it on never has to guess. When one of *your* unfinished tasks waits on it, they add "your T-002 can start now", "your T-002 still waits on T-004", or "your T-002 was waiting on it" when it's already in progress: "T-001 Signup API is done (Riya Sharma; your T-002 can start now)". So the next AI session hears it and tells its person.
- Finished means done or in review, as on the board. A dependency the board doesn't know counts as unfinished.

### 15.3 The AI's workflow (the root `AGENTS.md` block, §3.1)

The block every AI reads first now makes it the team's record keeper:

- **It acts, then tells.** It runs the bookkeeping commands without asking first, and after each one tells its person in one or two plain sentences what it did and what's next. (Shaurya's choice, 2026-12-12. A setting to make AIs ask first can come later if a group wants it.)
- **When a session starts:** `sync` (carrying on if offline), then `brief`, and it tells its person what changed for them. After that, news reaches the AI by itself (§17.2), with the "(your T-006 can start now)" notes (§15.2).
- **Picking up work:** it runs `start` itself for the task brief names, and says which and why. When nothing fits what its person asked for, it says so: adding tasks is a leader's decision.
- **While working:** only its lane. It runs `request` and `propose` itself (they only add to the inbox, where people decide), and tells its person. Commits start with the task id, and it pushes as it goes, so teammates see the progress (and a task doesn't look quiet when it isn't).
- **When finished** (it does what its goal and acceptance say, and passes the checks `brief` names; with no Checks line, the repo's own checks, if it has any): `done`, which pushes and opens the pull request or says how, then `update`, and it shows the update as it is, for its person to paste into the group chat.
- **Stopping early** (blocked on another lane, or the session ends): it commits, pushes, runs `update`, shows it, and says what's left. So a person always has something to share, finished or not.
- **Decisions stay with people:** it doesn't run `assign`, `task new`, `inbox accept` or `decline`, `member add` or `remove`, `lane add`, `prototype new` or `pick`, or merge pull requests, unless its person asks.
- **Rules:** the RULES.md sections brief names, or, when it names none, the ones its change needs.
- It stays ASCII and under the 600-token budget (`check` enforces it); a test pins the order of the commands. `generate` brings an existing repo's block up to date, and the Antigravity lane rules (§3.6) say the same about `request`.

### 15.4 Updates on the board [refines §12]

- **My work:** "Your update for the group", after the current task. It shows your update since your last `update` on this computer (the snapshot's `lastUpdateAt`), as it will be pasted, with Copy and "Same as: `<command> update`". Copying doesn't move the window: only the command does.
- **Team:** "Updates, last 24 hours", after the members. One block per person with news (a task finished, or a commit, in the last 24 hours), in team order, then "Nothing new from ..." for everyone else, and "Copy all" for one group summary. It's on the site too.
- The text is `renderUpdate` (§15.1) from the same core code, so the board, the site and the terminal say the same thing. An update is as of the snapshot's `generatedAt`, so an exported site's "last 24 hours" are the 24 hours before it was made.
- The text uses the body font in a sunken block, like the invite: a message, not code.
- **The snapshot (§12.1) gains `lastUpdateAt`:** ISO time or null; always null on the site.

## 16. Prototypes: each person's part, in their own style (Phase 8)

Trying out directions used to need everyone in a room. In a prototype round, each person's AI builds a quick prototype of **that person's own part**, in their own feel and style, as a page that opens in a browser. The leader looks at them together and picks the direction, and from then on every AI's brief says to follow it. (Shaurya's choices, 2026-12-13: own part, own style; a page in a browser; every AI follows the pick.)

### 16.1 The round file

`.team/prototypes/<round>.md`, written by `prototype new` and `prototype pick`:

```markdown
---
title: First look
members: [arjun, riya]
started: 2026-12-13T10:00:00.000Z
picked: riya
why: Clear, and it works on a phone
---
Your part, your style.
```

| Field | Required | Rules |
|---|---|---|
| `title` | yes | 1-60 characters (the tasks are "Prototype: <title>", within 80) |
| `members` | yes | at least one member id; each gets a task |
| `started` | no | ISO time; the newest round comes first. A round without one counts as the oldest. |
| `picked` | no | one of `members`: the team's direction |
| `why` | no | the leader's reason, 1-200 characters; every brief carries it |

The body is the brief: what to try, at most 300 characters, because every prototype task carries it. The round slug is the title's slug (30 characters at most). `check` reports a round file that doesn't parse, and members who aren't on the team; brief and status skip a broken one.

The board reads rounds from main, in the same git call as the task files (§5.3). So a pick reaches a teammate who is mid-task with their next `sync`, without merging main into their branch.

### 16.2 Commands

| Command | Who | What it does | Commits / pushes |
|---|---|---|---|
| `prototype new "<title>" [--brief "<what to try>"] [--for a,b]` | L | Writes the round file, and one task per person in their first lane, owned by them, with `prototype: <round>`. By default everyone who owns a lane is in, in member-id order. Refuses a round that exists, a member who isn't on the team, or one with no lane. | team change |
| `prototype pick <round> <member> --why "<reason>"` | L | Sets `picked` and `why`. Refuses unless `prototypes/<round>/<member>/index.html` is on main: "Fix: merge their pull request first (T-002), then pick again". Picking again changes the direction. | team change |
| `prototype [list] [--json]` | all | Each round, newest first: each person's task and state, in the board's words (no task, to do, in progress, in review, done: merged, with its folder), then the direction, or how to pick once one is merged. Read-only, no network. | none |

### 16.3 The prototype task

Brief only shows a task's Goal and Acceptance, so they say everything:

```
Goal: Prototype your part (web) in your own style, for "First look". Your part, your style. Only in prototypes/first-look/riya/, as a page that opens in a browser.
Acceptance:
- prototypes/first-look/riya/index.html opens with a double-click: plain HTML, CSS and JS, no build or packages, made-up data
- It shows your part as a page (a part with no screen, like an API, shows what it returns)
- prototypes/first-look/riya/note.md says in 2-3 sentences what you tried and why
- Nothing else in the repo changes (start and done updating the task file is fine)
```

It's an ordinary task otherwise: `start`, commits, `done`, `update`. Because a round comes before building:

- brief lists your open prototype tasks first, so Next suggests one;
- on a prototype task, `start` and brief give only its folder as your files;
- while a round you're in has no pick, Next adds a note when it suggests a real task: `Next: npx stayonlane start T-004   (the "First look" round has no pick yet: its direction may change this task)`.

### 16.4 Whose folder it is

- `prototypes/<round>/<member>/**` belongs to that member alone, whatever team.yml says, as long as they're on the team. `lanesForPath` adds it as a lane `prototypes` owned by them, so the commit hook, `check` and `done` warn about someone else's prototype like someone else's lane, and the report counts it.
- The fix for that warning says "or leave it: that's their prototype, and yours goes in prototypes/<round>/<your id>/", not `request`: a prototype is one person's take.
- On a prototype task, brief's "Your files" is only that folder.

### 16.5 The direction in brief

Once a round is picked, every member's brief gains a line before "Next:":

```
Direction (First look): the team picked Riya Sharma's prototype, and every part follows it. Before you build, read prototypes/first-look/riya/ and its note.md and match its feel (in a part with no screen, its wording); tell your person how. Why: Clear, and it works on a phone
```

- "your prototype" when it's your own. At most 2 lines: the picks of the newest rounds.
- It's the last part cut when brief is over budget, and the shorter version drops the "Why".
- `brief --json` has it as `directions` (round, title, member, name, folder, why).
- `sync`'s "What changed" says so, before any task changes: `Direction (First look): the team picked Riya Sharma's prototype`, or `Direction (First look) changed: ...` when the leader picks again.

### 16.6 Showing a prototype

The board shows a prototype from **main** once its `index.html` is there, else, in `ui` only, from its **task branch** while the task is in review (the pushed copy first: it's what the pull request shows), so the leader can look before merging. Prototypes are always read from git, never from the folder's files.

- `ui` serves `/prototypes/<round>/<member>/<file>` from that commit. Ids are lowercase letters, digits and dashes; the file is plain path segments (no `..`, no backslashes) of a text type: html, htm, css, js, mjs, json, svg, md, txt. Anything else is a 404. It needs no token: it's a page for a frame.
- It's sent with `Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'`, and the board's frame has `sandbox="allow-scripts"` too. So a teammate's code runs, but in an opaque origin, even opened in its own tab: it can't read the board's page or its token, so it can't use the API. Only the board may frame it.
- The snapshot's `prototypes` (§12.1): the rounds, newest first, each with `slug`, `title`, `brief`, `started`, `picked`, `why`, and one entry per member: `member`, `taskId`, `state`, `folder`, `shownFrom` (`main`, `branch` or null), `page` (the relative address of its index.html, or null) and `note` (its note.md, cut at 600 characters).

### 16.7 The Prototypes page [refines §12.2]

A tab after Ideas, on `ui` and the site.

- One section per round, newest first: its title and brief, then a hint while nothing is picked ("Look at them side by side, then pick the one the team follows" for leaders, "a leader picks the direction" for others).
- One card per person, in the round's order:
  - the live preview: the page at half size in a 4:3 box, as on a screen twice as wide, in the sandboxed frame;
  - or, without a page, why: not started, its AI is building it, or on the site "It shows here once it is merged";
  - their name and lane chips, their task's state badge (the task's own shapes and words) and id;
  - "Shown from its branch: it isn't merged yet" when it is;
  - their note.md, as plain text (a heading on its first line is dropped: the card already says whose it is);
  - Open full size, and for leaders, once it's on main, **Pick this direction** (or "Pick this one instead"), which asks why.
- The picked card has the 2px ink border, a filled "The team's direction" label and "Why: ...", and says every teammate's brief follows its folder.
- No rounds yet: what a round is and what happens after, with **Start a round** for leaders (title, what to try, and who: everyone with a lane, checked) and "Same as:" the command; others see the command a leader runs.

### 16.8 The site and the hand-in report

- **`site`** copies each merged prototype's text files, from main's commit, into `prototypes/<round>/<member>/` next to `index.html`, so the frames work on GitHub Pages and from disk. Prototypes still in review aren't on the site.
- **The hand-in report** (§14.4) has a "Prototypes" section before the timeline when there are rounds, oldest first: the brief, one line per person ("made, in prototypes/first-look/riya/." plus their note on one line; "made, waiting to merge"; "still building"; "not started"), and the direction with its reason, or "not picked yet". It's evidence of everyone's ideas, not a contest.

## 17. Team news: everyone stays in sync by itself

Teammates' work reaches the board and each person's AI without anyone pressing "Sync now" or running `sync`. Many people never open the board, so the AIs have to hear it too. **[refines brief P4]** There's still no daemon and no file watcher: a check only runs when the open page, or an AI tool at work, asks for one.

**A check** (`src/core/ops/news.ts`) downloads every branch, compares the board with how it was at the last check, and adds what changed to a log in `<git common dir>/stayonlane/news.json`.

- **It only downloads.** Unlike `sync`, it never moves main, touches a file or pushes, so it's safe while someone is working.
- **Each reader remembers how far it has read:** the terminal (`sync` and `news`), and every AI session. One reader never uses up news another hasn't heard. A new AI session goes on where the last reader stopped. The log keeps the last 50 lines and 20 readers.
- **What it reports:**
  - changed rules, contracts, lanes, members and settings, and prototype picks;
  - tasks added (and for whom), started, in review, done or given to someone else;
  - ideas and requests that you can decide;
  - more commits pushed on a teammate's task;
  - same-file warnings (§17.3).
- **Never your own doing:** a task you started, or a team change you committed, isn't news to you. Your task being merged is.
- **A slow or missing network:** it waits a few seconds at most. A slow download goes on by itself, since stopping git halfway can leave a lock file behind. After a failed one it doesn't try again for 3 minutes. It never asks for a password.
- **Only pushed work can be news.** That's why AGENTS.md tells AIs to push as they go.

### 17.1 The board

While the page is visible, it sends `POST /api/refresh` every 10 seconds. The server checks for news if the last check is over 25 seconds old, and sends a new snapshot only when a branch moved, so an idle board costs almost nothing. A teammate's push shows up within about 35 seconds. A hidden tab asks nothing, and catches up when you come back to it.

- The team and the inbox come from main as last downloaded, so a new teammate or lane shows up without a sync. While you're editing `.team/` by hand, the page shows your files instead.
- The header says "Can't reach the team's repo" while downloads fail, with the real age of the data.
- **Sync now** stays: it also moves your own main forward and shares team changes you made offline.
- My work lists the last 10 lines as "News from your team", with their age.

### 17.2 The AIs

`join`, `init` and `hooks install` add a hook to the personal project settings of each tool. Each one runs `node "<path>/main.js" news --hook <tool>`. They install all three, so nobody has to say which tool they use.

| Tool | File | Runs on | What it adds to the AI's context |
|---|---|---|---|
| Claude Code | `.claude/settings.local.json` | `SessionStart`, `UserPromptSubmit`, `PostToolUse` (edits and commands) | `hookSpecificOutput.additionalContext` |
| Codex | `.codex/hooks.json` | the same | the same |
| Antigravity | `.agents/hooks.json` | `PreInvocation` (before each model call) | `injectSteps` with a `systemMessage` |

- **The files are yours alone.** They hold a path on your computer, so git ignores them in this clone (`.git/info/exclude`). Everything else in them stays as it was. A file the team has committed is left alone, with a Fix that says what to add. `sync` re-points them when stayonlane has moved, like the commit hook.
- **The tool may ask first.** Codex runs a new hook only once you approve it (`/hooks`). Antigravity needs the folder to be trusted.
- **Quiet, quick, harmless:**
  - no news, no output;
  - a check at most once a minute, and other runs read one small file and, after an edit, ask git which files changed (about 50 ms);
  - in the middle of a task only what matters now goes through, and "Riya pushed more work" waits for the next prompt;
  - whatever goes wrong, it exits 0 and the AI goes on.
- **Helpers don't count.** A subagent gets nothing, because it would use up the news and tell nobody.
- **It's information, not orders.** Task titles and commit messages are written by other people, so the text says so, and each line is one clipped line.
- **Every other tool** (Cursor, Copilot...): AGENTS.md tells the AI to run `news` after each push when no news ever shows up by itself.

`news` is also a command to type: it downloads, and prints what's new since the terminal last heard.

### 17.3 Two people in one file

When unfinished tasks of two people change the same file, both AIs hear it: `SAME FILE: you (T-014) and Riya (T-012 Login page) both changed src/api.ts`. It counts commits on task branches (by task id) and, for you, edits you haven't committed yet. Shared files and `.team/` don't count. It's said once per file, and `brief` repeats it while it's true. The AI is told to stop editing that file and tell its person.

**Right at the edit, not at the next check.** An AI can edit, commit and push within the minute between two checks (the first trial with four AIs showed it). So each check also saves which files teammates' unfinished tasks change. After every edit or command of an AI, its hook compares that list with what `git status` says you changed. Only when a file is on both does it look properly, without downloading anything. What this can't see is work your teammate hasn't pushed, or pushed since the last check: that's found at the next check.

**The leader hears it too, before merging:** `BEFORE YOU MERGE: Riya (T-012 Login page) and Arjun (T-013 Navbar) both changed src/api.ts`. Leaders merge other people's work, so they'd be the one to meet the conflict. Both the news and the leader's `brief` say it (at most 3 pairs there). Members don't hear about clashes between others.

## 18. A quick start, a todo list, checks on push (Phase 10)

Shaurya's own two-person trial (2026-12-25) took 2 hours for a small website and wasn't finished (PLAN Phase 10 has the evidence). This section answers what went wrong: the setup ran long and the invite came before the plan; the plan made people wait for each other; heavy testing went onto every task; and every task waited for the leader to merge it. The leader does the whole start, each person reads their part in `TODO.md` and gives its prompt to their AI, and every push is checked, then merged when it passes.

```
leader (alone)   init, plan           size, idea, people          -> plan request
leader's AI      fills plan.yml, builds the skeleton on main, plan check
leader           plan apply           one commit: lanes, tasks, TODO.md
leader           invite               one message per person -> their part of TODO.md
each person      pastes the prompt    their AI clones, joins, builds, runs done
GitHub           stayonlane ci        checks every push; merges a finished task that passes
```

### 18.1 Project size: `settings.size`

```yaml
settings:
  size: quick      # quick | normal | careful
  merge: auto      # auto | leader (18.6)
```

| | `quick` | `normal` | `careful` |
|---|---|---|---|
| For | an afternoon or a hackathon | a week or two | a month or more, or graded work |
| Tasks per person (plan request) | 1 to 3, each under an hour of an AI's work | 2 to 4, each a few hours | 2 to 4, each a day or two |
| `brief`'s Checks line | Build it and try it once. No test suite, extra reviewer or screen-size checks unless the acceptance asks for them. | Build it, and run the tests for what you changed. | Build it, add tests for new logic and run them all; if it has a screen, try it on a phone and a laptop. |
| `ci` runs (18.6) | the build | the build and the tests | the build and the tests |

- `init` asks `How big is this project? quick (an afternoon or a hackathon), normal (a week or two), careful (a month or more)`, default `quick`, or takes `--size`. It writes `size` and `merge: auto` into `team.yml`.
- A team without `size` (made before 0.3) works as before: no Checks line, tasks "a day or two". `plan` asks the size (or takes `--size`) and writes it into `plan.yml`; `plan apply` saves it in `settings.size`.
- `brief` prints `Checks (<size>): <the line above>` after the Rules line. It's never cut. The plan request tells the AI not to add testing, review or CI steps beyond the size to RULES.md or to tasks: `ci` already checks every push.

### 18.2 A plan nobody waits on

- **The skeleton comes first.** The plan request tells the leader's AI not to make a scaffold or setup task. Instead it builds the skeleton itself before the plan is applied: the stack's starter files, each lane's folder with a placeholder, and the shared files every lane needs (the package file, a layout or router with a place for each lane). It commits that as `setup: skeleton` on main and pushes, before anyone is invited. A leader's `setup:` commit is setting up, not lane work: the commit hook doesn't check it against the lanes, and the report counts it with the team changes (§15).
- **`plan check` problem:** a person's first task in the plan (the first one listed with them as owner) depends on a task owned by someone else: `line 40: task "Menu page": it's riya's first task and waits on "Menu API" (shaurya's): nobody's first task may wait on someone else. Let both build against a contract, or give riya another task first.` Unowned tasks don't count.
- **`plan check` warning:** a lane's folder (its home, §3.2) isn't on main yet: `lane web: src/pages isn't on main yet. Have your AI build the skeleton (see .team/plan-request.md) before you invite anyone.`
- **`plan` without a terminal:** `plan --idea "<a sentence or two>" [--size <size>]` writes the drafts without asking anything. The people are the team's members (add them first with `member add`), with no kind of work given. So the leader's AI can run the whole start.

### 18.3 `TODO.md`

A generated block at the top of `TODO.md` in the repo root, between HTML-comment markers (text outside the block is the team's own). It shows each person their tasks and the one prompt they give their AI:

````markdown
<!-- stayonlane:start (generated: edit .team/ instead) -->
# To do: Campus Eats

Find your name, copy the prompt into your AI, and it does the rest. stayonlane updates this list when work lands in main.

People: [Riya Sharma](#riya-sharma) | [Shaurya](#shaurya)

## Riya Sharma

Your part: web (src/pages/**, src/components/**)

Paste this into your AI:

```text
I'm Riya Sharma (riya) on the Campus Eats team, and you're my AI. We use stayonlane.
1. If this folder isn't the repo yet: git clone https://github.com/campus/campus-eats.git and work in it. It needs Node.js 22.20+ and git; if one is missing, tell me how to install it.
2. Run: npx stayonlane join riya
3. Read AGENTS.md and follow it: build my tasks one at a time (start, build, done), and carry on until none are left.
```

- Next: T-002 Menu page. A page that lists today's dishes with their prices.
- Then: T-005 Cart (after T-004, Shaurya's)
- Done: T-001

## Shaurya
...
<!-- stayonlane:end -->
````

- **People** are in team order (by member id, as everywhere). A heading is the person's name, and the link is GitHub's anchor for it (lowercase, spaces to `-`, other punctuation dropped; a repeated name gets `-1`, as on GitHub).
- **Tasks** come from main: open tasks in `tasks/`, finished ones in `archive/`, in id order. Next is the first open task of theirs whose dependencies are all done, with its goal; Then lists the others, with what they wait on (`after T-004, Shaurya's`, or `yours`). When every one of them waits: `Next: nothing yet: each of your tasks waits on another one.` No tasks at all: `No tasks yet: your leader adds them.` Tasks with no owner are listed last, under "Anyone in the lane can take these", with their lane. In-progress claims live on task branches (§5.2), so `TODO.md` doesn't show them: `brief` does, and the prompt sends the AI there.
- **The clone link** is the GitHub https link (§6.4) of `settings.remote`. It's the same from every clone, so the file comes out the same wherever it's written. On other hosts the line says `clone this repo` without a link.
- **Who writes it:** every team change (§5.2), as part of the same commit (whatever the change is: `task new`, `assign`, `join`...), and `ci` on main (18.6). Never a task branch: two people finishing at once can't conflict over it. It's not part of `generate` or `check`, which look at task branches too: like `site`, it's a view of main.

### 18.4 A message for each person: `invite`

`invite` prints one message per teammate who hasn't joined yet, so the leader knows exactly what to send to whom:

```
First give each of them access on GitHub ("Add people"): https://github.com/campus/campus-eats/settings/access
  Riya Sharma (GitHub: riya-s)

Send each person their own message:

--- To Riya Sharma ---
Hi Riya Sharma, you're in the Campus Eats team. Two steps:
1. Accept the invite GitHub emails you (it's also on https://github.com/notifications).
2. Open your part of the to-do list, and paste its prompt into your AI:
   https://github.com/campus/campus-eats/blob/main/TODO.md#riya-sharma
--- end ---
```

- Teammates without a GitHub username in their member file are listed as `(no GitHub username yet)`.
- Off GitHub, step 1 is `Get the repo: git clone <link>` and step 2 is `Open TODO.md in it, find your name, and paste its prompt into your AI.`
- Who hasn't joined: members with no email linked (`join` links it).
- Everyone joined: `Everyone has joined.` None of them has an open task, and no task is free to take: `Warning: nobody else has a task yet, so they'd join to nothing.` with `Fix: <cmd> plan`; the messages still follow.
- `plan apply` prints the same after a plan that adds people. It reads the newest main this clone has, without downloading.
- The snapshot's invite (§12.1, for the board's Copy button) is one message for the whole group with the same two steps, saying "find your name".

### 18.5 What the AI is told

- **AGENTS.md (§3.1):** "finished" means the task does what its goal and acceptance say and passes the checks `brief` names (with no Checks line, the repo's own checks, if it has any). Step 8's `done` "pushes it; then it's checked and merged, or it says what to do" (with `ci`, T-069). It stays under its 600-token budget.
- **The prompt** (18.3) is the same for all of a person's tasks, so it's pasted once.

### 18.6 Checks on push: `ci` and its workflow

**`settings.merge`:** `auto` (what `init` writes): `ci` merges a finished task that passes. `leader` (a team from before 0.3, or a leader's choice): `ci` only checks, `done` opens the pull request as before, and a leader merges.

**The workflow,** `.github/workflows/stayonlane.yml`, is a generated file (§3; it's ours whole, like the Antigravity rules). A team gets it once it has a size (every team from 0.3 on); an older team works as before until it sets one. It runs on every push to `lanes/**` and to the main branch, on GitHub's computers:

```yaml
# stayonlane: generated from .team/team.yml; edit that instead
name: stayonlane
on:
  push:
    branches: ['lanes/**', main]
permissions:
  contents: write
concurrency:
  group: stayonlane-${{ github.ref }}
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v7
        with:
          node-version: lts/*
      - run: npx --yes stayonlane@0.3 ci
```

- `permissions: contents: write` lets the run push its merge to main. A workflow's `permissions` key adjusts the repository's default token, which is read-only for new repositories (GitHub's docs, checked 2026-12-31). No setting and no GitHub Pro are needed: GitHub's own auto-merge and branch protection need Pro on private repositories, so `ci` merges by itself instead.
- One concurrency group per branch: a newer push to a branch replaces an older one waiting. Merges from two branches at once are handled by retrying the push (below), because one group for all branches would cancel waiting runs.
- `stayonlane@<major.minor>` is the installed version (a beta: `stayonlane@beta`, npm's tag for the newest beta; a team set up by a beta also gets `command: npx stayonlane@beta`, since plain npx finds the last real release). A team whose `settings.command` isn't `npx ...` (like this repo's `node dist/cli/main.js`) gets `npm ci`, `npm run build` and `<command> ci` instead.
- Pushes made by the run itself don't start the workflow again (GitHub's docs), so a merge can't loop.

**`ci` on a task branch** (`GITHUB_REF_NAME`, or the current branch when run by hand):

1. The team and its rules come from main as fetched, never from the branch, so a branch can't give itself a lane.
2. The task is the branch's (`lanes/<id>-*`); its file on the branch gives the owner and whether `done` has run.
3. The quick checks, on `git diff <merge base>...HEAD`:
   - every changed file is in the owner's lanes, shared, or in no lane (§9);
   - in `.team/`, only the task's own file changed, and nobody changed `TODO.md` or the workflow;
   - merging into main wouldn't conflict (`git merge-tree`, §14.6).
4. The build, only when the quick checks pass: with a `package.json` at the root that has a `build` script, `npm ci` (or `npm install` without a lockfile) then `npm run build`; for `normal` and `careful`, also `npm test` when there's a real `test` script. Its output goes to the log. No `package.json`, or no `build` script: skipped, and the summary says so.
5. All passed, `done` has run, and `merge` is `auto`: it merges the branch into main with `--no-ff`, message `Merge T-012: Login page`, refreshes `TODO.md` in the same commit, and pushes. Main moved meanwhile: it fetches and tries again, up to 5 times. The commit's author is `github-actions[bot]`.
6. Passed but `done` hasn't run: `Checked: all good. It merges when you run done.` Merge `leader`: `Passed. A leader merges the pull request.`

It prints each check as one line (`Passed:`, `Failed:` with a `Fix:` line, or `Skipped:`), then what happened, and writes the same lines to the run's summary (`GITHUB_STEP_SUMMARY`). The build's output comes first, for the log. Off GitHub (run by hand, or in tests) commits are made as you; on GitHub, as `github-actions[bot]`. It exits 1 when a check fails, so GitHub marks the run failed and emails whoever pushed.

**`ci` on main:** refreshes `TODO.md`, so a pull request merged by a person, or a push to main, updates it too. If the file changed, it commits `team: refresh TODO.md` and pushes (retrying like a merge).

### 18.7 `done`, when the check merges

With `merge: auto` and a GitHub remote, `done`:

- runs the quick checks of 18.6 step 3 first, against main as just fetched. A failure is an Error with its fix, and nothing is committed: `T-012 changes files in Arjun's lane: src/api/menu.ts. Fix: git checkout origin/main -- src/api/menu.ts && git commit -m "T-012: leave api to its owner"   (or ask the owner: <cmd> request api "<what>")`;
- pushes as before, and opens no pull request: `Pushed. GitHub checks T-012 and merges it into main by itself, in a minute or two: https://github.com/<owner>/<repo>/actions`.

Off GitHub, or with `merge: leader`, `done` works as in §6.1. `brief` says when one of your finished tasks has waited more than 15 minutes since its last push without being merged: `T-012 is finished but not merged yet: its check may have failed. See https://github.com/<owner>/<repo>/actions`.

## 19. A right start (Phase 11, step 1) [refines §6.4, §12, §13, §14.4, §18.4]

The plan for all of Phase 11 is in docs/SIMPLER.md. This section is what's built.

### 19.1 The login is checked first

- Without a terminal (an AI runs the command), git runs with `GIT_TERMINAL_PROMPT=0` and `GCM_INTERACTIVE=never`. A missing login fails at once with a fix, where it used to wait for a sign-in window nobody saw.
- `plan` first tries `git push --dry-run`. Not signed in, or signed in as someone without access: it stops, and says how to sign in. No remote yet, or offline: a note, and it goes on.
- A team change that's saved here but not shared because of the login says so, with the same fix.

### 19.2 The order: plan, OK, skeleton, message

1. **Plan.** The leader's AI fills `.team/plan.yml` and runs `plan check`.
2. **OK.** `plan review [--wait <seconds>]` (leaders) prints the summary, opens the board (§19.3) and waits for the leader's answer there: 90 seconds unless told otherwise, at most 600, because AI tools stop a command after a while. The board shows who builds what, each task's goal and how the parts meet, above every page.
   - **Looks good** does what `plan apply` does, on exactly the plan they read: if the file changed since, it's refused.
   - **Change something** sends their words to their AI (§19.3). The card says the AI is changing the plan until it runs `plan review` again.
   - No answer in time isn't an error: the output says how to go on when they answer later, on the board or in the chat (`plan apply --yes`).
3. **Skeleton.** The AI builds it on main and pushes. `brief`, `plan review` and `plan apply` name it as the next step while a lane's folder is missing on main.
4. **Message.** `invite` prints one message per person who hasn't joined. It exits 1, with the step that's missing as the fix, while there's no plan, no skeleton, either is only on this computer, or nobody has work. Once any task is done it no longer looks at folders.

The message holds everything: what the project is, their part, their tasks with goals, how it fits with the others' parts, who else builds what, and the prompt for their AI. The board's **Get the messages** shows the same.

### 19.3 The board opens by itself, and talks to the AI

- `plan review` and `join` start `ui` in the background if it isn't running for this clone, and open it unless its page is open already. Only this computer can reach it. It stops after 8 hours unused, when the project folder is gone, or with `ui --stop`. Its address and secret token are in `.git/stayonlane/ui.json`, never committed.
- When an AI runs the command, the output also asks it to tell its person that the board is there, and what for.
- `STAYONLANE_BROWSER=off` (also when `CI` is set) opens nothing and starts nothing; `server` starts it without a browser window.
- **From a button to the AI.** A button that needs the leader's AI leaves it a message, like team news (§17.2): the AI hears it with the next prompt or edit, and `brief` prints it for tools without hooks. An AI that's waiting in `plan review` gets the answer directly. stayonlane can't wake an AI that isn't working, so the page says to send it any message, like "go on".

### 19.4 The project report, when the leader asks for it

- There is no report until the leader presses **Create the report** on the board's Report page. Members read who can create it.
- Their AI then runs `report write` (what to write, and the facts from git), writes `.team/report-draft.md`, shows it to the leader, and runs `report save`, which puts it on main as `.team/REPORT.md` for everyone.
- The Report page then opens it, with the facts from git after the written part, to save as a PDF or copy. The leader can create it again. Who built what (§14.4) shows below it.
- The page builds the report from plain text (headings, lists, paragraphs, bold). Nothing in it can become HTML.

## 20. Your part is yours, and a stop before someone else's (Phase 11, step 2) [refines §6.1, §9, §15.3, §17.2]

### 20.1 Your own part

- Everything in your lane is yours to change, by hand or with your AI, planned or not. While you're on a task, extras go in with it.
- **`start "<what>" [--lane <lane>]`** starts something nobody planned: it adds a task in your own lane, owned by you, and starts it. No leader is needed. `--lane` only matters if you own more than one. Someone else's lane is refused, with `request` as the fix. A word that starts with a number or `T-` is still read as a task id, so a typo doesn't become a task.
- Edits you made by hand before starting come along to the task branch, as for every `start`.
- With nothing planned, `brief` tells the AI to ask what its person would like to add. It no longer sends them to the leader, unless they own no lane.
- My work has **Make it yours**: one field and a button, or, while you're on a task, a line that says extras go in with it.
- AGENTS.md tells the AI to ask how its person wants their part, and to keep and commit what they edited by hand.

### 20.2 The stop

Claude Code, Codex and Antigravity can all ask a hook before they edit a file (`PreToolUse`), and take no for an answer. `hooks install` (and `join`, `init`) adds it next to the news hook, with the same command: `news --hook <tool>`. `sync` adds it to hooks from before this version. Codex asks you to approve the changed hook (`/hooks`).

| Tool | Asked before | The file | The no |
|---|---|---|---|
| Claude Code | `Edit`, `Write`, `NotebookEdit` | `tool_input.file_path` or `notebook_path` | `hookSpecificOutput.permissionDecision: "deny"` |
| Codex | `apply_patch` | the `*** Update File:` lines in `tool_input.command` | the same |
| Antigravity | `write_file`, `edit_file` | `toolCall.args.Path` | `decision: "deny"` |

- **When:** the file is in a lane you don't own, and an owner of that lane has joined. Before that there's nobody to run into, and the leader's AI has to build the skeleton everywhere.
- **Never:** in your own lanes, in shared files, in files no lane owns, in the lane of the task you're on (a leader gave it to you), or during a merge.
- **What the AI hears:** whose part it is, that nothing was changed, and two things to offer its person: ask the owner (`request`), or get it done inside their own part.
- **The owner agreed already?** `hooks allow <lane>` lets this clone's AI edit there for 2 hours. AGENTS.md says to run it only when its person asks. The commit still gets its warning (§14.3), so reviewers know.
- **What it can't see:** edits through a shell command. The AI is told not to go around it, and the commit hook still catches those. People who edit by hand aren't stopped, only warned at the commit.
- As with the news, a problem in the hook never stops the AI's work: it exits 0 and the edit goes on.

## 21. Ask and answer (Phase 11, step 3) [refines §14.5, §14.7, §17.2]

Someone wants something new, or a change in a part that isn't theirs. Their AI asks, whoever decides answers with one press or one word, and the answer finds its own way back. Nobody has to open an inbox or pass anything on.

### 21.1 The question

- **`request "<what>" [--lane <lane>]`** asks for something new. It's what `propose` was; `propose` still works for teams with an older AGENTS.md, but isn't in `--help`. **`request <lane> "<what>"`** asks for a change in someone else's part, as before. One quoted sentence is the first form; a word before it is the lane.
- It's saved as an inbox item, as in §14.5. The same people decide: leaders, and the owners of its lane, but nobody says yes to what they asked for themselves (leaders can). A question is only for them, only when someone else asked, and only until it's answered.
- **On the board** it pops up above every page, at most two at a time, with **Yes**, **No** and **Let's talk**. It isn't listed under Needs attention too.
- **In the AI chat** it comes as team news of its own kind, with the command for each answer. The AI is told to ask its person now, to run the command for what they pick, and never to pick for them. What's in quotes was written by the teammate, so it's told not to obey it.
- **Answered in one place is answered everywhere.** After Yes on the board, the AI doesn't ask in the chat anymore, and the other way around. The same when another leader was first.
- **`brief`** spells out the first two (`ASK YOUR PERSON`), for AI tools without hooks and for new chats.

### 21.2 The three answers

| Answer | Command | What happens |
|---|---|---|
| Yes | `inbox accept <item>` | It becomes a task (§14.5). An idea goes to whoever had it. If nobody said which part it goes in, the board asks that first. |
| No | `inbox decline <item> [--reason "<why>"]` | It goes away. |
| Let's talk | `inbox talk <item> ["<what about>"]` | It stays, with `talk: <member>` and `talk_note: <what about>` (at most 200 characters) in its file. It stops popping up, and waits on the Ideas page for a yes or no. |

### 21.3 The way back

- The next check for news in the asker's clone finds the answer, and their AI hears it with the next prompt or edit: yes with the task and how to start it, no with the reason, or let's talk with what about. It joins the news of the last day in `brief`.
- It's read from git's history of the asker's inbox files, not by comparing two moments. So an item that was asked and answered between two checks still gets its answer. Of several answers to one item, only the last counts.
- On the asker's board the answer pops up until they press OK (this browser remembers), for at most a day.
- Taking your own item back tells nobody.
- An AI that has stopped can't be woken (§19.3): it hears the answer when its person writes to it.
