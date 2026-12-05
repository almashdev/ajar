import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineEmails, contentRange, textContent, CONTENT_START, CONTENT_END } from './combine.ts';

const RULE = '='.repeat(40), FOOT = '-'.repeat(40);
const html = (title: string) => `<html><body><div style="display:none;">preview</div><table><tr><td>Header</td></tr>${CONTENT_START}<tr><td class="px">${title} body <a href="https://example.test/${title}">Open</a></td></tr>${CONTENT_END}<tr><td>Help line and footer</td></tr></table></body></html>`;
const txt = (title: string) => `Example Co\n${RULE}\n${title} body\n${FOOT}\nHelp and footer`;
const part = (t: string) => ({ subject: `Subject of ${t}`, html: html(t), text: txt(t) });

test('combine: content is found between the markers', () => {
  const r = contentRange(html('a'));
  assert.ok(r && r[1] > r[0]);
  assert.equal(contentRange('<p>nothing</p>'), null);
});

test('combine: one email, one subject, each part a section with its own button, one footer', () => {
  const out = combineEmails('Update on your order', [part('one'), part('two'), part('three')]);
  assert.equal(out.subject, 'Update on your order');
  assert.equal((out.html.match(/<\/html>/g) ?? []).length, 1);
  assert.equal((out.html.match(/Help line and footer/g) ?? []).length, 1);
  assert.match(out.html, /2 of 3/);
  assert.match(out.html, /Subject of two/);
  for (const t of ['one', 'two', 'three']) assert.ok(out.html.includes(`https://example.test/${t}`), t);
  assert.match(out.html, />Update on your order</, 'preview line names what is inside');
  assert.match(out.text, /^Example Co/);
  assert.match(out.text, /3 of 3: Subject of three/);
  assert.equal((out.text.match(/^-{40}$/gm) ?? []).length, 1);
});

test('combine: a lone email goes as it is', () => {
  const p = part('solo');
  assert.deepEqual(combineEmails('ignored', [p]), p);
  assert.throws(() => combineEmails('x', []));
});

test('combine: a part in an unknown layout still goes, as its words', () => {
  const out = combineEmails('Two', [part('a'), { subject: 'B', html: '<p>plain</p>', text: `Example Co\n${RULE}\nHello <there>\n${FOOT}\nfoot` }]);
  assert.match(out.html, /Hello &lt;there&gt;/);
  assert.equal(textContent(`a\n${RULE}\nmiddle\n${FOOT}\nend`), 'middle');
});
