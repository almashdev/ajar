/**
 * Boxes that only ever hold a number open the phone's number keyboard. One list by the box's name, read by both `text`
 * helpers (account/common.ts and staff/kit.ts), so a new price or count box gets the right keyboard without thinking of it.
 * A percent that may be a minus stays a letter box: the number keyboard has no minus.
 */
const NUMBER = /^(price|price_low|price_high|amount|budget|credit|deposit|sale_price|sale_was|min_subtotal|renter_min|lister_min|min_day|max_day|delivery_(base|km|per_km)|weight|weight_kg|(net_|min_|max_|featured_|interval_|turnaround_)?days|min_nights|hours|units|min_units|low_units_alert|quantity|sale_qty|max_qty|max_uses|listing_limit|photo_min|per_base|pct|pass_pct|renter_percent|lister_percent|sort)$/;
export const numberField = (id: string): boolean => NUMBER.test(id);
