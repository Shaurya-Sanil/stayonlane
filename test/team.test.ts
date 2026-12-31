import { describe, expect, it } from 'vitest';
import { LanesError } from '../src/core/errors.js';
import { loadTeam, parseMember, parseTeamConfig, type FileSource } from '../src/core/team.js';
import { editYaml, inlineListsNode } from '../src/core/yaml-io.js';

const TEAM_YML = `# Our team file
version: 1
project: Campus Eats
lanes:
  - id: auth
    owners: [riya]
    paths: [src/auth/**]
    notes: Use the useAuth() hook.
shared: [package.json]
settings:
  agents: [claude]
`;

/** An in-memory FileSource, so tests don't need real files. */
function memorySource(files: Record<string, string>): FileSource {
  return {
    async read(path) {
      return files[path] ?? null;
    },
    async list(dir) {
      return Object.keys(files)
        .filter((path) => path.startsWith(`${dir}/`))
        .map((path) => path.slice(dir.length + 1))
        .filter((name) => !name.includes('/'));
    },
  };
}

describe('parseTeamConfig', () => {
  it('reads lanes and fills in default settings', () => {
    const config = parseTeamConfig(TEAM_YML);
    expect(config.project).toBe('Campus Eats');
    expect(config.lanes[0]).toEqual({
      id: 'auth',
      owners: ['riya'],
      paths: ['src/auth/**'],
      rules: [],
      notes: 'Use the useAuth() hook.',
    });
    expect(config.settings).toMatchObject({
      mainBranch: 'main',
      remote: 'origin',
      strict: false,
      command: 'npx stayonlane',
      agents: ['claude'],
    });
  });

  it('reads quietAfter in hours or days (3 days unless set)', () => {
    expect(parseTeamConfig(TEAM_YML).settings.quietAfterHours).toBe(72);
    const withQuiet = (value: string) =>
      parseTeamConfig(
        TEAM_YML.replace('  agents: [claude]', `  agents: [claude]\n  quietAfter: ${value}`),
      ).settings.quietAfterHours;
    expect(withQuiet('6h')).toBe(6);
    expect(withQuiet('2d')).toBe(48);
    expect(withQuiet('12 H')).toBe(12);
    expect(() => withQuiet('soon')).toThrow(
      '.team/team.yml: settings.quietAfter should be a number of hours or days, like 6h or 3d.',
    );
    expect(() => withQuiet('0d')).toThrow(LanesError);
  });

  it('reads the size and how tasks merge (none and leader for an older team)', () => {
    expect(parseTeamConfig(TEAM_YML).settings).toMatchObject({ size: null, merge: 'leader' });
    const withSettings = (lines: string) =>
      parseTeamConfig(TEAM_YML.replace('  agents: [claude]', `  agents: [claude]\n${lines}`))
        .settings;
    expect(withSettings('  size: quick\n  merge: auto')).toMatchObject({
      size: 'quick',
      merge: 'auto',
    });
    expect(() => withSettings('  size: tiny')).toThrow(
      '.team/team.yml: settings.size should be one of quick, normal, careful.',
    );
    expect(() => withSettings('  merge: sometimes')).toThrow(
      '.team/team.yml: settings.merge should be auto or leader.',
    );
  });

  it('accepts a Windows-edited file', () => {
    expect(parseTeamConfig(TEAM_YML.replace(/\n/g, '\r\n')).project).toBe('Campus Eats');
  });

  it('accepts a single owner written without brackets', () => {
    const config = parseTeamConfig(TEAM_YML.replace('owners: [riya]', 'owners: riya'));
    expect(config.lanes[0]?.owners).toEqual(['riya']);
  });

  it('explains a missing field and shows an example line', () => {
    const broken = TEAM_YML.replace('    paths: [src/auth/**]\n', '');
    try {
      parseTeamConfig(broken);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(LanesError);
      expect((error as LanesError).message).toBe(
        '.team/team.yml (lane "auth"): "paths" is missing.',
      );
      expect((error as LanesError).fix).toContain('paths: [src/auth/**]');
    }
  });

  it('rejects duplicate lane ids', () => {
    const doubled = TEAM_YML.replace(
      'shared:',
      '  - id: auth\n    owners: [x]\n    paths: [y/**]\nshared:',
    );
    expect(() => parseTeamConfig(doubled)).toThrow(/two lanes called "auth"/);
  });
});

describe('parseMember', () => {
  it('lowercases emails and defaults the role to member', () => {
    const member = parseMember('name: Riya\nemails: [Riya@Example.com]\n', 'riya');
    expect(member).toEqual({
      id: 'riya',
      name: 'Riya',
      role: 'member',
      emails: ['riya@example.com'],
    });
  });

  it('rejects unsafe member file names', () => {
    expect(() => parseMember('name: X\n', 'Riya Sharma')).toThrow(/lowercase letters, digits/);
  });
});

describe('loadTeam', () => {
  it('loads config, members and contract headers', async () => {
    const team = await loadTeam(
      memorySource({
        '.team/team.yml': TEAM_YML,
        '.team/members/riya.yml': 'name: Riya\nemails: [riya@example.com]\n',
        '.team/members/README.txt': 'ignored',
        '.team/contracts/api-auth.md': '---\nsummary: POST /api/login -> { token }\n---\nDetails\n',
      }),
    );
    expect(team.members.map((member) => member.id)).toEqual(['riya']);
    expect(team.contracts).toEqual([
      { name: 'api-auth', consumers: [], summary: 'POST /api/login -> { token }' },
    ]);
  });

  it('tells you to run init when there is no team file', async () => {
    await expect(loadTeam(memorySource({}))).rejects.toThrow(/doesn't use stayonlane yet/);
  });

  it('catches a lane owner who is not a member', async () => {
    await expect(loadTeam(memorySource({ '.team/team.yml': TEAM_YML }))).rejects.toThrow(
      /owner "riya" isn't a team member/,
    );
  });

  it('catches one email used by two members', async () => {
    const source = memorySource({
      '.team/team.yml': TEAM_YML,
      '.team/members/riya.yml': 'name: Riya\nemails: [same@example.com]\n',
      '.team/members/arjun.yml': 'name: Arjun\nemails: [same@example.com]\n',
    });
    await expect(loadTeam(source)).rejects.toThrow(/listed for both arjun and riya/);
  });
});

describe('editYaml', () => {
  it("keeps the human's comments when we add a lane", () => {
    const edited = editYaml(TEAM_YML, '.team/team.yml', (doc) => {
      const lane = { id: 'ui', owners: ['arjun'], paths: ['src/ui/**'] };
      doc.addIn(['lanes'], inlineListsNode(doc, lane));
    });
    expect(edited).toContain('# Our team file');
    expect(edited).toContain('owners: [arjun]');
    expect(parseTeamConfig(edited).lanes.map((lane) => lane.id)).toEqual(['auth', 'ui']);
  });
});
