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
