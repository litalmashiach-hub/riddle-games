# The first update: how and when it reaches players

Three pull requests carry the game to `main`, and each merge to `main` publishes the live website at once
(`.github/workflows/pages.yml`). So each merge is a release of the website, and the owner's step. Merge them in
this order, each with **Create a merge commit**, not squash or rebase:

| Order | Pull request | What it is | Base |
| --- | --- | --- | --- |
| 1 | #204, the launch version | The whole game as it launches, frozen at `27fabe0` | `main` |
| 2 | #206, the iPhone build tools | The simulator build, the TestFlight upload and the app checks; no game code | `main` |
| 3 | The first update's pull request, from `claude/first-update` | Small fixes gathered after the launch version froze | The launch branch now, `main` after #204 |

## Why a merge commit

`claude/first-update` starts from the launch version, `27fabe0`. With a merge commit, `27fabe0` itself lands on
`main`, so the first update's pull request then shows only its own changes. A squash or rebase of #204 puts new
copies of those commits on `main`, and the first update would show the whole launch version again.

## The first update's pull request

- It is based on `claude/level1-moves-list-screen-reader`, the branch #204 comes from, so today it shows only the
  first update's own changes.
- GitHub does not move its base by itself here (the repository keeps merged branches). Once #204 is merged, open the
  first update's pull request, press **Edit** beside its title, and choose `main` as the base. Its changes stay the
  same; its check runs again.
- Fixes go into `claude/first-update` by their own pull requests, each after its own check. The branch's own pull
  request is the one that goes to `main`, once.

## When the first update goes

1. Merge #204, then #206 (it needs **Update branch** after #204, which adds one merge of `main`).
2. Build version 1.0 from `main` and send it to Apple (the TestFlight workflow, run by hand). That build is the
   launch version, as checked.
3. Merge the first update after Apple has accepted 1.0. Earlier works too, but while 1.0 is in review `main` should
   stay what was sent: a fix for a refused 1.0 would otherwise carry the first update with it.
4. The merge updates the website at once. The app gets the fixes only with a new version: raise `APP_VERSION` in
   `apps/mobile/ios/AppIdentity.xcconfig` (for example to 1.0.1; App Store Connect takes no new 1.0 build once 1.0
   is out), make the same version in App Store Connect, run the upload again and submit it.

`docs/launch-steps.md` (it comes with #206) has every step from joining Apple's program to Submit for Review, and
`docs/ios-app.md` has the build and upload details.
