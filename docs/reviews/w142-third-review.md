# W14.2 third review

Status: current
Owner: docs/reviews/

## 1. Build-owned visible rows

The real-store construction regression uses 300 sessions and changes an admitted row after the first tick. Deletion, incognito and internal transitions previously left only the rows checked in that first tick; archive also exposed a missing archived-classification guard. The tick now always writes the build-owned visible array, including after notification filters replace it. Archived metadata is excluded by the same pre-read classifier. All four transitions leave exactly the other 299 IDs in empty and nonempty-query results, with no private row visible before flushing. These and the store privacy selection pass 19 tests.

## 2. Unique IDs during construction

`keeps IDs unique when an admitted unchecked session is saved during construction` failed with 301 rows for a 300-row list: refresh and the later eligibility tick both admitted s250. The build now owns an ID set shared by both admission paths and clears it together with its rows. Privacy removal also removes the ID so a legitimate later admission remains possible. All five real-store mutation cases pass.
