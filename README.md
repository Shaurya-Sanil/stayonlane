# stayonlane

**Every teammate builds their own part with their own AI, and all the AIs follow the same rules.**

> Status: **0.2.0, for trial groups** ([what's new](CHANGELOG.md)). New here? Follow [the 10-minute guide](docs/TRIAL.md). Tried it and got stuck? [Tell us what happened](https://github.com/Shaurya-Sanil/stayonlane/issues). Progress: [docs/PLAN.md](docs/PLAN.md).

In hackathons and group projects, one person often builds everything on their own machine with their own AI, while the rest of the team barely contributes. Even when the work is split, each teammate's AI invents its own conventions, so the pieces don't fit together.

stayonlane is a small, git-native command-line tool for teams:

- **Lanes:** each member owns specific folders or features, and their AI is told to stay inside them. A commit hook warns when a commit changes someone else's lane.
- **One shared contract:** architecture, rules and the interfaces between lanes live in the repo, so every AI builds pieces that fit.
- **Your AI keeps the records:** it claims tasks, asks other lanes for changes, marks work done, and tells you what it did after each step. You get a short update about your part to paste into the group chat.
- **Visibility:** anyone can see who is working on what, how far along the work is, and which tasks have gone quiet.
- **Everyone's ideas:** anyone can ask for something new, or for a change in someone else's part. It pops up for whoever decides, on their board and in their AI chat: Yes, No or Let's talk. The answer comes back by itself.
- **Prototypes:** each person's AI tries out their own part in their own style. The group looks at them side by side and picks one direction, and every AI follows it.
- **Evidence:** a report from git history shows who built what, gives each person their part for the demo, and at the end makes the report your group hands in.

It works with any AI tool that reads [`AGENTS.md`](https://agents.md) (Codex, Copilot, Cursor, Claude Code, Windsurf, Antigravity and more), and with no AI at all. All state is plain files in a `.team/` folder, synced with `git pull` and `git push`. There's no server, no account, and no telemetry.

## Try it with your group

Everyone in the group installs it once (you need [Node.js](https://nodejs.org) 22.20 or newer, and git):

```sh
npm install -g stayonlane   # adds the "stayonlane" command
```

(Or skip installing and put `npx` in front of each command, as the invite does: `npx stayonlane join`.)

**The leader** sets up the team once (about 5 minutes):

1. Make an empty repo on GitHub, and give your group access to it (the repo's Settings, Collaborators, "Add people").
2. Clone it, and in that folder:

   ```sh
   stayonlane init             # creates .team/ and AGENTS.md, pushes to main
   stayonlane plan             # asks what you're building and who's in your group
   # tell your AI: "Read .team/plan-request.md and do what it says."
   ```

3. Your AI splits the work, and **your board opens by itself** with who builds what. Press **Looks good**, or write what to change.
4. Your AI builds the starting code and pushes it. Only then do you get **a message for each person**, with what they're building, how it fits with your part, and the prompt for their AI. Get them again with `stayonlane invite`, or "Get the messages" on the board. Before that, `invite` refuses: nobody should join to nothing.

Or set the team up by hand instead of `plan` (see [Plan the work with your AI](#plan-the-work-with-your-ai) for the AI way):

```sh
stayonlane member add riya --name "Riya Sharma"
stayonlane lane add auth --paths "src/auth/**" --owner riya
stayonlane task new "Login page" --lane auth --owner riya --goal "Email + password login form."
```

**Everyone else** pastes the prompt from their message into their AI. It runs these, and their board opens too:

```sh
git clone <the repo's link>
cd <its folder>
stayonlane join             # pick yourself from the list (Enter, if it guessed right)
```

On the board, **Getting your group going** shows who the group is still waiting for, until everyone has joined and started a task. Someone who opens the board before joining can pick themselves there too ("Which one are you?").

![The board while a group sets up: Getting your group going, with team set up and the work planned, everyone joins 1 of 4 (waiting for Arjun Mehta, Meera Iyer and Riya Sharma, with Copy the invite), and everyone with work starts a task 0 of 4](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/setup.png)

Then each person builds their part. Open your AI in the repo and say **"work on my part"**: it reads AGENTS.md and keeps the records for you ([how](#your-ai-keeps-the-records)). The same steps by hand:

```sh
stayonlane start T-001      # claims the task and switches to its branch (or press Start on the board)
# build it with your AI: it reads AGENTS.md and runs "stayonlane brief" for its context
git add -A && git commit -m "T-001: login form"
stayonlane done             # marks it done, pushes, and opens the pull request
stayonlane update           # your update for the group chat
```

Everyone, any time:

```sh
stayonlane status           # the board: progress, who's on what, tasks that have gone quiet
stayonlane sync             # catch up with the team (fast-forward only, never rewrites)
stayonlane check            # is the team setup sound? (lanes, budgets, generated files)
```

Every command explains itself with `--help`. Mistakes print `Error:` with a `Fix:` line you can copy. In a terminal, what needs you stands out in color; piped or read by an AI, it's plain text.

Stuck anyway? [Tell us what happened](https://github.com/Shaurya-Sanil/stayonlane/issues/new?template=stuck.yml): the form asks what you ran, what it said and what you expected.

![stayonlane status with a quiet task in yellow, a commit hook warning about someone else's lane, and an error with its fix](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/terminal.png)

## Your AI keeps the records

People forget to claim tasks, sync and mark things done, and then the board is wrong for everyone. Your AI doesn't forget. The AGENTS.md block that stayonlane writes tells every AI to do the bookkeeping without asking, and to tell you in a sentence or two what it did after each step:

1. **When a session starts,** it syncs with the team and tells you what changed for you: "Riya finished T-004, the order page, so your T-005 can start now."
2. **While you work,** it hears what teammates do by itself: a task finished, a request for your lane, or a warning that you and a teammate changed the same file. `join` sets this up for Claude Code, Codex (approve it once with `/hooks`) and Antigravity. Other tools check after each push. You don't need the board for this, and the board updates itself too.
3. It **claims your next task** (`start`), builds it inside your lane, commits with the task id, and pushes as it goes.
4. **It needs a change in someone else's lane?** It asks that lane (`request`) instead of editing their files, and tells you.
5. **When the task is finished,** it runs `done` (pushes and opens the pull request), then `update`, and shows you your update to paste into the group chat:

   ```
   Riya Sharma (web), update for Campus Eats since 10:30 today:
   - Done: T-004 Order page (waiting to merge).
   - Ready for others: Arjun Mehta can start T-005 Order emails once T-004 is merged.
   - Waiting for a decision: my idea "Dark mode".
   ```

   If it stops before the task is finished, it pushes what it has, gives you the update anyway, and says what's left.

The team's decisions stay with people: your AI won't assign tasks, add tasks, accept ideas, change members or lanes, or merge pull requests unless you ask it to. On the board, My work shows your update and Team shows everyone's from the last 24 hours, with **Copy all** for one group summary.

![The Team page: each member's lane and current task, then Updates, last 24 hours: Arjun Mehta is on the Orders API, Kabir Rao finished the colours and buttons, and Riya Sharma is on the cart page and waits on Arjun, with Copy all](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/updates.png)

## Plan the work with your AI

You describe the app and your group; your own AI (Claude Code, Codex, Gemini, any of them) does the splitting. stayonlane never calls an AI itself: it asks the questions, gives your AI an exact format, checks the answer, and makes the commit.

1. `stayonlane plan` asks what you're building and what kind of work suits each person (frontend, backend, design, testing...). It writes `.team/plan.yml` and `.team/plan-request.md`.
2. Your AI reads the request and fills in lanes (who owns which folders), shared files, contracts (what two lanes agree on, like an API) and the first tasks. It runs `stayonlane plan check` until the plan is right. Mistakes come back all at once, each with its line:
   ```
   Error: .team/plan.yml has 2 problems:
     line 22: lane "data": path "server\db\**" uses "\"; write paths with "/".
     line 70: task "Menu page": owner "Riya" isn't a member (members: arjun, riya, shaurya).
   ```
3. `stayonlane plan review` opens the plan on your board, where you press **Looks good** or say what to change. Rather stay in the terminal? `stayonlane plan apply` shows you the plan and asks before saving anything:
   ```
   Plan for Campus Eats: 2 new members, 3 lanes, 3 contracts, 7 tasks
   Lanes
     web    riya      src/**, index.html
     api    shaurya   server/index.js, server/routes/**, server/middleware/**
     data   arjun     server/db/**, tests/**
   Tasks
     T-001   Database tables and seed data   data   arjun
     T-002   Menu API                        api    shaurya
     T-003   Menu page                       web    riya
     T-004   Orders API                      api    shaurya   after T-002
   ...
   Apply this plan? It's one commit, pushed to main. (y/N)
   ```
4. Teammates clone the repo and run `stayonlane join`. Their `brief` lists their tasks and which one to start.

No AI? Write `.team/plan.yml` by hand: the format is in [docs/SPEC.md §13](docs/SPEC.md).

## Try directions with prototypes

Before the real building starts, each person's AI can try out their own part in their own style. The group then picks a direction by looking at the results, without needing everyone in one room.

1. A leader starts a round:
   ```sh
   stayonlane prototype new "First look" --brief "How should ordering lunch feel?"
   ```
   It gives everyone with a lane a prototype task, in their own lane. Use `--for riya,arjun` to choose who's in.
2. Each person tells their AI "work on my part". Their brief suggests the prototype task first, and the AI:
   - builds `prototypes/first-look/<their id>/index.html`, a page that opens with a double-click (plain HTML, CSS and JS, with made-up data);
   - for a part with no screen, like an API, makes the page show what it returns;
   - writes a short `note.md` saying what it tried and why;
   - runs `done`.

   That folder belongs to that person alone: the commit hook warns anyone else who changes it.
3. Everyone sees the prototypes side by side on the board's **Prototypes** page. Each one runs live in a sandboxed box, so it can't reach the board or your files, and its note sits under it. A prototype still in review shows from its branch, so the leader can look before merging.
4. Once they're merged, the leader picks one. They can press **Pick this direction** on the board, or run:
   ```sh
   stayonlane prototype pick first-look riya --why "Tap, name, done fits the few minutes between classes"
   ```
5. From then on, every teammate's `sync` mentions the pick, and every AI's brief gets a line to follow:
   ```
   Direction (First look): the team picked Riya Sharma's prototype, and every part follows it. Before you build, read prototypes/first-look/riya/ and its note.md and match its feel (in a part with no screen, its wording); tell your person how. Why: Tap, name, done fits the few minutes between classes
   ```

`stayonlane prototype` lists the rounds and where each prototype is. The hand-in report has a "Prototypes" section with who tried what and which direction the team picked, and `site` includes the merged prototypes.

![The Prototypes page for a demo team's round "First look": Arjun's API prototype and Riya's ordering page side by side, running live, each with its note. Riya's is marked "The team's direction", with the reason it was picked](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/prototypes.png)

## Ideas, and who built what

Anyone can suggest work, and everyone's part shows:

```sh
stayonlane request "Dark mode toggle"               # something new: the leader decides
stayonlane request api "Return the error message"   # a change in someone else's part
stayonlane inbox                                    # what's waiting for an answer
stayonlane inbox accept riya-dark                   # yes: it becomes a task that says whose idea it was
stayonlane inbox talk riya-dark "On which page?"    # let's talk first (or: inbox decline, for no)
stayonlane report                                   # who built what, from git: tasks, commits, ideas
stayonlane report --me --md                         # your part, for the demo, ready for your slides
```

The report is evidence, not a ranking. Commits in someone else's lane are listed for that lane's owner to look at, not as blame.

## At the end: the report to hand in

When the project is done, the leader opens **Report** on the board and presses **Create the report**. Their AI writes it from what really happened in git, and shows it to them before anyone else sees it. Nothing is made until they ask. It has:
- what you built;
- who owned which part;
- how the parts fit together;
- what each person built, with the day each task was finished;
- a week-by-week timeline.

Everyone in the team can then open it on the Report page:
- **Save as PDF** prints it as a clean document.
- **Copy for Google Docs or Word** copies it with its headings and tables, ready to paste.
- It's in the `site` export too, so you can send your teacher a link.
- `stayonlane report --hand-in --out hand-in.md` saves it as a file, and works without the written part too.

"What we built" comes from the text under the title in `.team/PROJECT.md`, which `plan` writes from your idea. If it's empty, write 2-3 sentences there. The report states facts only: people are listed in team order, never ranked, and it says so at the top.

![The hand-in report for a demo team: the project, team, dates and progress, a note that counts show activity and not effort, what we built, and a table of who owned which part, with Save as PDF and Copy for Google Docs or Word above it](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/hand-in.png)

**Your part is yours:** change or add anything in it, by hand or with your AI. Nobody has to add a task first: `stayonlane start "Photo gallery"`, or "Make it yours" on the board.

**A stop before someone else's part:** when your AI is about to edit a teammate's file, it stops, tells you whose it is, and offers to ask them. This works in Claude Code, Codex and Antigravity.

**Staying in your lane:** `join` also installs a commit hook. When a commit changes a file in someone else's lane, you (or your AI) get a warning that names the owner and says how to leave the file out. `generate` also writes `.github/CODEOWNERS`, so a pull request that touches Riya's lane asks Riya to review it, and a pull request template that asks for the task id.

## Try the UI

The same board, easier to read, in your browser:

```sh
stayonlane ui               # opens http://127.0.0.1:4848 (only this computer can reach it); Ctrl+C stops it
```

![The Lanes page for a demo team: a Needs attention list (two tasks change the same file, a task with no commits for 4 days, 2 ideas and requests waiting for a decision, a finished task waiting for review), a Your next step card with its button, a key to the shapes, and each lane drawn as a line of tasks with its status in words](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/lanes.png)

- **Lanes** (the home page) answers "what's happening, and what do I do?" first:
  - **Needs attention:** what's wrong, one sentence each, and who should act, with a button. For example "Login API has had no commits for 4 days. Check in with Arjun Mehta." When nothing is wrong, it says so.
  - **Your next step:** one sentence and the real button (Start, Done, Add a task), with the command it matches.
  - **The lanes:** each lane is a line in its own color, and its tasks are stops. A key above them says what each shape means, and each lane says its status in words, like "Working on Menu page · 5h ago".
  - Switch to **Tiles** for a meeting: one big panel per lane that fills the projector, with Needs attention beside them. Your browser remembers which view you like.
- **My work:** what needs you, your next step, what your teammates are on (the same as `brief`, as a page), and your update for the group, with Copy.
- **Board:** every task by state, the progress per lane, and a badge on tasks with no commits for days. Filter by lane and person; click a task for its details.
- **Ideas:** what people asked for and isn't answered yet, and who decides. A new one also pops up above every page for whoever decides, with Yes, No and Let's talk.
- **Prototypes:** each round's prototypes, live and side by side, each with its note. Leaders get Start a round and Pick this direction.
- **Team:** members, their lanes, current tasks and last commit, and everyone's updates from the last 24 hours, with Copy all.
- **Report:** who built what, from git, and each person's part for the demo. **Create the report** (leaders) has your AI write the report to hand in, to save as a PDF or paste into a document.
- **Buttons:** New task, Assign, Add member, Add lane, Start a round and Pick this direction for leaders; Start, Done, Sync now and Ask for something for everyone; Yes, No and Let's talk for whoever decides. Each one makes the same commit as its command, shows you that command, and explains any error with its fix.

Every page also works on a phone, and in dark mode.

![A demo team's board: tasks by state, the progress per lane, and a task with no commits for 4 days](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/board.png)

![A teammate's request on the board, with Yes, No and Let's talk](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/ideas.png)

![A task's details: its lane, owner and branch, the Done button and the command it runs](https://raw.githubusercontent.com/Shaurya-Sanil/stayonlane/main/docs/screenshots/task.png)

To show the board to people who don't have the repo, export it as a website:

```sh
stayonlane site             # writes _site/index.html: read-only, no emails
```

Open that file in your browser, send it to someone, or publish the folder with GitHub Pages. It's a snapshot, so run it again to update it, and add `_site/` to `.gitignore`.

## The git you need

stayonlane makes the branches, pushes them and opens the pull requests. You need only these:

```sh
git status                          # what changed, and what isn't committed yet
git add -A                          # pick up all your changes
git commit -m "T-001: login form"   # save them, starting with your task id
git merge origin/main               # bring the team's newest main into your branch
git merge --abort                   # undo a merge that went wrong
git stash                           # put unfinished changes aside (git stash pop brings them back)
```

**A merge conflict** means you and a teammate changed the same lines. git marks them in the file:

```text
<<<<<<< HEAD
export const login = "your version";
=======
export const login = "their version";
>>>>>>> origin/main
```

Keep the lines you want, delete the three marker lines, then run `git add -A && git commit --no-edit`. Not sure? `git merge --abort` puts everything back the way it was. `sync` and `done` tell you before the pull request does: they name the files that would conflict. While a merge is half done, `start`, `done` and `sync` stop and tell you how to finish it or undo it.

**You never need** `git rebase`, `git reset --hard` or `git push --force`. They rewrite history and can lose a teammate's work, so none of stayonlane's fixes use them.

## Docs

- [docs/BRIEF.md](docs/BRIEF.md): the project brief (why)
- [docs/SPEC.md](docs/SPEC.md): data format and commands (what)
- [docs/PLAN.md](docs/PLAN.md): phases and progress (when)
- [CHANGELOG.md](CHANGELOG.md): what's in each version

## Develop

You need Node.js 22.20 or newer. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to help.

```sh
git clone https://github.com/Shaurya-Sanil/stayonlane.git && cd stayonlane
npm ci            # install exact dependency versions
npm run verify    # lint, format check, typecheck, build, tests
npm run test:package   # pack it, install it in a throwaway folder, and run a real group flow
node dist/cli/main.js --help
npm run dev:web   # rebuilds the web pages as you edit them; refresh the browser to see changes
```

## License

[MIT](LICENSE)
