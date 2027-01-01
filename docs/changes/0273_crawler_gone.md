# An alert when Google reads far fewer pages than before (platform REQ-155)

Before: the site told at once when Google met an error or a slow page, but said nothing when Google simply stopped coming.

Now (0273): when Google read under a fifth of the best of the three weeks before, and that week had 700 pages or more, Self-healing opens one alert with both numbers. It has no automatic fix. It closes when the numbers are back, or after four weeks.

robots.txt also names the small sitemap with the site's own pages first, so search engines find the strongest pages without reading the long list of files. Nothing is left out of the long list.

Test: `db/tests/99_crawl_watch.sql`, its last part.
