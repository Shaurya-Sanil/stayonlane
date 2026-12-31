---
id: T-070
title: Three-person run, timed, and fixes
lane: tooling
owner: shaurya
status: in-progress
depends_on: [T-069]
---
Goal: Shaurya runs the new flow himself, with his two GitHub accounts, on a small site from an empty repo, using the 0.3.0 beta; it is timed against the 2 hours of 25 Dec, what goes wrong is fixed, and the flow page gets the real times.
Acceptance:
- 0.3.0-beta.0 is on npm under the beta tag, and plain installs still get 0.2.0
- the run is timed, from init to the last task merged
- what went wrong in the run is fixed
