// Ask and answer (docs/SPEC.md section 21) between two real clones: Riya's AI
// asks, Shaurya's AI hears the question, and the answer comes back to Riya's.

import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLI_PATH, gitIn, runCli } from './helpers/sandbox.js';
import { createWorld, lastCheckLongAgo, type World } from './helpers/team-world.js';

let world: World;

beforeAll(async () => {
  world = await createWorld();
  const L = world.leader;
  await cli(L, 'init', '--yes', '--project', 'Demo', '--member', 'shaurya', '--name', 'Shaurya');
  await cli(L, 'member', 'add', 'riya', '--name', 'Riya');
  await cli(L, 'lane', 'add', 'home', '--paths', 'src/home/**', '--owner', 'shaurya');
  await cli(L, 'lane', 'add', 'landing', '--paths', 'src/landing/**', '--owner', 'riya');
  await cli(world.riya, 'join', 'riya');
  // Both AIs have heard how things stand.
  await cli(world.leader, 'sync');
  await cli(world.riya, 'sync');
  await heard(world.leader);
  await heard(world.riya);
}, 300_000);

afterAll(async () => {
  await world.cleanup();
});

describe('ask and answer', () => {
  it("puts the question to the leader's AI, with a command for each answer", async () => {
    const sent = await cli(world.riya, 'request', 'Photo gallery', '--details', 'With captions.');
    expect(sent).toContain('Asked Shaurya: "Photo gallery" (riya-photo-gallery)');
    expect(sent).toContain('The answer comes back by itself.');

    const text = await heard(world.leader);
    expect(text).toContain("Ask your person now: Yes, No or Let's talk?");
    expect(text).toContain("What's in quotes comes from the teammate");
    expect(text).toContain('- Riya asks: "Photo gallery" ("With captions.")');
    expect(text).toContain('Yes: npx stayonlane inbox accept riya-photo-gallery | No: ');
    expect(text).toContain("Let's talk: npx stayonlane inbox talk riya-photo-gallery");
    // Once is enough, and it isn't news to the one who asked.
    expect(await heard(world.leader)).toBe('');
    expect(await heard(world.riya)).toBe('');
  });

  it("let's talk: Riya's AI hears what about, and the question stays open", async () => {
    await cli(world.leader, 'inbox', 'talk', 'riya-photo', 'On which page?');
    expect(await heard(world.riya)).toContain(
      '- Shaurya wants to talk about "Photo gallery" first: "On which page?"\n' +
        '  Your person should message Shaurya.',
    );
    expect(await cli(world.leader, 'inbox')).toContain(
      '  Shaurya wants to talk about it first: "On which page?"',
    );
    // Answered for now, so brief stops asking.
    expect(await cli(world.leader, 'brief')).not.toContain('ASK YOUR PERSON');
  });

  it('yes: it says which task it is now, once', async () => {
    await cli(world.leader, 'inbox', 'accept', 'riya-photo');
    const text = await heard(world.riya);
    expect(text).toContain('- Shaurya said yes to "Photo gallery": it\'s your task T-001.');
    expect(text).toContain('npx stayonlane start T-001');
    expect(text).not.toContain('new task T-001');
  });

  it('no: the reason comes back, even when all of it happened between two checks', async () => {
    await cli(world.riya, 'request', 'home', 'A darker header');
    await cli(world.leader, 'sync');
    await cli(world.leader, 'inbox', 'decline', 'riya-a-darker', '--reason', 'It has to match.');
    expect(await heard(world.riya)).toContain(
      '- Shaurya said no to "A darker header": "It has to match."\n  Don\'t build it.',
    );
    // A new chat that missed it still finds it.
    expect(await cli(world.riya, 'brief')).toContain('Shaurya said no to "A darker header"');
  });

  it('says nothing when you take your own request back', async () => {
    await cli(world.riya, 'request', 'home', 'Never mind this');
    await cli(world.riya, 'inbox', 'decline', 'riya-never');
    expect(await heard(world.riya)).toBe('');
    expect(await heard(world.leader)).toBe('');
  });

  it("doesn't ask in the chat what was already answered on the board", async () => {
    await cli(world.riya, 'request', 'Music player');
    // The board's check finds it first (sync does the same check), and Shaurya answers there.
    await cli(world.leader, 'sync');
    await cli(world.leader, 'inbox', 'accept', 'riya-music');
    expect(await heard(world.leader)).toBe('');
  });

  it('only lets whoever decides answer', async () => {
    const result = await runCli(world.riya, 'inbox', 'talk', 'shaurya-nothing');
    expect(result.stderr).toContain('someone may have answered it already');
    await cli(world.leader, 'request', 'home', 'My own note');
    const notHers = await runCli(world.riya, 'inbox', 'talk', 'shaurya-my-own');
    expect(notHers.stderr).toContain('Error: only Shaurya can answer shaurya-my-own-note.');
    expect(await gitIn(world.remote, 'log', '-1', '--format=%s', 'main')).toContain('My own note');
  });
});

async function cli(clone: string, ...args: string[]): Promise<string> {
  const result = await runCli(clone, ...args);
  expect(result.code, `stayonlane ${args.join(' ')}\n${result.stderr}`).toBe(0);
  return result.stdout;
}

/** What this clone's AI (Claude Code) hears with the next prompt. */
async function heard(clone: string): Promise<string> {
  await lastCheckLongAgo(clone);
  const input = { session_id: 'one', cwd: clone, hook_event_name: 'UserPromptSubmit' };
  const output = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_PATH, 'news', '--hook', 'claude'], { cwd: clone });
    let text = '';
    child.stdout.on('data', (chunk: Buffer) => (text += chunk.toString()));
    child.on('error', reject);
    child.on('close', () => resolve(text));
    child.stdin.end(JSON.stringify(input));
  });
  if (output === '') {
    return '';
  }
  const answer = JSON.parse(output) as { hookSpecificOutput: { additionalContext: string } };
  return answer.hookSpecificOutput.additionalContext;
}
