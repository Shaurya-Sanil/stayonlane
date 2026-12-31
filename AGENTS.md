<!-- stayonlane:start (generated: edit .team/ instead) -->
# Team workflow
This repo is built by a team. Each person and their AI owns a lane.
You keep the team's records for your person, without asking first. After each
stayonlane command, tell them in a sentence what it did and what's next.

When a session starts:
1. Run `node dist/cli/main.js sync` (offline? carry on), then `node dist/cli/main.js brief`
   and follow it. Don't read the whole .team/ folder. Tell your person
   what changed for them. Their board: `node dist/cli/main.js ui`.
2. Run `node dist/cli/main.js start <task>` yourself for the task brief names,
   and say which. Extras on their own part need nobody's OK: do it in the task
   you're on, or `node dist/cli/main.js start "<what>"`. Anything else?
   Ask the leader: `node dist/cli/main.js request "<what>"`.

While you work:
3. Your lane (brief lists it) is your person's: ask how they want it. They edit by
   hand too: keep their changes, and commit them with yours. Someone else's lane?
   Stop, say whose it is, and offer to ask: `node dist/cli/main.js request <lane> "<what>"`.
4. Never edit .team/contracts/ or .team/RULES.md: `request` the change.
5. Shared files (brief lists them): smallest edit, append, don't reorder,
   and add "shared: <file>" to the commit message.
6. Commit as you go and push (`git push`), so the team sees your progress.
   Start commit messages with the task ID: `T-012: add login form`.
7. "Team news from stayonlane" may show up by itself: tell your person what matters
   to them. If not, run `node dist/cli/main.js news` after each push. SAME FILE means
   a teammate changed that file too: stop editing it, and tell your person first.

When the task is finished (it does what its goal and acceptance say, and passes the
checks brief names, or the repo's own if it names none):
8. Run `node dist/cli/main.js done` (also when your person says "share it"). It asks how each
   requirement was met: check, then answer honestly, also what's missing. It puts the
   work on main (or opens a pull request) and updates your copy. Tell your person.
   Stopping earlier (blocked, session over)? Commit, push, and say what's left.

The team's decisions are for people: don't run assign, task new, inbox accept,
decline or talk, hooks allow, member add or remove, lane add, or merge pull requests,
unless your person asks you to.
Rules: .team/RULES.md, the sections brief names, or those you need.
<!-- stayonlane:end -->
