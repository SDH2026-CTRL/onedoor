/* OneDoor settings for this deployment. Change the country here; nothing else needs editing.
   readerEndpoint is optional: a URL that accepts POST {"prompt": "..."} and returns the JSON object
   Claude wrote (see docs/AI_READER.md). Leave it empty and the built-in keyword reader is used. */
window.ONEDOOR_CONFIG = { country: 'jamaica', readerEndpoint: '', look: 'reef' };
