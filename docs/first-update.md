# The first update: how and when it reaches players

Five pull requests carry the game to `main`, and each merge to `main` publishes the live website at once
(`.github/workflows/pages.yml`). So each merge is a release of the website, and the owner's step. Merge them in
this order, each with **Create a merge commit**, not squash or rebase, and only once its page says that it merges
into `main`:

| Order | Pull request | What it is | Base |
| --- | --- | --- | --- |
| 1 | #204, the launch version | The whole game as it launches, at `87da314` | `main` |
| 2 | #206, the iPhone build tools | The simulator build, the TestFlight upload and the app checks; no game code | `main` |
| 3 | #377, the guard for the Apple keys | The upload takes the keys only from a protected place on GitHub; no game code | #206's branch now, `main` after #206 |
| 4 | #376, the privacy and support pages | Two public pages, which first need the store name, the contact email and the publisher's name | The launch branch now, `main` after #204 |
| 5 | #239, the first update, from `claude/first-update` | Small fixes gathered after the launch version froze | The launch branch now, `main` after #204 |

**Never press Update branch on #206**, even if GitHub insists: stop and tell Claude. The merge gives the same files
without it, and the button replaces the checked commit, `95ff4b5`, with a new one.

## Why a merge commit

`claude/first-update` starts from the launch version as it first froze, `27fabe0`, and has taken in its later fixes, up
to `87da314`. With a merge commit, those commits themselves land on `main`, so the first update's pull request then
shows only its own changes. A squash or rebase of #204 puts new copies of them on `main`, and the first update would
show the whole launch version again, and clash with it. #243 (Xcode 27, after the first update) is built on #206 in the
same way.

## The first update's pull request

- It is based on `claude/level1-moves-list-screen-reader`, the branch #204 comes from, so today it shows only the
  first update's own changes.
- GitHub does not move its base by itself here (the repository keeps merged branches). Once #204 is merged, open #239,
  press **Edit** beside its title, and choose `main` as the base, without merging it. Its changes stay the same. Its
  check does not run again: that takes a new commit.
- Fixes go into `claude/first-update` by their own pull requests, each after its own check. The branch's own pull
  request is the one that goes to `main`, once.
- Once #376 is in, #239 clashes with it in three files (`releaseChecks.ts`, `AboutStorePages.tsx`, `vite.config.ts`).
  Claude settles them on the branch and has the new commit checked before #239 is merged.

## When the first update goes

1. Merge #204, then #206 as it is, then #377. #377, #376 and #239 are drafts today: Claude points #377 and #376 at
   `main` and takes each of the three out of draft when its turn comes, so wait for that. #206 and #377 each show two
   red checks ("testflight" and "app build, privacy manifest, short play-through"); that is expected. Put no Apple key
   on GitHub before #377 is on `main`.
2. Merge #376 once Claude says it is ready and names its commit: by then the owner's details are in it, and its clash
   with #206 in `docs/ios-app.md` is settled. Then build version 1.0 from `main` and send it to Apple (the TestFlight
   workflow, run by hand). That build is the launch version, with those details filled in.
3. When Apple has accepted 1.0, release it in App Store Connect (**Release This Version**). Only then merge #239, once
   Claude has named its final commit. While 1.0 is in review `main` should stay what was sent: a fix for a refused 1.0
   would otherwise carry the first update with it.
4. The merge updates the website at once. The app gets the fixes only with a new version, for example 1.0.1 (App Store
   Connect takes no new 1.0 build once 1.0 is out). Claude raises the number, in #239 or in a small pull request of its
   own, since it stands in three files: `apps/mobile/ios/AppIdentity.xcconfig`, `apps/web/src/about/appInfo.ts` and the
   test `apps/web/src/about/identity.test.ts`. Once that is on `main`, make the same version in App Store Connect, paste
   the text of `docs/whats-new-first-update.md` into "What's New in This Version", run the upload again, choose the new
   build and submit it.

`docs/launch-steps.md` has the steps from joining Apple's program to Submit for Review. Use the copy that comes with
#377, not the older one from #206, which puts the Apple keys where a workflow on any branch could read them. It doesn't
mention #376: merge that before its step 10. And don't press **Update branch** on #206 even where it allows it.
`docs/ios-app.md` has the build and upload details.
