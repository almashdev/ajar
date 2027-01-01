-- 0275_amount_comma: an amount typed with a comma for the cents (12,50) is 12.50, not 1,250 (platform REQ-120). See docs/changes/0275_amount_comma.md.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- the one reader of a typed amount: "$1,250.00" is 1250.00 and "12,50" is 12.50, the same rule as amountText in the kit
select pg_temp.patch_fn('app.cents_of(text)'::regprocedure, $o$declare v text := replace(replace(btrim(coalesce(p_text, '')), '$', ''), ',', '');$o$,
  $n$declare v text := replace(regexp_replace(regexp_replace(coalesce(p_text, ''), '[$\s]', '', 'g'), '^(\d*),(\d{1,2})$', '\1.\2'), ',', '');$n$);
select pg_temp.patch_fn('app.cents_of(text)'::regprocedure, $o$'^[0-9]{1,7}(\.[0-9]{1,2})?$'$o$, $n$'^([0-9]{1,7}(\.[0-9]{0,2})?|\.[0-9]{1,2})$'$n$); -- "40." and ".50" are amounts too
select pg_temp.patch_fn('app.api_wanted_create(jsonb)'::regprocedure, $o$round(nullif(regexp_replace(coalesce(p ->> 'budget', ''), '[$,\s]', '', 'g'), '')::numeric * 100)::integer$o$, $n$app.cents_of(p ->> 'budget')$n$);
select pg_temp.patch_fn('app.item_ask_answer(jsonb)'::regprocedure, $o$round(nullif(regexp_replace(coalesce(p ->> 'price', ''), '[$,\s]', '', 'g'), '')::numeric * 100)::integer$o$, $n$app.cents_of(p ->> 'price')$n$);

update app.schema_marker set version = 275, applied_at = now();
