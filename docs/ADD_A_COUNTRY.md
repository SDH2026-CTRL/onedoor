# Add a country

One file holds everything that is specific to a country: `countries/<id>.json`. This guide explains how to write it. Use `countries/jamaica.json` as the model. Every claim below was checked against `engine.js` and `app.js`.

## Steps

1. Copy `countries/jamaica.json` to `countries/<id>.json`.
2. Edit the keys described below.
3. Set the country in `config.js` (see the last section).
4. Nothing else. Offline support saves the country file the first time it loads.
5. Run `node test/run.js`. Note that the tests load `jamaica.json`. Add cases for your own example stories.

## The nine answers

The engine works from nine answers about the owner. Rules in the country file test these keys.

| Key | Values | Set by |
|---|---|---|
| `sector` | `farm`, `fish`, `food`, `manu`, `distribution`, `tourism`, `education`, `health`, `creative`, `transport`, `other` | Fixed in `engine.js` |
| `disaster` | `yes`, `no` | Fixed |
| `need` | `rebuild`, `equipment`, `working`, `refinance`, `expand`, `energy` | Fixed in `engine.js` |
| `amount` | A `value` from `amountBands` | Country file |
| `sales` | A `value` from `salesBands` | Country file |
| `years` | `0` (under 1 year), `2` (1 to 3 years), `5` (more than 3 years) | Fixed |
| `collateral` | `no`, `some`, `yes` | Fixed |
| `bank` | A key from `lenders` | Country file |
| `region` | A name from `regions` | Country file |

All values are strings. An answer the owner has not given is "unknown".

## Top-level keys

| Key | Type | What it does |
|---|---|---|
| `schema` | string | Format id. Always `"onedoor.country/v1"`. The code does not check it. |
| `id` | string | Short country id. Should match the file name. Written into exported application files as `country`. |
| `country` | string | Country name. Used in the AI reader prompt. |
| `developmentBank` | string | Name of the development bank, as it reads in a sentence. Shown in the pilot notice in the footer. |
| `event` | string | Name of the disaster. Used in the "were you hit by ..." question, the opening line, the bank script and the AI reader prompt. |
| `contentLanguage` | string | Language code of the programme text in this file. For information only. The code does not read it. |
| `speechLanguage` | string | Speech code (for example `en-JM`) for voice input and reading aloud when the interface is English. |
| `checked` | string | Date the terms were last checked. Shown in the footer and above the grants. |
| `currency` | object | `symbol` (shown before amounts), `unit` (how many currency units one band unit is, for example `1000000`), `unitWord` (for example `"million"`), `regex` (lower-case pattern that matches the currency sign in a story, for example `"j?\\$"`). |
| `regionLabel` | string | Label for the region question, for example `"Parish"`. |
| `regions` | array of strings | Region names. They are the options for the region question and the values of the `region` answer. |
| `amountBands` | array | Options for "how much do you need". See "Bands". |
| `salesBands` | array | Options for yearly sales. See "Bands". |
| `lenders` | object | Key to display name. These are the options for the "bank" question. Product `lenders` lists use these keys. |
| `genericLenders` | array of keys | Lender keys that are not a named bank, such as "credit union" or "no bank account". They are never named in advice as "your bank". |
| `products` | array | Loans and guarantees. See "Products". |
| `grants` | array | Grants. See "Grants". |
| `relief` | string | A short tip shown before the loans, for example to ask the current lender for a payment break. |
| `reliefWhen` | rule object | When to show `relief`. It is also always shown when `need` is `refinance`. |
| `papers` | array | Papers the owner may have lost. See "Papers and documents". |
| `vouchNote` | string | Text shown with the vouching boxes. |
| `documents` | array | The "papers to bring" list. See "Papers and documents". |
| `documentsNote` | string | Text shown under the papers to bring. |
| `examples` | array | Example stories: `label` (button text) and `story`. The first one is loaded when the page opens with nothing saved. |
| `reader` | object | Keyword patterns for reading a story without AI. See "Reader patterns". |
| `sources` | array of `[name, url]` | Source links shown in the footer. |

One lender key is special: if the owner's `bank` answer is `none`, the advice says they will need to open an account with a named lender. Keep a `none` key if you want that sentence.

## Rule syntax

A `when` object maps answer keys to rules. All keys must pass. A missing or empty `when` always passes.

| Rule form | Passes when | If the answer is unknown |
|---|---|---|
| `"x"` (string) | The answer equals `"x"` | Fails |
| `["x", "y"]` (array) | The answer is one of the items | Fails |
| `{ "in": [...] }` | The answer is in the list | Fails, unless `unknownOk` is true |
| `{ "notIn": [...] }` | The answer is not in the list | Same |
| `{ "not": "x" }` | The answer is not `"x"` | Same |
| `{ "max": n }` | The answer, as a number, is at most `n` | Same |
| `{ "min": n }` | The answer, as a number, is at least `n` | Same |
| `"unknownOk": true` | Added to an object rule | The rule passes |

An object rule can combine several of `in`, `notIn`, `not`, `max` and `min`. All must hold. `max` and `min` compare against the band `value`, so use them with `amount` and `sales`.

Take care with `notIn` and `not`: without `unknownOk`, they fail when the owner has not answered.

### Worked example 1: ORBIT Loan

```json
"when": {
  "sales": { "max": 425, "unknownOk": true },
  "sector": ["farm", "fish", "food", "manu", "health", "creative"],
  "need": ["equipment", "expand", "energy", "rebuild"]
}
```

The loan is shown when all three hold:

- Sales are in a band whose value is 425 or less, or sales are not known yet.
- The sector is one of the six listed. An unknown sector fails.
- The need is one of the four listed. An unknown need fails.

The baker has sales `10`, sector `food` and need `rebuild`, so ORBIT is shown. The top sales band has value `500`, so it is excluded.

### Worked example 2: MSME Restoration Grant

```json
"when": {
  "disaster": "yes",
  "sales": { "max": 50, "unknownOk": true },
  "region": {
    "in": ["St. Elizabeth", "Westmoreland", "St. James", "Hanover", "Manchester", "St. Ann", "Trelawny"],
    "unknownOk": true
  }
}
```

The grant is shown when the owner was hit by the disaster, sales are in the `10` or `50` band or unknown, and the region is one of the seven parishes or unknown. An owner who has not said whether the disaster hit them does not see it, because a string rule fails on unknown.

## Products

Each item in `products` is a loan or a guarantee.

| Key | What it does |
|---|---|
| `id` | Short id. Written into the application file. |
| `type` | `"loan"` or `"guarantee"`. A guarantee is never used for the "next step" sentence. It is added to the bank script as an extra request. |
| `name` | Programme name. Used in the next step sentence and the bank script. |
| `kind` | One line describing the kind of product. |
| `terms` | Array of `[label, value]` pairs shown on the card and in the saved plan. Text only. |
| `cap` | Largest amount, in band units. Optional. |
| `rate`, `years` | Yearly interest rate in percent and term in years. Optional. If both are set and the amount is known, the card shows an estimated monthly payment on the amount, or on `cap` if the amount is higher. |
| `lenders` | Array of lender keys that are named for this product. Use `[]` if none are named. |
| `url` | Source link shown on the card. |
| `what` | One or two sentences on what it is. |
| `when` | Rule object. The product is shown only if it passes. |
| `score`, `adjust`, `why`, `caution` | See below. |

### How score, adjust, why and caution work

- `score` is the starting score. If it is missing, 50 is used.
- `adjust` is a list of `{ "when": {...}, "add": n }`. Each item whose `when` passes adds `n` to the score. `n` can be negative.
- If the product has a `cap` and the owner's amount is above it, 15 is taken off, and the card adds a note that the amount is over the limit. The product is still shown.
- Products are sorted by score, highest first. A score of 70 or more is labelled "Strong match". Below 70 is labelled "Worth asking".
- The first non-guarantee product in that order gives the "next step" sentence. If the owner's bank is in its `lenders` list, the sentence is "Go to {bank} and ask for the {product}." If other lenders are named, it lists them. If none are named, it says to ask the owner's bank or credit union.
- `why` is a list of `{ "text": "...", "when": {...} }`. Each item whose `when` passes is shown as a reason. Leave out `when` to always show it.
- `caution` has the same shape. Passing items are shown as "good to know" warnings.

Example from the M5 programme: `score` is 100, and one `adjust` item takes 12 off when the sector is not one of the six priority sectors. A baker (`food`) keeps 100. A clothing store (`distribution`) keeps 100. A taxi operator (`transport`) gets 88.

## Grants

Each item in `grants` has `id`, `name`, `from` (who gives it), `what`, `how` (what the owner should do), `url`, `source` (short source name shown on the link) and `when`.

`status` is one of:

| Status | Shown as (English) |
|---|---|
| `check` | Ask if open |
| `allocated` | Already shared out |
| `closed` | Closed, followed by the `closed` date. Set `closed` to the date as text. |

Grants are not scored. Every grant whose `when` passes is shown, in file order, with its status. Closed grants are listed on purpose so the owner can ask about the next round. If no loan matches, the next step sentence names the first matching grant with status `check`, or the first matching grant.

## Bands

`amountBands` and `salesBands` are ordered lists, smallest first. Each band has:

- `value`: a string holding a typical figure for the band, in band units. With `currency.unit` set to 1000000, `"8"` means about 8 million. This is the value stored as the answer and tested by `max`, `min` and `cap`.
- `label`: the text the owner sees.
- `upTo`: the upper edge of the band, in band units. Optional. Leave it out on the last band.

The keyword reader turns a figure in the story into a band:

- It picks the first band where the figure is below `upTo`. The test is strictly "less than".
- If no band matches, it picks the last band.
- If no band in the list has `upTo`, it splits at the midpoint between neighbouring `value`s.

Because the test is strict, an edge figure goes to the higher band. Jamaica sets `"upTo": 30.0001` on the "J$10 to J$30 million" band so that exactly J$30 million stays in that band, in line with the J$30M product cap.

Choose `value`s so that rules read naturally. For example `"max": 10` on `amount` includes the bands `0.4`, `3` and `8` and excludes `20`.

## Papers and documents

`papers` lists papers the owner marks as "have", "lost" or "never had".

| Key | What it does |
|---|---|
| `id` | Short id. |
| `label` | Name shown in the list. |
| `spoken` | Name used inside the bank script. Falls back to `label`. |
| `replace` | Where to get a new copy. Shown when the paper is lost. |
| `never` | Optional. Shown instead of `replace` when the owner never had the paper. |

`documents` is the "papers to bring" list. Each item has `text` and may have:

- `unlessMissing`: a paper id. The item is left out if that paper is lost or never had.
- `ifAnyMissing`: `true`. The item is shown only if at least one paper is lost or never had. Jamaica uses it for the signed notes from people who vouch.
- `when`: a rule object, as above.

## Reader patterns

The `reader` object lets the page read a story with no AI and no connection. Patterns are JavaScript regular expressions, written as JSON strings. They are tested against the lower-cased story, so write them in lower case. Write them in the languages your owners use.

| Key | Shape | How it is used |
|---|---|---|
| `comment` | string | Ignored. |
| `sector` | array of `[sectorCode, pattern]` | The first row that matches sets `sector`. Order matters. |
| `disasterNo` | pattern | Checked first. If it matches, `disaster` is `no`. |
| `disasterYes` | pattern | Checked only if `disasterNo` did not match. If it matches, `disaster` is `yes`. |
| `need` | array of `[needCode, pattern]` or `[needCode, pattern, "disaster"]` | The first row that matches sets `need`. A row marked `"disaster"` is skipped unless `disaster` is `yes`. |
| `bank` | array of `[lenderKey, pattern]` | The first row that matches sets `bank`. |
| `collateralNo` | pattern | If it matches, `collateral` is `no`. The reader never sets `some` or `yes`. |
| `salesContext` | pattern | Words that mark a figure as yearly sales and not the amount needed. |

Some reading is fixed in `engine.js` and does not come from the file:

- Region: the story is searched for each name in `regions`, lower-cased. "St. " also matches when written "St ".
- Years: the first number followed by "year" or "years", unless followed by " old". Under 1 gives `0`, 1 to 3 gives `2`, more gives `5`. These words are English.
- Money: a figure after the `currency.regex` sign, or a bare figure followed by "million", "mil" or "thousand". The suffixes "m" and "k" also work after the sign. A figure is treated as sales if `salesContext` matches the text just before it in the same sentence or just after it. The first sales figure sets `sales`. The first other figure sets `amount`. The unit words are English.

When an AI reader is available, the keyword reader still runs first. The AI answer then overwrites the fields it filled. See `AI_READER.md`.

## Text in other languages

The interface text is in `i18n/<lang>.json`. Programme text in the country file (names, `what`, `why`, `caution`, `how`, `documents`, notes) is shown as written, in every interface language. Write it in the language your country publishes in.

## Switch country in config.js

`config.js` holds one line:

```js
window.ONEDOOR_CONFIG = { country: 'jamaica', readerEndpoint: '' };
```

Change `country` to your `<id>`. The page then loads `countries/<id>.json`. If `country` is empty, `jamaica` is used.
