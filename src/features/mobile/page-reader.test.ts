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

test('forms, scripts, hidden parts and unsafe links are left out; streamed parts are kept', () => {
  const d = pageToDoc(page(`<form><label>Name<input name="n"></label></form><script>var a = "<p>no</p>";</script><p aria-hidden="true">no</p><div hidden id="S:0"><p>streamed</p></div><a href="javascript:alert(1)">bad</a>`), O, '/x');
  assert.equal(d.title, 'Rent a tent');
  assert.deepEqual(d.blocks, [{ t: 'p', text: 'streamed' }, { t: 'p', text: 'bad' }]);
  assert.equal(appHref('//evil.test/x', O), undefined);
  assert.equal(appHref('https://other.test/', O), 'https://other.test/');
});
