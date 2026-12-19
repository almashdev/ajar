// Live chat topics only Ajar answers (REQ-103; kit chat instant reply, CarmaCars REQ-1145). An insurance, damage or payment
// question reads a fixed answer at once, then a person replies. The lines never state a price, a promise or a contact.
import type { Escalation } from '@almash/kit/chat';

export const ESCALATE: Array<[Escalation, RegExp]> = [['insurance', /\b(insurance|insured|coverage|covered|liability)\b/i]];
export const HOLD: Partial<Record<Escalation, string>> = {
  insurance: 'A card hold on the renter covers damage, and the item is photographed at handover. A team member will reply here shortly with the details for your rental.',
  problem: 'If anyone is hurt, call 911 first. A team member will reply here shortly.',
  payment: 'We will check the payment on our side. A team member will reply here shortly.'
};
