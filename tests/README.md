# Tests

Browser tests for the app. They exist because the site was once completely
dead — a syntax error meant no button worked — and nothing caught it.

## Running them

```sh
npx http-server -p 8099 -s ..      # serve the site from the repo root
node regress.mjs                   # calculator maths must not change
node flow.mjs                      # formula -> version -> batch -> bench -> notes
node migrate.mjs                   # old formula_<name> data must still load
node importexport.mjs              # CSV/JSON round-trip
```

Requires `npx playwright install chromium` once.

## What each one guards

| File | Guards |
|---|---|
| `regress.mjs` | Exact scaling numbers, division-by-zero and NaN guards, XSS, legacy formula loading |
| `flow.mjs` | Versions and diff, batch creation, bench mode, evaluations, the "next time" note resurfacing, library autocomplete, backup |
| `migrate.mjs` | Formulas saved by the original version migrate once, are not duplicated, and the original keys stay as backup. Also mobile overflow |
| `importexport.mjs` | CSV escaping round-trip, JSON export, Excel/PDF guidance, draft autosave |

If you change the maths, `regress.mjs` should fail — that is the point. Update
it deliberately, never to make it pass.
