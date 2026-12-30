# The About and settings screen

The cog on the level map opens it (`#/about`). It holds what Apple and the open-source licences ask to be inside
the app, and the player's own controls:

| Page | What is on it | Source |
| --- | --- | --- |
| Settings | Sound, Music and HD graphics switches; Reset progress, with a confirm step | `apps/web/src/screens/AboutScreen.tsx` |
| Privacy | The privacy policy, as text | `apps/web/src/about/privacyPolicy.ts` |
| Contact | The contact address (the screen's one link out) | `apps/web/src/about/appInfo.ts` |
| Credits | Every open-source library and font that ships, and each licence in full | `apps/web/src/about/notices.ts`, `licenceTexts.ts` |

Everything is text inside the bundle. The screen reads no file and makes no network request.

## Two builds, two screens

| | Website build (`pnpm build`) | App build (`pnpm build:app`) |
| --- | --- | --- |
| Pages | Settings, Credits | Settings, Privacy, Contact, Credits |
| Name shown | Riddle Games (`WEBSITE_NAME`) | the working name (`APP_NAME`) |

Every merge to main publishes the website build at once. The privacy policy and the contact line are not public
until the owner has read and published them, and the working name is not chosen yet, so the website build shows
none of the three in the game, and **the game holds none of them in its files**: no tab, no address and no pointer
in the game leads to the two pages, and their text is in none of the game's files in `apps/web/dist`. The app needs
both pages, since Apple asks for them. The one exception is the website's two public pages, `privacy/` and
`support/`, below: plain pages beside the game, which the App Store listing links to.

`apps/web/src/about/shown.ts` is the one place that decides what the game's screen shows. The two app-only pages live in
`apps/web/src/screens/AboutStorePages.tsx`, drawn behind `APP_SHELL`, so the bundler drops them from the website.
To put the pages in the website's game one day, change `shown.ts` and the `APP_SHELL &&` lines in `AboutScreen.tsx`; the
build check below will then need the same change, on purpose.

## The public privacy and support pages

The App Store asks for a Privacy Policy URL and a Support URL. The website build writes two plain pages for them,
beside the game:

| Page | Address | Says |
| --- | --- | --- |
| `privacy/index.html` | https://litalmashiach-hub.github.io/riddle-games/privacy/ | the app's Privacy page, word for word |
| `support/index.html` | https://litalmashiach-hub.github.io/riddle-games/support/ | the app's Contact page, word for word: one email link and the address. Then the quick answers |

They are drawn by `apps/web/src/about/publicPages.ts` from the same text as the app's pages: `privacyPolicy.ts` for
the policy and `contact.ts` for the contact page, both filled from `appInfo.ts`. So the name, the contact email, the
publisher and the policy's date are set in one place, and the app and the website can never say different things.
The pages hold no script and fetch nothing from elsewhere; each links to the other. The game itself does not link to
them, and the offline service worker leaves them to the network: only the game's own page is kept for offline play
(`apps/web/src/pwa/sw-template.js`).

**The quick answers** are on the support page alone, below the contact, which stays first: a few short answers to what
players ask most, in `apps/web/src/about/quickAnswers.ts`. The app's Contact page does not have them, and neither build
of the game holds them, so changing one changes nothing in the app. Players of the app and of the website both read
that page, and it stays up while the app gets new versions. So each answer must be true of both, and of every version
that players may still have: name no version, fault or fix, and promise nothing. When a button named there
(Hint, Undo, the rules' i, the speaker, HD, the cog, Settings, Reset progress) changes its name, look or place, or the
way moves and stars are kept changes, in Endless Jugs too, check the answers.

While the contact email, the publisher's name or the policy's date is still a placeholder, the pages say so, as the
app's pages do ("The contact address will be here before the game is released."). Such a page must never go public, so
the build that publishes the website, in `.github/workflows/pages.yml`, runs with `PUBLISH=1` and **refuses while one
of them is a placeholder**: a merge to main then publishes nothing, and the website stays as it was. Any other build
(`pnpm build`, the repository's checks) only warns. The pages also carry the app's name (`APP_NAME`), so they should
go public only once the store name is the owner's final pick.

Every build checks itself (`apps/web/releaseChecks.ts`, with the words to look for in `APP_ONLY_WORDS` of
`appInfo.ts`): a website build that holds a sentence of the policy, the contact line or the working name fails,
and so does an app build that has lost one of them. The policy is searched for whole: `policyPhrases()` in
`privacyPolicy.ts` gives runs of words from every one of its sentences, so a sentence added there is covered at once.

The policy's wording is the launch policy's, word for word. The public page of the policy must say the same, and
what it says of the game (no connection, two saved things, what Reset progress removes and keeps, the Contact
page's email link) must stay true of the code: change the two together.

## The one place for the name and the contact

`apps/web/src/about/appInfo.ts` holds the game's name, its version, the contact email, the publisher's name and the
privacy policy's date. The screen and the policy read them from there. (The name under the home-screen icon and the
bundle identifier are in `apps/mobile/ios/AppIdentity.xcconfig`; the title on the level map is still written in
`LevelMap.tsx`.)

The contact email, the publisher's name and the policy's date are **placeholders** (`null`) until the owner gives
them. Meanwhile the screen leaves those lines out.

A value that only stands in for one counts as a placeholder too: an example address (`@example.com`, `todo@…`),
a publisher's name such as "TODO", "TBD", "TBA", "placeholder" or "[[PUBLISHER]]", and a date that is not a real
day written out like "1 December 2026" (or "December 1, 2026"). The release check and the website's publishing
check below both refuse them.

## The release check

A store build must not ship with a placeholder. Build and test a release with `RELEASE=1`:

```sh
RELEASE=1 pnpm test        # fails, and names each placeholder that is left
RELEASE=1 pnpm ios:sync    # the build itself refuses, with the same list
```

`RELEASE` unset, empty, `0` or `false` leaves the check off; any other value turns it on. Without it the same test passes and prints the list as a warning, and the build warns, so everyday work
and the repository's checks stay green. The check is `releaseBlockers()` in `appInfo.ts`; the test is
`appInfo.test.ts`; the build step is `apps/web/releaseChecks.ts`.

The website's publishing build has a check of its own, `PUBLISH=1`, on the values its public pages show (the
contact email, the publisher's name, the policy's date, the name and the version): see the section above.

## The open-source notices

`notices.ts` lists each work with its copyright line and licence. Every build compares that list with the packages
that really end up in the built files (code that survived tree-shaking, stylesheets and fonts) and **fails, naming
the package, if one has no notice**. So after adding or updating a dependency: build, and add what the build names.

Capacitor's JavaScript and its haptics plugin are in the app build alone (the website build drops them), so it is
the app build's comparison that names them: run `pnpm build:app` too.

Three entries are not found by that comparison and are kept by hand: Tailwind CSS (its style reset is written into
the stylesheet), and Capacitor's native side with its Cordova layer (linked into the iPhone and iPad app by Xcode).
The haptics plugin's native side is two Swift files of the same package as its JavaScript, under the same notice.

The licence texts in `licenceTexts.ts` are copied word for word from the licence files of the installed packages.

## Tests

`e2e/tests/about.spec.ts` (run with `pnpm test:e2e`, which builds both builds) runs against **both**: the
`iphone-*` projects open the website build and expect two pages and the website's name; the `app-iphone-*` projects
open the app build and expect all four pages and the working name. The level play-throughs run against the website
build only, as before. One test reads the built files of both builds for the policy, the contact line and the
working name, in the game's files and the public pages apart. `apps/web/src/about/shown.test.ts` (in `pnpm test`)
loads `shown.ts` in each build's mode.

The public pages: `apps/web/src/about/publicPages.test.ts` (in `pnpm test`) checks that the privacy page holds every
sentence of the app's policy and the support page the Contact page's words and email link, as the code stands and with
every value filled in, under either name, and that the quick answers come after the contact; `quickAnswers.test.ts`
beside it keeps them few, short and free of versions. `e2e/tests/public-pages.spec.ts` opens both built pages at the
iPhone sizes, the quick answers at the largest text too, and checks that no file of the game holds those answers. It
also opens the game with no network after a visit to the policy, under the real offline worker: the game must come up,
not the policy. `apps/web/src/pwa/sw.test.ts` runs the worker's own code on the same case.

What the tests cover: the screen opens from the map and leads back; every section of that build
is there; nothing overflows at three sideways iPhone sizes, an upright phone and an iPad both ways up; reset clears
the stars after the confirm and not before, and leaves the settings; the switches work; no link out but the contact; the confirm card is solid, and keeping the stars is its gold button.
