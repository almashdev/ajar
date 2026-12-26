import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appHref, pageToDoc } from './page-reader.ts';

const O = 'https://ajar.rent';
const page = (main: string) => `<!doctype html><html><head><title>Rent a tent | Ajar</title></head><body><header><a href="/">Ajar</a></header><main id="main">${main}</main><footer>foot</footer></body></html>`;

test('headings, words, links and lists become native blocks; the first h1 is the title', () => {
  const d = pageToDoc(page(`<div class="wrap"><nav class="crumbs">Home</nav><h1>Rent a tent</h1><p class="muted">Borrow &amp; return.</p>
    <p>See <a href="/how-it-works">how it works</a>.</p><ul><li>One</li><li>Two</li></ul><ol class="steps"><li><b>Find it</b>Search nearby.</li></ol></div>`), O, '/x');
  assert.equal(d.title, 'Rent a tent');
  assert.deepEqual(d.blocks, [
    { t: 'quiet', text: 'Borrow & return.' },
    { t: 'rich', parts: [{ text: 'See ' }, { text: 'how it works', to: '/how-it-works' }, { text: '.' }] },
    { t: 'bullets', items: ['One', 'Two'] },
    { t: 'steps', items: [{ title: 'Find it', text: 'Search nearby.' }] }
  ]);
});

test('a linked card opens its page; buttons, facts, chips, tables and questions keep their shape', () => {
  const d = pageToDoc(page(`<ul class="cards"><li><a href="/listing/blue-tent"><div><img src="/media/a.jpg" alt="A tent" width="400" height="300"></div><h3>Blue tent</h3><span>$10 a day</span></a></li></ul>
    <p class="row"><a class="btn btn--primary" href="${O}/rent">Browse</a></p><ul class="facts"><li><b>3</b>live listings</li></ul><ul class="chips"><li><a href="/in/toronto">Toronto</a></li></ul>
    <table><tr><th>A</th></tr><tr><td>1</td></tr></table><details><summary>Why?</summary><p>Because.</p></details>`), O, '/x');
  assert.deepEqual(d.blocks, [
    { t: 'card', to: '/listing/blue-tent', blocks: [{ t: 'image', src: `${O}/media/a.jpg`, alt: 'A tent', ratio: 1.33 }, { t: 'h3', text: 'Blue tent' }, { t: 'p', text: '$10 a day' }] },
    { t: 'button', label: 'Browse', to: '/rent', kind: 'primary' },
    { t: 'stats', items: [{ value: '3', label: 'live listings' }] },
    { t: 'chips', items: [{ label: 'Toronto', to: '/in/toronto' }] },
    { t: 'table', head: ['A'], rows: [['1']] },
    { t: 'faq', items: [{ q: 'Why?', a: 'Because.' }] }
  ]);
});

test('the cards of the marketplace become the app\u2019s picture cards, price first', () => {
  const d = pageToDoc(page(`<ul class="fgrid"><li class="fc"><a href="/request/1"><span class="fc-ph"><img src="/examples/drawn/tent-1.webp" alt="A tent" width="400" height="400"><span class="fc-tag">Example picture</span></span><span class="fc-price">$45<small> a day</small></span><h3 class="fc-title">Party tent</h3><span class="fc-where">Mississauga, 12 km</span><span class="fc-by">Sample Tents</span></a></li>
    <li class="fc"><a href="/listing/drill"><span class="fc-price">Price on request</span><h3 class="fc-title">Drill</h3><span class="fc-where">Toronto</span></a></li></ul>`), O, '/x');
  assert.deepEqual(d.blocks, [{ t: 'custom', key: 'cards', props: { cards: [
    { to: '/request/1', title: 'Party tent', price: '$45', unit: 'a day', lines: ['Mississauga, 12 km', 'Sample Tents'], image: `${O}/examples/drawn/tent-1.webp`, alt: 'A tent', tag: 'Example picture' },
    { to: '/listing/drill', title: 'Drill', price: 'Price on request', lines: ['Toronto'] }] } }]);
});

test('a tile keeps its name apart from its examples, and the calculator of List your items is the app\u2019s own form', () => {
  const d = pageToDoc(page('<div class="earn" data-form="earn"><fieldset><legend>I have a</legend><label>Projector</label><label>Drill</label></fieldset><span>You could keep about</span><b>$97</b></div><ul class="tiles"><li><a class="tile" href="/rent/tools"><span class="dw"></span><span class="tile-text"><b>Tools</b><span class="tile-eg">drill, ladder</span></span></a></li></ul>'), O, '/x');
  assert.deepEqual(d.blocks, [{ t: 'custom', key: 'site-form', props: { form: 'earn' } }, { t: 'list', items: [{ id: '/rent/tools', to: '/rent/tools', title: 'Tools', detail: 'drill, ladder' }] }]);
});

test('forms, scripts, hidden parts and unsafe links are left out; streamed parts are kept', () => {
  const d = pageToDoc(page(`<form><label>Name<input name="n"></label></form><script>var a = "<p>no</p>";</script><p aria-hidden="true">no</p><div hidden id="S:0"><p>streamed</p></div><a href="javascript:alert(1)">bad</a>`), O, '/x');
  assert.equal(d.title, 'Rent a tent');
  assert.deepEqual(d.blocks, [{ t: 'p', text: 'streamed' }, { t: 'p', text: 'bad' }]);
  assert.equal(appHref('//evil.test/x', O), undefined);
  assert.equal(appHref('https://other.test/', O), 'https://other.test/');
});

test('rental shops become cards that open the shop; a long list ends in "See all"; a form spot carries its start values', () => {
  const d = pageToDoc(page(`<ul class="shop-cards"><li><h3><a href="/shops/sample-tents-toronto">Sample Tents</a></h3><p>Party tents</p><a class="btn" href="/request/11111111-1111-4111-8111-111111111111">Ask</a></li></ul>
    <details class="more-shops" data-all="/shops?place=toronto"><summary>Show 9 more</summary><ul class="shop-cards"><li><h3><a href="/shops/x">X</a></h3></li></ul></details>
    <dl class="kv links"><dt>Town</dt><dd><a href="/in/toronto">Toronto</a></dd><dt>Website</dt><dd><a href="https://shop.example.test/">shop.example.test</a></dd></dl>
    <section data-form="wanted" data-start="{&quot;title&quot;:&quot;Party tent&quot;}"><h2>Tell us</h2><form><input name="title"></form></section>`), O, '/x');
  const [card, all, kv, site, spot] = d.blocks;
  assert.equal(card?.t === 'card' && card.to, '/shops/sample-tents-toronto');
  assert.ok(card?.t === 'card' && card.blocks.some((b) => b.t === 'button' && b.to === '/request/11111111-1111-4111-8111-111111111111'));
  assert.deepEqual(all, { t: 'button', label: 'See all rental shops', to: '/shops?place=toronto', kind: 'quiet' });
  assert.equal(kv?.t, 'kv');
  assert.deepEqual(site, { t: 'button', label: 'Open the website', to: 'https://shop.example.test/', kind: 'quiet' });
  assert.deepEqual(spot, { t: 'custom', key: 'site-form', props: { title: 'Party tent', form: 'wanted' } });
});

test('words the page keeps apart with style stay apart, and facts, tiles and folded tables keep their shape', () => {
  const d = pageToDoc(page(`<ul class="x"><li><b>$18 <small>a day</small></b>estimated price</li><li><b>3</b><span>listings</span></li></ul><ul class="tiles"><li><a href="/rent/tools"><b>Tools</b><span>drill, ladder</span></a></li></ul>
    <p><b>Tip:</b>start early, <a href="/faq">ask</a>.</p><details><summary>See the full table</summary><table><tr><th>Length</th></tr><tr><td>A day</td></tr></table></details>`), O, '/x');
  assert.deepEqual(d.blocks, [
    { t: 'stats', items: [{ value: '$18 a day', label: 'estimated price' }, { value: '3', label: 'listings' }] },
    { t: 'list', items: [{ id: '/rent/tools', to: '/rent/tools', title: 'Tools', detail: 'drill, ladder' }] },
    { t: 'rich', parts: [{ text: 'Tip:', bold: true }, { text: 'start early, ' }, { text: 'ask', to: '/faq' }, { text: '.' }] },
    { t: 'h3', text: 'See the full table' }, { t: 'table', head: ['Length'], rows: [['A day']] }
  ]);
  assert.deepEqual(pageToDoc(page(''), O, '/x').blocks, [{ t: 'quiet', text: 'Nothing here yet. Check back soon.' }]);
});

test('a list of links becomes rows, the contents of a long page are left out, and amounts line up', () => {
  const d = pageToDoc(page(`<ul><li><a href="#a">Part one</a></li><li><a href="#b">Part two</a></li></ul><ul class="row"><li><a href="/guide/pay">Paying</a></li></ul><ul><li>A day <b>$18</b></li><li>A week <b>$90</b></li></ul><ul><li class="vz-stat"><span class="vz-stat__v"><b>$18</b><small>a day</small></span><span class="vz-stat__l">lowest price</span></li></ul>`), O, '/x');
  assert.deepEqual(d.blocks, [{ t: 'list', items: [{ id: '/guide/pay', to: '/guide/pay', title: 'Paying' }] }, { t: 'kv', rows: [['A day', '$18'], ['A week', '$90']] }, { t: 'stats', items: [{ value: '$18 a day', label: 'lowest price' }] }]);
});

test('the drawn steps of How Ajar works show once: the page\u2019s own step cards, never the joined words of the drawing too', () => {
  const d = pageToDoc(page('<ol class="how"><li>Find it</li><li>Ask</li></ol><ol class="steps"><li><b>Find it</b>Search nearby.</li></ol>'), O, '/x');
  assert.ok(!JSON.stringify(d.blocks).includes('"Ask"'));
  assert.equal(d.blocks.length, 1);
});
