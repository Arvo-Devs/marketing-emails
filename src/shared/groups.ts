// The customer groups every product has, the same in every app (README,
// "Customer groups"):
//
// - Not started: signed up, hasn't reached the product's goal yet (the last
//   step of its Sign-up funnel, like "Linked a creator").
// - Free only: reached the goal, pays nothing (a free plan or a trial).
// - Paying: pays.
//
// A product with no free plan or trial has two: Not started and Started.
// The app says, for each person, whether they reached the goal and whether
// they pay; these rules put them in their group. Each email can be for some
// of the groups; the app's own groups (Agencies, Creators) narrow it
// further.
//
// Also here: the wait before a new account gets marketing emails, and how
// often Repeat brings each email back. Plain functions, no Node, so the page
// and the server agree.
import type { CustomerGroup, CustomerGroupKey } from './api';
import type { Cadence } from './schedule';

export const GROUP_KEYS: readonly CustomerGroupKey[] = ['not-started', 'free', 'paying', 'started'];

/** Nobody gets a marketing email in their first 10 days: Retention emails is writing to them then. */
export const NEW_ACCOUNT_DAYS = 10;

/** Nobody gets the same email (or a copy of it) twice within 12 weeks. */
export const REPEAT_GAP_DAYS = 84;

/** "Moved on" settles this long after an email went out, so emails compare fairly. */
export const MOVED_ON_DAYS = 7;

/** How far along each group is. Moving to a higher number is moving on. */
const RANK: Record<CustomerGroupKey, number> = { 'not-started': 0, free: 1, started: 1, paying: 2 };

/** True for a group someone can still move on from: Not started, Free only. */
export function canMoveOn(group: string | null | undefined): boolean {
  return group === 'not-started' || group === 'free';
}

/** True when someone in `before` when the email went out is further along now. */
export function movedOn(before: string | null | undefined, now: CustomerGroupKey | null): boolean {
  if (!canMoveOn(before) || !now) return false;
  return RANK[now] > RANK[before as CustomerGroupKey];
}

/** The longest goal or paying words the page shows. */
export const GROUP_WORDS_MAX = 80;

/** The groups for a product, in its own words. Empty when the app doesn't give them. */
export function customerGroupsFor(words: Readonly<{ goal: string; paying: string | null }> | null): CustomerGroup[] {
  if (!words) return [];
  const goal = words.goal.trim();
  if (!goal) return [];
  const paying = words.paying?.trim() || null;
  if (!paying) {
    return [
      { key: 'not-started', label: 'Not started', description: `Not yet “${goal}”` },
      { key: 'started', label: 'Started', description: `“${goal}”` },
    ];
  }
  return [
    { key: 'not-started', label: 'Not started', description: `Not yet “${goal}”` },
    { key: 'free', label: 'Free only', description: `“${goal}”, doesn't pay` },
    { key: 'paying', label: 'Paying', description: `“${paying}”` },
  ];
}

/** The group this person is in, from what the app says about them. Null when groups are off, or the app didn't say whether they reached the goal. */
export function groupOf(groups: readonly Pick<CustomerGroup, 'key'>[], person: Readonly<{ reachedGoal?: boolean | null; paying?: boolean | null }>): CustomerGroupKey | null {
  if (!groups.length) return null;
  const withPaying = groups.some((group) => group.key === 'paying');
  if (withPaying && person.paying === true) return 'paying';
  if (person.reachedGoal === true) return withPaying ? 'free' : 'started';
  if (person.reachedGoal === false) return 'not-started';
  return null;
}

/**
 * True when an email for these groups reaches someone in this group. Empty
 * is everyone. An email for Started reaches Free only and Paying, and the
 * other way round, so an email keeps its people when the product adds or
 * drops a free plan.
 */
export function groupMatches(emailGroups: readonly string[], group: CustomerGroupKey | null): boolean {
  if (!emailGroups.length) return true;
  if (!group) return false;
  if (emailGroups.includes(group)) return true;
  if (group === 'free' || group === 'paying') return emailGroups.includes('started');
  if (group === 'started') return emailGroups.includes('free') || emailGroups.includes('paying');
  return false;
}

/** True while an account is in its first NEW_ACCOUNT_DAYS. False when the app didn't say when it was made. */
export function isNewAccount(signedUpAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!signedUpAt) return false;
  const at = signedUpAt instanceof Date ? signedUpAt : new Date(signedUpAt);
  const time = at.getTime();
  if (Number.isNaN(time)) return false;
  return now.getTime() - time < NEW_ACCOUNT_DAYS * 24 * 60 * 60 * 1000;
}

const WEEKS: Record<Cadence, number> = { weekly: 1, every_2_weeks: 2, monthly: 52 / 12 };

/** With Repeat on, about how many weeks until an email comes back: the line goes round once first. Null for an empty line. */
export function comesBackWeeks(cadence: Cadence, emailsInLine: number): number | null {
  if (emailsInLine < 1) return null;
  return Math.round(emailsInLine * WEEKS[cadence]);
}
