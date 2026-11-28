# W14.2 review corrections

Status: current
Owner: docs/reviews/

## 1. Incremental local writes

The real-store test `becomes and stays ready with 5000 real sessions and a foreign save every 50 ticks` failed before the fix: a save every 50 ticks kept the picker in its building state. Local notifications now carry the changed ID. Only that entry is reclassified immediately and its text/FTS matches refreshed; other texts and query hits remain cached. An unrelated write neither clears answers nor changes a ready build back to searching. The test also verifies immediate exclusion after an incognito transition, and a newly matching FTS row outside the prepared-text cap. Unknown-ID/close and external-connection changes still discard the whole cache. All 150 rail/store tests pass after the correction.
