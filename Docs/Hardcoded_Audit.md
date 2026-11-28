# Hard-coded content audit

Produced by a read-only review of src/ (a quick pass, so counts are estimates). Status column is what this pass changed.

| Where | What | Approx. strings | Recommendation | Status |
| --- | --- | --- | --- | --- |
| src/data/asset-profiles.ts | Per-asset about text, stats, links (about 15 to 20 assets) | 150 to 250 | Move to a table or columns on assets | Not moved |
| src/data/help.ts | 4 topics, 4 articles, 17 sections | about 45 | Move to help tables | Not moved |
| src/data/legal.ts | Terms and privacy, with dates | about 25 | Move to a versioned legal table | Not moved (privacy text was edited in code earlier) |
| src/data/notifications.ts | Wording per signal event, group labels | about 25 | Move to notification templates | Not moved |
| Empty, error and not-found states across screens | about 20 title and body pairs | about 40 | Move to app_copy | **Moved: 33 of them** |
| Onboarding slides and setup step text | 3 slides plus step hints | about 20 | Move | **Moved: slides and step text (10)** |
| Markets and experience levels | Repeated about 7 times with different labels | about 45 | One markets table, use experience_levels | Not moved (markets); levels already in the database |
| Sheet subtitles and notification toggles | explanatory sentences | about 25 | Move to app_copy | **Moved: 20** |
| Notification type labels | toggle labels and captions | 10 to 16 | Move | **Moved: 3 captions** |
| Profile rows, auth forms, section headers, sort and interval labels, tab labels, accessibility labels | structural labels | 150 to 200 | Keep in code | Kept in code |
| src/data/market-scope.ts | keyword lists that tag news by market | about 40 | Tag in the backend later | Not moved |

Totals this pass: 80 strings rewritten and moved to app_copy (with bundled fallback). Roughly 300 to 400 strings from the list above are still in code.
Already served from the backend before this pass: assets, platforms, signals, news, alerts, lessons, experience levels, signal statistics.
