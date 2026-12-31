// How big a project is (docs/SPEC.md section 18.1): quick, normal or careful.
//
// The size sets how much work goes into each task and how much checking each
// task gets. Shaurya's trial showed why it matters: a two-hour website got a
// fresh tester agent and three screen sizes on every task, because nothing
// said "this is small, go light".

export const PROJECT_SIZES = ['quick', 'normal', 'careful'] as const;
export type ProjectSize = (typeof PROJECT_SIZES)[number];

export function isProjectSize(value: string): value is ProjectSize {
  return (PROJECT_SIZES as readonly string[]).includes(value);
}

/** The question init and plan ask, with what each size is for. */
export const SIZE_QUESTION =
  'How big is this project? quick (an afternoon or a hackathon), normal (a week or two), careful (a month or more)';

/** What each size is for, in the words the question uses. */
export const SIZE_PURPOSE: Record<ProjectSize, string> = {
  quick: 'an afternoon or a hackathon',
  normal: 'a week or two',
  careful: 'a month or more, or graded work',
};

/**
 * How much checking a task gets before it counts as finished: brief prints
 * this as its Checks line, so every AI tests as much as the team chose, and no more.
 */
export const SIZE_CHECKS: Record<ProjectSize, string> = {
  quick:
    'Build it and try it once. No test suite, extra reviewer or screen-size checks unless the acceptance asks for them.',
  normal: 'Build it, and run the tests for what you changed.',
  careful:
    'Build it, add tests for new logic and run them all; if it has a screen, try it on a phone and a laptop.',
};

/** How many tasks, of what size, the plan request asks for. */
export const SIZE_TASKS: Record<ProjectSize | 'unknown', string> = {
  quick: "1 to 3 per person, each under an hour of an AI's work",
  normal: '2 to 4 per person, each a few hours of work',
  careful: '2 to 4 per person, each about a day or two of work',
  unknown: '2 to 4 per person, each about a day or two of work',
};

/** Does `ci` run the project's tests too, or only its build? */
export function runsTests(size: ProjectSize | null): boolean {
  return size === 'normal' || size === 'careful';
}
