# Try stayonlane with your group

A first try takes about 10 minutes to set up, then as long as you want to build. You don't need to know git well: [the git you need](../README.md#the-git-you-need) is six commands.

## What you need

- 2 to 5 people, each on their own computer. One of you is the leader.
- [Node.js](https://nodejs.org) 22.20 or newer, and git, on every computer. Check with `node --version` and `git --version`.
- A GitHub account each.
- An AI that can edit files and run commands in a folder. Each person uses their own; they don't have to match.

Everyone installs it once:

```sh
npm install -g stayonlane
stayonlane --version
```

## The leader: about 5 minutes

1. Make an **empty** repo on GitHub, and add your group to it (Settings, Collaborators, "Add people").
2. Clone it, and in that folder run:

   ```sh
   stayonlane init
   stayonlane plan
   ```

   `plan` asks what you're building and who's in your group.

3. Tell your AI: **"Read .team/plan-request.md and do what it says."** It splits the work into lanes and tasks.
4. Run `stayonlane plan apply`. Read the summary before you say yes: does everyone have a part they want?
5. It ends with **the invite**. Paste it into your group chat. (`stayonlane invite` prints it again.)

## Everyone else: about 5 minutes

Accept the GitHub invitation, then:

```sh
git clone <the repo's link>
cd <its folder>
stayonlane join
stayonlane ui
```

`join` asks which person you are. `ui` opens the team's board in your browser; Ctrl+C stops it.

## Something small to build

Pick something you can finish in an hour or two, with a part for each person. For example, **a lunch ordering page for your campus**:

- **web:** a menu page, and an order button.
- **api:** gives the page the menu, and saves orders.
- **data:** the menu items, and where orders are kept.

Two people? Join api and data into one lane. Your own idea is better, if you have one.

## What to say to your AI

Open your AI in the repo's folder and say:

- **"Work on my part."** It syncs, claims your next task, builds it in your lane, and tells you what it did.
- **"Anything new? Carry on."** Say this when you come back later.
- **"I need the api to send the price too."** It asks that lane for the change instead of editing their files.

When a task is finished, your AI shows you a short update. Paste it into the group chat. Then someone merges the pull request on GitHub, so the others can build on it.

At the end, `stayonlane report --hand-in --out hand-in.md` writes who built what, from git.

## When you're stuck

1. Read the `Fix:` line under the error, and run what it says.
2. Run `stayonlane status` to see where everyone is, and `stayonlane check` to see if the setup is sound.
3. Add `--help` to any command, for example `stayonlane start --help`.
4. Your AI didn't follow the rules? Tell it: "Read AGENTS.md and follow it."
5. Still stuck? [Tell us what happened](https://github.com/Shaurya-Sanil/stayonlane/issues/new?template=stuck.yml). Paste the command and everything it printed.

## Tell us how it went

Good or bad, [fill in "I tried it"](https://github.com/Shaurya-Sanil/stayonlane/issues/new?template=tried.yml). It's a few short questions. The most useful answer is the moment you got confused, even if you worked it out.

Issues are public, so leave out passwords, tokens and anything private.
