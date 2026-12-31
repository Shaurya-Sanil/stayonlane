# Write the project report for {{project}}

Your person, the team leader, asked for it. It's what the group shows or hands in at the end.

1. Read the facts below, and look through the code to see what was really built.
2. Ask your person one thing: what was hard, or what the team learned. Skip that section if they have nothing to add.
3. Write the report to `{{draft}}`, in plain words that someone who never saw the project understands. About one page. Use only `##` headings, paragraphs, `-` lists and `**bold**`. Start with a heading, not a title:
   - `## What we built`: what it is, who it's for, and what you can do with it.
   - `## How it works`: the main parts and how they fit together.
   - `## Who built what`: a short paragraph per person, everyone in it, in the order below. No ranking, and no line or commit counts.
   - `## What we learned`: from your person's answer.
4. Show it to your person, and change what they ask for.
5. When they're happy, run: `{{command}} report save`

Never make anything up: if the facts and the code don't show it, leave it out. The board adds the facts (dates, timeline, tasks) under your text by itself, so don't repeat them.

## The facts, from git

{{facts}}
