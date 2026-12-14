# LumiIsle upstream sync

LumiIsle follows the Daozai source repository while keeping its product identity,
installation, update channel, and release decisions independent.

## Remotes and branches

- `upstream` points to `https://github.com/Renly1994/xiaotang-daozai.git`.
- `origin` points to `https://github.com/asuka-soryu/xiaotang-daozai.git`.
- Keep `upstream/main` as the untouched Daozai history.
- Maintain LumiIsle changes on its own branch. Do not develop product changes
  directly on a branch that tracks `upstream/main`.
- The production executable is `LumiIsle.exe`; installer, profile, updater,
  registry and release asset names must remain LumiIsle-specific.
- The application checks only releases published in `asuka-soryu/xiaotang-daozai`.
  Never point the production updater at Daozai GitHub or Gitee releases.
- Prefer `%APPDATA%\LumiIsle` when it contains `settings.txt`. Otherwise
  reuse an existing `%LOCALAPPDATA%\LumiIsle\settings.txt` in place.
- Keep automatic checks disabled during integration. Verify manual checks,
  Windows product metadata and both installer test suites after syncing.

## Updating

1. Fetch `upstream` and review the new commits and release notes.
2. Create a short-lived sync branch from the latest LumiIsle branch.
3. Merge the selected `upstream/main` commit into that sync branch.
4. Resolve conflicts while retaining LumiIsle's product name, executable
   identity, data locations, update channel, and signing configuration. Keep
   compatible upstream features and fixes.
5. Review the full diff and build the sync branch. Run the relevant checks for
   changed behavior.
6. Merge the reviewed branch into LumiIsle's development branch. Publish a
   LumiIsle release only after its own version, package, update feed, and
   installed-app behavior have been checked.

Never push LumiIsle-specific changes to `upstream`.

## Current sync snapshot

The `codex/lumiisle-upstream-sync` branch is based on Daozai `v0.6.77`
(`1dfb829`). The existing LumiIsle working-tree changes were overlaid for
comparison. Most changes applied cleanly; `app.rc` and `src/app.rs` needed
manual reconciliation. The newer time-island page and `0.6.77` resource version
were retained alongside LumiIsle's product name.

This branch is a review snapshot, not a release. Its commit can be published to
the LumiIsle fork for review; do not merge it into `main` or release it until
the product identity, installer and updater behavior have been reviewed.
