# Data formats

OneDoor uses two open formats. Both are plain JSON in UTF-8. Each carries a `schema` id so a partner can tell what it has received.

| Format | Schema id | Direction |
|---|---|---|
| Country file | `onedoor.country/v1` | A country or development bank publishes it. OneDoor reads it. |
| Application file | `onedoor.application/v1` | OneDoor writes it. The owner carries or sends it to a partner bank. |

There is no formal JSON Schema file yet. This page and `engine.js` are the reference.

## Country file: onedoor.country/v1

One file per country, at `countries/<id>.json`. It holds:

- Identity: `id`, `country`, `developmentBank`, `event`, `contentLanguage`, `speechLanguage`, `checked`.
- Money and place: `currency`, `regionLabel`, `regions`, `amountBands`, `salesBands`.
- Lenders: `lenders`, `genericLenders`.
- Programmes: `products` (loans and guarantees, each with a `when` rule, score and reasons) and `grants` (each with a `when` rule and a `status`).
- Help text: `relief`, `reliefWhen`, `papers`, `vouchNote`, `documents`, `documentsNote`.
- Examples and reading: `examples`, `reader`.
- `sources`.

`docs/ADD_A_COUNTRY.md` explains every key and the rule syntax.

## Application file: onedoor.application/v1

The "export" button saves this as `onedoor-application.json`. It is built by `exportApplication` in `engine.js`.

By design it holds no ID numbers, no account numbers and no contact details. There are no fields for them. Two things to know:

- `story` is the owner's own words. It holds whatever they typed or said.
- `vouchers` holds the names and roles of up to two people, as the owner typed them. It holds no phone numbers.

The file is a summary to start a conversation at the bank. It is not a submitted application.

### Fields

| Field | Type | Meaning |
|---|---|---|
| `schema` | string | Always `"onedoor.application/v1"`. |
| `createdAt` | string | When the file was made. ISO 8601, UTC. |
| `country` | string | The `id` of the country file used. |
| `language` | string | Interface language at export: `en`, `es`, `fr` or `ht`. |
| `story` | string | The owner's story as typed or spoken. Empty string if none. |
| `answers` | object | The nine details. Any of them can be `null` when not known. |
| `answers.sector` | string or null | One of `farm`, `fish`, `food`, `manu`, `distribution`, `tourism`, `education`, `health`, `creative`, `transport`, `other`. |
| `answers.disaster` | string or null | `yes` or `no`: hit by the country file's `event`. |
| `answers.need` | string or null | One of `rebuild`, `equipment`, `working`, `refinance`, `expand`, `energy`. |
| `answers.amountBand` | string or null | The `value` of a band in the country file's `amountBands`. It is a band, not an exact figure. |
| `answers.salesBand` | string or null | The `value` of a band in `salesBands`. Yearly sales. |
| `answers.yearsBand` | string or null | `0` (not started or under 1 year), `2` (1 to 3 years) or `5` (more than 3 years). |
| `answers.collateral` | string or null | `no`, `some` or `yes`. |
| `answers.bank` | string or null | A key from the country file's `lenders`. |
| `answers.region` | string or null | A name from the country file's `regions`. |
| `papers` | object | Paper `id` (from the country file's `papers`) to `have`, `lost` or `never`. Papers the owner did not mark are left out. |
| `vouchers` | array of strings | People who can vouch, as `"Name (role)"`. The role is in the interface language. Up to two. Empty if none. |
| `matches` | array | Loans and guarantees that matched, best first. |
| `matches[].id` | string | Product `id` in the country file. |
| `matches[].name` | string | Product name. |
| `matches[].type` | string | `loan` or `guarantee`. |
| `matches[].fit` | string | `strong` (score 70 or more) or `possible`. |
| `matches[].score` | number | The match score. |
| `grants` | array | Grants that matched, in country file order. |
| `grants[].id` | string | Grant `id` in the country file. |
| `grants[].name` | string | Grant name. |
| `grants[].status` | string | `check` (ask if open), `allocated` (already shared out) or `closed`. |

To read band values and ids, use the country file named in `country`. For Jamaica, `amountBand` `"8"` is the band "J$5 to J$10 million" and `salesBand` `"10"` is "Under J$15 million".

`fit` and `score` are OneDoor's ranking only. They are not a credit decision.

### Example: the baker

This is what the engine produces for the baker's story, with two papers lost and two people vouching.

```json
{
  "schema": "onedoor.application/v1",
  "createdAt": "2026-12-02T19:31:15.275Z",
  "country": "jamaica",
  "language": "en",
  "story": "Hurricane Melissa took the roof off my bakery in St. Elizabeth and destroyed my biggest oven. I have been baking for 9 years and sell about J$12 million a year. I bank with JN but I don't have a land title to put up. I think I need around J$6 million to fix the roof and replace the oven.",
  "answers": {
    "sector": "food",
    "disaster": "yes",
    "need": "rebuild",
    "amountBand": "8",
    "salesBand": "10",
    "yearsBand": "5",
    "collateral": "no",
    "bank": "jn",
    "region": "St. Elizabeth"
  },
  "papers": {
    "id": "have",
    "trn": "lost",
    "reg": "lost",
    "title": "never",
    "bank": "have"
  },
  "vouchers": [
    "Pastor Reid (Pastor or church leader)",
    "Mr Brown (Justice of the Peace)"
  ],
  "matches": [
    { "id": "m5", "name": "M5 Business Recovery Programme", "type": "loan", "fit": "strong", "score": 100 },
    { "id": "cef", "name": "DBJ loan guarantee (Credit Enhancement Facility)", "type": "guarantee", "fit": "strong", "score": 84 },
    { "id": "orbit", "name": "ORBIT Loan", "type": "loan", "fit": "strong", "score": 72 },
    { "id": "agribiz", "name": "Agribiz Loan", "type": "loan", "fit": "possible", "score": 55 },
    { "id": "sme", "name": "DBJ/MOF SME Loan", "type": "loan", "fit": "possible", "score": 52 }
  ],
  "grants": [
    { "id": "bluemahoe", "name": "Together We Rise grants", "status": "check" },
    { "id": "jmea", "name": "Hurricane Melissa MSME Recovery Grant Fund", "status": "check" },
    { "id": "jnf", "name": "ISupport Jamaica Fund", "status": "check" },
    { "id": "miic", "name": "MSME Restoration Grant", "status": "closed" },
    { "id": "private", "name": "Private Sector MSME Resilience Grant", "status": "closed" }
  ]
}
```

### Notes for partners

- Treat unknown fields as optional and ignore fields you do not know. Later versions will change the schema id.
- `papers` uses the country file's paper ids. In the Jamaica file, `id` is government ID, `trn` is the TRN card, `reg` is business registration, `title` is land title or lease, and `bank` is bank statements. The file records only whether the owner has each paper. It never holds the paper or its number.
- The file is not signed. A bank must check identity and details in its own way.
