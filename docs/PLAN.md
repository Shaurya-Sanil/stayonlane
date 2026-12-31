# stayonlane plan

How we build it: one phase at a time, plan first, a commit after each working step, and an approval at the end of every phase. Each phase ends with:

- the team simulation test green
- this file updated
- a summary: what was built, the commands to try it, and the concepts to understand

The data format and commands are in [SPEC.md](SPEC.md). The reasons are in [BRIEF.md](BRIEF.md).

## Phase 0: spec and skeleton

- [x] Answer the open questions. Name: `stayonlane`. Lanes warn by default. Claims travel on task branches. `yaml` is the only runtime dependency.
- [x] Verify current facts: which agents read `AGENTS.md`, how nested files work, and how Claude Code loads `CLAUDE.md` and `AGENTS.md` (SPEC §11).
- [x] Write `docs/SPEC.md` and `docs/PLAN.md`.
- [x] Repo skeleton: TypeScript, Vitest, ESLint + Prettier, MIT license, README stub, short `CLAUDE.md`, Node version guard.
- [x] CI on Linux and Windows (runs once the repo is pushed to GitHub).
- [ ] Approval, then fast-forward `main` to `phase-0` and push to GitHub.

## Phase 1: the core collaboration loop

Each step ends with a commit and green tests.

1. [x] **Core data:** types for Team, Member, Lane, Task; load and validate `team.yml`, `members/*.yml` and task files (add the `yaml` dependency); friendly validation errors; unit tests, including CRLF input.
2. [x] **Git and identity:** a small git wrapper (`execFile`, no shell, so it's safe on Windows) and `resolveMe` with the SPEC §4 errors.
3. [x] **Team simulation harness (early):** a temporary bare "remote" plus 3 clones (leader, Riya, Arjun) with different emails. It grows with every command below.
4. [x] **`init` + generators:** the `AGENTS.md` block, lane `AGENTS.md`, pointer files, the `.gitattributes` block, the token estimator, and `generate [--check]`.
5. [x] **Leader commands:** `member add`, `lane add`, `task new`, `assign`, all committed as team changes (SPEC §5.2, including the protected-main fallback).
6. [x] **`join`.**
7. [x] **`start`** and the board overlay (SPEC §5.3).
8. [x] **`brief` and `status`,** including the staleness line, plus a startup benchmark (`npm run bench`; target 150 ms or less). Measured on a Windows laptop: about 250 ms standalone (Node 60, `yaml` import 50, git rounds ~125). Getting under 150 ms on Windows needs bundling and fewer git rounds: decision pending.
9. [x] **`sync` and `done`** (`gh` when it's available, otherwise the compare URL).
10. [x] **Full simulation green** (on Windows locally; Linux and Windows CI run once the repo is on GitHub). It asserts:
    - no conflicts in `.team/`
    - correct statuses after `sync`
    - correct `brief` output for each person
    - token budgets respected
11. [x] **Verify by hand:** Claude Code with nested lane `AGENTS.md` plus a root `CLAUDE.md`, and Gemini's settings path (SPEC §11). The lane pointer is needed and works; Gemini checked in its docs.
12. [x] **Dogfood:** stayonlane runs on this repo (`settings.command: node dist/cli/main.js` until it's published), with a GitHub noreply email in `.team/members/`. From Phase 2 on, every step is a stayonlane task, and its PR is merged on GitHub.

## Phase 2: web UI [refines brief: was Phases 3 and 4]

Terminal output is hard for people to read, so the UI comes before guardrails. It's one React app (built with Vite ahead of time, so `yaml` stays the only runtime dependency) used two ways: `ui` serves it on localhost, where you can also make changes, and `site` exports it as a read-only static folder. Details in SPEC §12. Every step is a stayonlane task on this repo's own board.

1. [x] **T-001 docs:** this plan, SPEC §12, the code layout in CLAUDE.md.
2. [x] **T-002 tooling:** React and Vite (dev dependencies), a browser-only tsconfig, React lint rules, a hello page built into `dist/web`.
3. [x] **T-003 snapshot + server:** the team and board as one JSON snapshot (no emails). `ui` serves it and the pages on 127.0.0.1, with a Host check and a per-run token.
4. [x] **T-004 Board:** columns for to do / in progress / in review / done, filters, the staleness bar, a task details panel.
5. [x] **T-005 My work + Team:** your brief as a page, members and lanes, and a design pass (empty states, keyboard focus, dark mode).
6. [x] **T-006 actions:** new task, assign, add member, add lane, start, done and sync, each making the same commit as the CLI. Errors show their fix. The simulation gains a UI step (`test/ui-actions.test.ts`: the leader adds a task on the page, and a teammate syncs, starts and finishes it on hers).
7. [x] **T-007 `site`:** the read-only static export, with the data inlined; it never overwrites a folder it didn't create.
8. [x] **T-008 wrap-up:** README, screenshots of this repo's board, `npm run bench` re-checked (`ui` is loaded lazily, so `brief` and `status` stay as fast).
    - Bench on 2026-12-04, same laptop, same hour: `brief` 445 ms and `status` 426 ms now, against 499 ms and 512 ms for the code from before Phase 2. So Phase 2 added nothing to them. Both are slower than the ~250 ms of Phase 1 step 8 because the laptop is slower today; the 150 ms decision is still pending.

## Phase 3: plan the work with your AI [new]

The leader describes the app and says who's in the group and what work suits each person. The leader's own AI splits the work into lanes and tasks, and stayonlane checks the split and applies it in one commit. stayonlane itself still calls no AI (BRIEF non-goals), and a person can write the plan by hand. Details in SPEC §13. Every step is a stayonlane task.

1. [x] **T-011 docs:** this plan, SPEC §13, and the phases renumbered (guardrails is now Phase 4, polish Phase 5).
2. [x] **T-012 read and check a plan:** `src/core/plan.ts` reads `.team/plan.yml` and checks it against the team: each problem with its line and a fix, warnings, and a summary.
3. [x] **T-013 apply a plan:** one team commit with the new members, lanes, contracts and tasks. `member add`, `lane add` and `task new` share the same steps.
4. [x] **T-014 the questions:** `plan` asks about the idea and the group, then writes `plan.yml` and the request for the AI. `init` offers it at its end.
5. [x] **T-015 `plan check` and `plan apply`:** the readable summary, then y/N (or `--yes`).
6. [x] **T-016 wrap-up:** the simulation gains a plan step, a real run with an AI that follows only the request, README.

## Phase 4: everyone builds their part, and it shows [refines: was "guardrails and evidence"]

Built around the problems a real student group reported:
- people skip terminal text;
- files clashed, and one person's AI broke someone else's code;
- nobody knew who was doing what, or who was stuck;
- one person did everything and nobody else's ideas were used;
- git confused them;
- at the demo, nobody could show who built what.

Details in SPEC §14. Every step is a stayonlane task.

1. [x] **T-017 docs:** this plan; SPEC §14, §7 (color), §2.4 (`from`), §3.5 and §3.6 (generated GitHub and Antigravity files) and §11 (Antigravity checked against its docs); the CLAUDE.md wording on color.
2. [x] **T-018 color:** errors, fixes and next steps stand out on a terminal; AIs and pipes still get plain text.
3. [x] **T-019 who's doing what:** `status` shows progress, people with their last commit, and quiet tasks (`settings.quietAfter`).
4. [x] **T-020 `check` and the commit hook:** `hooks install`, `check --commit`. `join` and `init` install the hook; `done` warns about files outside your lanes.
5. [x] **T-021 `report`:** per-member evidence from git, out-of-lane commits for the owner to look at, and "your part, for the demo" (`--me`, `--md`).
6. [x] **T-022 ideas inbox:** `propose`, `request`, `inbox` (accept, decline); tasks remember whose idea they were.
7. [x] **T-023 GitHub files and Antigravity:** `CODEOWNERS`, the PR template, per-lane Antigravity rules, and `init` asking which AI tools the group uses.
8. [x] **T-024 web UI:** progress and quiet badges on the board, the Report page (also in `site`), the inbox, and every page checked on a phone.
9. [x] **T-025 plain git help:** a half-done merge, a branch that would conflict with main, and a leader with no tasks, each with an Error and a Fix; a README section on the git you need.
10. [x] **T-026 wrap-up:** the simulation gains a lane violation, an accepted idea and the report; a real run; README; screenshots.
    - The real run was a demo team (Campus Eats, three people) made with the built CLI. The README screenshots come from it: the terminal colors, the board and the Report page.
    - Bench on 2026-12-06: `brief` 243 ms and `status` 235 ms (medians), the same as before Phase 4 (about 250 ms). So the inbox, progress and quiet-task features added nothing noticeable; the 150 ms decision stays in Phase 5.

## Phase 5: rename, and put it on npm [refines: was "polish and npm release"]

The one gap left is that nobody but Shaurya can install it. So this phase does only what closes that gap; everything else waits for what friends hit in the trial.

1. [x] **T-027 rename to stayonlane** (Shaurya's choice: easier to read and remember). Repos set up with the old name move over with `generate` and `hooks install` (SPEC §3).
2. [x] **T-028 ready to publish:** package metadata and contents, README install steps and "Try it with your group", CHANGELOG, CONTRIBUTING, and the packed tarball installed and run for real on Windows and Linux (also in CI).
3. [x] **T-029 package test on Windows CI:** wait for `ui` to stop before cleaning up, and leave an error note on the run when it fails.
4. [x] **T-030 package test runs npm on GitHub's Windows:** start `npm.cmd` by its bare name. Quoted, cmd gives it the wrong folder and the npm that ships with Node can't find its own files.
5. [x] **T-031 done knows the claim commit exactly:** a work commit named "T-012: start screen" no longer gets the "no commits besides the claim" warning (found while dogfooding T-030).
6. [x] **T-032 release workflow and the trial kit:** later versions publish from GitHub when a version tag is pushed (trusted publishing, provenance; CONTRIBUTING says how), `prepublishOnly` runs every check and the package test before any publish, and an "I got stuck" issue form linked from the README.
7. [x] **Publish 0.1.0** (Shaurya ran `npm publish --access public` on 2026-12-06), then `npx stayonlane@latest --version` from an empty folder prints 0.1.0.

### After the trial (only if friends need them)

- `--dry-run` for every command that writes (SPEC §5.5).
- A GitHub Action that checks each pull request (`check --ci`).
- A GitHub Action template that deploys `site` to GitHub Pages.
- Speed: `brief`/`status` take about 240 ms against the 150 ms goal on Windows, and the commit hook about 150-175 ms against 100 ms. Fine for people; revisit if friends notice. The best candidate is a cached copy of the parsed team.
- A README demo GIF, and a short command alias.

## Phase 6: quality over quantity [new]

Shaurya's direction (2026-12-06): fewer things, done much better, so a group starting a project can't do without it. Three moments, in this order: the Lanes board and its look (part 1), the first 10 minutes of setup, and the hand-in report. Each part gets its own plan. Part 2 came first, from Shaurya's review of part 1: every screen understood at first look.

### Part 1: a Lanes board, and a look of its own

1. [x] **T-033 choose the look:** PRODUCT.md (who it's for, from the brief and Shaurya's answers) and a design direction picked by Shaurya on a decision page: the Metro Line Map, with Live Tiles as a second view. The direction contract lives in `.impeccable/surfaces/`.
2. [x] **T-034 the last commit message in the data:** `lastCommitSubject` on each task, from the same `for-each-ref` call (no extra git process).
3. [x] **T-035 the Lanes page:** the new home page, with two views each person can switch between (Lines: each lane a coloured line, tasks as stations; Tiles: one big panel per lane), in the new look.
4. [x] **T-036 the look on every page:** Board, task panel, My work, Team, Report, dialogs and forms in the same visual language.
5. [x] **T-037 review and finish:** screenshots at laptop and phone size, light and dark; an independent design review and one round of fixes; DESIGN.md; README screenshots retaken.

Later, noted: a warning when two teammates' branches change the same file; a leader-set default view.

### Part 2: understood at first look

Shaurya's direction: anyone, even a bystander, knows what is happening and what to do the moment they look, with no explaining. Not simpler: understood. A first-look test (a fresh AI shown the screens cold) found symbols nobody could read, problems quieter than decoration, problems that don't say who acts, and one idea with several names.

1. [x] **T-038 the logic:** "Needs attention" (most urgent first, each with who acts and one thing to click), each lane's status in words, and your next step as a button, as plain functions with tests. Changes in someone else's lane carry their date, so the page flags only the last 7 days.
2. [x] **T-039 the home page:** what this is in one line, Needs attention, your next step, a key for the shapes, each lane's status; the map loses the drawings nobody understood; Tiles shows problems first.
3. [x] **T-040 every other page:** one word per idea everywhere, an Ideas tab, My work with its next step as a button and what needs you.
4. [x] **T-041 re-test and finish:** the same first-look test on the new screens, a squint test, one round of fixes, screenshots and docs.

### Part 3: the first 10 minutes

Shaurya's direction (2026-12-07): go ahead with the rest of Phase 6; the real trial with friends comes after it. Where a group gets stuck today: the leader has nothing to send the group, nobody sees where setup stands ("who are we waiting for?"), joining is terminal-only, and the board is never mentioned during setup.

1. [x] **T-043 the logic:** `invite` prints the message to send the group (the clone link without any token, GitHub's access page); `plan apply` prints it and `init` lists it. `join` lists "I'm not on the list (add me)", and `join` and `plan apply` point to the board. The snapshot says who has joined (yes or no only) and carries the invite. The setup checklist's steps, and "hasn't joined yet" in Needs attention once work is underway.
2. [x] **T-044 in the browser:** "Getting your group going" on Lanes and My work, the invite with a Copy button, joining from the page, "You: <name>" in the header, and the key's leftovers from the first-look test.
3. [x] **T-045 try it from zero:** a fresh group (an empty remote, a leader and two teammates) timed from `init` to everyone's first commit; fixes; the README's "Try it with your group" around the invite.
    - The run (2026-12-07, built CLI, Windows): an empty bare repo as GitHub; the leader ran `init` on the empty clone, an AI-written plan, `plan apply` (which printed the invite); two teammates cloned, joined, started and committed. Every command took under 2 s (about 14 s of machine time in all), so the 10 minutes are people reading and typing. Nothing blocked. The one change: `join`'s list now suggests the person whose git name matches, so Enter is enough.

### Part 4: the hand-in report

At the end, one click makes the report a group hands in, from what really happened: what we built, who owned which part, how the parts connect, each person's part with evidence, and a timeline. Saved as a PDF or pasted into Google Docs or Word.

1. [x] **T-046 the data and the terminal:** task start and finish dates from the same git log, the project text from PROJECT.md, `report --hand-in`, and `--out <file>` (UTF-8, so PowerShell's `>` can't garble it).
2. [x] **T-047 the page:** the hand-in report in the browser, Save as PDF, Copy for Google Docs or Word, and in `site`.
3. [x] **T-048 finish:** a real run on the demo team and on this repo, a PDF checked page by page, one first-look check, docs.
    - The run (2026-12-07): this repo's own history (46 tasks, 7 PDF pages) and a demo team over four weeks (3 PDF pages). It found: the "made on" day was UTC's (a day off in India), "1 became tasks", "7 commits (7 in their own part)", and finished tasks listed by number instead of by date. All fixed.
    - The first look (a fresh AI, three screenshots, no other context) answered who we're waiting for, what to send, what the report is and who built which part. It misread: the "activity, not effort" note at the bottom (now at the top, with "not ranked"); the list of commits in another person's part (it read as blame: the hand-in now gives only the count); the leader looking like they did least (team changes now show their planning); "Everyone starts a task: 0 of 2" with three people (now "Everyone with work"), and a "Start" it couldn't see (now "on their own My work page"). Left for later: the top bar shows the project's name, so the tool's own name only appears in commands.

## Phase 7: the AI keeps the records, and tells its person [new]

Shaurya's direction (2026-12-12): ready for real work and hackathons. The AI does the bookkeeping (`sync`, `start`, `request`, `done`) without asking, and tells its person what it did, so each person has an update about their part to share with the group. Updates show in the terminal and on the board, and people paste them into their group chat. Prototypes (each person's AI tries its own version of a screen) come after this phase.

1. [x] **T-051 `update`, and "it's ready" lines:** `update` prints your update since the last one (the first covers 24 hours), kept per computer in `state.json`. `done` names the tasks that waited on yours and ends with "Share your update"; `sync`'s change lines say "(your T-006 can start now)".
2. [x] **T-052 the AI's workflow in AGENTS.md:** sync and brief at the start of a session and say what changed; run start, request and propose yourself; done, then update, and show it; one sentence to your person after each command; leave the team's decisions to people. Under the 600-token budget.
3. [x] **T-053 on the board:** "Your update" on My work and "Updates, last 24 hours" on Team, each with Copy (and in `site`).
4. [x] **T-054 a real run:** a fresh AI told "work on my part" on the demo team, then the teammate who was waiting. Fix what it finds.
    - The run (2026-12-12, built CLI): a new Campus Eats team (leader, Riya on web, Arjun on api), Riya's T-004 Order page next and Arjun's T-005 Order emails waiting on it. Riya's AI, told only "work on my part", synced and said what changed, started T-004, built the page in its lane, committed, ran done and update, and reported after each step. After the merge, Arjun's AI ("anything new? carry on") said "Riya finished T-004, so your T-005 can start now", started it, built it with tests, and found the order page sends no email address: it ran `request` to Riya's lane instead of editing her files.
    - Fixed from it: the sync line didn't say who finished a task (Riya's AI guessed wrong); `update` said "can start" while `done` said "once this is merged"; AGENTS.md didn't say what "finished" means with no acceptance or checks, who merges pull requests, which commands to report on, which RULES.md sections to read when brief names none, to push as you go (Arjun's work stayed on his computer), or what to do when stopping before done (now: push, run update, say what's left). The 80-character title limit is in `request` and `propose` help. On Lanes, "A idea" and "next up" for a task that still waits on another.
    - Left for later: brief doesn't list your own requests still waiting; the demo team's empty contracts made both AIs read the API shape from code comments (a plan issue, not a tool one).
5. [x] **T-055 finish:** README, SPEC, CHANGELOG, DESIGN.md, screenshots, the package test.

## Phase 8: prototypes, each person's part in their own style [new]

Shaurya's idea 2 (2026-12-12), started 2026-12-13. Each person's AI builds a quick prototype of that person's own part, in their own style, in their own folder: a page that opens in a browser. The leader sees them all live on the board and picks the direction, and from then on every AI's brief says to follow it.

1. [x] **T-056 Remove Abhi, and `member remove`:** Abhi was a test entry (added from the board on 2026-12-06). `member remove` takes someone off the team without losing work; Abhi, the `examples` lane and T-042, T-049 and T-050 are gone.
2. [x] **T-057 prototype rounds:** `prototype new` (a round file and one task per person, in their own lane), each person's own `prototypes/<round>/<id>/` folder in the lane check, `prototype pick`, a "Direction:" line in everyone's brief, and `prototype` to list them. The board reads rounds from main, so a pick reaches someone mid-task at their next sync.
3. [x] **T-058 on the board:** a Prototypes tab with live, boxed previews (from main, or the branch while in review), Pick this direction and Start a round for leaders, in `site` too; and a "Prototypes" section in the hand-in report.
4. [x] **T-059 a real run:** fresh AIs build Riya's and Arjun's prototypes, the leader picks one, and a third AI follows the direction in a real task. Fix what it finds.
    - The run (2026-12-13, built CLI, the demo Campus Eats team): the leader started "First look". Riya's AI and Arjun's AI, each told only "work on my part", started their prototype task and built a page in their own folder only. Riya's was "tap, name, done" ordering on a phone; Arjun's was a pretend API page with ready times and helpful errors. Each wrote its note.md, then ran done and update. The leader looked at both on the board from their branches, merged them, and picked Riya's there. A third AI then built Arjun's real task, T-005 Order emails.
    - Fixed from it:
      - brief suggested a real task before the prototype task;
      - `start` listed the lane's real files on a prototype task;
      - two acceptance lines read oddly;
      - Next now says when your round has no pick yet;
      - `sync` didn't mention the pick;
      - note.md headings showed raw on the card;
      - the board's messages used ids instead of names;
      - the third AI read the Direction line as being for the web lane only. It now says every part follows it, what that means for a part with no screen (its wording), and to tell your person how.
    - Left for later: `done` doesn't warn when a task depends on one that isn't finished (`start` does). The demo team's TODO acceptance and empty contracts left the AIs guessing again: a plan issue, not a tool one.
5. [x] **T-060 finish:** README, CHANGELOG, DESIGN.md, screenshots, the package test.
    - The README's Prototypes screenshot comes from the real run: Riya's board on the demo team after the pick, with the pages the fresh AIs made. It was also checked at 390 px and in dark mode, where the followed folder broke mid-word: it now breaks after a "/".
    - The package test now runs a round with the installed package: start one, build a prototype, merge, pick, the Direction line in brief, and `site` copying the page.

## Phase 9: ready for people (polish, 0.2.0 on npm, a trial with friends) [new]

Started 2026-12-13. npm still has 0.1.0 from 2026-12-06, from before the map, invites, the hand-in report, updates and prototypes. So: a polish pass on the board, Shaurya's two picked ideas, 0.2.0, and a small kit for a trial with their friends.

1. [x] **T-061 polish the board, keeping its look:** every page at 1280 and 390 px, light and dark, on the full demo team, before and after.
    - Fixed:
      - On a phone the current page's tab could be out of sight. It now scrolls into view, and the tab strip fades where more tabs are hidden. "You" moved up beside the project, so the top bar is three rows, not four.
      - Commands broke inside words ("--lane" became "-" and "-lane"). They now wrap between words, or after a "/".
      - The Board had no title. It has one, with the progress under it.
      - "Unassigned" on the Board and "no owner yet" on Lanes were one idea with two names. It's "No owner yet" everywhere.
      - Lane labels were so narrow that a quiet lane's status took four lines. They now grow with the window.
      - On a phone, Ideas squeezed its text beside "Propose an idea". Page buttons now go under the text, the same on every page.
      - Report showed "4 3 in own lanes" and "-". It now matches the terminal: "4 (3 in own lanes, ...)" and "None yet".
      - The hand-in report's "Built with" line ended in ".." when PROJECT.md's stack had its own full stop.
      - `ui` answered a request for "//" with "Invalid URL".
      - Tiles cut off text as soon as a lane had more to say than fit its fixed height. Tiles now grow, and use the whole width of a projector. Measured on 6 team sizes and 9 screen sizes.
      - In windows from 721 to about 910 px wide, "Sync now" was pushed out of sight. The top bar now takes a second row there.
2. [x] **T-062 the tool's name in the top bar** (Shaurya's idea): "on stayonlane", small, under the project's name.
3. [x] **T-063 a link to the repo in the hand-in report** (Shaurya's idea): "Code:" under the title, on the page, in the file and in `site`, for repos on GitHub.
4. [x] **T-064 0.2.0 and the trial kit:** the version, fresh screenshots, docs/TRIAL.md and an "I tried it" form.
    - **Automatic team news** (Shaurya, 2026-12-24; no task id yet): the board and each person's AI hear about teammates' work by themselves, with a same-file warning (SPEC §17). Built, tested and merged into main on 2026-12-24. Checked with the real Claude Code and Codex against a fake model; not yet inside Antigravity, and not yet with four real people.
    - **First trial with four AIs** (2026-12-24, Claude Code on Sonnet, one computer): all 8 tasks of a small app built and merged, and every AI passed the news on. Three weak spots, fixed on the same branch: the same-file warning came after the push (it now comes right at the edit when the teammate's change is known here), the leader wasn't told before merging, and new-task news didn't say whose task it was.
5. [x] **T-065 publish 0.2.0:** Shaurya turns on trusted publishing on npmjs.com, then a v0.2.0 tag publishes it from GitHub.
   - Published on 2026-12-25 from 07619f7, with provenance. Checked from npm with an empty cache: npx, a global install, a two-person flow and the board page.

## Phase 10: a quick start, a todo list, checks on push [new]

Shaurya's own trial (2026-12-25, two of their accounts, a small company website) took 2 hours and wasn't finished. What the git history and both AI chats showed:

- 24 minutes of setup before any code, and the invite went out before there was a plan, so the teammate joined a team with nothing to do;
- the plan made people take turns: the teammate waited 23 minutes for the leader's scaffold task, and all three of his pages waited for the leader's design task (`plan check` has no rule against it);
- heavy testing from the leader's own setup checklist (a fresh tester agent on every task, three screen sizes) went into RULES.md, and stayonlane passed it to every task: 9 to 13 minutes per task, on a site that size;
- every task needed a pull request that only the leader merges, so the leader kept relaying "T-002 is merged, next is T-005" by hand, and three pull requests were still waiting at the end.

Shaurya's direction (2026-12-31): the leader does the whole start alone, then is told what to send to whom; each person sees their work on a todo page and sends that prompt to their AI; every push is checked; no extra overhead. Decided with them: the todo page is a `TODO.md` in the repo (private, free on every GitHub plan, no setup), and work that passes the check is merged by itself. Details in SPEC §18. A flow diagram for three people: https://claude.ai/artifact/2fAYzJQQTeLQYLYWTomGD2

1. [ ] **T-066 docs:** this plan, SPEC §18.
2. [x] **T-067 project size, and a plan nobody waits on:** `settings.size` (quick, normal, careful), asked by `init` and `plan`; the plan request sizes the tasks by it, has the leader's AI build the skeleton before anyone is invited, and adds no testing beyond the size; `brief` gets a Checks line; `plan --idea` without a terminal; `plan check` refuses a first task that waits on someone else, and warns when the skeleton isn't on main.
    - Built so: a leader's `setup:` commit isn't checked against the lanes (hook) or counted as work in them (report); `plan --idea` refuses to write over a plan that's there, since the drafts aren't committed; AGENTS.md's "finished" means the checks brief names.
3. [x] **T-068 TODO.md and a message for each person:** `TODO.md` on main with one prompt per person, written by every team change; `invite` prints one message per person that links to their part of it, and warns when nobody has work yet.
    - Built so: TODO.md is refreshed inside `commitTeamChange`, so every team change keeps it current (`task new` and `assign` don't regenerate); the task files are read in one git call; the board's Copy button gets the group message with the same two steps.
4. [x] **T-069 checks on push, and merging when they pass:** a generated `.github/workflows/stayonlane.yml` runs `ci` on every push: files in the owner's lanes, team files left alone, no conflict with main, the project builds; a finished task that passes is merged into main with TODO.md refreshed. `settings.merge` (auto or leader); `done` runs the same quick checks first and opens no pull request when the check merges.
    - Built so: the quick checks are one function, shared by `ci` and `done`; the merge is built in memory (`merge-tree`, then one commit with both parents and TODO.md), so the runner's files are never touched; the workflow comes with a size, so older teams (like this repo) get none until they set one.
5. [x] **T-070 three-person run, timed:** three fresh AIs (Sonnet, after Shaurya's OK) build a small site with the new flow from an empty repo. Fix what it finds; put the real times on the flow page.
    - Shaurya ran it for real instead (2026-12-31, two accounts, Claude Code and Antigravity, a small site) and hated using it. The invite existed 28 minutes after `init`, before any plan; the friend's first task started after 1 h 44 min; 26 of 38 commits were bookkeeping or merges; a hidden sign-in window hung for 9 minutes; and nobody knew there was a board. What it changed: Phase 11.
6. [ ] **T-071 finish:** README, TRIAL.md, CHANGELOG, the package test.

## Phase 11: the simpler stayonlane [new]

The second trial (T-070) showed a tool that keeps records well and helps people little. The direction, decided with Shaurya on 2026-12-31, is docs/SIMPLER.md: everyone builds their own part their own way, nobody breaks anyone else's, and you watch it come together. Four steps, one at a time.

1. [x] **A right start** (built under T-070, SPEC §19): the login is checked first; plan, the leader's OK, skeleton, and only then a message; the board opens by itself; the report is made only when the leader asks for it on the board.
2. [x] **T-072 freedom on your page, a stop before someone else's** (SPEC §20): `start "<what>"` for anything of your own, "Make it yours" on My work, and a hook that stops the AI before it edits a teammate's part.
    - Built so: one hook command answers both the news and the edit; nobody is stopped in a part whose owner hasn't joined, so the skeleton works; `hooks allow <lane>` for when the owner already agreed.
    - Tried inside the real Claude Code (2026-12-31, with a stand-in model): it refused the edit in the other part and allowed the one in their own. Not yet inside the real Codex and Antigravity, only with the input their docs describe.
3. [x] **T-073 ask and answer,** on the board and in both AI chats (SPEC §21): requests pop up with Yes, No and Let's talk, and the answer comes back by itself. `propose` is now part of `request`.
4. [x] **T-074 share it** (SPEC §22): one branch per person, an answer for every requirement, one commit on main per share, and your copy is up to date after it. `prototype`, `site` and `update` are deleted.
    - Tried end to end with two clones and the real `ci`, not yet on GitHub with two real people.
