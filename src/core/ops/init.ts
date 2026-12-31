// `stayonlane init`: the leader sets up .team/ once (docs/SPEC.md section 6.1).

import { LanesError } from '../errors.js';
import {
  ARCHIVE_DIR,
  CONTRACTS_DIR,
  PROJECT_FILE,
  RULES_FILE,
  TASKS_DIR,
  TEAM_FILE,
  memberFile,
} from '../paths.js';
import { workingTree, type Repo } from '../repo.js';
import { commitTeamChange, type TeamChangeOutcome } from '../team-commit.js';
import { SIZE_PURPOSE, type ProjectSize } from '../size.js';
import { newTeamCommand } from '../version.js';
import { DEFAULT_SETTINGS, checkMemberId } from '../team.js';
import { fillTemplate } from '../templates.js';
import { stringifyYaml, yamlInline } from '../yaml-io.js';
import { regenerate, requireEmail } from './shared.js';

export interface InitOptions {
  project: string;
  memberId: string;
  name: string;
  github?: string;
  /** The AI tools the group uses, e.g. ["antigravity", "claude"]. */
  agents: string[];
  mainBranch: string;
  /** How big the project is: sets task size and how much checking each task gets. */
  size: ProjectSize;
}

/** Files that every lane may need to touch, if the project has them. */
const LIKELY_SHARED_FILES = ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'];

export async function initTeam(repo: Repo, options: InitOptions): Promise<TeamChangeOutcome> {
  const project = options.project.trim();
  if (project === '' || project.length > 60) {
    throw new LanesError(
      'the project name should be 1-60 characters.',
      'pick a shorter name with --project "My App"',
    );
  }
  checkMemberId(options.memberId);
  if ((await workingTree(repo).read(TEAM_FILE)) !== null) {
    throw alreadySetUp();
  }
  const email = await requireEmail(repo);

  return commitTeamChange(
    repo,
    { remote: DEFAULT_SETTINGS.remote, branch: options.mainBranch },
    {
      message: `team: set up stayonlane for ${project}`,
      slug: 'setup',
      async apply(files) {
        if ((await files.read(TEAM_FILE)) !== null) {
          throw alreadySetUp();
        }
        const shared: string[] = [];
        for (const file of LIKELY_SHARED_FILES) {
          if ((await files.read(file)) !== null) {
            shared.push(file);
          }
        }

        files.write(TEAM_FILE, teamFileText(project, shared, options));
        files.write(
          memberFile(options.memberId),
          stringifyYaml({
            name: options.name,
            role: 'leader',
            emails: [email],
            github: options.github,
          }),
        );
        files.write(PROJECT_FILE, fillTemplate('PROJECT.md', { project }));
        files.write('.team/ARCHITECTURE.md', fillTemplate('ARCHITECTURE.md'));
        files.write(RULES_FILE, fillTemplate('RULES.md'));
        // Git doesn't keep empty folders; an empty .gitkeep file keeps each one.
        for (const dir of [TASKS_DIR, ARCHIVE_DIR, CONTRACTS_DIR]) {
          files.write(`${dir}/.gitkeep`, '');
        }
        await regenerate(repo, files);
      },
    },
  );
}

function alreadySetUp(): LanesError {
  return new LanesError(
    'this repo already uses stayonlane (.team/team.yml exists).',
    'npx stayonlane status   (or edit .team/team.yml)',
  );
}

/** team.yml with comments, so a leader editing it by hand knows what each part does. */
function teamFileText(project: string, shared: string[], options: InitOptions): string {
  return [
    '# stayonlane team file (format: docs/SPEC.md section 2.2 in the stayonlane repo)',
    'version: 1',
    `project: ${yamlInline(project)}`,
    '# Who owns which folders. Add one with:',
    '#   npx stayonlane lane add <id> --paths "src/x/**" --owner <member>',
    'lanes: []',
    '# Files every lane may touch: keep edits minimal and add "shared: <file>" to the commit message.',
    `shared: ${yamlInline(shared)}`,
    'settings:',
    `  mainBranch: ${yamlInline(options.mainBranch)}`,
    `  remote: ${DEFAULT_SETTINGS.remote}`,
    '  # true = block commits outside your lane instead of warning',
    '  strict: false',
    '  # A task in progress with no commit for this long shows as quiet in status (6h suits a hackathon)',
    '  quietAfter: 3d',
    '  # How generated files tell AIs to run stayonlane',
    `  command: ${yamlInline(newTeamCommand())}`,
    '  # AI tools your group uses. claude, gemini and antigravity get their own files; the rest read AGENTS.md',
    `  agents: ${yamlInline(options.agents)}`,
    `  # How big the project is: quick (${SIZE_PURPOSE.quick}), normal (${SIZE_PURPOSE.normal}),`,
    `  # careful (${SIZE_PURPOSE.careful}). It sets task size and how much each task is checked.`,
    `  size: ${options.size}`,
    '  # auto = the check on GitHub merges finished work that passes; leader = a leader merges each pull request',
    '  merge: auto',
    '',
  ].join('\n');
}
