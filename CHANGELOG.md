# Changelog

## 0.3.0-beta.4

Step 4 of the simpler stayonlane. Try it with `npx stayonlane@beta init`. A plain install still gets 0.2.0.

- **Say "share it".** Your AI answers each requirement of the task, honestly. What's missing shows on everyone's board.
- **One branch per person,** `lanes/<you>`, for everything you build. No more branch per task.
- **One clean commit per share** on main, in your name. It used to be 3 or more.
- **Sharing waits for the merge and updates your copy,** so your next task starts from the newest version. `start` and `sync` bring in the team's latest work too.
- **Removed:** `prototype`, `site` and `update`.
- **Updating a team that's already building?** Finish and merge started tasks first. Otherwise, run `start <task>` with the new version and then `git merge` the old `lanes/T-...` branch: `status` tells you which.

## 0.3.0-beta.3

Step 3 of the simpler stayonlane. Try it with `npx stayonlane@beta init`. A plain install still gets 0.2.0.

- **Requests pop up with Yes, No and Let's talk.** On the board of whoever decides, above every page, and in their AI chat.
- **The answer comes back by itself.** The AI of the person who asked hears it, with the reason or the task to start, and it pops up on their board.
- **`request "<what>"` asks for something new.** It replaces `propose`, which still works.
- **`inbox talk <item> "<what about>"`** is new: neither yes nor no yet.
- **Fixed:** a board stopped with `ui --stop` really ends. It used to stay in memory for up to 8 hours.

## 0.3.0-beta.2

Step 2 of the simpler stayonlane. Try it with `npx stayonlane@beta init`. A plain install still gets 0.2.0.

**Your part is yours**

- **Add anything to your own part, without asking:** `start "Photo gallery"`, or "Make it yours" on the board's My work page. The leader doesn't have to add a task first.
- **Your AI stops before it edits a teammate's part.** It says whose it is, and offers to ask them. Works in Claude Code, Codex and Antigravity. Already joined? Run `sync` once. In Codex, approve the hook with `/hooks`.
- Your AI asks how you want your part to look and work, and keeps what you edited by hand.

## 0.3.0-beta.1

Step 1 of a simpler stayonlane, after a second real trial. Try it with `npx stayonlane@beta init`. A plain install still gets 0.2.0.

**A right start**

- **The order is plan, your OK, skeleton, then the message.** `invite` refuses while something before it is missing, and says what.
- **`plan review`:** your board shows who builds what. Press "Looks good", or write what to change: your AI hears it.
- **The board opens by itself** when a plan waits for your OK and when someone joins. It runs in the background on your computer only; `ui --stop` stops it.
- **One message holds everything:** what you're building, their part, how it fits with yours, and the prompt for their AI.
- **The project report is made when the leader asks:** "Create the report" on the board has the leader's AI write it (`report write`, `report save`).
- **No more hanging on a hidden sign-in window:** without a terminal, git fails at once and says how to sign in. `plan` checks the login first.

## 0.3.0-beta.0

A beta, for trying Phase 10 before it's released: `npx stayonlane@beta init`. A plain install still gets 0.2.0. A team set up with the beta runs `npx stayonlane@beta` everywhere, so the whole group (and GitHub's check) uses the same beta.

- **Project size:** `init` asks quick, normal or careful. It sets how big tasks are and how much each one is checked; `brief` says it on a Checks line, so a small site isn't tested like a bank.
- **A start nobody waits on:** the leader's AI fills the plan and builds the skeleton first (`plan --idea` works without a terminal). No first task may wait on someone else's.
- **TODO.md:** each person's tasks and the one prompt for their AI, kept up to date by every team change.
- **`invite`:** one message per person, linking to their part of TODO.md.
- **Checks on push:** a generated GitHub workflow runs `ci` on every push: lanes, team files, a clean merge, the build. A finished task that passes is merged into main by itself; `done` opens no pull request.

## 0.2.0

Everything since 0.1.0. Updating? Run `npm install -g stayonlane` again. Then a leader runs `generate` in the repo and pushes, and everyone runs `hooks install` once.

**Everyone stays in sync by itself**

Teammates' work now reaches the board and each person's AI without anyone pressing "Sync now".

- **The board updates itself** while it's open: a teammate's push shows up within about half a minute. The page never says "just now" when a download failed.
- **Your AI hears it too, with or without the board.** `join` sets up Claude Code, Codex and Antigravity to check for team news when you send a prompt and while they work. The settings are yours only and git ignores them. Already joined? Run `hooks install` once. Codex asks you to approve the hook: type `/hooks`.
- **Same-file warning for the AIs:** when you and a teammate change the same file, both AIs are told, and brief says so. If your teammate's change is already known here, your AI hears it right after its edit, before it commits.
- **Leaders are warned before they merge** two tasks that change the same file.
- New-task news says who the task is for.
- `news` prints what's new since you last heard. AIs in other tools run it after each push (run `generate` to update AGENTS.md).
- `sync` no longer forgets news you haven't seen when you run it twice.

**Prototypes: try directions, pick one, and every AI follows it**

Each person's AI tries out their own part in their own style, in its own folder. The group looks at the prototypes side by side and picks a direction, and from then on every AI builds that way.

- `prototype new "<title>" [--brief "<what to try>"] [--for a,b]` (leaders) starts a round: a round file in `.team/prototypes/` and a prototype task for each person, in their own lane.
- A prototype is `prototypes/<round>/<id>/index.html`: a page that opens with a double-click (plain HTML, CSS and JS, made-up data) plus a short `note.md` on what was tried and why. The folder belongs to that person alone, so the commit hook warns anyone else who changes it.
- **brief, during a round:**
  - it suggests your prototype task first;
  - on that task, it lists only your prototype folder as your files, and so does `start`;
  - while your round has no pick yet, Next says the direction may change a real task.
- `prototype pick <round> <member> --why "<reason>"` (leaders) picks a merged prototype. Every teammate's `sync` mentions it, and every brief gets a Direction line: every part follows it, read the folder and its note before building, match its feel (in a part with no screen, its wording), and tell your person how.
- `prototype` lists the rounds, each person's prototype and its state, and the pick.
- **The Prototypes page** on the board:
  - each round's prototypes run live in sandboxed boxes, side by side, each with its note;
  - a prototype in review shows from its branch, so the leader can look before merging;
  - leaders get Start a round and Pick this direction, and the picked one is marked "The team's direction", with the reason.
- `site` includes the merged prototypes. The hand-in report has a "Prototypes" section: who tried what, and the direction the team picked.
- `member remove <id>` (leaders) takes someone off the team. Their to-do tasks lose their owner, and their commits stay in the report. It refuses while they have a task in progress or are a lane's only owner.

**Your AI keeps the records, and tells you**

People forget `start`, `sync` and `done`; their AI doesn't. Now the AI does the bookkeeping, tells its person what it did, and gives them an update to share with the group.

- The AGENTS.md block every AI reads first now has it:
  - run `sync` and `brief` when a session starts, and say what changed;
  - run `start`, `request` and `propose` itself;
  - commit with the task id, and push as it goes;
  - finish with `done`, then `update`, showing the update as it is (and when it stops early, push, run `update` and say what's left);
  - tell its person in a sentence or two after each command.

  The team's decisions (assign, new tasks, accepting ideas, members, lanes, merging) stay with people. Run `generate` to bring an existing repo's AGENTS.md up to date.
- `update` prints your update for the group chat: what you finished since your last update, what you're on, what's next, what you're waiting on, whose task can go ahead now, and your ideas still waiting. The first one covers the last 24 hours. `--json` gives the same as data.
- **"It's ready":** `done` names the tasks that were waiting on yours ("Arjun Mehta's T-005 Order emails was waiting on this: it can go ahead once this is merged") and ends with "Share your update". `sync` says who finished each task, and "your T-005 can start now" when one of yours was waiting, so your AI tells you at the start of your next session.
- **On the board:** My work has "Your update for the group", and Team has "Updates, last 24 hours" for everyone, each with Copy (Copy all on Team). The site has Team's too.
- The Lanes page says "waits on T-004" instead of "next up" for a task that still waits on another.
- `request` and `propose` help say the title is at most 80 characters.

**The first 10 minutes**

A group should go from "we have a GitHub repo" to "everyone's AI is building their part" in about 10 minutes, and always see who it's waiting for.

- `invite` prints the message to send your group: install Node, clone the repo, run `join`. A password or token in the repo's link is removed, and a GitHub SSH link becomes the https one. `plan apply` prints it too, `init` points to it, and the browser has a Copy button. For leaders, it also links the GitHub page where you give people access.
- **Getting your group going:** while setup is unfinished, Lanes and My work show four steps: team set up, work planned, everyone joined, everyone with work started a task. Each step says who you're waiting for, and has its button.
- **Join from the browser:** someone who opens the board before joining sees "Which one are you?". They pick their name, or add themselves if they're not on the list. It links their git email and installs the lane check, like `join`.
- `join` suggests the person whose git name matches yours, and lets someone who isn't on the list add themselves.
- `join` and `plan apply` end by pointing to the board (`ui`), and offer to open it.
- The header says who the page thinks you are ("You: Riya Sharma"). The key explains the shared-files line, and track still to build is paler than track already built.

**The report to hand in**

- `report --hand-in` writes the report a group hands in:
  - what we built, from PROJECT.md;
  - who owned which part;
  - how the parts fit together;
  - each person's work, with the day each task was finished, and their team changes;
  - a week-by-week timeline;
  - how the group worked.

  Facts only, in team order, never a ranking, and it says so at the top.
- In the browser, Report has **Make the hand-in report**, with **Save as PDF** (clean print styles) and **Copy for Google Docs or Word** (it pastes with headings and tables). The `site` export has it too.
- `report --out <file>` saves any report as UTF-8 markdown. PowerShell's `>` would save UTF-16. It only replaces files it made.
- The report data has each task's start and finish times, from the `start` and `done` commits, and the snapshot has the project's description from PROJECT.md.

**A Lanes page, and a look of its own**

- The web pages now open on **Lanes**: the team drawn as a transit map. Each lane is a line in its own color, and its tasks are stops along it: what's finished, what each person is on now (with their last commit message), and what comes next.
  - A task with no commits for days gets an amber halo and says who to check in with.
  - A recent commit in someone else's lane gets a red flag.
- **Tiles** shows the same lanes as one big panel each, filling the screen for the projector in a meeting, with what needs attention beside them. Each person picks Lines or Tiles, and their browser remembers it.
- Every page has the new look:
  - a dark top bar;
  - every lane shown with its round line bullet;
  - task states as station shapes (hollow to do, ringed in progress, half full in review, solid done), with the word beside them;
  - one style of button;
  - light and dark modes.
- The data behind the pages now has each task's last commit message (`lastCommitSubject`).

**Understood at first look**

A fresh AI, shown the pages cold, couldn't read some symbols, didn't see who should act on a problem, and found a next step that was a rule, not a button. Now:

- **Needs attention**, first on the home page: what's wrong on the team, most urgent first. Each item says who should act and has one button. When all is well, it says so.
- **Your next step**, beside it and on My work: one sentence and the real button (Start, Done, Add a task), with the command it runs.
- **A key** says what every shape on the lines means. The drawings nobody understood are gone: the interchange pill, the bars at the line ends, and the "+" in the middle of a line. "Add task" now sits at the end of the line, in words.
- **Each lane says its status in words**: "Working on Menu page · 4h ago", "No commits for 4 days on Login API", "No tasks yet".
- **Ideas** is its own tab. Report keeps who built what.
- **One word per idea, everywhere**, for example "Synced with the team 1h ago" with a "Sync now" button. Commit messages show as quotes, and task states as pills.
- **Changes in someone else's lane** carry their date: the pages flag the last 7 days, and the report keeps them all.

**Also in this version**

- The top bar says "on stayonlane" under the project's name.
- The hand-in report links to the repo's code, for repos on GitHub.
- Tiles fills the whole screen on a projector, and no longer cuts off text: a tile grows when its lane has more to say.
- In a narrow window, like half a laptop screen, "Sync now" stays in sight.
- On a phone: the current page's tab stays in sight, the top bar is shorter, and page buttons sit under the text.
- Commands on the board wrap between words, so "--lane" never breaks in two.
- A task without an owner says "No owner yet" on every page.
- [docs/TRIAL.md](docs/TRIAL.md) is a guide for trying it with your group, and the "I tried it" form on GitHub is for telling us how it went.

## 0.1.0 (first release, for trial groups)

The first version on npm. It needs Node.js 22.20 or newer and git. It is tested on Windows and Linux; macOS should work, but nobody has tried it yet.

**Set up a team**

- `init` creates `.team/` and `AGENTS.md`, and asks which AI tools your group uses.
- `plan` lets the leader's own AI split the work into lanes, contracts and tasks; `plan check` and `plan apply` check it and save it in one commit.
- `member add`, `lane add`, `task new` and `assign` for setting it up by hand.
- `join` links each teammate's git email to their member file.

**Build in your lane**

- `start` claims a task on its own branch. `done` marks it done, pushes and opens the pull request.
- `brief` gives each person (and their AI) only their own task, files and rules.
- Generated files tell every AI the same rules: `AGENTS.md`, pointer files for Claude Code and Gemini, Antigravity lane rules, `.github/CODEOWNERS` and a pull request template.
- A commit hook warns when a commit changes someone else's lane. `check` checks the whole setup.

**See what's happening**

- `status`: progress, who's on what, and tasks with no commits for days.
- `sync`: catch up with the team (never rewrites history), and hear early if your branch would conflict with main.
- `ui`: the board, your work, the team and the report in your browser. `site` exports it as one read-only page.

**Everyone's part**

- `propose` and `request` put ideas and requests in the inbox; `inbox accept` turns one into a task that remembers whose idea it was.
- `report`: who built what, from git. `report --me` gives each person their part, for the demo.

**Before 0.1.0** the project was called `stayinlane`. Repos set up with that name move over when you run `stayonlane generate` and `stayonlane hooks install`.
