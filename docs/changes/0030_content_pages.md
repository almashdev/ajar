# 0030_content_pages: pages, blog posts, FAQ answers and links written in Admin

Migration `db/migrations/0030_content_pages.sql`, DB test `db/tests/96_r2_rest.sql`. New build (YP-17).

| Part | What changed |
| --- | --- |
| Content | Admin, Pages, blog and FAQ: pages (`/pages/<slug>`), blog posts (`/blog/<slug>`, listed at `/blog`) and FAQ answers, in simple blocks (paragraphs, ## headings, - list items; rendered as text, never HTML). A page or post goes live at its publish time with a search title (20 to 60 characters) and description (70 to 160); one without a description cannot be published. Live pages are in the sitemap; the tick sends each to IndexNow once (with `/blog` for a post) |
| FAQ | Published answers follow the fixed ones on `/faq` and are in its FAQPage JSON-LD; three first answers (cancelling, signing the rental terms, shop pages) |
| Links | Header and footer links kept in the database (`nav_link`), read with every page's boot; only paths or https addresses |
