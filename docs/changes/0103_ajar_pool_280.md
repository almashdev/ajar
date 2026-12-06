# 0103: Ajar comparison pool 280 (REQ-027)

Server measure after 0102: 5.4B addressable (vs_in_place 5.1B), over the 5B cap. `seo_vs_pool` goes from 300 to 280, so comparison pairs fall from 676K to about 590K and the total to about 4.7B, still above Boook (3.7B). `seo_lend_pool` stays 300.

Lever: if the next server count is above 5B lower the pool again; if below Boook raise it.

Rollback: set `seo_vs_pool` to 300 and run `select app.seo_refresh_vs_rank()`.
