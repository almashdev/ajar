// What the live chat says first on a public page, up to four lines in a visit (platform REQ-145). Each line stands on its own and promises no
// price and no date. Pages with nothing to ask about stay silent.
const QUIET = /^\/(careers|privacy|terms|cancellation-policy|report|photo-credits|offline|wanted|request|st)(\/|$)/;
const ALL = ['Tell us what you need and for which days, and we help you find it.', 'Ask how renting works here: the request, the deposit, the handover. Common questions get an answer right away.', 'Leave your email in the chat and the answer reaches you there too.'];
const LINES: [RegExp, string[]][] = [
  [/^\/(list-your-items|earn|lend)(\/|$)/, ['Tell us what you have at home, and we explain how listing it works.', 'Ask how your item is protected while somebody rents it.']],
  [/^\/listing(\/|$)/, ['Ask anything about this item before you send a request.', 'Tell us your days, and we explain the next step.']],
  [/^\/(rent|rent-a|catalogue|search|in|where|collections|shops|cars-for-rent|stays-boats-chauffeurs)(\/|$)/, ["If you don't see the right item here, tell us what you're looking for."]],
  [/^\/trust-and-safety(\/|$)/, ['Ask how we check people and what happens if something breaks.']],
  [/^\/(faq|how-it-works|answers|guide|blog|notes|compare|rent-vs-buy)(\/|$)/, ['If your question is not on this page, write it here.']],
  [/^\/contact(\/|$)/, ['You can write to us here instead of the form.']],
];
export const chatLines = (path: string): readonly string[] | null => (QUIET.test(path) ? null : [...(LINES.find(([re]) => re.test(path))?.[1] ?? []), ...ALL].slice(0, 4));
