-- Settings, categories, places and translatable copy (OPEN_QUESTIONS 1 and 5). New for this business: the source
-- platform keeps makes and models, this marketplace keeps categories and places.
grant usage on schema app to service_role;

-- Settings an Admin may change. Never constants in code.
create table app.setting (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  value      jsonb not null,
  label      text not null,
  grp        text not null default 'general',
  is_public  boolean not null default false,
  updated_at timestamptz not null default now()
);
create function app.setting(p_key text) returns jsonb language sql stable security definer set search_path = app as $$
  select value from app.setting where key = p_key $$;
create function app.setting_bool(p_key text) returns boolean language sql stable security definer set search_path = app as $$
  select coalesce((select (value #>> '{}')::boolean from app.setting where key = p_key), false) $$;
create function app.setting_int(p_key text) returns integer language sql stable security definer set search_path = app as $$
  select (select (value #>> '{}')::integer from app.setting where key = p_key) $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('brand_name', '"Ajar"', 'Brand name', 'brand', true),
  ('currency', '"CAD"', 'Currency', 'brand', true),
  ('launch_market', '"Greater Toronto Area"', 'Launch market', 'brand', true),
  ('support_email', '"help@ajar.rent"', 'Support email shown on the site', 'brand', true),
  ('shared_line_e164', '""', 'Shared phone line (E.164). Empty hides Call and Text buttons', 'phone', true),
  ('require_verified_email', 'true', 'A listing can be published only with a verified email', 'approval', false),
  ('require_lister_approval', 'true', 'Admin approves new lister profiles before they publish', 'approval', false),
  ('require_listing_approval', 'false', 'Admin approves every new listing', 'approval', false),
  ('listing_min_photos', '1', 'Fewest photos a published listing needs', 'listing', false),
  ('listing_max_photos', '12', 'Most photos on one listing', 'listing', true),
  ('listing_min_title', '8', 'Shortest listing title', 'listing', true),
  ('listing_min_description', '40', 'Shortest listing description', 'listing', true),
  ('listing_max_price_day_cents', '500000', 'Highest price per day (cents) that publishes without review', 'listing', false),
  ('upload_max_bytes', '12582912', 'Largest photo upload in bytes', 'listing', true),
  ('request_expiry_hours', '48', 'Hours a rent request waits for the lister before staff are alerted', 'requests', true),
  ('request_max_days', '60', 'Longest rental a request may ask for', 'requests', true),
  ('renter_fee_percent', '10', 'Renter service fee, percent of the rental subtotal (charged from R2)', 'fees', true),
  ('lister_commission_percent', '10', 'Lister commission, percent of the rental subtotal (charged from R2)', 'fees', true),
  ('lead_unassigned_minutes', '10', 'Minutes before an unassigned lead raises an alert', 'leads', false),
  ('seo_min_listings', '3', 'Fewest live listings before a category and place page is indexed', 'seo', false),
  ('indexnow_enabled', 'true', 'Tell search engines when a public page changes', 'seo', false),
  ('game_cfg', '{"on": true, "pages": 3, "seconds": 45, "exit": true, "per_day": 2, "claim_days": 30}', 'Prize game: when it shows', 'game', true),
  ('email_from_name', '"Ajar"', 'Sender name on every email', 'email', false),
  ('email_from_address', '"hello@ajar.rent"', 'Sender address on every email', 'email', false),
  ('email_ses_daily_cap', '200', 'Most emails a day through the main provider', 'email', false),
  ('email_resend_daily_cap', '100', 'Most emails a day through the fallback provider', 'email', false),
  ('careers_apply_base', '"https://almash.ca/careers/apply"', 'Where Apply buttons on the careers page go', 'careers', true);

create table app.category (
  id          text primary key check (id ~ '^[a-z][a-z0-9-]{1,39}$'),
  name        text not null,
  blurb       text not null,
  examples    text not null default '',
  deposit_cents integer not null default 0 check (deposit_cents >= 0),
  requires_approval boolean not null default false,
  sort        integer not null default 100,
  active      boolean not null default true
);
insert into app.category (id, name, blurb, examples, sort) values
  ('tools', 'Tools', 'Drills, saws, ladders and pressure washers for the weekend job, from people nearby.', 'drill, ladder, pressure washer, tile saw', 10),
  ('cameras-electronics', 'Cameras and electronics', 'Camera bodies, lenses, projectors and speakers for a shoot, a trip or a movie night.', 'camera, lens, projector, speaker', 20),
  ('party-events', 'Party and events', 'Tables, chairs, tents, lights and games for birthdays, weddings and backyard nights.', 'folding tables, party tent, string lights', 30),
  ('outdoor-camping', 'Outdoor and camping', 'Tents, stoves, coolers, kayaks and roof boxes for a weekend away.', 'tent, camp stove, kayak, roof box', 40),
  ('sports', 'Sports', 'Bikes, skis, boards, nets and golf clubs so you can play without buying.', 'bike, skis, paddle board, golf clubs', 50),
  ('music-gear', 'Music gear', 'Guitars, keyboards, amps, PA systems and DJ controllers for a gig or a practice week.', 'guitar, keyboard, PA system, DJ controller', 60),
  ('home-garden', 'Home and garden', 'Carpet cleaners, mowers, trimmers and steamers for the jobs you do once a season.', 'carpet cleaner, lawn mower, hedge trimmer', 70),
  ('baby-kids', 'Baby and kids', 'Strollers, travel cribs, car seats and bouncy castles for visits and growing families.', 'stroller, travel crib, high chair', 80);

-- Places: Ontario municipalities the launch slice covers (SEO_PAGES AJ2). The pickup area a listing shows is a place.
create table app.place (
  id        text primary key check (id ~ '^[a-z][a-z0-9-]{1,59}$'),
  name      text not null,
  region    text not null default 'ON',
  country   text not null default 'CA',
  lat       numeric(8,5) not null,
  lng       numeric(8,5) not null,
  gta       boolean not null default false,
  active    boolean not null default true
);
insert into app.place (id, name, lat, lng, gta) values
  ('toronto', 'Toronto', 43.65320, -79.38320, true), ('mississauga', 'Mississauga', 43.58900, -79.64410, true),
  ('brampton', 'Brampton', 43.73150, -79.76240, true), ('markham', 'Markham', 43.85610, -79.33700, true),
  ('vaughan', 'Vaughan', 43.83610, -79.49830, true), ('richmond-hill', 'Richmond Hill', 43.88280, -79.44030, true),
  ('oakville', 'Oakville', 43.46750, -79.68770, true), ('burlington', 'Burlington', 43.32550, -79.79900, true),
  ('oshawa', 'Oshawa', 43.89710, -78.86580, true), ('whitby', 'Whitby', 43.89750, -78.94290, true),
  ('ajax', 'Ajax', 43.85090, -79.02040, true), ('pickering', 'Pickering', 43.83840, -79.08680, true),
  ('milton', 'Milton', 43.51830, -79.87740, true), ('newmarket', 'Newmarket', 44.05920, -79.46130, true),
  ('aurora', 'Aurora', 44.00650, -79.45040, true), ('caledon', 'Caledon', 43.86680, -79.86000, true),
  ('halton-hills', 'Halton Hills', 43.63000, -79.95000, true), ('clarington', 'Clarington', 43.93500, -78.60830, true),
  ('whitchurch-stouffville', 'Whitchurch-Stouffville', 43.97080, -79.24420, true), ('georgina', 'Georgina', 44.29630, -79.43620, true),
  ('east-gwillimbury', 'East Gwillimbury', 44.10090, -79.43830, true), ('king', 'King', 43.92880, -79.52810, true),
  ('uxbridge', 'Uxbridge', 44.10880, -79.12050, true), ('scugog', 'Scugog', 44.11200, -78.94500, true),
  ('brock', 'Brock', 44.31700, -79.08300, true),
  ('hamilton', 'Hamilton', 43.25570, -79.87110, false), ('ottawa', 'Ottawa', 45.42150, -75.69720, false),
  ('london', 'London', 42.98490, -81.24530, false), ('kitchener', 'Kitchener', 43.45160, -80.49250, false),
  ('waterloo', 'Waterloo', 43.46430, -80.52040, false), ('cambridge', 'Cambridge', 43.36160, -80.31440, false),
  ('guelph', 'Guelph', 43.54480, -80.24820, false), ('windsor', 'Windsor', 42.31490, -83.03640, false),
  ('barrie', 'Barrie', 44.38940, -79.69030, false), ('kingston', 'Kingston', 44.23120, -76.48600, false),
  ('st-catharines', 'St. Catharines', 43.15940, -79.24690, false), ('niagara-falls', 'Niagara Falls', 43.08960, -79.08490, false),
  ('brantford', 'Brantford', 43.13940, -80.26440, false), ('peterborough', 'Peterborough', 44.30910, -78.31970, false),
  ('sudbury', 'Greater Sudbury', 46.49170, -80.99300, false), ('thunder-bay', 'Thunder Bay', 48.38090, -89.24770, false),
  ('sarnia', 'Sarnia', 42.97450, -82.40660, false), ('belleville', 'Belleville', 44.16280, -77.38320, false),
  ('welland', 'Welland', 42.99220, -79.24830, false), ('north-bay', 'North Bay', 46.30910, -79.46080, false),
  ('sault-ste-marie', 'Sault Ste. Marie', 46.52190, -84.34610, false), ('orangeville', 'Orangeville', 43.91990, -80.09430, false),
  ('orillia', 'Orillia', 44.60820, -79.42070, false), ('stratford', 'Stratford', 43.37000, -80.98220, false),
  ('woodstock', 'Woodstock', 43.13150, -80.74720, false), ('innisfil', 'Innisfil', 44.30000, -79.58330, false),
  ('bradford-west-gwillimbury', 'Bradford West Gwillimbury', 44.11430, -79.56300, false), ('cobourg', 'Cobourg', 43.95940, -78.16770, false),
  ('collingwood', 'Collingwood', 44.50080, -80.21690, false), ('grimsby', 'Grimsby', 43.19310, -79.56060, false);

-- Public copy by key and language (OPEN_QUESTIONS 5): the site reads this table, with the code's wording as fallback.
create table app.copy (
  key     text not null check (key ~ '^[a-z][a-z0-9_.]{1,79}$'),
  locale  text not null default 'en' check (locale in ('en', 'ar')),
  body    text not null,
  updated_at timestamptz not null default now(),
  primary key (key, locale)
);

-- Owner steps still open (the setup list an Admin sees until each is done).
create table app.owner_step (
  code     text primary key,
  title    text not null,
  how      text not null,
  done_at  timestamptz,
  sort     integer not null default 100
);

do $$
declare t text;
begin
  foreach t in array array['setting', 'category', 'place', 'copy', 'owner_step'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on function app.setting(text), app.setting_bool(text), app.setting_int(text) from public, anon, authenticated;
grant execute on function app.setting(text), app.setting_bool(text), app.setting_int(text) to service_role;
update app.schema_marker set version = 7, applied_at = now();
