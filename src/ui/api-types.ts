// What the page sends to `stayonlane ui` and what it gets back for each
// action (docs/SPEC.md section 12.3). The server and the browser both use
// these, so this file has no imports: nothing from Node can reach the page.

/** POST /api/tasks: like `task new "<title>" --lane <lane> [--owner] [--goal] [--depends]`. */
export interface NewTaskBody {
  title: string;
  lane: string;
  owner?: string;
  goal?: string;
  dependsOn?: string[];
}

/** POST /api/own: like `start "<what>" [--lane]`, something of your own on your own part. */
export interface OwnBody {
  what: string;
  lane?: string;
}

/** POST /api/tasks/<id>/assign: like `assign <id> <member> [--force]`. */
export interface AssignBody {
  member: string;
  force?: boolean;
}

/** POST /api/members: like `member add <id> --name "<name>" [--github] [--leader]`. */
export interface AddMemberBody {
  id: string;
  name: string;
  github?: string;
  leader?: boolean;
}

/** POST /api/lanes: like `lane add <id> --paths <globs> --owner <ids> [--notes]`. */
export interface AddLaneBody {
  id: string;
  paths: string[];
  owners: string[];
  notes?: string;
}

/**
 * POST /api/inbox: like `request "<title>" [--lane] [--details]`, or with
 * kind "request", `request <lane> "<title>" [--details]`.
 */
export interface InboxBody {
  kind: 'idea' | 'request';
  title: string;
  lane?: string;
  details?: string;
}

/** POST /api/inbox/<item>/accept: like `inbox accept <item> [--owner] [--lane]`. */
export interface AcceptBody {
  owner?: string;
  lane?: string;
}

/** POST /api/inbox/<item>/decline: like `inbox decline <item> [--reason]`. */
export interface DeclineBody {
  reason?: string;
}

/** POST /api/inbox/<item>/talk: like `inbox talk <item> ["<note>"]`. */
export interface TalkBody {
  note?: string;
}

/**
 * POST /api/join: like `join <member>`, or `join --new --name "<name>"` when
 * you're not on the list. Exactly one of the two.
 */
export interface JoinBody {
  member?: string;
  name?: string;
}

/** POST /api/prototypes: like `prototype new "<title>" [--brief] [--for a,b]`. */
export interface NewRoundBody {
  title: string;
  brief?: string;
  /** Who makes one; leave it out for everyone who owns a lane. */
  members?: string[];
}

/** POST /api/prototypes/<round>/pick: like `prototype pick <round> <member> --why "<reason>"`. */
export interface PickBody {
  member: string;
  why: string;
}

/** POST /api/plan/approve: the leader's "Looks good", like `plan apply`. */
export interface ApprovePlanBody {
  /** The plan they read (snapshot.plan.key). */
  key: string;
}

/** POST /api/plan/change: what the leader wants changed, for their AI. */
export interface ChangePlanBody {
  text: string;
}

/** POST /api/refresh: the page asks this by itself, every few seconds while you look at it. */
export interface RefreshBody {
  /** The `key` of the last answer: what the page is showing now. */
  key?: string;
}

/** Something that needs attention, with how to sort it out (like the CLI's Fix:). */
export interface ActionNote {
  message: string;
  fix: string | null;
}

/** What an action did, in the same words the CLI would print. */
export interface ActionResult {
  /** One sentence: what happened. */
  message: string;
  /** More lines worth reading, e.g. what changed at a sync. */
  details: string[];
  warnings: ActionNote[];
  /** A page worth opening next, e.g. the pull request. */
  link: { url: string; label: string } | null;
}
