# @react-native-firebase/app 26.4.0 patch

This is maintenance context for the temporary `@react-native-firebase/app@26.4.0`
patch in [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) and
[`@react-native-firebase__app@26.4.0.patch`](%40react-native-firebase__app@26.4.0.patch).

## Why

The Expo config plugin shipped with 26.4.0 inserts `FirebaseApp.configure()`
just before `factory.startReactNative(...)` in `AppDelegate.swift`. Expo SDK 58
moved React Native startup into `SceneDelegate` under the scene-based life
cycle, so that anchor is absent and the plugin logs "Unable to determine correct
Firebase insertion point in AppDelegate.swift" and skips the insertion.

The patch adds a third matcher alternative to the plugin's
`appDelegate.js` anchor: `return super.application(application, didFinishLaunchingWithOptions: launchOptions)`.
With it, `FirebaseApp.configure()` is placed above that return in
`AppDelegate.application(_:didFinishLaunchingWithOptions:)`, which runs before
any scene connects. The matcher is the one used by `@react-native-firebase/app`
27.0.0, so the patch ports that behavior to 26.4.0. 27.0.0 itself is not used
because it is distributed through Swift Package Manager only.

Verified with `expo prebuild --clean --no-install` using dummy
`google-services.json` and `GoogleService-Info.plist` files: the insertion
warning is gone and `FirebaseApp.configure()` sits above
`return super.application`.

## Removal

Remove the patch (`pnpm patch-remove @react-native-firebase/app@26.4.0`, which
removes the `patchedDependencies` entry, patch file, and lockfile metadata
together) when either of these holds:

1. A `@react-native-firebase/app` release whose config plugin supports the Expo
   SDK 58 `SceneDelegate` startup is published. Upgrade through
   `pnpm --filter @kosmo/app add` and confirm prebuild no longer warns.
2. The app migrates to `@react-native-firebase` 27.x (SPM). Re-check the iOS
   insertion and the `messaging` plugin output at that point.

Until then, prebuild on iOS must keep showing `FirebaseApp.configure()` above
`return super.application` in `AppDelegate.swift`.
