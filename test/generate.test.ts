import { describe, expect, it } from 'vitest';
import { DEFAULT_BUDGETS } from '../src/core/budgets.js';
import { generateFiles, laneHome } from '../src/core/generate.js';
import { blockBody } from '../src/core/markers.js';
import {
  DEFAULT_SETTINGS,
  type FileSource,
  type Lane,
  type Member,
  type Team,
} from '../src/core/team.js';
import { estimateTokens } from '../src/core/text.js';

const RIYA: Member = { id: 'riya', name: 'Riya', role: 'member', emails: [] };

function memorySource(files: Record<string, string>): FileSource {
  return {
    async read(path) {
      return files[path] ?? null;
    },
    async list(dir) {
      // The file names directly inside `dir`, like a real folder listing.
      return Object.keys(files)
        .filter((file) => file.startsWith(`${dir}/`) && !file.slice(dir.length + 1).includes('/'))
        .map((file) => file.slice(dir.length + 1))
        .sort();
    },
  };
}

function makeTeam(agents: string[], lanes: Lane[] = [], members: Member[] = [RIYA]): Team {
  return {
    config: {
      version: 1,
      project: 'Demo',
      lanes,
      shared: [],
      settings: { ...DEFAULT_SETTINGS, agents },
    },
    members,
    contracts: [],
  };
}

const authLane: Lane = {
  id: 'auth',
  owners: ['riya'],
  paths: ['src/auth/**'],
  rules: [],
  notes: 'Use the useAuth() hook.',
};

describe('generateFiles', () => {
  it('writes the AGENTS.md block within its token budget', async () => {
    const changes = await generateFiles(makeTeam([]), memorySource({}), []);
    const agents = changes.get('AGENTS.md') ?? '';
    const block = blockBody(agents, 'html') ?? '';
    expect(estimateTokens(block)).toBeLessThanOrEqual(DEFAULT_BUDGETS.agentsBlock);
    // The AI keeps the records itself (SPEC section 15.3), in this order.
    const order = [
      'sync',
      'brief',
      'start <task>',
      'request "<what>"',
      'request <lane>',
      'done',
      'update',
    ];
    const at = order.map((command) => block.indexOf(`\`npx stayonlane ${command}`));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(block).toContain('tell them in a sentence what it did');
    // The team's decisions stay with people.
    expect(block).toContain("don't run assign, task new, inbox accept");
    expect(block).toMatch(/^[\x20-\x7e\n]*$/);
    expect(changes.has('CLAUDE.md')).toBe(false);
  });

  it('adds pointer files only for tools that need them', async () => {
    const changes = await generateFiles(makeTeam(['claude', 'gemini']), memorySource({}), []);
    expect(blockBody(changes.get('CLAUDE.md') ?? '', 'html')).toBe('@AGENTS.md\n');
    expect(JSON.parse(changes.get('.gemini/settings.json') ?? '{}')).toEqual({
      context: { fileName: ['AGENTS.md', 'GEMINI.md'] },
    });
  });

  it("keeps the user's own Gemini settings", async () => {
    const existing = JSON.stringify({ theme: 'dark', context: { fileName: ['NOTES.md'] } });
    const changes = await generateFiles(
      makeTeam(['gemini']),
      memorySource({ '.gemini/settings.json': existing }),
      [],
    );
    expect(JSON.parse(changes.get('.gemini/settings.json') ?? '{}')).toEqual({
      theme: 'dark',
      context: { fileName: ['AGENTS.md', 'NOTES.md'] },
    });
  });

  it('writes a tiny AGENTS.md (and pointer) in the home folder of lanes with notes', async () => {
    const changes = await generateFiles(makeTeam(['claude'], [authLane]), memorySource({}), []);
    const laneFile = changes.get('src/auth/AGENTS.md') ?? '';
    expect(blockBody(laneFile, 'html')).toBe('Lane: auth (owner: Riya). Use the useAuth() hook.\n');
    expect(estimateTokens(laneFile)).toBeLessThanOrEqual(DEFAULT_BUDGETS.laneAgents);
    expect(changes.has('src/auth/CLAUDE.md')).toBe(true);
  });

  it('returns nothing when every file is already up to date', async () => {
    const team = makeTeam(['claude'], [authLane]);
    const first = await generateFiles(team, memorySource({}), []);
    const second = await generateFiles(
      team,
      memorySource(Object.fromEntries(first) as Record<string, string>),
      [],
    );
    expect(second.size).toBe(0);
  });

  it('removes blocks that are no longer wanted', async () => {
    const team = makeTeam([], [authLane]);
    const first = await generateFiles(team, memorySource({ 'src/auth/AGENTS.md': '# mine\n' }), []);
    const files = Object.fromEntries(first) as Record<string, string>;

    const withoutNotes = makeTeam([], [{ ...authLane, notes: undefined } as Lane]);
    const second = await generateFiles(withoutNotes, memorySource(files), ['src/auth/AGENTS.md']);
    expect(second.get('src/auth/AGENTS.md')).toBe('# mine\n');
  });
});

describe('GitHub files', () => {
  const SHAURYA: Member = {
    id: 'shaurya',
    name: 'Shaurya',
    role: 'leader',
    emails: [],
    github: '@shaurya',
  };
  const riyaOnGitHub: Member = { ...RIYA, github: 'riya-s' };

  function sharedTeam(members: Member[], lanes: Lane[]): Team {
    const team = makeTeam([], lanes, members);
    return { ...team, config: { ...team.config, shared: ['package.json'] } };
  }

  it('writes a pull request template that asks for the task id', async () => {
    const changes = await generateFiles(makeTeam([]), memorySource({}), []);
    const template = changes.get('.github/pull_request_template.md') ?? '';
    expect(template).toBe(
      [
        '<!-- stayonlane:start (generated: add your own text outside this block) -->',
        '**Task:** T-',
        '<!-- the task id from .team/tasks/, like T-012 -->',
        '',
        '**What changed**',
        '<!-- one or two lines -->',
        '',
        '**How to check it**',
        '<!-- the steps a reviewer follows -->',
        '',
        '**Files outside my lane**',
        '<!-- none, or which ones and why: their owners should review them -->',
        '<!-- stayonlane:end -->',
        '',
      ].join('\n'),
    );
  });

  it("puts the template block in the team's own template, wherever it is", async () => {
    const changes = await generateFiles(
      makeTeam([]),
      memorySource({ 'docs/PULL_REQUEST_TEMPLATE.md': 'Screenshots:\n' }),
      [],
    );
    expect(changes.has('.github/pull_request_template.md')).toBe(false);
    const template = changes.get('docs/PULL_REQUEST_TEMPLATE.md') ?? '';
    expect(template).toMatch(/^<!-- stayonlane:start/);
    expect(template.endsWith('<!-- stayonlane:end -->\n\nScreenshots:\n')).toBe(true);
  });

  it('writes no CODEOWNERS until someone has a GitHub username', async () => {
    const changes = await generateFiles(makeTeam([], [authLane]), memorySource({}), []);
    expect([...changes.keys()].some((file) => file.includes('CODEOWNERS'))).toBe(false);
  });

  it('asks lane owners to review their lanes, and leaders the shared files', async () => {
    const lane: Lane = { ...authLane, paths: ['src/{auth,login}/**', 'src/[ab]/**'] };
    const changes = await generateFiles(
      sharedTeam([riyaOnGitHub, SHAURYA], [lane]),
      memorySource({}),
      [],
    );
    expect(changes.get('.github/CODEOWNERS')).toBe(
      [
        '# stayonlane:start (generated: edit .team/team.yml instead)',
        '/src/auth/** @riya-s',
        '/src/login/** @riya-s',
        '# not supported in CODEOWNERS, so nobody is asked to review: src/[ab]/**',
        '/package.json @shaurya',
        '# stayonlane:end',
        '',
      ].join('\n'),
    );
  });

  it("adds to the team's own CODEOWNERS (GitHub reads only one), after their lines", async () => {
    const changes = await generateFiles(
      sharedTeam([riyaOnGitHub], [authLane]),
      memorySource({ CODEOWNERS: '* @teacher\n' }),
      [],
    );
    expect(changes.has('.github/CODEOWNERS')).toBe(false);
    expect(changes.get('CODEOWNERS')).toBe(
      [
        '* @teacher',
        '',
        '# stayonlane:start (generated: edit .team/team.yml instead)',
        '/src/auth/** @riya-s',
        '# stayonlane:end',
        '',
      ].join('\n'),
    );
  });

  it('removes CODEOWNERS when nobody is left with a GitHub username', async () => {
    const team = makeTeam([], [authLane], [riyaOnGitHub]);
    const files = Object.fromEntries(await generateFiles(team, memorySource({}), [])) as Record<
      string,
      string
    >;
    const second = await generateFiles(makeTeam([], [authLane]), memorySource(files), [
      '.github/CODEOWNERS',
    ]);
    expect(second.get('.github/CODEOWNERS')).toBeNull();
  });
});

describe('Antigravity lane rules', () => {
  it('writes one glob rule per lane, in the format Antigravity loads', async () => {
    const lane: Lane = { ...authLane, paths: ['src/auth/**', 'src/{login,signup}/*.tsx'] };
    const changes = await generateFiles(makeTeam(['antigravity'], [lane]), memorySource({}), []);
    const rule = changes.get('.agents/rules/stayonlane-lane-auth.md') ?? '';
    expect(rule).toBe(
      [
        '---',
        'trigger: glob',
        'globs: "src/auth/**, src/login/*.tsx, src/signup/*.tsx"',
        'description: "Lane auth, owned by Riya"',
        '---',
        '<!-- stayonlane: generated from .team/team.yml; edit that instead -->',
        'These files are lane auth (owner: Riya). Edit them only if auth is your lane (`npx stayonlane brief` says).',
        'Otherwise stop before editing: tell your person whose part it is, and offer to ask with `npx stayonlane request auth "<what>"`.',
        'Use the useAuth() hook.',
        '',
      ].join('\n'),
    );
    expect(estimateTokens(rule)).toBeLessThanOrEqual(DEFAULT_BUDGETS.laneAgents);
  });

  it('writes none for teams without Antigravity', async () => {
    const changes = await generateFiles(makeTeam(['claude'], [authLane]), memorySource({}), []);
    expect([...changes.keys()].some((file) => file.startsWith('.agents/'))).toBe(false);
  });

  it("removes rules for lanes that are gone, and never touches the team's own", async () => {
    const changes = await generateFiles(
      makeTeam(['antigravity'], []),
      memorySource({
        '.agents/rules/stayonlane-lane-auth.md': 'old\n',
        '.agents/rules/our-style.md': '---\ntrigger: always_on\n---\nBe kind.\n',
      }),
      [],
    );
    expect(changes.get('.agents/rules/stayonlane-lane-auth.md')).toBeNull();
    expect(changes.has('.agents/rules/our-style.md')).toBe(false);
  });
});

describe('repos set up before the rename (stayinlane)', () => {
  it('replaces the old blocks with new ones, keeping the team its own text', async () => {
    const oldAgents =
      '<!-- stayinlane:start (generated: edit .team/ instead) -->\nRun `npx stayinlane brief`.\n<!-- stayinlane:end -->\n\n# Our notes\n';
    const oldAttributes =
      '*.png binary\n\n# stayinlane:start (generated)\n.team/** text eol=lf\n# stayinlane:end\n';
    const changes = await generateFiles(
      makeTeam(['antigravity'], [authLane]),
      memorySource({
        'AGENTS.md': oldAgents,
        '.gitattributes': oldAttributes,
        '.agents/rules/stayinlane-lane-auth.md': 'old\n',
      }),
      ['AGENTS.md', '.gitattributes'],
    );

    const agents = changes.get('AGENTS.md') ?? '';
    expect(agents).toMatch(/^<!-- stayonlane:start \(generated: edit \.team\/ instead\) -->\n/);
    expect(agents).toContain('then `npx stayonlane brief`\n   and follow it.');
    expect(agents).toContain('\n# Our notes\n');
    expect(agents).not.toContain('stayinlane');

    const attributes = changes.get('.gitattributes') ?? '';
    expect(attributes).toMatch(/^\*\.png binary\n\n# stayonlane:start/);
    expect(attributes).not.toContain('stayinlane');

    // The old rule file goes, and the new one takes its place.
    expect(changes.get('.agents/rules/stayinlane-lane-auth.md')).toBeNull();
    expect(changes.get('.agents/rules/stayonlane-lane-auth.md')).toContain('trigger: glob');
  });
});

describe('laneHome', () => {
  it.each([
    [['src/auth/**'], 'src/auth'],
    [['src/pages/login/*.tsx', 'server/**'], 'src/pages/login'],
    [['src/router.tsx'], 'src'],
    [['**/*.test.ts'], null],
  ])('%j -> %j', (paths, expected) => {
    expect(laneHome({ id: 'x', owners: [], paths, rules: [] })).toBe(expected);
  });
});
