# GitHub Review Coach: OpenSpec Authority

## Audit OpenSpec Authority Independently

When a PR adds, changes, or relies on OpenSpec:

- Read the applicable product-canonical `docs/domain` files and accepted ADRs, and fetch the
  latest GitHub issue bodies, linked issues, and contract-changing comments independently. Read
  `docs/design` as the authority for visual structure/state/accessibility claims; its authority
  does not extend to product policy, permissions, domain state transitions, or server behavior.
- Treat OpenSpec as a downstream translation, never as evidence that an upstream
  requirement or approval exists.
- Check every changed Requirement, Decision, task Deliverable, and Guardrail against
  current canonical and GitHub issue authority. A PR, test, future issue, excluded scope,
  design recommendation, or another OpenSpec statement is not product authority.
- Distinguish `Derived Contract`, `Implementation Choice`, and
  `Upstream Change Required`. A `Blocked` upstream change cannot justify current code.
- Passing tests and strict OpenSpec validation prove conformance to written
  artifacts, not that those artifacts were authorized.
- Flag authority laundering as a contract finding: OpenSpec and code agreeing with
  each other does not cure conflict with newer canonical or GitHub issue authority.
