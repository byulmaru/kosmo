# Expo Router 58 Web Stack patch

This is maintenance context for the temporary `expo-router@58.0.32` patch in
[`pnpm-workspace.yaml`](../pnpm-workspace.yaml) and
[`expo-router@58.0.32.patch`](expo-router@58.0.32.patch). The earlier
`expo-router@56.2.13` patch was removed when the app moved to Expo SDK 58. The
Web URL issue is tracked by [PROD-1103](https://linear.app/byulmaru/issue/PROD-1103)
and [PR #1132](https://github.com/byulmaru/kosmo/pull/1132). The upstream fix is
tracked in [Expo issue #48439](https://github.com/expo/expo/issues/48439) and
[Expo PR #48467](https://github.com/expo/expo/pull/48467).

## Ported to 58

`build/react-navigation/native-stack/views/NativeStackView.js`: the outer
screen wrapper of the default Web `Stack` uses `{ position: 'relative' }`
instead of `StyleSheet.absoluteFill` when `Platform.OS === 'web'` and the
`presentation` is not `transparentModal` or `containedTransparentModal`.

The outer `Screen` wrapper otherwise uses absolute fill, which removes the
active route from normal layout flow inside `UniversalShell`. In this
content-sized Web shell, document scroll extents and pointer hit areas can then
diverge from the visible content. Inactive screens stay mounted with
`display: none`, and native platforms and transparent presentations keep
absolute fill. The change adds no scroll container, history state, or
measurement registry.

## Not ported: 3 behaviors still to be CI-verified on 58

The following 56.2.13 hunks were intentionally not carried over. Each behavior
below is still to be CI-verified on 58 before the unpatched package is trusted
for the Web route flows it protected.

1. **Web linking guard (`build/fork/useLinking.js`, not in 58).** On a direct
   Web load or reload of a nested dynamic route, the parent layout can serialize
   navigation state before its child navigator publishes route state. The
   fallback then writes an incomplete URL such as a profile or post path with
   `undefined` params, a stray query, or a dropped `/reactions` suffix. The 56
   patch deferred such history writes only when the serialized path differed
   from the route's preserved request path. Verify that direct reload of profile
   home/following and post detail/reactions keeps the full URL through every
   `pushState` and `replaceState`.

2. **Nested child state reset on new route key (`build/layouts/StackClient.js`,
   not in 58; logic moved to `layouts/stack-router.js`).** When a dynamic route
   such as `[profileHandle]` receives a new key, the 56 patch dropped the cloned
   child `state` so the new navigator initializes from the destination params.
   Without it, navigating from `/@betas/following` to `/@sasha` could show
   Sasha's hero above Beta's following rows. Verify through
   [`ProfileStackClientRouter.test.ts`](../apps/app/src/components/profile/ProfileStackClientRouter.test.ts)
   and the profile E2E flows that the destination's own child state is used,
   and that Back/Forward restore each route's own child state.

3. **Browser Back/Forward memory cursor (`build/fork/createMemoryHistory.js`,
   not in 58; replaced by `global-state/browserHistory.js` and
   `browserHistoryAdapter.js`).** The 56 patch synchronized the closed-over
   history cursor from `history.index` on external `popstate`. Without it, a
   `replace()` after browser Back could overwrite a stale Forward record and drop
   that entry's saved route state. Verify with
   [`WebMemoryHistory.test.ts`](../apps/app/src/components/shell/WebMemoryHistory.test.ts)
   and the reaction/post E2E flows that Forward keeps saved route state and that
   a push after Back truncates the obsolete Forward branch.

## Invariants and removal gate

When a partial layout state is deferred, the linking listener must still be
registered and cleaned up normally. Do not advance previous-state or pending
pop-state bookkeeping using a transition that could not yet be serialized
safely.

Existing Web E2E suites that cover these flows:
[`route-refresh.e2e.ts`](../apps/web/e2e/route-refresh.e2e.ts),
[`profile-connections.e2e.ts`](../apps/web/e2e/profile-connections.e2e.ts),
[`reaction-people.e2e.ts`](../apps/web/e2e/reaction-people.e2e.ts),
[`search.e2e.ts`](../apps/web/e2e/search.e2e.ts),
[`navigation-scroll.e2e.ts`](../apps/web/e2e/navigation-scroll.e2e.ts),
[`auth-routes.e2e.ts`](../apps/web/e2e/auth-routes.e2e.ts),
[`mobile-route-headers.e2e.ts`](../apps/web/e2e/mobile-route-headers.e2e.ts).

Remove the 58 patch only after a compatible Expo Router release is published
and its Web linking/history and Stack document-flow behavior is verified against
the unpatched package. Keep the behavioral tests after removal so they protect
the upstream fix from later dependency upgrades. Upstream may refactor helpers
or source paths, so compare behavior rather than implementation paths.

Removal steps:

1. Confirm a compatible Expo Router release is published and inspect its
   regression evidence for the Web linking/history and nested-state behaviors
   above.
2. Run `pnpm patch-remove expo-router@58.0.32` so the `patchedDependencies`
   entry, patch file, and lockfile patch metadata are removed together.
3. Update `apps/app/package.json` through pnpm, for example
   `pnpm --filter @kosmo/app add "expo-router@<published-version>"`, then confirm
   the lockfile resolves that version.
4. Run the checks above against the unpatched package and update this note with
   the upstream release and verification evidence.
