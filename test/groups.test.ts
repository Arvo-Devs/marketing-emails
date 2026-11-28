// The customer groups, the wait for new accounts and Repeat's spacing: the
// plain rules the page and the sender share, without a database.
import { describe, expect, test } from 'bun:test';
import { isForPerson, normalizeConfig } from '../src/config';
import { readGroups } from '../src/server/fields';
import { comesBackWeeks, customerGroupsFor, groupMatches, groupOf, isNewAccount, NEW_ACCOUNT_DAYS, REPEAT_GAP_DAYS } from '../src/shared/groups';
import { emailPrompt } from '../src/shared/prompts';
import { fakeConfig } from './fake-app';

const THREE = customerGroupsFor({ goal: 'Linked a creator', paying: 'Pays for an account' });
const TWO = customerGroupsFor({ goal: 'Linked a creator', paying: null });
const DAY = 24 * 60 * 60 * 1000;

describe('customer groups', () => {
  test('three groups with a free plan or trial, two without, in the product\'s own words', () => {
    expect(THREE.map((g) => [g.key, g.label])).toEqual([
      ['not-started', 'Not started'],
      ['free', 'Free only'],
      ['paying', 'Paying'],
    ]);
    expect(THREE.map((g) => g.description)).toEqual(['Not yet “Linked a creator”', '“Linked a creator”, doesn\'t pay', '“Pays for an account”']);
    expect(TWO.map((g) => g.key)).toEqual(['not-started', 'started']);
    expect(customerGroupsFor(null)).toEqual([]);
    expect(customerGroupsFor({ goal: '  ', paying: 'Pays' })).toEqual([]);
  });

  test('each person lands in one group from what the app says', () => {
    expect(groupOf(THREE, { reachedGoal: false, paying: false })).toBe('not-started');
    expect(groupOf(THREE, { reachedGoal: true, paying: false })).toBe('free');
    expect(groupOf(THREE, { reachedGoal: true, paying: true })).toBe('paying');
    // Paying counts first: someone who pays is a paying customer whatever else is true.
    expect(groupOf(THREE, { reachedGoal: false, paying: true })).toBe('paying');
    expect(groupOf(THREE, { paying: true })).toBe('paying');
    // The app didn't say whether they reached the goal: no group.
    expect(groupOf(THREE, {})).toBeNull();
    expect(groupOf(THREE, { reachedGoal: null, paying: false })).toBeNull();
    // Without a free plan, paying isn't read.
    expect(groupOf(TWO, { reachedGoal: true, paying: false })).toBe('started');
    expect(groupOf(TWO, { reachedGoal: false, paying: true })).toBe('not-started');
    // Groups off: nobody is in one.
    expect(groupOf([], { reachedGoal: true, paying: true })).toBeNull();
  });

  test('an email for Started reaches Free only and Paying, and the other way round', () => {
    expect(groupMatches([], 'free')).toBe(true);
    expect(groupMatches([], null)).toBe(true);
    expect(groupMatches(['free'], 'free')).toBe(true);
    expect(groupMatches(['free'], 'paying')).toBe(false);
    expect(groupMatches(['free'], null)).toBe(false);
    expect(groupMatches(['started'], 'paying')).toBe(true);
    expect(groupMatches(['started'], 'not-started')).toBe(false);
    expect(groupMatches(['paying'], 'started')).toBe(true);
    expect(groupMatches(['not-started'], 'started')).toBe(false);
  });

  test("an email is for a person in one of its groups and one of the app's own groups; groups off means everyone", () => {
    const on = { customerGroups: THREE };
    const free = { group: 'free' as const, audiences: ['agency'] };
    expect(isForPerson(on, { groups: ['free'], audience: [] }, free)).toBe(true);
    expect(isForPerson(on, { groups: ['free'], audience: ['creator'] }, free)).toBe(false);
    expect(isForPerson(on, { groups: ['paying'], audience: ['agency'] }, free)).toBe(false);
    expect(isForPerson(on, { groups: [], audience: [] }, { group: null, audiences: [] })).toBe(true);
    expect(isForPerson({ customerGroups: [] }, { groups: ['paying'], audience: [] }, { group: null, audiences: [] })).toBe(true);
  });

  test('the config takes the groups in the product\'s words, and leaves out ones it cannot use', () => {
    const lines: string[] = [];
    const base = fakeConfig({ db: () => null, log: (line) => lines.push(line) });
    expect(normalizeConfig({ ...base, customerGroups: { goal: 'Linked a creator', paying: 'Pays for an account' } }).customerGroups.map((g) => g.key)).toEqual(['not-started', 'free', 'paying']);
    expect(normalizeConfig({ ...base, customerGroups: { goal: 'Voted', paying: null } }).customerGroups.map((g) => g.key)).toEqual(['not-started', 'started']);
    expect(normalizeConfig(base).customerGroups).toEqual([]);
    expect(lines).toEqual([]);
    expect(normalizeConfig({ ...base, customerGroups: { goal: '', paying: 'Pays' } }).customerGroups).toEqual([]);
    expect(normalizeConfig({ ...base, customerGroups: { goal: 'Voted', paying: '' } }).customerGroups).toEqual([]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('customerGroups were left out');
  });

  test('an email may be for the groups this app has, and no others', () => {
    expect(readGroups({ groups: ['free', 'paying'] }, { customerGroups: THREE })).toEqual(['free', 'paying']);
    expect(readGroups({}, { customerGroups: THREE })).toEqual([]);
    expect(readGroups({ groups: ['started'] }, { customerGroups: THREE })).toMatchObject({ field: 'groups' });
    expect(readGroups({ groups: ['free', 'free'] }, { customerGroups: THREE })).toMatchObject({ field: 'groups' });
    expect(readGroups({ groups: 'free' }, { customerGroups: THREE })).toMatchObject({ field: 'groups' });
    expect(readGroups({ groups: ['free'] }, { customerGroups: [] })).toEqual({ error: "This app doesn't sort people into customer groups yet.", field: 'groups' });
    expect(readGroups({ groups: [] }, { customerGroups: [] })).toEqual([]);
  });
});

describe('new accounts and Repeat', () => {
  test(`an account is new for its first ${NEW_ACCOUNT_DAYS} days, and only when the app says when it was made`, () => {
    const now = new Date('2026-11-27T18:00:00Z');
    expect(isNewAccount(new Date(now.getTime() - 3 * DAY), now)).toBe(true);
    expect(isNewAccount(new Date(now.getTime() - 9.9 * DAY).toISOString(), now)).toBe(true);
    expect(isNewAccount(new Date(now.getTime() - 10 * DAY), now)).toBe(false);
    expect(isNewAccount(new Date(now.getTime() - 40 * DAY), now)).toBe(false);
    expect(isNewAccount(null, now)).toBe(false);
    expect(isNewAccount(undefined, now)).toBe(false);
    expect(isNewAccount('not a date', now)).toBe(false);
  });

  test('how often Repeat brings an email back: once round the line', () => {
    expect(REPEAT_GAP_DAYS).toBe(84);
    expect(comesBackWeeks('weekly', 12)).toBe(12);
    expect(comesBackWeeks('every_2_weeks', 6)).toBe(12);
    expect(comesBackWeeks('monthly', 3)).toBe(13);
    expect(comesBackWeeks('weekly', 0)).toBeNull();
  });
});

describe('the prompt and the groups', () => {
  const facts = { appName: 'Northwind', siteUrl: 'https://northwind.example', brandColor: '#0f766e' };

  test('with groups, it says how to write for each, in the product\'s words, numbered in order', () => {
    const prompt = emailPrompt({ ...facts, groups: THREE });
    expect(prompt).toContain("Who it's for. If I name a customer group at the end");
    expect(prompt).toContain('- Not started (Not yet “Linked a creator”): they signed up');
    expect(prompt).toContain('- Free only (“Linked a creator”, doesn\'t pay): they use it for free');
    expect(prompt).toContain('- Paying (“Pays for an account”): they pay');
    expect([...prompt.matchAll(/^(\d)\. /gm)].map((m) => m[1])).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(prompt.endsWith('The email is about: ')).toBe(true);
    expect(prompt).not.toMatch(/[–—]/);
  });

  test('without groups, it has no group section', () => {
    const prompt = emailPrompt({ ...facts, groups: [] });
    expect(prompt).not.toContain("Who it's for");
    expect([...prompt.matchAll(/^(\d)\. /gm)].map((m) => m[1])).toEqual(['1', '2', '3', '4', '5', '6']);
  });
});
