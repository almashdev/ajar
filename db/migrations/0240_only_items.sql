-- 0240 Only things a person can rent stand in the feed (platform REQ-129, REQ-112)
-- docs/changes/0240_only_items.md
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzz_only_items.sql
-- The reader of the shops' websites takes a heading for an item. Some headings are articles, question pages or notices
-- ("Container Rental FAQs", "5 Reasons to Use a Bin"). They no longer come in, and those that are in are marked gone:
-- hidden, never deleted, so a wrong one comes back when this rule changes and the website is read again.

-- the name without the words of the shop's page around it
create function app.source_title(t text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(btrim(coalesce(t, '')), '^(accueil|home) » ((tous les produits|all products|shop) » )?', '', 'i'),
    '\s+\d+ items? view products$|\s*(-|&|–)?\s*(get|request) a quote( equipment illustration)?$|\s*-\s*contact us for the price$|\s+download the manual$|\s+rated \d\.\d\d out of .*$', '', 'i'), '\s+', ' ', 'g')) $$;
-- a heading of the website, not a thing
create function app.source_not_item(t text) returns boolean language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(t, '') ~* any (array[
    -- questions and answers, pages of the shop itself
    '\y(faqs?|frequently ask(ed)?|foire aux questions|testimonials?|privacy policy|terms (and|&|of) (conditions|service|use)|careers|sitemap|about us|our (team|story|services|clients|partners|mission|blog)|learn more|read more|view all|shop all|click here|case stud(y|ies)|statistics)\y',
    '\yblog$|^(contact us|welcome to|reviews? for|questions|request (a|an) .*quote$)\y|\y(rental|return|refund|cancellation) (policy|policies)$|\?\s*$|^q\d*\. ',
    -- a sentence that asks or tells
    '^(\d+\. |the )?(how|why|what|when|which|where|who (we|is|are|should|needs?|can)|should|do you|does|can|are|is|comment|pourquoi|quel(le)?s?|qu[''’]est|que faire)(\s|$|[''’]s\y)|\ycombien\y',
    '^(avoid|plan (the|a|your|chair|bin|surprise|\d)|measure the|compar(e|ing)|choosing|understanding|creating|delivering|doing|book (a|an|your|now|the|our|online)|important|ideal times|common|consequences|not sure|interested in|discover (how|the|our|why|what)|experience the|reap the|working with|step \d+:|get (a|your|started))\y',
    '^(\d+|top \d+|the \d+|best \d+|five|ten|seven|three)( \w+){0,2} (ways|tips|reasons|things|ideas|benefits|mistakes|questions|facts|steps|trends|raisons|conseils|façons|erreurs|astuces)\y',
    '\y(benefits|advantages|importance|costs?|pros and cons|avantages|coût|prix) (of|de|des|du|to)\y|\ydifferences? between\y|\y(benefits|advantages|mistakes|explained)$|\ymistakes to avoid\y',
    '\yguide (to|for)\y|\y(ultimate|complete|essential|buyer[''’]s|quick) guide\y|\y(factors affecting|everything you need|you need to know|things to know|things to consider|choosing (the|a|an|your)|before choosing|how to)\y',
    -- prices of a place or a kind, not of a thing
    '\yrentals? (costs?|prices?|rates|pricing|process|faqs?|terms|agreement|information|guide)( (in|by|for) .*)?$|\ysizes (&|and) (weekly )?prices\y|\y(prices|pricing|costs) in\y|^(cost|pricing breakdown) \y|\yrentals? across .*neighbou?rhoods$',
    -- the second half is a sentence
    ': (how|why|what|when|which|everything|every|combien|bien plus|choosing|choose)\y']) $$;

create function pg_temp.patch_fn(f regprocedure, a text, b text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(f);
begin
  if strpos(d, a) = 0 then raise exception 'the text to change was not found in %: %', f, a; end if;
  execute replace(d, a, b);
end $$;
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$select e.value ->> 'ref' as ref, e.value ->> 'title' as title,$o$, $n$select e.value ->> 'ref' as ref, app.source_title(e.value ->> 'title') as title,$n$);
select pg_temp.patch_fn('app.source_site_save(jsonb)'::regprocedure, $o$and not app.has_contact(x.title) order by$o$, $n$and not app.has_contact(x.title) and not app.source_not_item(x.title) order by$n$);

-- what is in already. A shop that joined keeps its own list; an item somebody asked for stays with its request
update app.source_item set title = app.source_title(title) where gone_at is null and ref is not null and title is distinct from app.source_title(title) and length(app.source_title(title)) >= 3;
with off as (
  update app.source_item i set gone_at = now() from app.source_business b
   where b.id = i.business_id and b.claimed_at is null and i.gone_at is null and i.ref is not null and i.listing_id is null and app.source_not_item(i.title)
     and not exists (select 1 from app.item_ask q where q.item_id = i.id) returning i.business_id)
update app.source_business b set stock_n = greatest(0, b.stock_n - x.n), changed_at = now() from (select business_id, count(*)::integer as n from off group by 1) x where x.business_id = b.id;

do $$ declare f text; begin
  foreach f in array array['app.source_title(text)', 'app.source_not_item(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f); execute format('grant execute on function %s to service_role', f);
  end loop; end $$;
update app.schema_marker set version = 240, applied_at = now();
