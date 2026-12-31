import { describe, expect, it } from 'vitest';
import {
  formatTaskId,
  nextTaskId,
  normalizeTaskId,
  parseTask,
  serializeTask,
  taskFileName,
  taskIdFromName,
  type Task,
} from '../src/core/tasks.js';

const task: Task = {
  id: 'T-012',
  title: 'Login page',
  lane: 'auth',
  owner: 'riya',
  status: 'in-progress',
  dependsOn: ['T-009'],
  contracts: ['api-auth'],
  body: 'Goal: Email + password login.\nAcceptance:\n- Inline errors',
};

describe('task files', () => {
  it('serializes in the documented format', () => {
    expect(serializeTask(task)).toBe(
      [
        '---',
        'id: T-012',
        'title: Login page',
        'lane: auth',
        'owner: riya',
        'status: in-progress',
        'depends_on: [T-009]',
        'contracts: [api-auth]',
        '---',
        'Goal: Email + password login.',
        'Acceptance:',
        '- Inline errors',
        '',
      ].join('\n'),
    );
  });

  it('round-trips through parseTask', () => {
    expect(parseTask(serializeTask(task), 'x.md')).toEqual(task);
  });

  it('leaves out empty optional fields', () => {
    const minimal: Task = { ...task, dependsOn: [], contracts: [] };
    delete minimal.owner;
    const text = serializeTask(minimal);
    expect(text).not.toContain('owner');
    expect(text).not.toContain('depends_on');
    expect(parseTask(text, 'x.md')).toEqual(minimal);
  });

  it('rejects an unknown status with a fix', () => {
    const text = serializeTask(task).replace('in-progress', 'review');
    expect(() => parseTask(text, 'x.md')).toThrow(/status "review" isn't one of/);
  });

  it('rejects a malformed id', () => {
    const text = serializeTask(task).replace('T-012', 'T12');
    expect(() => parseTask(text, 'x.md')).toThrow(/isn't a valid task id/);
  });
});

describe('task ids and names', () => {
  it('pads ids to 3 digits', () => {
    expect(formatTaskId(7)).toBe('T-007');
    expect(formatTaskId(1234)).toBe('T-1234');
  });

  it('accepts ids the way people type them', () => {
    expect(normalizeTaskId('T-012')).toBe('T-012');
    expect(normalizeTaskId('t-12')).toBe('T-012');
    expect(normalizeTaskId(' 12 ')).toBe('T-012');
    expect(normalizeTaskId('T12')).toBe('T-012');
    expect(normalizeTaskId('login')).toBeNull();
  });

  it('picks the next id after the highest one, in any order', () => {
    expect(nextTaskId([])).toBe('T-001');
    expect(nextTaskId(['T-002', 'T-010', 'T-009'])).toBe('T-011');
  });

  it('builds file and branch names from id + title', () => {
    expect(taskFileName('T-012', 'Login page!')).toBe('T-012-login-page.md');
  });

  it('reads the id back out of file and branch names', () => {
    expect(taskIdFromName('T-012-login-page.md')).toBe('T-012');
    expect(taskIdFromName('lanes/T-012-login-page')).toBe('T-012');
    expect(taskIdFromName('refs/remotes/origin/lanes/T-1234-x')).toBe('T-1234');
    expect(taskIdFromName('team/join-riya')).toBeNull();
  });
});
