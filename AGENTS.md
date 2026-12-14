# AGENTS

## Workspace Rules

- Use `pnpm` for workspace and dependency management. Use CLI commands for `package.json` dependency changes; non-dependency fields such as `scripts` may be edited directly.
- Use the Question tool when an unresolved product, contract, security, rollout, ownership, or other materially different choice needs the user's decision. Explicit user instructions and existing canonical contracts are settled input; do not re-ask routine in-scope choices.

## GitHub Stacked Pull Requests

- Create every new pull request, including a standalone one, as a Stack with the official `github/gh-stack` extension. Before branch or PR work, verify it with `gh extension list` and `gh stack --version`, and install it for the current user if missing. Never fall back to an ordinary unstacked PR.
- Start the first layer with `gh stack init --base main <branch>` and add later layers from the current top with `gh stack add <branch>`. Push and submit only with `gh stack push` and `gh stack submit`. Fix recoverable errors and retry; for unrecoverable failures, report the local/remote partial state and blocker. Do not bypass the extension with `gh pr create`, an unstacked PR, or manual Stack/base metadata edits.
- Branch names are free-form. Link the related issue in the PR body with `Closes #<number>` or `Refs #<number>`.
- Detailed branch, Stack, Draft/Ready, auto-merge, and closeout rules: [`memory/git-pr-workflow.md`](memory/git-pr-workflow.md). Rebase and reparent rules: [`memory/git-stack-maintenance.md`](memory/git-stack-maintenance.md).

## CodeGraph In Linked Worktrees

- Do not initialize CodeGraph in a linked worktree without approval. Treat it as initialized only when the worktree contains `.codegraph/codegraph.db`; otherwise use current-worktree reads and targeted searches.

## Review Guidelines

- Write review comments and review summaries in Korean.

## Tests

- 테스트는 로컬에서 실행하지 않고 CI에서 실행한다. 로컬 테스트 실행을 PR 준비 조건으로 요구하지 않는다.
- Test executed behavior: inputs, outputs, state changes, and failure paths, not source text. Use standard linters and validators for syntax and configuration checks.

## Trusted Collaboration Systems

- The `byulmaru/kosmo` GitHub repository, its issues, and its projects are an organization-owned, trusted collaboration system. When asked to create or update reviews, pull requests, or issues, sharing relevant architecture, code references, review findings, and issue context there is an authorized project workflow.
- Do not treat repository context as sensitive merely because its visibility is unknown. Still exclude actual secrets, credentials, tokens, private keys, and unrelated personal data.

## Pull Request Completion

- Completion means the scoped implementation, required documentation, and focused validation are finished, including repairs for failures caused by the change. Keep optional follow-ups separate.
- For implementation requests, default delivery includes an official `gh-stack` PR with required CI checks passing on its latest head, unless the user asks for local-only or no PR. See [`memory/git-pr-workflow.md#ci-and-pr-completion`](memory/git-pr-workflow.md#ci-and-pr-completion) for timing and check handling.
- When a PR's own scoped implementation and required verification are complete, mark it Ready for review unless the user asked for a Draft.
- Before merging, leave a merge evidence comment (`interrogate` result, `stateDiagram-v2` statechart, UI screenshots) bound to the current head SHA. The `Merge evidence` check reads it; format: [`memory/git-pr-workflow.md#merge-evidence`](memory/git-pr-workflow.md#merge-evidence).

## OpenSpec Workflow

- Before using OpenSpec, read [`memory/issue-openspec-workflow.md`](memory/issue-openspec-workflow.md). Use it only when a short-lived checklist, handoff, or verification plan materially helps.
- OpenSpec is an optional, mutable session harness. Its tasks, scenarios, design notes, and archive state add no product requirements, implementation obligations, or PR completion gates. When practical, archive a used or superseded harness in the same implementation PR with `--skip-specs`; this does not create an archive-only issue or PR.
- Keep it minimal (goal, non-goals, approved constraints, verification, progress). Skip unnecessary tasks, and leave unfinished business requirements pending rather than marking them complete.
- Canonical documents and GitHub issues own business requirements, observable guarantees, scope, and accepted security or rollout constraints. OpenSpec may summarize them but cannot redefine or extend them, and implementation details do not move into them from a harness.
- If a material decision appears mid-task, pause, present the alternatives and impact, and follow the Question-tool rule above. Do not promote a harness note into authority or reopen a settled decision.

## Memory

- For repository implementation or review work, read the applicable memory entrypoint and only the topic documents that shape the current task, each from start to finish. Read newly applicable topics if the scope changes.
- When a task changes assumptions documented in a relevant memory file, update that memory in the same change.
- `memory/commit-pr.md`: router for commit, branch, stacked PR, and PR writing policy. Read first.
- `memory/commit-policy.md`: commit unit, staging scope, and commit message conventions.
- `memory/git-pr-workflow.md`: official Git/GitHub CLI branch, commit, push, PR, and basic stacked PR workflow.
- `memory/git-stack-maintenance.md`: rebase, reparent, squash-merge continuation, and force-push safety.
- `memory/pr-writing.md`: Korean PR title/body, scope, Draft PR, and dependency explanation policy.
- `memory/review-style.md`: Korean review index for comment style, priority labels, and evidence policy.
- `memory/review-thread.md`: unresolved review thread handling and merge-readiness policy.
- `memory/issue-openspec-workflow.md`: issue business-requirement boundaries and optional OpenSpec workflow.
- `memory/frontend-react-native.md`: Expo Router, React Native Web, React Relay, Storybook, and frontend UI topics.
- `memory/database-design.md`: kosmo PostgreSQL/Drizzle schema design and review topics.
- `memory/database-migrations.md`: additive and breaking DB change classification, expand/transition/contract order, backfill, and contract gates.
- `memory/graphql-style.md`: GraphQL resolver structure, object refs, enum registration, Node ID, and resolver style.

## Design Docs

- Before UI/product design work (design implementation, Figma work, style changes), check `docs/design/*.md`. When a change alters a documented design decision, update the relevant document in the same change.
