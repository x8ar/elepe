# Delta for Listening History

## MODIFIED Requirements

### Requirement: History paging

The history view MUST show its entries in pages and MUST NOT scroll (see "No scrolling" in the app-shell spec). The page size MUST be the number of entries that fully fit the history panel at the current scale, and the panel (the full-height panel of the shelf since G3 round 3, 2026-12-15, so a page holds more entries than before) MUST offer previous and next keys, disabled at the first and last page. Each page change MUST be keyboard operable, and the current position MUST be shown as "Page N of M" and announced to screen readers when it changes. Long entry text MUST use the marquee or ellipsis rule. An empty history MUST show an empty state with no paging keys. (Previously: the list scrolled inside the panel.) (G3 round 2, 2026-12-12) The time column of an entry MUST be sized per group on a page: the "Heard in full" entries of a page reserve only the width of their own widest date, and the play entries reserve only the width of their own widest play time, so a heard-in-full title is not cut to make room for the longer play-time format. That width MUST be the width the text takes as it is drawn, digits included, so that no date or time passes the end of its line, in either face. (G3 round 2, 2026-12-12) The short time of a play on screen MUST be as short as its age allows: the 24-hour time alone ("12:27") for a play from today, the month and day ("Dec 12") for an earlier day of the current year, and the month, day and year ("Dec 12, 2025") for another year, "today" and "the current year" being those of the listener's time zone. The date shown for an album heard in full is unchanged. The full date and time of every entry MUST stay in its accessible text. When the history could not be read, the "Try again" key MUST be as wide as its own text needs (the words and the key's border and padding), not as wide as the column that holds it.

#### Scenario: Page size fits the panel
- GIVEN more entries than fit the history panel
- WHEN the history is shown at any scale from 1x to 4x
- THEN only whole entries that fit the panel are shown, and no scrollbar appears
- AND "Page 1 of M" is shown with M greater than 1

#### Scenario: Next and previous
- GIVEN the history is on page 1 of 3
- WHEN the user activates the next key by keyboard
- THEN page 2 is shown and "Page 2 of 3" is announced to screen readers
- AND the previous key is enabled; on page 3 the next key is disabled

#### Scenario: Empty history
- GIVEN no recorded plays
- WHEN the history is shown
- THEN an empty state is shown and no paging keys are offered

#### Scenario: Time column per group (G3 round 2, 2026-12-12)
- GIVEN a page that holds both "Heard in full" entries and play entries
- WHEN the page is shown at any scale from 2x to 4x
- THEN the "Heard in full" rows reserve the width of their own widest date, not the width of a play time
- AND the play rows reserve the width of their own widest play time
- AND a page with a single group reserves the width of that group only

#### Scenario: Dates end on their line
- GIVEN a page with dates of both groups, dates made of wide and of narrow digits included
- WHEN it is shown at 2x, 3x and 4x, in the pixel face and in the accessible face
- THEN no date or time passes the right end of its line

#### Scenario: Try again takes its own width
- GIVEN the history could not be read and "Try again" is shown
- WHEN the key is measured at 2x, 3x and 4x, in either face
- THEN it is as wide as its words and the key's border and padding need, in whole art pixels, and narrower than the column that holds it

#### Scenario: Short play time (G3 round 2, 2026-12-12)
- GIVEN the date is Dec 12, 2026 in the listener's time zone and a play was made at 12:27 that day
- WHEN the history shows the play at any scale from 2x to 4x, in either face
- THEN its time column reads "12:27", with no date
- AND a play of an earlier day of 2026 reads "Dec 11", and a play of 2025 reads "Dec 12, 2025", with no time
- AND the entry stays on one line and its time column is no wider than "Mmm 28, 2025"
- AND the full date and time of the play, such as "Dec 12, 2026, 12:27 PM", is in the entry's accessible text
- AND the day that counts as today is the listener's own: a play at 00:30 on Dec 13 in Tokyo is today there, whatever the day is in UTC
