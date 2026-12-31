# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Students doing a group project or a hackathon: teams of about 3 to 6, each person building with their own AI (Claude Code, Codex, Cursor, Gemini CLI, Copilot...). Many are new to git and to working in one repo with others.

Every teammate opens the web pages daily (confirmed by Shaurya, 2026-12-06): to see their own part, what the others are doing, and who is stuck. The leader also uses them to set up lanes and tasks.

## Product Purpose

stayonlane is a git-native tool that lets every teammate build their own part with their own AI, keeps all the AIs following the same rules and architecture, and shows clearly who built what.

The problem it exists for: in group projects, one person usually builds everything with their own AI while the rest contribute little, and when a team does split the work, each AI invents its own conventions and the pieces don't fit.

Success: a group splits the work on day one, each person's AI stays in its own part, nobody fights merge conflicts, and everyone can see at a glance where the project stands.

## Positioning

- **Lanes:** each member owns specific folders or features, and their AI is told to stay inside them. A commit hook warns when work crosses into someone else's lane.
- **Git is the database:** everything lives in the repo (`.team/`). No account, no server, no login.
- **Works with any AI:** it generates the files each AI reads (AGENTS.md, CLAUDE.md, GEMINI.md...) and never calls an AI itself.
- **Evidence from git:** who built what comes from commits, not from self-reporting.

## Operating Context

- **Where it's open:** a browser tab on a laptop, next to the code editor and terminal, while building. Also on a big screen or projector when the group meets.
- **Phone:** not a main use, but the pages should still work on one.
- **Two ways to open the pages:**
  - `stayonlane ui`: a local server on localhost, with actions (new task, assign, sync, inbox decisions).
  - `stayonlane site`: a read-only static export the team can host on GitHub Pages.
- **The terminal stays first-class.** Every page action has a CLI command, and CLI output is ASCII, colored only on a terminal.
- **The daily loop:** `brief` for the AI, `start` a task, commit as `T-012: ...`, `done`, `sync`, `status`.

## Capabilities and Constraints

**Terms:** member, leader, lane (owned paths), task (T-001, states to do / in progress / in review / done), shared files, contracts (what two lanes agree on, like an API), the inbox (ideas and requests), the report (who built what).

**What the pages can show:** everything comes from git and `.team/`, read through the same core library the CLI uses:
- lanes, owners and paths;
- tasks and their states;
- the newest commit time on each task branch, and quiet tasks;
- contracts between lanes, and the inbox;
- commits made in another person's lane;
- per-member report numbers.

**What the pages cannot show:**
- what an AI is doing live;
- anything not in git;
- the AI tool a member uses (not recorded).

**Technical constraints:**
- React in the browser only, built by Vite into `dist/web`.
- The only runtime dependency is `yaml`: no UI kits, no web fonts from a CDN in the shipped package.
- It must work on Windows.

**Not decided yet:** showing the report to teachers or judges is not a goal now. It may become one if the tool becomes widely used.

## Brand Commitments

- The name **stayonlane**, written in lowercase, is fixed.
- The current three-stripe logo is free to be redesigned.

**Voice:** plain, direct, friendly English, as in the CLI. Errors say what went wrong, then a `Fix:` with what to run. No hype.

## Evidence on Hand

- The demo team "Campus Eats" (synthetic: Riya, Arjun, Shaurya; lanes web and api) is used for screenshots.
- No real users yet: 0.1.0 is about to go to a first trial group.
- No testimonials or usage numbers exist, and none may be invented.

## Product Principles

1. **Lanes are the idea:** the interface should make "who owns what" visible before anything else.
2. **Evidence, not ranking:** numbers come from git and are never turned into a leaderboard.
3. **Point to the next step:** every empty or stuck state says what to do next (a command to copy, or a button).
4. **Don't rebuild GitHub:** link to pull requests, reviews and Pages instead of copying them.
5. **Respect people's machines and AI credits:** fast, light, offline. The board is the one thing that runs in the background: on this computer only, and it stops when nobody uses it.

## Accessibility & Inclusion

- Keyboard use and visible focus throughout.
- Text contrast at WCAG AA.
- Color is never the only signal for a state; there is always a word too.
- Readable on a projector, at a distance.
