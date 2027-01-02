import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The store answers say what this page says: a change to one is a change to both (apps/ajar-native/store/console_answers.md).
test('the privacy page names who reads the chat, the alert token and app errors', () => {
  const page = readFileSync('src/app/(site)/privacy/page.tsx', 'utf8');
  for (const words of ['AI services run by Cloudflare and Anthropic', 'asks you before your first words are sent', 'a token that reaches your phone', 'When the app hits an error']) assert.ok(page.includes(words), words);
});
