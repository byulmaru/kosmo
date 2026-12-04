---
name: openspec-archive-change
description: Archive an OpenSpec change. Use when the user asks to finalize it.
license: MIT
compatibility: Requires openspec CLI.
metadata:
  author: openspec
  version: '1.0'
  generatedBy: '1.3.1'
---

# Archive an OpenSpec change

## Route

1. Resolve the change name from the conversation. If it is missing or ambiguous, inspect `openspec list --json` and ask the user to choose an active change; do not guess.
2. Run `openspec status --change "<name>" --json`, then read the existing proposal, specs, design, decisions, and tasks files named by the artifact graph.
3. Independently re-read applicable product-canonical `docs/domain` documents and accepted ADRs, plus current GitHub issue bodies, linked issues, and contract-changing comments. Read `docs/design` as the visual design source for visual structure/state/accessibility claims; its authority does not extend to product policy, permissions, state transitions, or server behavior. Check every requirement, accepted decision, and task deliverable and guardrail against the appropriate authority.
4. If `openspec/changes/<name>/specs/` contains delta specs, compare them with the corresponding main specs and confirm the required sync plan. Use the normal archive command so its validation and spec update run; if a required sync cannot be completed, stop and report it.
5. Run `openspec archive "<name>"` without `--no-validate`. Ensure the date-qualified archive destination does not already exist and preserve `.openspec.yaml`.
6. After the move, run `openspec validate --all --strict`, verify the archive directory, `.openspec.yaml`, and every declared artifact are readable, and confirm the active change is no longer listed. Report those post-archive checks separately.

## Completion report

Report the change name, schema, archive path, artifact and task completion, delta-spec sync result, and any verification limits.
