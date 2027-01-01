-- 0254 An advert is no item (platform REQ-031, REQ-151)
-- docs/changes/0254_no_spam_items.md
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzz_no_spam_items.sql
-- The website of a rental shop was broken into, and the adverts that stand on such a site (medicine, betting, loans, adult
-- sites) came in as items. They no longer do, for a shop or for a member, and those that are in are marked gone: hidden, never deleted.

-- the words that give an advert away, or null. "Casino table", "poker chips", "slot" and "MG mixer" are things to rent
create function app.spam_word(t text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select substring(lower(coalesce(t, '')) from '\m('
      '(without|with no|no) (a )?(prescription|rx)|prescription (drugs?|pills?|medications?|medicines?|online)|sans ordonnance|online (pharmac\w+|drugstore|casinos?|poker|betting|gambling|slots?)|(canadian|cheap|mexican) pharmac\w+'
      '|buy (cheap |discount )?generic|(buy|order|cheap|purchase|acheter|comprar|generic) ([\w-]+ ){0,3}(pills|\d+ ?mg|no rx)'
      '|viagra|sildenafil|cialis|tadalafil|levitra|vardenafil|kamagra|priligy|dapoxetine|buspirone|xanax|alprazolam|valium|diazepam|lorazepam|clonazepam|klonopin|ambien|zolpidem|tramadol|oxycodone|oxycontin|hydrocodone|percocet|vicodin|codeine|adderall|modafinil|provigil|phentermine|gabapentin|neurontin|lyrica|pregabalin|prednisone|prednisolone'
      '|amoxicillin|azithromycin|zithromax|doxycycline|ciprofloxacin|cipro|ivermectin|hydroxychloroquine|metformin|ozempic|semaglutide|wegovy|accutane|isotretinoin|clomid|clomiphene|nolvadex|tamoxifen|propecia|finasteride|orlistat|xenical|lasix|furosemide|lisinopril|metoprolol|propranolol|zoloft|sertraline|prozac|fluoxetine|lexapro|trazodone|synthroid|valtrex|acyclovir|albuterol|ventolin'
      '|casino (bonus\w*|online|en ligne|sites?|utan|ohne|no deposit|login|app)|(no deposit|free spins?) (bonus\w*|casinos?|no deposit|codes?)|slot (gacor|dana|pragmatic|demo)|gacor|togel|toto macau|judi (online|bola|slot)|situs (slot|judi)|bandar (slot|togel|qq)|pragmatic play|sportsbooks?|sports? betting|betting (sites?|online|apps?|tips)|bookmakers?|1xbet|1win|mostbet|melbet|pin[- ]?up (casino|bet)|sweet bonanza|aviator (game|bet)'
      '|(payday|bad credit) loans?|(personal|same day|quick|instant) loans? (online|near me|approval)|cash advance (loans?|online)|credit repair|binary options|forex (trading|signals?|brokers?)|(bitcoin|crypto) (casino|trading|invest\w*|wallet|exchange)'
      '|porn\w*|xxx (videos?|movies?|films?|sex)|xvideos|onlyfans|nude (photos?|pics?|girls?|videos?)|naked (girls?|women)|camgirls?|(sex|adult) ?cams?|(sex|adult) (dating|chat|video\w*|dolls?|sites?)|escort (girls?|agenc\w+)|erotic\w*|hook ?ups? (app|tonight)|milf|(mail order|russian) brides?|dating (sites?|apps?)'
      '|(write|do|buy) my (essay|paper|homework)|(essay|dissertation) writing|essay writers?|replica (watch\w*|rolex|bags?|handbags?|shoes)|cheap (jerseys?|nfl|nike|jordans?|ray ?bans?|oakleys?|uggs?)|(buy|cheap) (backlinks?|followers|likes)|seo (backlinks?|services?)|cracked software|(serial|licen[cs]e) keys? (free|download)|(software|crack|apk|movies?) free download'
      ')\M') $$;
comment on function app.spam_word(text) is 'The words that say a name is an advert from a broken-into website, or null (0254)';
revoke all on function app.spam_word(text) from public, anon, authenticated; grant execute on function app.spam_word(text) to service_role;

create function pg_temp.patch_fn(f regprocedure, a text, b text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(f);
begin
  if strpos(d, a) = 0 then raise exception 'the text to change was not found in %: %', f, a; end if;
  execute replace(d, a, b);
end $$;
-- a shop's website, and a person who lists: one rule for both
select pg_temp.patch_fn('app.source_not_item(text)'::regprocedure, $o$select coalesce(t, '') ~* any (array[$o$, $n$select app.spam_word(t) is not null
    -- the adverts such a website carries in Japanese, Thai or Russian; a member may write so
    or coalesce(t, '') ~ '[ぁ-ヿ]{3,}|[ก-๛]{3,}|[а-яА-Я]{4,}' or coalesce(t, '') ~* any (array[$n$);
-- both ends of one expression, so in one step
do $do$ declare d text := pg_get_functiondef('app.listing_forbidden(text)'::regprocedure); a text := 'select substring(regexp_replace('; b text := $b$hacked accounts?)\M'))$b$;
begin
  if strpos(d, a) = 0 or strpos(d, b) = 0 then raise exception 'the text to change was not found in app.listing_forbidden'; end if;
  execute replace(replace(d, a, 'select coalesce(app.spam_word(p_text), substring(regexp_replace('), b, b || ')');
end $do$;

-- what is in already, the same way as 0240: hidden, and an item somebody asked for stays with its request
with off as (
  update app.source_item i set gone_at = now() from app.source_business b
   where b.id = i.business_id and i.gone_at is null and i.ref is not null and i.listing_id is null and (app.spam_word(i.title) is not null or i.title ~ '[ぁ-ヿ]{3,}|[ก-๛]{3,}|[а-яА-Я]{4,}')
     and not exists (select 1 from app.item_ask q where q.item_id = i.id) returning i.business_id)
update app.source_business b set stock_n = greatest(0, b.stock_n - x.n), changed_at = now() from (select business_id, count(*)::integer as n from off group by 1) x where x.business_id = b.id;

-- things that stood under cameras by one word of their name: a table runner ("light blue"), a bakery mixer, a podium. The reader
-- of the websites knows better from now on (scripts/sourcing/item-words.ts); these are the ones that are in
with better as (
  select i.id, case when i.title ~* '\mrunners?\s*$' and i.title !~* '\mcables?\M' then 'linen'
                    when i.title ~* '\mmixers?\M' and i.title ~* 'spiral|planetary|dough|bak(er|ing)|\d ?(qt|quart)\M|(stand|food|cake|hand) mixer|hobart' then 'kitchen'
                    when i.title ~* '\m(flip ?charts?|easels?|chevalets?|podiums?|lecterns?)\M' and i.title !~* '\m(mics?|microphones?|lights?|speakers?|monitors?|projectors?|screens?)\M' then 'party' end as tag
    from app.source_item i where i.gone_at is null and i.ref is not null and i.tag in ('av', 'camera'))
update app.source_item i set tag = t.tag, category_id = t.category_id from better b join app.source_tag t on t.tag = b.tag where i.id = b.id;
select app.live_bump(array['sourcing']);
update app.schema_marker set version = 254, applied_at = now();
