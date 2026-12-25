# 0156: honest words about a request (REQ-031)

A rental shop that has not joined Ajar gets nothing from us. The renter is now told that everywhere.

- `item_ask_create`: a request about such a shop sends the renter `renter_ask_team`: a person on our team contacts the shop. Support already gets the To do (0142).
- `item_ask_chase`: `renter_request_passed` carries `first_told` (did the first one really get the request). When nobody on Ajar was reached, no `renter_none_left` email goes out and no second To do is made.
- `app.ask_reached(chain, hop)`: how many listers and joined shops a request reached. Internal: no role can call it.
- `source_items` and `stock_row` give the kind of an item (`tag`) and `source_items` the page it was read from (`url`), for the example picture and the link to the shop's website.

Undo: a new migration that patches the three functions back. No table changed.
