---
name: gh-review-coach
description: Review owned changes or external GitHub PRs with evidence. Use for findings, review-state decisions, or thread cleanup.
---

# GitHub Review Coach

Classify the task as implementation self-review or external PR review, then load only the references for that mode.

## Route

- Read repository instructions and applicable memory entrypoints.
- Read [Mode And State](references/mode-and-state.md). For a new implementation review, changed-head re-review, or unresolved behavior, add [Evidence](references/evidence.md); then add [Implementation Self-Review](references/self-review.md), [External Review](references/external-review.md), [Test Evidence](references/test-evidence.md), or [OpenSpec Authority](references/authority.md) only when that surface is in scope. For an unchanged, already-scoped finding draft or authorized thread action, read only the mode and thread references needed for that action.
- Establish the exact local snapshot or PR base/head before drawing conclusions. Trace changed behavior through its callers, owners, side effects, and tests.
- Keep confirmed findings separate from suspicions, scope concerns, and decisions.
- If the scope or snapshot changes, reread affected evidence.
