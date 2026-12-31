// The tool was called "stayinlane" until it was renamed to stayonlane on
// 2026-12-06, before its first npm release. Repos set up before then still
// have the old name in a few places: the marker blocks in generated files,
// the commit hook, and Antigravity's lane rule files.
// We recognize those, and the next `generate` or `hooks install`
// replaces them with the new name. Nothing else needs to know about it.

export const OLD_NAME = 'stayinlane';
