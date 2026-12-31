---
id: T-069
title: Checks on push, and merging when they pass
lane: core
owner: shaurya
status: in-progress
depends_on: [T-068]
---
Goal: A generated GitHub Action runs stayonlane ci on every task-branch push: files in the owner's lanes, team files untouched, no conflict, the project builds; a finished task that passes is merged into main with TODO.md refreshed. done checks the same first.
Acceptance:
- TODO: how we know it works
