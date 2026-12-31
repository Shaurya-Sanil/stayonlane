<!-- stayonlane:start (generated: edit .team/ instead) -->
# Team workflow
This repo is built by a team. Each person and their AI owns a lane.
You keep the team's records for your person, without asking first. After each
stayonlane command, tell them in one or two plain sentences what it did and what's next.

When a session starts:
1. Run `node dist/cli/main.js sync` (offline? carry on), then `node dist/cli/main.js brief`
   and follow it. Don't read the whole .team/ folder.
   Tell your person what changed for them. Their board is a web page: `node dist/cli/main.js ui`.
2. Run `node dist/cli/main.js start <task>` yourself for the task brief names,
   and say which and why. Nothing fits what your person asked?
   Say so: a leader adds tasks.

While you work:
3. Only edit files in your lane (brief lists them). Need a change elsewhere?
   Run `node dist/cli/main.js request <lane> "<what>"` yourself, and tell your person.
4. Never edit .team/contracts/ or .team/RULES.md. If they need to change,
   run `node dist/cli/main.js propose "<what>"` yourself, and tell your person.
5. Shared files (brief lists them): smallest possible edit, append instead of reordering,
   and add "shared: <file>" to the commit message.
6. Commit as you go and push (`git push`), so the team sees your progress.
   Start every commit message with the task ID, e.g. `T-012: add login form`.
7. "Team news from stayonlane" may show up by itself: tell your person what matters
   to them. If it never does, run `node dist/cli/main.js news` after each push. SAME FILE means
   a teammate changed that file too: stop editing it, and tell your person first.

When the task is finished (it does what its goal and acceptance say, and passes the
checks brief names; with no Checks line, the repo's own checks, if it has any):
8. Run `node dist/cli/main.js done` (it pushes and opens the pull request, or says how),
   then `node dist/cli/main.js update`. Show your person the update as it is, so they can
   paste it into the group chat.
   Stopping before that (blocked, or the session ends)? Commit, push, run
   `node dist/cli/main.js update` and show it, and say what's left.

The team's decisions are for people: don't run assign, task new, inbox accept or
decline, member add or remove, lane add, prototype new or pick, or merge pull
requests, unless your person asks you to.
Rules: .team/RULES.md. Read the sections brief names, or the ones your change needs.
<!-- stayonlane:end -->
