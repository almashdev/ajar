// What happens when something breaks, in lines. Pure, shared by the website and the phone app. It reads the deposit and the
// times from Settings and never says insurance: Ajar holds a deposit and decides claims, it does not insure anyone.
export interface ProtectionFacts { deposit: string | null; returnHours: number; answerDays: number; holdDays: number }
export const protectionLines = (f: ProtectionFacts): string[] => [
  f.deposit ? `A hold of ${f.deposit} is placed on your card the morning of pickup. It is a hold, not a charge.` : 'This item has no deposit hold.',
  'Take photos at pickup and at the return on the rental page. They settle most questions.',
  `The lister has ${f.returnHours} hours after the return to report damage. With no report, ${f.deposit ? `the hold is released. For vehicles it can stay up to ${f.holdDays} days, for tolls and tickets.` : 'the rental closes.'}`,
  `If there is a report, you see it and have ${f.answerDays} days to answer. Our team looks at both sides and decides.`,
  'You are responsible for loss or damage while you have the item. This is not insurance: check your own policy for costly items.'
];
