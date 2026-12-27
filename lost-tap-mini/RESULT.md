# The lost first touch on "Let's go!": what the trials say

1. **Ordinary use, launch version, nothing forced, Mac not overloaded: 0 of 53 first touches lost.** With none lost, the true share is under 5 % (95 % sure) in a simulator. It does not prove real iPhones safe: a simulator, as far as we know, never ends the graphics process to free memory.
   On returns with the Mac overloaded: 0 of 5 lost. These do not decide.
   The picture was lost by itself on 0 of 59 ordinary returns; the message came on 0.
2. **Forced: launch version 24 of 59 lost, mended build 0 of 0 lost.** Only touches that met the message count for the comparison (it was there, or came or went within 0.5 s): 24 of 28 against 0 of 0. One of the builds has no counted trials.
3. Left while loading, as-it-is: 0 of 3 lost; level closed 0, moves lost 0; the loading took 3, 2, 3 s on screen; the message came in 3. In 0 more it was already in plain sight on the return, so the finger pressed the message itself. Lead decides on this.

| Device, build | What happened | Counted | Worked | Lost | Level closed | Moves lost | Left out | Message came |
|---|---|---|---|---|---|---|---|---|
| mini-as-it-is, as-it-is | Home Screen and back (`back`) | 29 | 29 | 0 | 0 | 0 | 1 | never |
| mini-as-it-is, as-it-is | another app and back (`other`) | 29 | 29 | 0 | 0 | 0 | 1 | never |
| mini-as-it-is, as-it-is | left while the level was loading (`loading`) | 3 | 3 | 0 | 0 | 0 | 7 | 3 x no scene in 30 s, part of them away |
| mini-as-it-is, as-it-is | graphics process ended while away (`away-ended`) | 10 | 10 | 0 | 0 | 0 | 0 | 3 x picture lost |
| mini-as-it-is, as-it-is | graphics process ended, card up (`helper`) | 11 | 9 | 2 | 0 | 0 | 1 | 5 x picture lost |
| mini-as-it-is, as-it-is | dropped by the page, touched before the message (`page-before`) | 12 | 3 | 9 | 0 | 0 | 0 | 11 x picture lost |
| mini-as-it-is, as-it-is | dropped by the page, touched as the message comes (`page-comes`) | 16 | 3 | 13 | 0 | 0 | 0 | 16 x picture lost |
| mini-as-it-is, as-it-is | dropped by the page, touched as the message goes (`page-gone`) | 10 | 10 | 0 | 0 | 0 | 4 | 10 x picture lost |

## Every lost touch

- mini-as-it-is #44 `helper`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #50 `helper`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #54 `page-comes`, level 3: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #59 `page-before`, level 22: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #62 `page-before`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #63 `page-comes`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #65 `page-before`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #66 `page-comes`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #68 `page-before`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #69 `page-comes`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #72 `page-comes`, level 3: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #74 `page-before`, level 3: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #77 `page-before`, level 22: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #78 `page-comes`, level 22: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #80 `page-before`, level 22: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #81 `page-comes`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #83 `page-before`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #84 `page-comes`, level 20: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #86 `page-before`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #87 `page-comes`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #89 `page-comes`, level 24: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #91 `page-comes`, level 3: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #93 `page-comes`, level 3: the message took it: nothing happened; a second touch worked. Message: picture lost. 
- mini-as-it-is #94 `page-comes`, level 3: the message took it: nothing happened; a second touch worked. Message: picture lost. 

## Left out, and why

- the page never went away: 1 (mini-as-it-is #2 other)
- trial stopped: simctl launch: Error: Command failed: xcrun simctl launch 723A307F-37EE-4637-973A-084BA750B261 com.example.riddlegames
 : 1 (mini-as-it-is #5 back)
- trial stopped: no answer in 150 s: a script in the page: 1 (mini-as-it-is #51 helper)
- the message was in plain sight: the finger pressed the message: 4 (mini-as-it-is #55 page-gone, mini-as-it-is #58 page-gone, mini-as-it-is #73 page-gone, mini-as-it-is #92 page-gone)
- the scene was drawn before the app was left: 7 (mini-as-it-is #125 loading, mini-as-it-is #126 loading, mini-as-it-is #127 loading, mini-as-it-is #128 loading, mini-as-it-is #129 loading, mini-as-it-is #130 loading, mini-as-it-is #133 loading)

## How it ran

- mini-as-it-is: finger on an ordinary return, after the page was shown (shortest / middle / longest): 1.0 / 2.4 / 9.4 s; the page's longest standstill then: 0.0 / 0.0 / 0.9 s; load of the Mac 26 to 425.
  Graphics process ended in 21 of 21 tries.
