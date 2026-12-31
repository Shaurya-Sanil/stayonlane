# Plan the work for {{project}}

The team leader asked you to split this project between the people in their group.
Fill in `.team/plan.yml`: `stack`, `lanes`, `shared`, `contracts` and `tasks`.
Leave `version`, `idea`, `size` and `members` as they are. Then build the skeleton (below);
apart from that, don't change any other file.

## The project

{{idea}}

Size: {{size}}.

## The people (member id, name, the work that suits them)

{{people}}

## The code so far (tracked folders, two levels deep)

{{folders}}

## What the team already has (add to it; don't repeat it)

{{existing}}

## What to write in .team/plan.yml

- `stack`: one line, what the project is built with. Keep what the code already uses.
- `lanes`: the parts of the code, each owned by one person.
  - `id`: short, lowercase letters, digits and dashes, e.g. `web` or `api`.
  - `owners`: member ids, usually one.
  - `paths`: globs relative to the repo root, with `/`, e.g. `src/pages/**`. Folders that don't exist yet are fine: pick ones that fit the stack.
  - `notes` (optional): one or two sentences every change in the lane must follow.
- `shared`: files every lane edits, such as package files or the router, e.g. `[package.json, package-lock.json]`.
- `contracts`: where two lanes meet (an API, a shared type), what both sides agree to, so they can build at the same time.
  - `name`, `provider` (the lane that builds it), `consumers` (the lanes that use it), `summary` (at most 80 characters), `body` (the details: routes, fields, shapes).
- `tasks`: the first tasks, {{tasks}}.
  - `ref`: a short name, used by `depends_on` (real ids like T-004 are given when the plan is applied).
  - `title` (at most 80 characters), `lane`, `owner`, `goal` (one sentence), `acceptance` (a list: how we know it works).
  - `depends_on` (optional): refs of tasks listed above it that must be done first. `contracts` (optional): the contracts it follows.

A good split:

- Every person owns a lane that suits the work they said they like.
- Lanes don't overlap: each file belongs to one lane, or it's shared.
- Nobody's first task waits on someone else's (`plan check` refuses it): where lanes meet, a contract lets both sides start.
- No scaffold or setup task: you build the skeleton yourself first (below), so nobody waits for it.
- Tasks are small and concrete, so they're finished and checked quickly.
- Checking matches the size: {{checks}} Don't add testing, review or CI steps beyond that, to tasks or to RULES.md: stayonlane checks every push on GitHub already.

For example:

```yaml
stack: React + Vite, Express, PostgreSQL
lanes:
  - id: web
    owners: [riya]
    paths: [src/pages/**, src/components/**]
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
    acceptance: [Returns JSON as in the api-menu contract]
    contracts: [api-menu]
  - ref: menu-page
    title: Menu page
    lane: web
    owner: riya
    goal: A page that lists today's dishes with their prices.
    acceptance: [Shows a loading state, Shows the dishes from GET /api/menu]
    contracts: [api-menu]
```

## Build the skeleton, before anyone is invited

So that every person can start at once, build the bare skeleton yourself now, on the main branch:
- the stack's starter files (the package file, configs), installed and building;
- each lane's folder, with a placeholder file so it exists;
- the shared files every lane needs, such as a layout or router with a place for each lane, and the types or stubs the contracts describe.

Keep it bare: no real features and no styling work. Commit it as `setup: skeleton` and push it (`git push`).

## When you're done

Run `{{command}} plan check` and fix `.team/plan.yml` until it prints OK.
Then tell the leader the plan is ready. Don't run `plan apply` yourself: the leader does, after reading the summary.
After `plan apply`, `{{command}} invite` prints one message per person, for the leader to send.
