import { stop } from '@almash/kit/time';
import type { Block, Field } from '@almash/kit/native-app/view';
import { actionWords, progressWords, STATE_WORDS, waitsOn, type Track } from '@almash/kit/steps';
import { api } from '@/lib/db/repo';
import { money, REVIEW_WORDS, STATUS_WORDS, when, dayWord } from '@/lib/format';
import { boot, setting } from '@/server/site';
import { POST as uploadRoute } from '@/app/api/upload/route';
import { pauseListing, publishListing, removeFile, duplicateListing, importListings, removePhoto, coverPhoto, saveAttributes, saveListing, saveRentalSettings, sendCar, suggestPrice, updatePhoto, type Mine } from '@/server/actions/listing';
import { CAR_AGREE, CAR_STATE } from '@/features/cars/pick';
import { carChannelOn } from '@/server/cars';
import { listerCurrency, listingPayOptions } from '@/server/actions/money';
import { listingSale } from '@/server/actions/sale';
import { listingHandoffSave } from '@/server/actions/shipping';
import { addonSave } from '@/server/actions/addons';
import { icalImportSave, icalLink } from '@/server/actions/ical';
import { answerQuestion } from '@/server/actions/questions';
import { completeness } from '@/features/item/facts';
import { amount, type Ctx, button, date, dollars, done, form, gone, id, long, me, photo, pictures, refuse, run, select, text, toggle, upload, view } from './common';

view({
  route: '/account/listings/new', auth: 'member',
  get: async (c) => { const title = (c.query.get('title') ?? '').slice(0, 90), category_id = (c.query.get('category') ?? '').slice(0, 60); return { title: 'List an item', blocks: [{ t: 'p', text: title ? `Your draft starts with "${title}". It is saved while you fill it in.` : 'Your listing is saved as a draft while you fill it in.' }, button('Start a listing', 'start', { title, category_id }, { kind: 'primary' })] }; },
  acts: { start: async (c) => ({ to: `/account/listings/${(await api<{ id: string }>('listing_start', { account_id: me(c).id, title: String(c.body.title ?? ''), category_id: String(c.body.category_id ?? '') })).id}` }) }
});

// many drafts at once: the app pastes the cells (the website also takes a file and a set of photos)
view({
  route: '/account/listings/import', auth: 'member',
  get: async () => ({ title: 'Add many items', path: '/account/listings/import', blocks: [{ t: 'p', text: 'Copy the cells from your spreadsheet and paste them here. The first line names the columns: title, category, condition, area, price_day, price_week, units, description.' },
    form('rows', 'Add these items', 'rows', [long('text', 'Your items', '', true)]), { t: 'quiet', text: 'Each item is saved as a draft. Nothing goes live until you open it and press Publish.' }] }),
  acts: { rows: async (c) => {
    const r = await importListings(String(c.body.text ?? ''));
    if (!r.ok) return refuse('refused', r.message ?? 'That did not work. Try again.', 422);
    const bad = (r.rows ?? []).filter((x) => !x.ok).map((x) => `Line ${x.row}: ${x.error}`);
    return { message: `${r.added} ${r.added === 1 ? 'draft' : 'drafts'} added.${bad.length ? ` ${bad.slice(0, 5).join(' ')}` : ''}`, ...(r.added ? { to: '/account' } : {}) };
  } }
});

type Attr = { key: string; label: string; kind: string; choices: string[]; required: boolean; value: string | null };
type Addon = { id: string; name: string; note: string | null; rental_cents: number | null; hour_cents: number | null; day_cents: number | null; week_cents: number | null; month_cents: number | null; max_qty: number; required: boolean; active: boolean };
type Cal = { on: boolean; linked: boolean; link_read_at: string | null; max: number; rows: Array<{ id: string; name: string; host: string; ok_at: string | null; error: string | null; events: number }> };
const FIELDS = ['title', 'category_id', 'place_id', 'condition', 'description', 'included', 'rules', 'price_day', 'price_week', 'price_month', 'min_days', 'available_from', 'pickup_address', 'pickup_postal'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const mine = async (c: Ctx) => (await api<Mine | null>('listing_mine', { account_id: me(c).id, id: id(c) })) ?? gone();
/** A photo or a file may only be changed from its own listing's screen. */
const ownPhoto = async (c: Ctx) => { const p = (await mine(c)).photos.find((x) => x.id === c.body.photo_id); return p ?? refuse('not_found', 'That photo was not found.', 404); };

view({
  route: '/account/listings/:id', auth: 'member',
  get: async (c) => {
    const a = me(c), lid = id(c);
    const [steps, l, b, profiles, addons, cal] = await Promise.all([api<Track | null>('lister_steps', { account_id: a.id, id: lid }).catch(() => null), api<Mine | null>('listing_mine', { account_id: a.id, id: lid }), boot(),
      api<{ rows: Array<{ id: string; name: string; active: boolean }> }>('ship_profiles', { account_id: a.id }).then((x) => x.rows),
      api<{ on: boolean; max: number; currency: string; rows: Addon[] }>('listing_addons', { account_id: a.id, id: lid }).catch(() => null), api<Cal>('ical_imports', { account_id: a.id, id: lid }).catch(() => null)]);
    if (!l) return gone();
    const v = l as Mine & Record<string, unknown>, s = (k: string) => (v[k] === null || v[k] === undefined ? '' : String(v[k]));
    const live = l.status === 'published', maxPhotos = setting(b, 'listing_max_photos', 12);
    const out: Block[] = [{ t: 'badges', items: [{ text: STATUS_WORDS[l.status] ?? l.status, tone: live ? 'ok' : 'warn' }] }];
    if (l.status === 'review' && l.review_reason) out.push({ t: 'quiet', text: REVIEW_WORDS[l.review_reason] ?? '' });
    if (live && l.slug) out.push({ t: 'button', label: 'See it on Ajar', kind: 'quiet', to: `/listing/${l.slug}` });
    if (!a.verified) out.push({ t: 'note', tone: 'warn', text: 'Confirm your email before you publish. You can fill everything in now; it is saved as a draft.' });
    if (steps?.stages?.length) {
      const cur = steps.stages.find((x) => x.state === 'current'), action = actionWords(cur, 'owner');
      out.push({ t: 'h2', text: 'Your steps to go live' }, { t: 'p', text: `${waitsOn(steps.actor, 'owner', 'Ajar')}. ${progressWords(steps)}.` }, ...(action ? [{ t: 'note', tone: 'accent', text: `${action}${cur?.where ? `. Where: ${cur.where}` : ''}.` } as Block] : []),
        ...(cur?.blockers.length ? [{ t: 'bullets', items: cur.blockers } as Block] : []), { t: 'timeline', items: steps.stages.map((x) => ({ when: STATE_WORDS[x.state], title: x.label })) });
    }
    const picture = await pictures(l.photos.map((x) => x.key));
    out.push({ t: 'h2', text: 'Photos' }, ...l.photos.flatMap((p, i): Block[] => [{ t: 'image', src: picture(p.key), alt: p.alt || `Photo ${i + 1}`, ratio: 1.33 },
      form(`alt-${p.id}`, 'Save the description', 'alt', [text('alt', `Describe photo ${i + 1}`, p.alt)], { photo_id: p.id }), ...(i ? [button(`Make photo ${i + 1} the cover`, 'cover', { photo_id: p.id, before: String(l.photos[0]!.sort) })] : []), button(`Remove photo ${i + 1}`, 'unphoto', { photo_id: p.id }, { confirm: 'Remove this photo?' })]),
      ...(l.photos.length < maxPhotos ? [photo('Add photos', 'photo', {}, { group: `listing:${l.id}`, max: maxPhotos, already: l.photos.length })] : []), { t: 'quiet', text: `Three or more clear photos work best. Up to ${maxPhotos}.` });
    const meter = completeness({ title: s('title'), photos: l.photos.length, description: s('description'), included: s('included'), rules: s('rules'), price_day: Boolean(v.price_day_cents) || v.sale_mode === 'sell', price_week: Boolean(v.price_week_cents), condition: Boolean(v.condition), attributes: ((v.attributes ?? []) as Attr[]).filter((x) => x.value).length, attributes_of: ((v.attributes ?? []) as Attr[]).length, delivers: v.delivery_km != null || Boolean(v.ship_profile_id) });
    const basics: Field[] = [text('title', 'Title', v.title), select('category_id', 'Category', [['', 'Choose a category'], ...b.categories.map((x): [string, string] => [x.id, x.name])], v.category_id),
      select('condition', 'Condition', [['', 'Choose one'], ['new', 'New'], ['like_new', 'Like new'], ['good', 'Good'], ['well_used', 'Well used']], v.condition), long('description', 'Description', v.description, false, 'Leave phone numbers and emails out.'), long('included', 'What is included (optional)', v.included, false, 'One thing a line. Renters ask this first.'),
      amount('price_day', `Price per ${dayWord(String(v.category_id ?? ''))} (${l.currency ?? 'CAD'})`, dollars(v.price_day_cents)), amount('price_week', 'Price per week (optional)', dollars(v.price_week_cents)), amount('price_month', 'Price per month (optional)', dollars(v.price_month_cents)),
      date('available_from', 'Available from (optional)', v.available_from), text('min_days', v.category_id === 'stays' ? 'Shortest stay, in nights' : 'Shortest rental, in days', s('min_days') || '1'), long('rules', 'Rules for renters (optional)', v.rules),
      select('place_id', 'Area shown on the listing', [['', 'Choose an area'], ...b.places.filter((p) => p.gta || p.id === v.place_id).map((p): [string, string] => [p.id, p.name])], v.place_id),
      text('pickup_address', 'Pickup address (private)', v.pickup_address), text('pickup_postal', 'Postal code (private)', v.pickup_postal)];
    const asked = l.questions ?? [];
    if (asked.length) out.push({ t: 'h2', text: 'Questions from renters', id: 'questions' }, { t: 'quiet', text: 'Your answer stands on the listing for everyone, without the name of who asked.' },
      ...asked.flatMap((q): Block[] => [{ t: 'h3', text: q.body }, form(`q-${q.id}`, q.answer ? 'Save the answer' : 'Answer', 'answer', [long('answer', 'Your answer', q.answer ?? '', true)], { question_id: q.id }), button('Take it away', 'answer', { question_id: q.id, action: 'hide' }, { confirm: 'Take this question off your listing?' })]));
    out.push({ t: 'h2', text: 'How complete it is' }, { t: 'p', text: meter.next.length ? `${meter.done} of ${meter.of} things renters look for. To add:` : 'This listing says everything renters ask for.' }, ...(meter.next.length ? [{ t: 'bullets', items: meter.next } as Block] : []));
    out.push({ t: 'h2', text: 'Your item' }, form('basics', 'Save my item', 'save', basics), ...(v.category_id ? [form('suggest', 'Show a price', 'suggest', [amount('value', 'Suggest a price: what it costs new (CAD)')])] : []), { t: 'quiet', text: 'Only the area is public. Your renter sees the address once a rental is booked.' });
    const hours = (v.open_hours ?? {}) as Record<string, [number, number]>;
    out.push({ t: 'h2', text: 'Renting options' }, form('rental', 'Save renting options', 'rental', [amount('units', 'How many of this item you have', s('units') || '1', true), text('low_units_alert', 'Alert me when this few are available (optional)', v.low_units_alert),
      toggle('instant_book', 'Instant book: renters with a checked ID or an earlier rental are accepted at once', v.instant_book), toggle('extend_ask', 'Ask me before extra days. Off: available days are agreed at once, and count once paid', v.extend_ask),
      text('return_by', 'Items are due back by (optional)', typeof v.return_by === 'number' ? hhmm(v.return_by) : '', false, 'For example 18:00. Empty: the end of the last day'), select('rent_mode', 'Rent by', [['daily', 'The day'], ['hourly', 'The hour'], ['both', 'The day or the hour']], s('rent_mode') || 'daily'),
      amount('price_hour', 'Price per hour (CAD)', dollars(v.price_hour_cents)), select('slot_minutes', 'Hourly rentals come in blocks of', [['30', '30 minutes'], ['60', '1 hour'], ['120', '2 hours'], ['180', '3 hours'], ['240', '4 hours']], s('slot_minutes') || '60'),
      ...DAYS.flatMap((d, i): Field[] => { const h = hours[String(i)]; return [toggle(`day_${i}`, `${d}: pickups and returns (hourly)`, h), text(`open_${i}`, `${d} opens`, h ? hhmm(h[0]) : '09:00'), text(`close_${i}`, `${d} closes`, h ? hhmm(h[1]) : '18:00')]; }),
      select('turnaround_days', 'Days held after each return', [0, 1, 2, 3, 4, 5, 6, 7].map((d): [string, string] => [String(d), d === 0 ? 'None' : d === 1 ? '1 day' : `${d} days`]), s('turnaround_days') || '0'),
      long('terms', 'My rental terms (optional)', v.terms)]), { t: 'quiet', text: `Ajar's commission on this listing is ${(Number(v.commission_bps ?? 0) / 100).toFixed(Number(v.commission_bps ?? 0) % 100 ? 1 : 0)} percent of the rental.` },
      { t: 'button', label: 'Block days in my calendar', kind: 'quiet', to: '/account/calendar' });
    const attrs = (v.attributes ?? []) as Attr[], files = (v.files ?? []) as Array<{ id: string; label: string }>;
    if (attrs.length) out.push({ t: 'h2', text: 'Details for this category' }, form('attrs', 'Save the details', 'attributes', attrs.map((x): Field => x.kind === 'choice' || x.kind === 'yes_no'
      ? select(`attr_${x.key}`, x.label, x.kind === 'yes_no' ? [['yes', 'Yes'], ['no', 'No']] : x.choices.map((y): [string, string] => [y, y]), x.value, x.required) : text(`attr_${x.key}`, x.label, x.value, x.required))));
    const maxFiles = setting(b, 'listing_max_files', 5);
    out.push({ t: 'h2', text: 'Files for renters' }, { t: 'quiet', text: 'A manual, a set-up guide or a size chart. Keep phone numbers and emails out of them.' },
      ...files.flatMap((f): Block[] => [{ t: 'p', text: f.label }, button(`Remove ${f.label}`, 'unfile', { file_id: f.id }, { confirm: 'Remove this file?' })]),
      ...(files.length < maxFiles ? [form(`addfile-${files.length}`, 'Add the file', 'addfile', [text('label', 'File name renters see', '', true), { id: 'file', kind: 'file', label: 'PDF, JPEG or PNG, up to 11 MB', accept: '*/*', maxBytes: 11 * 1024 * 1024, required: true }], { behind: `files:${l.id}` })] : []));
    if (addons?.on) {
      const addonForm = (x: Addon | null): Block[] => [{ t: 'h3', text: x ? `${x.name}${x.active ? '' : ' (hidden)'}${x.required ? ' (included)' : ''}` : 'Add an add-on' },
        form(`addon-${x?.id ?? addons.rows.length}`, x ? 'Save add-on' : 'Add it', 'addon', [text('name', 'Name', x?.name, true), text('max_qty', 'Most a renter can add', x?.max_qty ?? 1), text('note', 'Note for renters (optional)', x?.note),
          amount('rental', `Per rental (${addons.currency})`, dollars(x?.rental_cents)), amount('hour', 'Per hour', dollars(x?.hour_cents)), amount('day', 'Per day', dollars(x?.day_cents)), amount('week', 'Per week', dollars(x?.week_cents)), amount('month', 'Per month', dollars(x?.month_cents)),
          toggle('required', 'Included with every rental', x?.required), ...(x ? [toggle('active', 'Show it on the rent form', x.active)] : [])], x ? { addon_id: x.id } : {}),
        ...(x ? [button(`Remove ${x.name}`, 'addon', { addon_id: x.id, action: 'delete' }, { confirm: 'Remove this add-on?' })] : [])];
      out.push({ t: 'h2', text: 'Add-ons' }, { t: 'quiet', text: `Extras renters can add on the rent form. They join the rental price. Up to ${addons.max}.` }, ...addons.rows.flatMap(addonForm), ...(addons.rows.length < addons.max ? addonForm(null) : []));
    }
    if (cal?.on) out.push({ t: 'h2', text: 'Calendar sync' }, { t: 'quiet', text: 'Share this listing’s busy days, and read other calendars here so an item booked elsewhere cannot be booked twice.' },
      button(cal.linked ? 'Make a new link' : 'Make my calendar link', 'icallink', {}, cal.linked ? { confirm: 'Make a new link? The old one stops working.' } : {}),
      ...(cal.linked ? [{ t: 'quiet', text: `You have a link${cal.link_read_at ? `, last read ${stop(when(cal.link_read_at))}` : ', not read yet.'} Lost it? Make a new one.` } as Block] : []),
      ...cal.rows.flatMap((x): Block[] => [{ t: 'p', text: `${x.name} (${x.host}): ${x.error ?? (x.ok_at ? `${x.events} busy ${x.events === 1 ? 'period' : 'periods'}, read ${when(x.ok_at)}` : 'waiting for the first read')}` }, button(`Remove ${x.name}`, 'ical', { import_id: x.id, action: 'delete' }, { confirm: 'Stop reading this calendar?' })]),
      ...(cal.rows.length < cal.max ? [form(`ical-${cal.rows.length}`, 'Add calendar', 'ical', [text('url', 'Calendar link (.ics)', '', true), text('name', 'Name (optional)')])] : []));
    if (setting(b, 'pay_at_pickup_on', true)) out.push({ t: 'h2', text: 'How renters pay' }, form('pay', 'Save how renters pay', 'payopts', [toggle('pay_at_pickup', 'Renters may pay me in cash at pickup', v.pay_at_pickup)]));
    if (v.handoff_on) out.push({ t: 'h2', text: 'Delivery and shipping' }, ...(v.has_pickup_point ? [] : [{ t: 'quiet', text: 'Add the pickup address above first to offer delivery.' } as Block]),
      form('handoff', 'Save pickup and delivery', 'handoff', [toggle('delivers', 'I deliver', v.delivery_km !== null && v.delivery_km !== undefined), text('delivery_km', 'Within (km)', s('delivery_km') || '15'), text('delivery_base', `Base fee (${l.currency})`, v.delivery_base_cents != null ? String(Number(v.delivery_base_cents) / 100) : '10'),
        text('delivery_per_km', `Per km (${l.currency})`, v.delivery_km_cents != null ? String(Number(v.delivery_km_cents) / 100) : '1'), select('ship_profile_id', 'Shipping profile', [['', 'No shipping'], ...profiles.filter((x) => x.active).map((x): [string, string] => [x.id, x.name])], v.ship_profile_id), text('weight_kg', 'Packed weight (kg)', s('weight_kg'))]),
      { t: 'button', label: 'My shipping profiles', kind: 'quiet', to: '/account/shipping' });
    if (v.sale_on) out.push({ t: 'h2', text: 'Sell this item' }, { t: 'quiet', text: `A buyer pays on Ajar, you hand it over or ship it, and the money joins your balance once the ${setting(b, 'sale_return_days', 14)}-day return window closes.` },
      form('sale', 'Save the sale choice', 'sale', [select('sale_mode', 'This item is', [['rent', 'For rent only'], ['both', 'For rent and for sale'], ['sell', 'For sale only']], s('sale_mode') || 'rent'), text('sale_price', `Sale price (${l.currency})`, v.sale_price_cents ? String(Number(v.sale_price_cents) / 100) : ''), text('sale_qty', 'How many to sell', s('sale_qty') || '1'),
        toggle('clearance', 'Clearance: show the old price, final sale', v.clearance), text('sale_was', 'Old price for clearance (optional)', v.sale_was_cents ? String(Number(v.sale_was_cents) / 100) : '')]), { t: 'button', label: 'My orders and sales', kind: 'quiet', to: '/account/orders' });
    if ((l.currencies?.length ?? 0) > 1) out.push({ t: 'h2', text: 'Your currency' }, form('cur', 'Save the currency', 'currency', [select('currency', 'Currency', (l.currencies ?? []).map((x): [string, string] => [x, x]), l.currency)]));
    if (l.car) out.push({ t: 'note', tone: l.car.status === 'live' ? 'ok' : 'accent', text: CAR_STATE[l.car.status] }, ...(l.car.can_undo && l.car.status === 'waiting' ? [button('Take it back', 'car', { do: 'undo' })] : []));
    else if (l.is_car) out.push({ t: 'note', tone: 'accent', text: (carChannelOn() ? REVIEW_WORDS.car_send : REVIEW_WORDS.car) ?? '' }, ...(carChannelOn() ? [{ t: 'quiet', text: CAR_AGREE } as Block, button('I agree, send my car', 'car', {}, { kind: 'primary' })] : []));
    out.push({ t: 'h2', text: live ? 'Check again' : 'Publish' }, ...(l.status !== 'draft' && l.missing?.length ? [{ t: 'note', tone: 'bad', text: `Still needed: ${l.missing.join(', ')}.` } as Block] : []),
      button(live ? 'Save and check again' : 'Publish', 'publish', {}, { kind: 'primary' }),
      ...(live ? [button('Pause listing', 'pause', { do: 'pause' })] : []), ...(l.status === 'paused' ? [button('Make it live again', 'pause', { do: 'resume' })] : []),
      button('Copy this listing', 'copy'),
      button('Remove listing', 'pause', { do: 'archive' }, { confirm: 'Remove this listing for good?' }));
    return { title: l.status === 'draft' ? 'List an item' : 'My listing', path: `/account/listings/${lid}`, blocks: out };
  },
  acts: {
    save: async (c) => {
      const r = await saveListing(id(c), Object.fromEntries(Object.entries(c.body).filter(([k]) => FIELDS.includes(k)).map(([k, v]) => [k, String(v)])));
      return r.ok ? { message: 'Saved.', reload: true } : refuse('refused', r.message ?? 'That did not save. Try again.', 422);
    },
    copy: run(duplicateListing, (fd, c) => fd.set('id', id(c))),
    suggest: async (c) => {
      const r = await suggestPrice(id(c), String(c.body.value ?? '')), s = r.price;
      if (!r.ok || !s) return refuse('refused', r.message ?? 'That did not work. Try again.', 422);
      return { message: `${s.day_cents ? `${money(s.day_cents)} a day, ${money(s.week_cents!)} a week, ${money(s.month_cents!)} a month. An estimate for this category; you decide.` : 'There is no estimate for this category yet.'}${s.near ? ` The middle price of ${s.near.count} live listings is ${money(s.near.day_cents)} a day.` : ''}` };
    },
    car: run(sendCar, (fd, c) => fd.set('id', id(c))),
    publish: async (c) => done(await publishListing(id(c))),
    pause: run(pauseListing, (fd, c) => fd.set('id', id(c))),
    photo: upload(uploadRoute, (c) => ({ kind: 'photo', listing: id(c), picked: String(c.body.picked ?? '') }), 'Photo added.'),
    alt: async (c) => { const r = await updatePhoto((await ownPhoto(c)).id, String(c.body.alt ?? '')); return r.ok ? { message: 'Saved.' } : refuse('refused', r.message ?? 'Not saved.', 422); },
    cover: async (c) => { const r = await coverPhoto((await ownPhoto(c)).id, Number(c.body.before) || 0); return r.ok ? { message: 'This is the cover now.', reload: true } : refuse('refused', r.message ?? 'Not changed.', 422); },
    unphoto: async (c) => { const r = await removePhoto((await ownPhoto(c)).id); return r.ok ? { message: 'Removed.', reload: true } : refuse('refused', r.message ?? 'Not removed.', 422); },
    addfile: upload(uploadRoute, (c) => ({ kind: 'file', listing: id(c), label: String(c.body.label ?? '').slice(0, 80) }), 'Added. Renters can download it from the listing page.'),
    unfile: run(removeFile, (fd, c) => { fd.set('id', String(c.body.file_id ?? '')); fd.set('listing_id', id(c)); }),
    rental: run(saveRentalSettings, (fd, c) => fd.set('id', id(c))),
    attributes: run(saveAttributes, (fd, c) => fd.set('id', id(c))),
    // the web form sends a hidden "off" beside the switch, so a switch left off must say so here too
    addon: run(addonSave, (fd, c) => { fd.set('id', id(c)); if (c.body.active === false) fd.set('active', 'off'); }),
    icallink: run(icalLink, (fd, c) => fd.set('id', id(c))),
    ical: run(icalImportSave, (fd, c) => fd.set('id', id(c))),
    payopts: run(listingPayOptions, (fd, c) => fd.set('id', id(c))),
    handoff: run(listingHandoffSave, (fd, c) => fd.set('id', id(c))),
    sale: run(listingSale, (fd, c) => fd.set('id', id(c))),
    currency: run(listerCurrency),
    answer: run(answerQuestion)
  }
});
