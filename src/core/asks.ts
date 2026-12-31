// From the board to your own AI (docs/SPEC.md section 19.3). stayonlane never
// starts an AI. But when you press a button that is work for yours ("Create
// the report"), it joins the team news, and your AI hears it with your next
// message. `brief` says it too, for AI tools without hooks.

import { addEntries, changeNews } from './news.js';

/** Leaves a job for the AI that works in this clone. */
export async function askAi(commonDir: string, text: string): Promise<void> {
  await changeNews(commonDir, 3_000, (news) => {
    addEntries(news, [{ text, kind: 'ask' }], new Date());
  });
}
