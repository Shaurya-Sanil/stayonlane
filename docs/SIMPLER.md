# The simpler stayonlane (Shaurya said yes on 2026-12-31)

**The promise:** everyone builds their own page their own way, nobody breaks anyone else's, and you all watch it come together.

## How it should go

You have the home page. Your friend has the landing page.

1. **You tell your AI the idea and who's in.** It checks everyone's GitHub login first, then drafts who builds what.
2. **The board opens by itself** and shows the split in plain words. You change it or press **Looks good**.
3. **Your AI builds the skeleton and pushes it. Only now do you get a message to send.** Before that, the tool refuses to make one.
4. **Your friend's message says** what they're building, how it fits with your page, what's already there, and what to paste. When they join, their board opens too.
5. **They make it their own.** Extra sections, new styles, hand edits: anything on their own page is fine, with no task and no permission.
6. **They wander onto your page.** Their AI stops _before_ editing, says whose it is, and offers to ask.
7. **They want to build something new.** Their AI sends it to you. It pops up on your board and in your AI chat: **Yes**, **No** or **Let's talk**. Their AI hears the answer and carries on.
8. **They say "share it".** It's checked, merged, and everyone's next step starts from the newest version.

## What changes

| Today | Simpler version |
|---|---|
| You can send a prompt before a plan exists | No plan, your OK and skeleton, no prompt |
| The board is one line of output that only the AI reads | Opens by itself for the leader and each friend, and the AI says what it's for |
| Work outside a task means "a leader adds tasks" | Your own page is always open to you |
| The other-person's-page warning comes at commit | It comes before the edit |
| Ideas wait in an inbox you have to open | They pop up, with buttons, and the answer goes back |
| A branch and 3 or more extra commits per task | One branch per person, one clean commit per share |
| "Done" is taken on trust | The AI answers each requirement; anything missing shows on the board |
| The next task can start from old code | Sharing waits for the merge, then updates you |

## The 26 commands

People shouldn't type any of them after setup. Their AI or the board does it.

- **Keep (9):** `report`, only made when the leader presses **Create the report** (Shaurya, 2026-12-31), `init`, `plan`, `join`, `ui`, `start`, `done`, `request`, `sync`
- **Hide (11), still used by the AI, the board or GitHub:** `brief`, `news`, `status`, `invite`, `inbox`, `assign`, `member`, `check`, `ci`, `hooks`, `generate`
- **Fold in (3):** `propose` into `request`; `task` and `lane` into `plan`
- **Delete (3):** `prototype`, `site`, `update`. The code stays in git history.

## Build order

Each step is usable by itself. No new features in between.

1. **A right start (built, SPEC §19):** login check, plan, your OK, skeleton, then the message. The board opens by itself. The report is made when the leader asks.
2. **Freedom on your page, a stop before someone else's (built, SPEC §20).**
3. **Ask and answer (built, SPEC §21),** on the board and in both AI chats.
4. **Share it (built, SPEC §22):** one branch each, requirements answered, one clean commit per share. `prototype`, `site` and `update` are gone.

**Checked (2026-12-31, their docs):** Claude Code, Codex and Antigravity can all stop an edit before it happens.

## How we know it works

One evening with **one real friend on their own computer**, not you playing both people:

- they're building within 10 minutes of getting your message;
- they add something nobody planned, and nothing breaks;
- one idea goes to you and comes back answered, without WhatsApp;
- nobody has to ask what a lane is, or where the board is;
- you'd both use it again.
