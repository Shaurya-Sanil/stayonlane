---
name: stayonlane
description: A team's lanes drawn as a transit map, with tiles for the meeting room.
colors:
  ground: "#ffffff"
  surface: "#ffffff"
  surface-sunken: "#f1f3f6"
  hairline: "#e2e5ea"
  hairline-strong: "#c5cad3"
  text: "#16181d"
  text-muted: "#586270"
  ink: "#16181d"
  shell: "#16181d"
  on-shell: "#ffffff"
  on-shell-muted: "#b4bac4"
  link-blue: "#2a55c9"
  selection: "#cfe0f6"
  crossing-red: "#b3001b"
  crossing-red-soft: "#fdecee"
  quiet-amber: "#8a5200"
  quiet-amber-soft: "#fff4dc"
  quiet-halo: "#e8a200"
  notice-info: "#e8eefc"
  notice-warning: "#fdf3dc"
  danger: "#b42318"
  danger-soft: "#fdecea"
  ground-dark: "#111317"
  surface-dark: "#1a1d22"
  surface-sunken-dark: "#15171b"
  hairline-dark: "#2b3037"
  hairline-strong-dark: "#3b414a"
  text-dark: "#e7e9ec"
  text-muted-dark: "#9aa3ad"
  ink-dark: "#eef0f3"
  shell-dark: "#08090b"
  on-shell-muted-dark: "#a3abb6"
  link-blue-dark: "#8ea2ff"
  selection-dark: "#2a3d5c"
  crossing-red-dark: "#ff8a8a"
  crossing-red-soft-dark: "#3a1619"
  quiet-amber-dark: "#f2b84b"
  quiet-amber-soft-dark: "#33270f"
  quiet-halo-dark: "#c98a12"
  notice-info-dark: "#1d2540"
  notice-warning-dark: "#3a2f15"
  danger-dark: "#ff8f84"
  danger-soft-dark: "#3b1e1c"
  line-blue: "#0061a8"
  line-green: "#00804a"
  line-purple: "#7b3fa0"
  line-orange: "#c2410c"
  line-magenta: "#b8006b"
  line-teal: "#00787a"
  line-brown: "#8a5a2b"
  line-indigo: "#5b5bd6"
typography:
  tile-display:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "clamp(2.5rem, 4.5vw, 4.75rem)"
    fontWeight: 300
    lineHeight: 1
    letterSpacing: "-0.03em"
  tiles-heading:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "clamp(2.25rem, 4.5vw, 4.5rem)"
    fontWeight: 300
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 750
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  page-title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.4rem"
    fontWeight: 700
    lineHeight: 1.25
  line-name:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "1.2rem"
    fontWeight: 700
    lineHeight: 1.25
  station-title:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "tnum"
  label:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.85rem"
    fontWeight: 650
    lineHeight: 1.3
  small:
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
    fontSize: "0.8rem"
    fontWeight: 400
  mono:
    fontFamily: "ui-monospace, 'Cascadia Code', 'SF Mono', Consolas, monospace"
    fontSize: "0.86em"
rounded:
  pill: "999px"
  circle: "50%"
  section: "10px"
  base: "8px"
  small: "6px"
  code: "4px"
  tile: "3px"
  tile-inner: "2px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "0.75rem"
  lg: "1rem"
  xl: "1.25rem"
  2xl: "1.5rem"
  station-box: "2.25rem"
  track: "10px"
components:
  button:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.9rem"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.9rem"
  tab:
    textColor: "{colors.on-shell-muted}"
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.8rem"
  tab-current:
    backgroundColor: "{colors.on-shell}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0.3rem 0.8rem"
  segmented-option:
    textColor: "{colors.text-muted}"
    rounded: "{rounded.pill}"
    padding: "0.25rem 0.8rem"
  segmented-option-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.pill}"
    padding: "0.25rem 0.8rem"
  line-bullet:
    textColor: "{colors.on-shell}"
    rounded: "{rounded.circle}"
    size: "2.5rem"
  chip-bullet:
    textColor: "{colors.on-shell}"
    rounded: "{rounded.pill}"
    height: "1.3rem"
    padding: "0 0.25rem"
  flag-crossing:
    backgroundColor: "{colors.crossing-red-soft}"
    textColor: "{colors.crossing-red}"
    rounded: "{rounded.small}"
    padding: "0.2rem 0.6rem"
  flag-quiet:
    backgroundColor: "{colors.quiet-amber-soft}"
    textColor: "{colors.quiet-amber}"
    rounded: "{rounded.small}"
    padding: "0.2rem 0.6rem"
  flag-request:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    rounded: "{rounded.small}"
    padding: "0.2rem 0.6rem"
  flag-contract:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "0.15rem 0.65rem"
  quiet-badge:
    backgroundColor: "{colors.quiet-amber-soft}"
    textColor: "{colors.quiet-amber}"
    rounded: "{rounded.small}"
    padding: "0.1rem 0.5rem"
  tile:
    textColor: "{colors.on-shell}"
    rounded: "{rounded.tile}"
    padding: "clamp(1rem, 1.6vw, 1.75rem)"
  tile-alert-quiet:
    backgroundColor: "{colors.quiet-amber-soft}"
    textColor: "{colors.quiet-amber}"
    rounded: "{rounded.tile-inner}"
    padding: "0.55rem 0.75rem"
  tile-alert-crossing:
    backgroundColor: "{colors.crossing-red-soft}"
    textColor: "{colors.crossing-red}"
    rounded: "{rounded.tile-inner}"
    padding: "0.55rem 0.75rem"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.small}"
    padding: "0.6rem 0.75rem"
  card-section:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.section}"
    padding: "1rem 1.1rem"
  board-column:
    backgroundColor: "{colors.surface-sunken}"
    rounded: "{rounded.section}"
    padding: "0.75rem"
  panel:
    backgroundColor: "{colors.surface}"
    width: "min(28rem, 100vw)"
    padding: "1rem 1.25rem 2rem"
  dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.base}"
    width: "min(32rem, calc(100vw - 2rem))"
    padding: "1rem 1.25rem 1.25rem"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.base}"
    padding: "0.4rem 0.6rem"
  select:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.base}"
    padding: "0.3rem 2rem 0.3rem 0.65rem"
  setup-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.section}"
    padding: "0.9rem 1rem 1rem"
  setup-step:
    backgroundColor: "{colors.surface-sunken}"
    rounded: "{rounded.base}"
    padding: "0.55rem 0.75rem"
  join-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.section}"
    width: "44rem"
    padding: "1rem 1.1rem 1.1rem"
  hand-in-sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.base}"
    width: "52rem"
    padding: "clamp(1.25rem, 4vw, 3rem) clamp(1rem, 5vw, 3.5rem)"
  update-text:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text}"
    rounded: "{rounded.base}"
    padding: "0.75rem 0.9rem"
  prototype-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.section}"
    padding: "0.8rem 1rem 1rem"
  prototype-frame:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.text-muted}"
  direction-badge:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.ground}"
    rounded: "{rounded.pill}"
    padding: "0.05rem 0.6rem"
---

# Design System: stayonlane

## Overview

**Creative North Star: "The Metro Line Map"**

The team is a transit network. Each lane is a coloured line. Each task is a station on that line. A teammate glances at the tab beside their editor and reads it like a station map: which line is theirs, where each person is now, who has gone quiet, and where someone stepped into another lane.

The page is flat and printed, like a map on a station wall. A white ground (near-black in dark mode). A near-black band on top. Thick coloured lines. Black-and-white station dots whose shape says the state. Colour is kept for two jobs: telling lanes apart, and the two warning signals. Everything else is ink, grey and white.

Before the map, the page answers two questions in words: what needs a person right now (**Needs attention**), and what you do next (**Your next step**). A key under them says what every shape on the map means. This came from a first-look test: a newcomer shown the page cold has to understand it without being told (CONTRIBUTING.md says how to run it).

There is a second view, **Live Tiles**, for the projector in a meeting. Each lane becomes one big flat panel in its line colour, with huge light names. It uses the same colours, the same words and the same states, just at room scale. Each person picks Lines or Tiles, and the browser remembers it.

**Key Characteristics:**
- Lanes are lines: a round bullet, a name, and a thick track in the lane's colour.
- Task states are station shapes (hollow, ringed, half, solid), the same on every page.
- Flat surfaces, hairline borders, almost no shadow.
- Capsules for anything you press or pick.
- System fonts only, with numbers that line up.
- Two signals only: amber means "gone quiet", red means "crossed into another lane". Both always come with words and an icon, and say who should act.
- Words before symbols: every shape on the map is in the key, and one idea has one word on every page.

## Colors

Mostly ink on white, with eight strong line colours and two signal colours. Every colour has a dark-mode twin in the frontmatter (the `-dark` keys). The page switches by itself with the computer's light or dark setting.

### Primary
- **Map Ink** (`ink`, `ink-dark`): the map's black. It fills finished stations, draws the "you are here" ring, borders the Your next step card, and fills the primary button and the chosen option of a switch. In dark mode it flips to near-white, so it always stands out from the ground.

### Secondary: the eight line colours
Each lane gets one colour from its place in `team.yml`: `line-blue`, `line-green`, `line-purple`, `line-orange`, `line-magenta`, `line-teal`, `line-brown`, `line-indigo`, then the list repeats. Each one carries white text at WCAG AA contrast (AA is the standard minimum for readable text). They colour the lane's bullet, its track, its station rims and its tile.

- **The line lightening in dark mode.** On a dark ground the deep colours would sink. So the *line* (track and station rims) uses a lighter mix: 68% lane colour, 32% white (`color-mix(in oklab, ...)`). The *bullet* and the *tile* keep the deep colour, because they carry white text.

### Tertiary: the two signals
- **Quiet Amber** (`quiet-amber`, `quiet-amber-soft`, `quiet-halo`): a task with no commits for a while. Amber text on a pale amber tint for the flag and badge. On the map, the station gets a wide amber halo (`quiet-halo` at 45%).
- **Crossing Red** (`crossing-red`, `crossing-red-soft`): someone changed files in a lane they don't own. Red text and a red warning-triangle icon on a pale red tint.

### Neutral
- **Ground** (`ground`, `ground-dark`): the page. Pure white, or near-black in dark mode. The hollow insides of stations and tracks are filled with it.
- **Surface** (`surface`, `surface-dark`): cards, panels, dialogs, inputs. White in light mode; a step lighter than the ground in dark mode.
- **Sunken** (`surface-sunken`): board columns, code chips, table heads, button hover.
- **Hairlines** (`hairline`, `hairline-strong`): 1px row dividers and card borders; the stronger one outlines buttons, inputs and selects.
- **Text** (`text`, `text-muted`): body copy and secondary copy.
- **Shell** (`shell`, `on-shell`, `on-shell-muted`): the near-black band on top of every page and the text on it.
- **Focus and selection** (`link-blue`, `selection`): one blue. It draws links, the text caret and the 2px focus ring (offset 2px). Selected text gets the pale blue `selection` tint. Inside the top bar and on tiles, the focus ring turns white.
- **Notices and errors** (`notice-info`, `notice-warning`, `danger`, `danger-soft`): tinted boxes for page notices, form errors and failed-action toasts.

### Named Rules
**The No-Red-Line Rule.** Red is never a lane colour. The eighth slot is indigo, not red, because red belongs to crossings.

**The Two Signals Rule.** On the map, amber means "this task has gone quiet" and nothing else. Red means "someone worked in another lane" and nothing else. Neither ever appears without its words.

**The Shape Before Colour Rule.** No signal is colour only. A state has a station shape and a word. A warning has an icon and a sentence. A lane has a bullet letter and a name.

**The Uncoloured People Rule.** People are never colour-coded. A person is grey initials in a neutral circle, plus their name. Only lanes get colours.

## Typography

**Display Font:** the system UI stack (`system-ui`, then Segoe UI on Windows, Roboto, sans-serif)
**Body Font:** the same stack
**Label/Mono Font:** `ui-monospace`, Cascadia Code, SF Mono, Consolas, for task ids, paths and commands

**Character:** one plain system face, used two ways. On the map it is bold and compact, like a transit sign. On the tiles it goes light and huge, like a station name on a wall.

### Hierarchy
- **Tile display** (300, `clamp(2.5rem, 4.5vw, 4.75rem)`, line-height 1): the lane name on a tile. `clamp()` means "grow with the window, but stay between these two sizes".
- **Tiles heading** (300, `clamp(2.25rem, 4.5vw, 4.5rem)`, sentence case): the page title in Tiles view, with its summary beside it in light weight (`clamp(1.1rem, 1.9vw, 1.9rem)`). Rail headings use the same light style at `clamp(1.3rem, 1.7vw, 1.8rem)`.
- **Headline** (750, 1.75rem, tight letter-spacing): the Lanes page title in Lines view.
- **Page title** (700, 1.4rem): titles on Board, My work, Ideas, Prototypes, Team and Report. A page's button (Invite your group, Propose an idea, Start a round) sits at the far right of its title block, and goes under the words on a phone rather than squeezing them.
- **Line name** (700, 1.2rem): a lane's name beside its bullet.
- **Station title** (650, 0.95rem, line-height 1.3, max 3 lines): a task on the map. The task in progress is the boldest (700, 1.02rem); to-do stations drop to 550 in the muted colour, so current work reads first.
- **Lane status** (650, 0.95rem): the lane's state in words under its owners, such as "Working on Menu page · 4h ago". Amber with the clock icon when quiet; 550 and muted when nothing is happening. Notes and folders under it are smaller (0.8rem) and muted.
- **Now titles** (700, 1.05rem): "Needs attention" and "Your next step". An item's sentence is 650; who should act is regular weight under it.
- **Body** (400, 14px, line-height 1.45): everything else.
- **Label** (650, 0.85rem): lane chips, flags, field labels at 600.
- **Small** (0.8rem): meta lines, hints, card details.
- Bullets inside chips use 750 at 0.65rem; the big line bullet uses 750 at 1rem.

Weights in use: 300 (tiles only), 400, 500, 550, 600, 650, 700, 750.

### Named Rules
**The One Stack Rule.** System fonts only. No web fonts and no font files: the package ships offline with one runtime dependency.

**The Steady Numbers Rule.** The whole body uses tabular figures (`font-variant-numeric: tabular-nums`), so counts and ages line up and don't jiggle when they change.

**The Light Only On Tiles Rule.** Weight 300 belongs to the Tiles view and its rail. The map and the other pages stay bold. Headings are sentence case everywhere.

## Layout

- **Page.** A sticky shell band on top, then the page with 1rem / 1.25rem padding. When its items don't fit side by side (half a laptop screen), the band takes a second row, so Sync now is never out of sight. Lanes is capped at 96rem wide (the Tiles view is not); My work and Team at 72rem.
- **Lines view.** First the now band: Needs attention and Your next step side by side (2:1), stacked below 900px. Then the key on one line. Then each lane as a row in two columns: a label (`clamp(15rem, 22vw, 19rem)`, so a lane's status takes two lines on a laptop, not four) (bullet, name, owners, status, notes, paths) and the line. Rows are split by a 1px hairline. Every station dot sits centred in a 2.25rem box, so the 10px track runs straight through dots of different sizes. Stations stretch to use the width (in-progress and in-review stations get more room). The line ends at its last stop, or at "Add task" for leaders.
- **The phone switch (720px and below).** Each line turns and runs *down* the page. Dots sit at the left, the track runs vertically through them, and the labels sit to the right. The contract flags under each line say who gives what to whom. The top bar becomes three rows: the project with "You" at the right, the tabs, then how fresh the data is with Sync now. The tabs scroll sideways instead of wrapping; the current page's tab is scrolled into view, and the strip fades out at an end with more tabs.
- **Tiles view.** A grid of tiles plus a rail (15-20rem) on the right. The page sets the number of columns and rows from the number of lanes, so the tiles fill the whole width, and the screen below the header (each row at least 15rem). A row grows when a lane has more to say than fits: on a small screen the page scrolls, and no words are cut off. Below 1100px the rail moves under the tiles. Below 900px the tiles become an auto-fill grid of 17rem-minimum columns.
- **Board.** Four columns, at least 15rem each. On a phone they are 16rem wide, scroll sideways, and snap so a swipe lands on a column.
- **Rhythm.** Spacing steps are 0.25, 0.5, 0.75, 1, 1.25 and 1.5rem. Lists and grids use `gap`, not margins.

## Elevation & Depth

The map is flat. Depth comes from hairlines and tints, not from shadows. A surface sits on the ground with a 1px hairline; sunken areas use a slightly darker tint. Shadows appear only on things that float above the page and close again: the task panel, dialogs and toasts.

### Shadow Vocabulary
- **Panel edge** (`box-shadow: -12px 0 32px rgb(16 24 40 / 14%)`, dark: `rgb(0 0 0 / 45%)`): the task panel sliding in from the right.
- **Toast** (`box-shadow: 0 8px 28px rgb(16 24 40 / 18%)`): the result message at the bottom left.
- **Dialog** (`box-shadow: 0 16px 48px rgb(16 24 40 / 24%)`): forms in the browser's own `<dialog>`, over a 35% dark backdrop.

The amber halo round a quiet station is drawn with `box-shadow` too, but it is a signal, not depth.

### Named Rules
**The Flat Map Rule.** Nothing on the map or the tiles casts a shadow. Only overlays that you can close are lifted.

## Shapes

Three shape families, each with one job:
- **Circles** for stations, bullets and avatars.
- **Capsules** (`999px`) for everything you press or pick: buttons, tabs, the Lines/Tiles switch, chip bullets, "Add task", the "your lane" tag. State pills are capsules too, so they read as labels, not radio buttons.
- **Gently rounded boxes** for containers: 6px for board cards and flags, 8px for dialogs, inputs, member cards and attention items, 10px for sections, columns and the now band's two cards.

Tiles are the exception: nearly square (3px, and 2px inside), like Metro-style panels. Borders are 1px hairlines; the map's own strokes are thicker (3-5px) so they read on a projector.

### Named Rules
**The Capsule Rule.** If you can click it to act or to choose, it is a capsule. If it holds content, it is a softly rounded box.

## Components

### Station shapes (task states)
The same four shapes mark a task's state everywhere: on the map, in the state badge next to a task, in Board column titles, and in the logo.
- **To do:** a hollow dot (ink rim, ground inside).
- **In progress:** a dot with a second ring round it, "you are here". On the map, a thicker rim (5px) plus a 3px ink ring.
- **In review:** a half-filled dot, left half filled.
- **Done:** a solid ink dot.

On the map the rim is the lane's line colour and "done" is filled with ink. In badges the state is a small pill on the sunken tint: the 10px shape with an ink rim, then the word. In the key the shapes are neutral grey, standing for every lane.

### The line
- **Track:** 10px thick in the lane's line colour. Built track (up to the last task someone is on) is **solid**. Track not built yet (to-do stations and beyond) is drawn **hollow and pale**: two 2px rails in a 45% mix of the line colour with the ground between, as maps draw a line under construction. (A first-look test found full-colour rails too close to the built track.)
- **The ends:** the first station is a "N done" stop; the line ends at its last stop. Nothing is drawn past the work. (A terminus bar and interchange capsules were tried and removed: a newcomer couldn't tell what they meant.)
- **Add task:** a 2.25rem-tall dashed capsule with a drawn plus and the words "Add task", at the end of the line, for leaders. On hover it turns solid in the line colour.
- **Shared line:** a dashed grey bullet and a dashed grey track, for files every lane may change.
- **Stations** are buttons. Hover underlines the title; focus draws the ring 4px out.

### Needs attention
A box (10px corners, hairline, surface) with its title and count, then one row per item: a round icon on the ground, the sentence (650) and who should act, and one capsule button on the right. Crossing rows are tinted pale red, quiet rows pale amber, the rest the sunken tint; the icon takes the signal colour. The whole row is tinted, never a stripe down one side. The first 5 show, then "Show N more". When empty, a check icon and "Nothing needs attention right now." On My work the same list is "Needs you". In the Tiles rail it loses its box and reads at room size.

### Your next step
The one card with a 2px ink border: its title, one sentence (650, 1.05rem), how or what happens in muted text (commands as code), then the primary button and "Same as:" its command.

### The key
One line above the lanes, muted 0.85rem: "Each line is one lane, and its stops are tasks:", then each shape with its word, the built and still-to-build track, and the contract icon with what a contract is. The shapes are the map's own CSS at 0.95rem.

### Bullet and lane chip
- **Line bullet:** a 2.5rem circle in the lane's deep colour with its white letter (weight 750). Your own lane's bullet gets the 3px ink "you are here" ring, offset 2px.
- **Lane chip:** a small 1.3rem capsule bullet, then the lane's name in 650 weight. It is how a lane appears on every page, as on a transit sign.

### Buttons
- **Shape:** a capsule (999px), padding 0.3rem 0.9rem, weight 550.
- **Default:** surface fill with a strong hairline border. Hover darkens the border to ink.
- **Primary:** filled with ink, text in the ground colour, weight 650. Used only for the one next step (a form's submit, Start, Done). Hover mixes the ink 82% with the ground.
- **Quiet:** the default with a transparent fill.
- **In the top bar:** transparent with a 35% white border; hover turns it fully white.
- **Disabled:** 55% opacity with a progress cursor.

### Top bar and tabs
A near-black band, sticky at the top: the mark and project name, the seven tabs (Lanes, My work, Board, Ideas, Prototypes, Team, Report), then on the right "You: Riya Sharma" (the label muted, the name in white 650), "Synced with the team 1h ago" and Sync now. Tabs are capsules in muted white; hover adds a 10% white tint; the current page is a white pill with dark text. Count badges are small white capsules (dark on the current tab).

### Segmented switch (Lines / Tiles)
A capsule with a hairline border holding two capsule options, each with a drawn icon. The chosen option is filled with ink, the same idea as the current tab.

### Flags and the quiet badge
Small tinted labels under a line, each with an icon and a sentence. 6px corners, 0.82rem text.
- **Crossing:** red text on a pale red tint.
- **Quiet:** amber text on a pale amber tint.
- **Request:** text on the sunken tint, a link to the inbox.
- **Contract:** muted text with the contract icon and no border: a fact, not a problem.
- **Quiet badge:** the amber flag in miniature (0.78rem), used on cards and the My work and Team pages.

### Tiles and the rail
- **Tile:** a flat panel filled with the lane's deep colour, white text, 3px corners. Your own tile gets a 3px ink outline, offset 3px.
- **Current task band:** a darker band on the colour (20% black, 32% on hover) that opens the task.
- **Next list:** rows split by 35% white rules.
- **Tile alert:** a band right under the name, in the signal's pale tint with its text colour, an icon and a sentence ("No commits for 4 days on Login API"). It comes before the work, so a bright tile can't read as "all fine".
- **Rail:** starts with Needs attention, then light headings over hairline rules and short lists for the meeting; contracts and shared files each get one muted line saying what they are. Its text is `clamp(1.1rem, 1.3vw, 1.4rem)` in the full text colour, never muted, so it reads across a room like the tiles.

### Cards / Containers
- **Board card:** surface, hairline border, 6px corners, padding 0.6rem 0.75rem. Hover strengthens the border (120ms). Your own task gets a 2px ink outline.
- **Sections, inbox items, columns:** 10px corners, hairline border (columns: sunken fill, no border).
- **Shadow strategy:** none (see Elevation & Depth).

### Getting your group going (setup card)
While setup is unfinished, a box on Lanes and My work (10px corners, hairline, surface): the title, "N of 4 steps done" in muted 650, then four numbered rows on the sunken tint. A done step has a solid ink check disc and muted text. The current step lifts to the ground colour with a 2px ink outline, the same "this is next" border as Your next step, and carries its buttons on the right (Copy the invite as primary, See the message as a link). Steps to come have a hollow numbered disc. Each row says who we're waiting for in words. On a phone the buttons drop under the text.

### Which one are you? (join panel)
At the top of every page when your git email isn't linked: a box with the 2px ink border (it's the one thing to do), up to 44rem. One row per member (those who haven't joined first, "already joined" muted on the others) with "This is me", then "Not on the list? Your name" with an input and "Add me", then "Same as:" the command.

### Invite dialog
The standard dialog with the message in a sunken, hairline-bordered block (0.85rem, line-height 1.55, wrapped as written), the GitHub access link for leaders, and Copy the message as the primary button.

### Updates for the group
The text exactly as it will be pasted into the group chat: the invite's sunken, hairline block with line breaks kept, but in the body font at 0.9rem, because it's a message, not code. On My work it sits in a card after the current task ("Your update for the group", Copy on the right, then a muted line and "Same as:" the command). On Team, "Updates, last 24 hours" is a section after the members: one block per person with news, on the surface colour in a grid of 20rem columns (one column on a phone), "Copy all" beside the heading, and "Nothing new from ..." in muted small text for the rest.

### Prototype cards
The one place the page shows other people's design, so the frame stays quiet around it.

- **Rounds:** newest first, each a heading (1.15rem), the brief at 68ch, and a muted line about the pick. The cards sit in a grid of `minmax(min(22rem, 100%), 1fr)` columns with a 1rem gap, one column on a phone.
- **Card:** a box like the others (surface, hairline, 10px corners), the preview on top, then the body (padding 0.8rem 1rem 1rem, 0.5rem gaps):
  - the person and lane chip;
  - the state badge and the task id in muted mono;
  - a muted line when it's shown from its branch;
  - their note at 68ch, with line breaks kept;
  - Open full size as a link, and for leaders Pick this direction (or "Pick this one instead" once one is picked).
- **Preview:** a 4:3 window on the sunken tint with a hairline under it. The prototype runs live in a sandboxed iframe at 200% size, scaled to 0.5, so a whole page fits as if on a wide screen. It keeps its own colours (white behind it if it sets none), in dark mode too: it's their work, not ours. With nothing to show yet, the window says why in muted, centred text.
- **The team's direction:** the picked card gets the 2px ink border, the page's one "this is the one" signal. A filled ink capsule label ("The team's direction", 0.78rem 650) sits above the reason in 650, and a muted line at the bottom names the folder every brief follows. It's a label, not a prize: the others keep their full cards.

### Hand-in report (document)
A sheet, not part of the map: surface, hairline border, 8px corners, up to 52rem, generous padding (`clamp` from 1.25rem to 3rem). Text is 1rem at line-height 1.55, measure capped at 68ch. The title is 1.9rem 750; section headings are 1.25rem 700 with a hairline rule above them; people and weeks are 1.05rem 700. The title block is a two-column list (muted 650 labels). The one table has hairline rows, muted 650 heads that never wrap, lane chips in the Part column and paths in mono. Task ids are muted mono. Lane bullets are the only colour. A missing description shows as a pale notice box. Above the sheet: Back to Report as a link, Save as PDF (primary) and Copy for Google Docs or Word.

In print, only the sheet shows, black on white whatever the theme, at 10.5pt, with 16mm by 15mm margins. Headings stay with what follows them, and list items and table rows don't split.

### Task panel
A sheet from the right, up to 28rem wide, over a 25% dark backdrop. It slides in over 160ms. Sections are split by hairlines; facts sit in a two-column list.

### Dialogs
The browser's own `<dialog>`, up to 32rem, 8px corners, hairline border, dialog shadow. Form fields stack with a 0.9rem gap; buttons sit at the bottom right.

### Inputs and selects
- **Style:** surface fill, strong hairline border, 8px corners. Text areas use the mono font, except prose fields.
- **Select:** the browser's arrow is removed and replaced by a drawn chevron in the icons' 1.75 stroke, in the text colour of each theme. Hover darkens the border to ink.
- **Focus:** the shared 2px blue ring.
- **Errors:** a pale red box above the buttons.

### Icons
Drawn SVGs on a 16-unit grid, one 1.5px stroke, round caps, in `currentColor`. They are hidden from screen readers because the words beside them say the same thing. The set: crossing (triangle), quiet (clock), request (tray), review (eye), contract (two linked rings), check, close, plus, lines (a bent route with three stops: two straight lines with dots read as settings sliders), tiles. The mark is one line with three stations: done, here, next.

### Motion
Short and quiet: 120ms fades and border changes, a 160ms panel slide. Anyone who asks their computer for less motion gets none.

## Do's and Don'ts

### Do:
- **Do** draw every task state with its station shape and its word: hollow to do, ringed in progress, half in review, solid done.
- **Do** show a lane as its round bullet plus its name, on every page.
- **Do** use the lighter line mix for tracks in dark mode, and keep the deep colour for bullets and tiles that carry white text.
- **Do** pair amber and red with an icon and a full sentence, every time, and say who should act.
- **Do** put a new shape in the key, with its word, or don't draw it.
- **Do** make anything you press or choose a capsule, and fill the one primary action with ink.
- **Do** switch lines to run down the page at 720px and below.
- **Do** keep tabular figures on for any number that changes.

### Don't:
- **Don't** use red as a lane colour, or amber and red for anything except quiet and crossings on the map.
- **Don't** give people colours. Avatars stay neutral grey initials.
- **Don't** signal anything with colour alone.
- **Don't** use emoji or text characters as icons. Draw them as SVGs in the shared 1.5px stroke.
- **Don't** load web fonts; use the system stack.
- **Don't** add shadows to the map, the tiles or cards. Only overlays you can close are lifted.
- **Don't** use light 300 weight outside the Tiles view, or lowercase headings anywhere.
- **Don't** give one idea two names: "No commits for 4 days" is the same words on every page, and a task nobody owns is "No owner yet" everywhere (muted, not italic).
- **Don't** let a command break inside a word: commands wrap between words, or after a "/" in a long path, so "--lane" never splits into "-" and "-lane".
- **Don't** dress the hand-in report as the map: it's a document that gets printed and pasted, so it stays ink on white with the lane bullets as its only colour.
