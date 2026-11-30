# UI refinement (item 10)

Rule followed: no element was moved, added, removed or reordered. Only spacing, sizes, alignment, text wrapping and type values changed.
Exceptions are listed at the bottom, and every one of them was asked for in another item.

## What changed

| Where | What was wrong | What changed |
| --- | --- | --- |
| Spacing tokens (`src/theme/tokens.ts`) | The scale had a 20 step (`xl`) that is not on the 4, 8, 12, 16, 24, 32, 40 scale. | Removed `xl`, added `huge` (40). The 18 places that used `xl` now use 24. |
| Type scale | Line heights off the 1.4 to 1.5 body and 1.2 to 1.3 headline rules: article body 26 (1.63), footnote 20 (1.54), caption 16 (1.33), headline 24 (1.41). | Article body 24, footnote 19, caption 18, headline 22. |
| Reading width | Long text ran the full width on wide screens. | New `readingWidth` tokens (body 340, headline 300). Article body is capped at 340. Onboarding headline 300, body 340. Empty-state text 300. |
| Short centred text and sheet subtitles | Last line could be a single word. | `balanced` option on `AppText`: Android `textBreakStrategy="balanced"`, plus a non-breaking space before the last word for strings under 120 characters. Used on onboarding, empty states and sheet subtitles. |
| Onboarding pager | Dots almost touched the button, text height changed between slides. | Fixed gaps on every slide: headline to body 12, body to dots 32, dots to button 24, button to bottom at least 24. Space is reserved for a two-line headline and a three-line body so nothing jumps. Body text raised from 13 to 15 so it is readable. |
| Card titles and summaries | News headline could run to 3 lines. | News headline 2 lines, news summary 4 lines with an ellipsis on list cards. Lesson titles were already 2 lines. |

## Screens I walked through on the emulator (Pixel 9 Pro, Android 17)

Default size (about 426 x 952): onboarding slides 1 to 3, sign-in, Home, Signals, Watchlist, Explore News, Explore Learn, sign-out sheet, notification permission sheet.
Small iPhone size (375 x 667): onboarding.
Small Android size (360 x 640): onboarding.
Small iPhone size at font scale 1.3: onboarding.
Screenshots are in `Docs/ui-refinement/` (names start with `after-`). Two `before-` images exist (onboarding slide 1 and Home at the default size); other "before" shots were not kept because the old build cannot run beside the new one in this session.

## Not done, and why

- A large iPhone size (430 x 932) was approximated by the default emulator size (about 426 x 952). No iOS device or simulator was available.
- Signed-in screens (Home, Signals, Watchlist, Explore, sheets) were only captured at the default size and not at the small sizes or at font scale 1.3.
- Stats, Profile, Asset, Signal detail, article and lesson detail were not re-photographed after the type changes.
- Not audited: card padding, card radius and row heights across every screen; icon sizes and icon gaps; pill and button heights; tabular figures on every number; the 4.5:1 contrast check in dark mode. These need a screen-by-screen pass.
- Off-scale numbers: the spacing tokens are on scale. A scan found 3 literal spacing numbers in styles (`0`, `10`, `241`); widths and heights were not scanned.
- Test at font scale 1.3 was done on the onboarding screen only.

## Layout changes I did make (each asked for elsewhere)

- News card (item 6): image on top, then source and time, headline, summary, link to the publisher. This replaced the old side-by-side card.
- Sign-up (item 3): one line saying the terms are accepted and that this is not financial advice.
- Lesson card (item 5): the level pill is gone. A short line was added under the title.
- Signals and Add assets (item 4): the filter pills are hidden when the person has one market.

## Round 2 (branch polish/copy-and-design)

How it was checked: `scripts/ui-walk.sh` sets the emulator to four screen sizes and two font scales and saves a screenshot of each signed-out
screen to `Docs/ui-refinement/after/`. The emulator is Android only. The two "iPhone" sizes use an iPhone SE and an iPhone 15 Pro Max
width and height in points, so they show how the layout behaves at those sizes; they are not iOS renderings.

| Size | Pixels | Density |
| --- | --- | --- |
| Android small | 720 x 1280 | 320 |
| Android large | 1280 x 2856 | 480 |
| iPhone small (SE) | 750 x 1334 | 320 |
| iPhone large (15 Pro Max) | 1290 x 2796 | 450 |

Each size at font scale 1.0 and 1.3, for onboarding, sign up, sign in, forgot password, terms and privacy: 48 screenshots.

| Screen | Result | What changed |
| --- | --- | --- |
| Onboarding | Looked at: Android large at 1.0, Android small at 1.3. | Page dots are left-aligned with the text, as in Figma. Body to dots 12, dots to button 24. No empty lines are reserved under short body text. Wording is the Figma wording. At 1.3 the body takes three lines and still fits. |
| Sign up | Looked at: Android small at 1.3. | Nothing cut off: the content scrolls and the footer sits below it. The social buttons are below the fold at that size and are reached by scrolling. "Sign in" link is white with an underline. |
| Sign in | Looked at: iPhone small at 1.3. | The two links under the button ("Forgot password?", "Create account") showed one word each. Fixed in `text-link.tsx`: the link fills the row and centres its text, so it wraps. Not yet confirmed on screen (see below). |
| Forgot password, Terms, Privacy | Captured at all sizes, not yet looked at one by one. | None. |

## Found and not fixed
- The lime square at the top of sign up and sign in shows no glyph inside it at the small sizes. It shows at Android large. It may be the image not reloading after the emulator changes density; needs a look on a real device.
- The violet glow image `src/assets/glow/hero-violet.png` is purple-tinted. It is your asset, so it was only reported.

## Not done in this round
- Signed-in screens (Home, Signals, signal detail, Watchlist, Stats, Explore, News, Learn, Search, Profile and its sheets, Help, empty and error states) at the four sizes and at font scale 1.3. They need a signed-in account on the emulator. The earlier round has Android large screenshots of Home, Explore, News and Learn.
- iOS: no simulator on Windows, so nothing was checked on iOS rendering.
- The link fix in `text-link.tsx` was not checked on screen: the emulator display went black after the change and did not recover before the end of the round.
