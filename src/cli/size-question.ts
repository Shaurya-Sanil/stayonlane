// The project size, as init and plan ask for it (docs/SPEC.md section 18.1).

import { UsageError } from '../core/errors.js';
import { PROJECT_SIZES, SIZE_QUESTION, isProjectSize, type ProjectSize } from '../core/size.js';
import { say } from './output.js';
import { ask } from './prompt.js';

/** Asks for the size until the answer is one (Enter means quick). */
export async function askSize(): Promise<ProjectSize> {
  for (;;) {
    const answer = (await ask(SIZE_QUESTION, 'quick')).trim().toLowerCase();
    if (isProjectSize(answer)) {
      return answer;
    }
    say(`  Please answer ${PROJECT_SIZES.join(', ')}.`);
  }
}

/** The size as typed, checked; a usage error names the three sizes. */
export function checkSize(value: string): ProjectSize {
  const size = value.trim().toLowerCase();
  if (!isProjectSize(size)) {
    throw new UsageError(
      `"${value}" isn't a project size.`,
      `use one of: ${PROJECT_SIZES.join(', ')}   (e.g. --size quick)`,
    );
  }
  return size;
}
