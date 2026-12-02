# OneDoor

## What it is

A baker in St. Elizabeth lost her roof and her biggest oven to Hurricane Melissa. A recovery programme exists through her own bank, and she has never heard of it. OneDoor is a financing finder: she tells her story once, and it names the programme and the partner to ask, in one sentence: "Go to JN Bank and ask for the M5 Business Recovery Programme."

OneDoor was built at the Claude Community Caribbean Impact Lab (Tech Beach Retreat with the Development Bank of Jamaica, 2 December 2026). The challenge was: "Build the digital front door to development finance. For DBJ first. For the Caribbean next."

## Try it

Run it locally:

```
cd onedoor
python3 -m http.server
```

Then open `http://localhost:8000` in a browser. Use `localhost`, not `127.0.0.1`: the offline copy is only switched on for `https` sites and `localhost`.

To publish, copy the folder to any static host, for example GitHub Pages. There is no build step and no server code.

## How it works

1. The owner tells their story once, by typing or speaking. Five example stories are built in.
2. A reader fills nine details: type of business, hit by the disaster or not, need, amount, yearly sales, years trading, collateral, bank, and region. Claude does this when it is available. A keyword reader does it otherwise, with no connection needed.
3. The owner checks and corrects the nine details.
4. The engine matches programmes from the country settings file and shows one "next step" sentence.
5. Below that it lists loans and guarantees, then grants with their real status. Several grants have closed, and the page says so.
6. It writes what to say at the bank and lists the papers to bring.
7. If papers were lost, the owner can name two people to vouch. The names go into the bank script.
8. The owner can listen to the plan, send it on WhatsApp, copy it, save it as text, or export an application file.

Helper mode: one person with a connection can help many neighbours. In helper mode nothing is saved on the phone.

## How it meets the five design rules

| Rule | How OneDoor meets it | Where in the repo |
|---|---|---|
| Rules as settings, not code | Programmes, grants, lenders, regions, currency, papers and reader keywords live in one JSON file per country. The engine names no programme, bank or currency. | `countries/jamaica.json`, `engine.js`, `config.js` |
| Many languages from day one | English, Spanish, French and Kreyòl interface text, chosen from the phone's language or the menu. A test checks that every language has every key. | `i18n/*.json`, `test/run.js` |
| Phone-first, works on a weak signal | One page, system fonts, no images, no libraries. A service worker keeps the last copy for offline use. The keyword reader and the matching run on the phone. | `index.html`, `sw.js`, `manifest.webmanifest`, `engine.js` |
| Open data formats | The country file and the exported application file are plain JSON with a schema id. | `docs/DATA_FORMAT.md`, `exportApplication` in `engine.js` |
| Open source | MIT licence. No dependencies. | `LICENSE` |

## Add your country

1. Copy `countries/jamaica.json` to `countries/<id>.json`.
2. Replace the contents with your programmes, grants, lenders, regions, currency and reader keywords. `docs/ADD_A_COUNTRY.md` explains every key and the rule syntax.
3. Set `country: '<id>'` in `config.js`.
4. Run the tests. Offline support needs no change: the country file is saved the first time it loads.

## Project layout

```
onedoor/
  index.html              The page: three screens (story, details, your door) and all styles
  app.js                  Wires the screens together; voice, saving, language switching
  engine.js               Matching, wording, story reader, export. Pure functions, no DOM
  config.js               Deployment settings: country and optional AI reader address
  sw.js                   Service worker: network first, saved copy when offline
  manifest.webmanifest    Lets the page be added to the phone's home screen
  artifact.html           A copy of the page prepared for running inside Claude
  countries/
    jamaica.json          Jamaica settings: programmes, grants, lenders, rules, reader keywords
  i18n/
    en.json               Interface text, English (the reference)
    es.json               Spanish
    fr.json               French
    ht.json               Kreyòl
  test/
    run.js                Tests for the engine and the language files
  docs/
    ADD_A_COUNTRY.md      How to write a country file
    DATA_FORMAT.md        The two open formats
    AI_READER.md          How story reading works and the proxy contract
  LICENSE                 MIT
```

## Screens, colours, news and resources

The app shows one thing per screen, like a slideshow, with Back and Next at the bottom. Three tabs sit in the header: Find money, News and Help. News and Help are filled from the country file (`news`, `newsLinks`, `resources`), so each country supplies its own. There are three colour looks, Reef (the default), Island and Sunrise, chosen with the selector in the header or `look` in `config.js`.

## The application as a PDF

On the last screen, "PDF" saves the whole application as a PDF file: the applicant, the nine details, their story, lost papers and who is vouching, the next step, matched programmes, what to say at the bank and papers to bring. It is made on the phone by `pdf.js`, a small PDF writer with no dependencies, so it works offline. Bank staff get the same PDF for any saved application from the staff screen.

## Saving applications to a database

The public site keeps everything on the person's phone. To receive applications, run the registry:

```
node server/server.js
```

It serves the same app with a "Save my application" step, gives each application an ID such as `OD-7K3M-9QTX` that the person can use to open and change it later, stores applications in a local SQLite database, and gives staff a screen at `/staff` with counts, statuses, a spreadsheet export and a QR code. See `docs/REGISTRY.md`.

## Tests

```
node test/run.js
```

No dependencies. Eight tests cover the five example stories, awkward stories, lost papers and vouching, the application file, and that every language has every key and placeholder.

## Limits

- This is a pilot. It is not an official DBJ service.
- It does not submit applications and it does not approve anything. The lender or grant-maker decides.
- Programme terms were read from public pages on 2 December 2026. They can change.
- Grant details came partly from news reports.
- The Spanish, French and Kreyòl interface text was machine-translated. It needs review by native speakers.
- Programme details stay in the language of the country that published them. For Jamaica that is English, in every interface language.
- Voice input depends on the browser. Where the browser has no speech recognition, the button is hidden.
- The optional AI reader needs a small server-side proxy. It is not included. See `docs/AI_READER.md`. Without it, the keyword reader is used. The keyword patterns for Jamaica are English.
- The monthly payment shown is an estimate from the published rate and term, rounded to the nearest 1,000.
- The owner's story, answers and paper status are saved in the browser's local storage on that phone, except in helper mode. If an AI reader is in use, the story text is sent to it.
- The service worker's offline list names `countries/jamaica.json`. A new country file must be added there by hand.

## Data sources

All read on 2 December 2026.

Programmes (Development Bank of Jamaica):

- M5 Business Recovery Programme: https://dbankjm.com/m5-recovery/
- ORBIT Loan: https://dbankjm.com/orbit/
- Loan guarantee (Credit Enhancement Facility): https://dbankjm.com/cef/
- Agribiz Loan, M5 Energy Loan, DBJ/MOF SME Loan: https://dbankjm.com/loan-products/
- Tool Loan: https://dbankjm.com/

Grants:

- Together We Rise grants (The Gleaner): https://jamaica-gleaner.com/article/news/20260924/grants-help-10-treasure-beach-businesses-reopen-after-melissa
- Hurricane Melissa MSME Recovery Grant Fund, JMEA (The Gleaner): https://jamaica-gleaner.com/article/news/20251223/jmea-launches-10-million-hurricane-melissa-recovery-grant
- Kingston Creative Resilience Fund (The Gleaner): https://jamaica-gleaner.com/article/news/20260130/resilience-fund-pays-out-creatives-affected-hurricane-melissa
- ISupport Jamaica Fund, JN Foundation (The Gleaner): https://jamaica-gleaner.com/article/news/20260825/growth-jobs-jn-foundation-supports-entrepreneurs-rebuilding-after-melissa
- Livelihoods Recovery cash grant (JIS): https://jis.gov.jm/1600-farmers-fishers-small-business-operators-to-receive-192-million-cash-grant/
- MSME Restoration Grant (Ministry of Industry, Investment and Commerce): https://melissabizrelief.miic.gov.jm/?page_id=199
- Private Sector MSME Resilience Grant (PSOJ): https://www.psoj.org/?p=11321

## Licence

MIT. See `LICENSE`.

## Credits

- Sign-up photo: "Content young black female model smiling in studio" by EVG Kowalievska, from Pexels (https://www.pexels.com/photo/content-young-black-female-model-smiling-in-studio-4171762/), cropped, used under the Pexels licence. It is not covered by this repo's MIT licence.
- Song (`assets/song.m4a`): a recording supplied by the OneDoor team. It is not covered by this repo's MIT licence.
