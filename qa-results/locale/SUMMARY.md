# Language and region check: details

14 December 2026. Launch branch `claude/level1-moves-list-screen-reader` at **7b571d7**, with a short rerun at **8ce25a9** (after #316 merged).

## 1. Code read (7b571d7)

- No `Intl`, `toLocaleString`/`toLocaleDateString`, `localeCompare`, `navigator.language(s)` or date-string parsing in `apps/`, `packages/` or `levels/`. `toUpperCase`/`toLowerCase` are used only on fixed English text and keys; they are not locale-sensitive in JavaScript.
- `apps/web/index.html` has `<html lang="en">` and no `dir`, so the page stays left-to-right whatever the device language. Every text is English and fixed; no number is formatted by the device's locale.
- Saves (`packages/engine/src/progress.ts`, `levelSave.ts`, `backup.ts`, `session.ts`): stars are plain numbers; the level save's `at` is a state key, not a time. The merge of the web copy and the app's copy compares stars and `YYYY-MM-DD` strings only.
- Rating request (`apps/web/src/rating.ts`): `dayOf` builds `YYYY-MM-DD` from `getFullYear/getMonth/getDate`, which are always Gregorian and in the device's own time zone, whatever its calendar setting; `daysFrom` reads those strings with `Date.UTC`. A Buddhist, Japanese or Islamic calendar cannot change them.
- Native iOS code (AppDelegate, SceneDelegate, GameViewController, RatingPlugin) reads no `Locale`. Info.plist has only the development region.
- Keyboard shortcuts (`apps/web/src/screens/PlayScreen.tsx`, the `keydown` handler): compare `e.key.toLowerCase()` with `z`, `y`, `r`, `h`, `escape`. A hardware keyboard in a Hebrew, Arabic, Russian, Thai or Greek layout gives another letter, so the shortcuts do nothing there. Buttons on screen still work. Found by reading only, not run. Added as item 23 of [the first-update list](/mnt/project-files/launch/first-update.md). Same code on `claude/first-update` at 5fe3ada.

## 2. Browser run (Chromium, Playwright, 852×393, touch)

Config `e2e/locale/playwright.config.ts` on branch `claude/locale-check-8Z2ug`: the repository's own play-through tests, each run with the browser's `locale` and `timezoneId` set. Chromium takes the `-u-ca-` and `-u-nu-` extensions, so the page's `Intl` really used those calendars and digits (shown by the probe below).

| Setting | Locale string | Time zone | Checks passed |
|---|---|---|---|
| Arabic, Saudi Arabia | ar-SA-u-ca-islamic-umalqura-nu-arab | Asia/Riyadh | 89 / 89 |
| Hebrew | he-IL | Asia/Jerusalem | 89 / 89 |
| German | de-DE | Europe/Berlin | 89 / 89 |
| Japanese, Japanese calendar | ja-JP-u-ca-japanese | Asia/Tokyo | 89 / 89 |
| Thai, Buddhist calendar, Thai digits | th-TH-u-ca-buddhist-nu-thai | Asia/Bangkok | 89 / 89 |
| Hindi, Devanagari digits | hi-IN-u-nu-deva | Asia/Kolkata | 89 / 89 |
| US English, UTC+14 | en-US | Pacific/Kiritimati | 89 / 89 |
| French, UTC−11 | fr-FR | Pacific/Pago_Pago | 89 / 89 |

712 passed, 0 failed, 0 flaky, no retries. The 89 per setting:
- `locale/locale.spec.ts` (1): probe. Records `navigator.language`, `Intl` options and sample formatted numbers and dates; expects `dir=ltr`, `lang=en`, "14 / 105" on the map, and no Arabic-Indic, Devanagari or Thai digits in the page or in saved progress. Example under Arabic: number "١٬٢٣٤٬٥٦٧٫٥", date "٥‏/٧‏/١٤٤٨ هـ"; under Thai: Thai digits, year 2569; under Japanese calendar: "R8/12/14". The game's page showed none of them.
- `tests/levels.spec.ts` (35): every level played to a three-star win; stars saved and the next level opened.
- `tests/keep-level-moves.spec.ts` (37): each level left half-played comes back with its moves after a reload.
- `tests/progress.spec.ts` (2), `tests/progress-backup.spec.ts` (5): stars and settings survive a reload; the app build's second copy restores them after web storage is wiped, and the newer copy wins.
- `tests/rating-prompt.spec.ts` (4): the app build asks once, on a later day, never on the first-win day; the website never asks.
- `tests/level-1-by-taps.spec.ts` (2): level 1 won by real taps.
- `tests/close-before-card.spec.ts` (3): a reload right after the winning move keeps the stars.

Runs: Arabic alone (18 min). The other seven in one run that stopped at the 2-hour limit of a background job after 613 passed and 0 failed; the French/Pago Pago tests it had not reached (level 35, progress, progress-backup, rating-prompt) were then run on their own: 12 passed (2 progress-backup tests ran twice).

Note on the rating test: it works out "days ago" in Node's own zone (UTC) while the page uses its own zone. It still passed at UTC+14 and UTC−11.

## 3. Unit tests under far time zones (Node, vitest)

`rating`, `backup`, `levelSave`, `closeAfterSave`, `fullStorage` tests: 93 / 93 each under TZ=Pacific/Kiritimati with LANG=ar_SA, TZ=Pacific/Pago_Pago with LANG=th_TH, and TZ=Asia/Kolkata with LANG=hi_IN.

## 4. iPhone simulator (iOS, iPhone 16e, WKWebView)

Branch `test/locale-sim-8Z2ug` (7b571d7 plus a test harness only: `.github/qa/`, `.github/workflows/qa-locale-sim.yml`), GitHub Actions run 49313547838, 14:55–15:34 UTC. Raw results and screenshots on `test/locale-sim-8Z2ug-out`. Device language and region set by `defaults write -g AppleLanguages/AppleLocale` and a reboot; time zone set on the host.

| Trial | Device setting | Time zone |
|---|---|---|
| ar | ar-SA, Islamic calendar, Arabic digits | Asia/Riyadh |
| he | he-IL | Asia/Jerusalem |
| th | th-TH, Buddhist calendar, Thai digits | Asia/Bangkok |
| ja | ja-JP, Japanese calendar | Pacific/Kiritimati |
| hi | hi-IN, Devanagari digits | Pacific/Pago_Pago |

Each trial: fresh install, first start, map, settings changed (music off), level 1 won (3 stars), level 2 left after 2 moves, app quit, app relaunched, then read back. All steps passed in all 5; no crash report. After relaunch each kept 3 stars on level 1, music off, and level 2 reopened with its 2 moves. The first-win day was saved as plain `YYYY-MM-DD` in the local day (2026-12-15 under UTC+14, 2026-12-14 elsewhere). WKWebView reported `navigator.language` ar, he-IL, th-TH, ja, hi-IN; the page stayed left-to-right with no foreign digits shown or saved. The map buttons outside the screen are the sideways list of later levels, the same in all trials and in English.

Screenshots: [Arabic, map after relaunch](/mnt/project-files/launch/locale-check-arabic-map.jpg), [Hebrew, level 2 reopened](/mnt/project-files/launch/locale-check-hebrew-reopened.jpg).

## 5. Rerun at 8ce25a9 (#316 merged)

#316 changes only pointer handling in `levels/15-slippery-pond/src/Scene.tsx` and `levels/18-log-jam/src/Scene.tsx` (a touch cut off before it ends makes no move) and adds tap tests. It has no locale, date, text-direction or keyboard code, and touches none of the code in section 1.

Rerun at 8ce25a9 under ar-SA (Islamic calendar, Arabic digits, Riyadh), th-TH (Buddhist calendar, Thai digits, Bangkok) and en-US at UTC+14 (Kiritimati); taps under ar-SA and Kiritimati. Config for taps: `e2e/taps/locale.config.ts` (raw-results branch).

| What | Checks passed |
|---|---|
| Levels 15 and 18 won with three stars, and left half-played then reloaded (3 settings) | 12 / 12 |
| Levels 15 and 18 won by real taps alone (2 settings) | 4 / 4 |
| #316's own tap tests and the cut-off touch test of every level that has one, level 15 arrow presses (2 settings) | 62 / 62 |

78 passed, 0 failed. Nothing found touches #316's change.

## 6. Not tried

- A real iPhone or iPad. Other iPhone sizes in the simulator.
- All 35 levels in the simulator (only levels 1 and 2 there; all 35 in the browser).
- Simulator time zone set inside the device rather than on the host machine.
- A hardware keyboard (the shortcut finding is from the code alone).
- Right-to-left text: the game has no translations, so nothing flips; not a fault today, but any future translation would need it.
