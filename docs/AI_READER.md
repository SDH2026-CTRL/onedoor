# The AI reader

OneDoor turns the owner's story into nine details. It has two readers.

- The keyword reader. It is built in, runs on the phone and needs no connection. It uses the patterns in the country file's `reader` section.
- The AI reader. It is optional. It asks Claude to fill the same nine details. It copes better with dialect, speech-to-text and stories the keywords miss.

No proxy is shipped in this repo. Without one, a public site uses the keyword reader only, and everything else still works.

## What happens when a story is read

1. The keyword reader runs first, at once. The page shows its answers.
2. If an AI reader is available, the page builds a prompt with `claudePrompt` in `engine.js` and sends it.
3. When the answer comes back, each value is checked against the allowed options (`validAnswers` in `engine.js`). Values that are not on the list are dropped.
4. Valid values overwrite the keyword reader's answers for those fields. Fields the AI left as `null` keep the keyword answer.
5. If the request fails, or the story changed while waiting, the keyword answers stay. The owner is not blocked.
6. The owner then checks and corrects the details. The owner's corrections are final.

## The prompt

`claudePrompt(country, fieldList, story)` builds one text prompt. It contains:

- The country name and the name of the disaster, from the country file.
- An instruction to reply with only one JSON object, to use the listed codes, to use `null` when the story does not say, and not to guess.
- The nine keys, each with its allowed codes and their labels in the current interface language.
- The story, cut to the first 4,000 characters.

The nine keys are `sector`, `disaster`, `need`, `amount`, `sales`, `years`, `collateral`, `bank` and `region`. `amount` and `sales` are band values from the country file.

## Where the AI reader comes from

**Inside Claude.** When the page runs inside Claude, it uses Claude directly through the page's own connection. No key and no setup are needed.

**On a public site.** Set `readerEndpoint` in `config.js` to the address of a small server-side function that you host:

```js
window.ONEDOOR_CONFIG = { country: 'jamaica', readerEndpoint: 'https://example.org/onedoor-reader' };
```

That function keeps the Anthropic API key secret on the server. The key must never be placed in `config.js` or anywhere else in this folder, because every file here is public.

If `readerEndpoint` is empty and the page is not inside Claude, only the keyword reader is used.

## The contract for your endpoint

Request, sent by the page:

- Method: `POST`
- Header: `Content-Type: application/json`
- Body: `{"prompt": "..."}` where the value is the text from `claudePrompt`.

Response, expected by the page:

- A success status (2xx). Any other status is treated as a failure and the keyword answers stay.
- A JSON body that is the object Claude wrote, and nothing around it. For the baker:

```json
{
  "sector": "food",
  "disaster": "yes",
  "need": "rebuild",
  "amount": "8",
  "sales": "10",
  "years": "5",
  "collateral": "no",
  "bank": "jn",
  "region": "St. Elizabeth"
}
```

Each value is a code as a string, or `null`. Numbers are accepted too, since the page turns values into strings before checking them. Unknown keys are ignored.

What your function has to do:

1. Accept the request above.
2. Send the prompt to Claude using your key, held on the server.
3. Take the JSON object out of Claude's reply and return it as the response body.
4. If the page is on a different address from the function, allow cross-origin requests from the page's address.

## Things to decide before you host one

- **Privacy.** With an AI reader, the story text leaves the phone and goes to your function and to Anthropic. Tell owners this. The footer says so: details are saved only on the phone, and a story read by Claude is sent to Claude.
- **Abuse.** The endpoint accepts any prompt. Limit it to your site's address, limit the request rate, and cap the prompt size. The page never sends more than about 4,000 characters of story plus the field list.
- **Logging.** Do not log stories unless you have a reason and have told owners.
- **Cost and speed.** The task is short. A small, fast Claude model is enough.
- **Weak signal.** The request may never return. That is fine: the keyword answers are already on screen.
