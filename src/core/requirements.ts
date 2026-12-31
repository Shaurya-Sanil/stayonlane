// What a task must do (its "Acceptance:" list), and how each point was met
// (docs/SPEC.md section 22.3). `done` asks for an answer to every one, and
// keeps it in the task file, right under the requirement:
//
//   Acceptance:
//   - Works on a phone
//     Missing: only tried on a laptop
//
// No imports, so the web page can use it too.

export interface RequirementAnswer {
  met: boolean;
  /** How it was met, or why it's missing. */
  text: string;
}

export interface Requirement {
  text: string;
  /** Null until `done` answers it. */
  answer: RequirementAnswer | null;
}

/** The answers `done` was given, by the requirement's number (from 1). */
export type Answers = Map<number, RequirementAnswer>;

const HEADING = /^acceptance:\s*(.*)$/i;
const BULLET = /^[-*]\s+(.*)$/;
const ANSWER = /^(Met|Missing):\s*(.*)$/;

/** New tasks start with a "TODO: ..." line until someone writes real ones: nothing to answer. */
export function isPlaceholder(requirement: string): boolean {
  return /^TODO\b/.test(requirement);
}

/** The requirements in a task's text, in order. */
export function requirementsOf(body: string): Requirement[] {
  const found: Requirement[] = [];
  walk(body, (requirement) => {
    found.push(requirement);
    return null;
  });
  return found.filter(({ text }) => !isPlaceholder(text));
}

/** The task's text with these answers written in (an older answer is replaced). */
export function withAnswers(body: string, answers: Answers): string {
  let number = 0;
  return walk(body, ({ text }) => {
    if (isPlaceholder(text)) {
      return null;
    }
    number++;
    return answers.get(number) ?? null;
  });
}

/**
 * Goes through the text and calls `visit` for each requirement. When it
 * returns an answer, that one goes under the requirement. Returns the new text.
 */
function walk(body: string, visit: (requirement: Requirement) => RequirementAnswer | null): string {
  const lines = body.split('\n');
  const out: string[] = [];
  let inside = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const text = line.trim();
    const heading = HEADING.exec(text);
    const requirement: string | undefined = heading
      ? heading[1]
      : inside
        ? BULLET.exec(text)?.[1]
        : undefined;
    inside = heading !== null || (inside && (text === '' || requirement !== undefined));
    out.push(line);
    if (!requirement) {
      continue;
    }
    const old = ANSWER.exec((lines[i + 1] ?? '').trim());
    const oldAnswer = old === null ? null : { met: old[1] === 'Met', text: old[2] ?? '' };
    const answer = visit({ text: requirement, answer: oldAnswer }) ?? oldAnswer;
    if (old !== null) {
      i++; // Its line is written again below.
    }
    if (answer !== null) {
      out.push(`  ${answer.met ? 'Met' : 'Missing'}: ${answer.text}`);
    }
  }
  return out.join('\n');
}
