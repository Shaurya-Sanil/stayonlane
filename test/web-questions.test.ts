// Which requests and answers pop up on the board (docs/SPEC.md section 21).

import { describe, expect, it } from 'vitest';
import type { Snapshot, SnapshotInboxItem } from '../src/core/snapshot-types.js';
import {
  askedLine,
  newAnswers,
  popUps,
  questionsForMe,
  talkLine,
  yesMeans,
} from '../src/web/lib/questions.js';
import { NOW, campusEats } from './helpers/campus-eats.js';

const [request] = campusEats([]).inbox as [SnapshotInboxItem];
const page = (inbox: SnapshotInboxItem[]): Snapshot => ({ ...campusEats([]), inbox });

describe('questions for you', () => {
  it('are the ones you decide, from someone else, without an answer yet', () => {
    const talking = { ...request, id: 'b', talk: { by: 'riya', note: 'Which page?' } };
    const mine = { ...request, id: 'c', from: 'riya' };
    const theirs = { ...request, id: 'd', canAccept: false };
    expect(questionsForMe(page([request, talking, mine, theirs]))).toEqual([request]);
  });

  it('show two at a time', () => {
    const three = ['a', 'b', 'c'].map((id) => ({ ...request, id }));
    expect(popUps(page(three)).map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('say who asks for what, and what yes does', () => {
    const snapshot = page([request]);
    expect(askedLine(snapshot, request)).toBe('Arjun Mehta asks for a change in your part, web');
    expect(yesMeans(snapshot, request)).toBe('Yes adds a task to web.');
    const idea: SnapshotInboxItem = { ...request, kind: 'idea' };
    expect(askedLine(snapshot, idea)).toBe('Arjun Mehta has an idea');
    expect(yesMeans(snapshot, idea)).toBe('Yes gives Arjun Mehta the task to build it.');
    expect(talkLine(snapshot, request)).toBeNull();
    expect(talkLine(snapshot, { ...request, talk: { by: 'riya', note: 'Which page?' } })).toBe(
      'You want to talk about it first: "Which page?"',
    );
  });
});

describe('answers for you', () => {
  it('stay until you press OK, for at most a day', () => {
    const at = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();
    const news: Snapshot['news'] = [
      { at: at(1), text: 'yes', kind: 'answer' },
      { at: at(2), text: 'new task', kind: 'change' },
      { at: at(3), text: 'no', kind: 'answer' },
      { at: at(30), text: 'old', kind: 'answer' },
    ];
    const snapshot = { ...campusEats([]), news };
    const texts = (seen: string | null) => newAnswers(snapshot, seen, NOW).map(({ text }) => text);
    expect(texts(null)).toEqual(['yes', 'no']);
    expect(texts(at(3))).toEqual(['yes']);
    expect(texts(at(1))).toEqual([]);
  });
});
