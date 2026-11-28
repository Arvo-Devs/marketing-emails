// What the routes answer and accept, shared by the server and the pages.
// Times are ISO 8601 strings.
import type { Cadence } from './schedule';

/** A group of people the app names ("Agencies", "Creators"). A post or email for some groups reaches only them; one for none reaches everyone. */
export type Audience = Readonly<{ key: string; label: string }>;

/** A customer group every product has (../shared/groups): Not started, Free only, Paying, or Started where there is no free plan. */
export type CustomerGroupKey = 'not-started' | 'free' | 'paying' | 'started';

/** A customer group as the page shows it: its name, and who is in it in the product's own words. */
export type CustomerGroup = Readonly<{ key: CustomerGroupKey; label: string; description: string }>;

/** A What's New post as the roundup shows it (read from @arvo/whats-new's table). */
export type PostView = Readonly<{
  id: string;
  title: string;
  summary: string;
  coverUrl: string | null;
  publishedAt: string;
}>;

/** The words the page fills in the email prompt with. */
export type PromptFacts = Readonly<{
  appName: string;
  siteUrl: string;
  /** The brand color, like #4f46e5: the email's header band, its table column and its button. */
  brandColor: string;
  /** The product's customer groups, so the writer can say who an email is for. Empty when the app doesn't give them. */
  groups: readonly CustomerGroup[];
}>;

export type EmailKind = 'roundup' | 'feature';
export type EmailStatus = 'queued' | 'sending' | 'sent' | 'stopped';

/** An email waiting its turn, or going out now. */
export type QueuedEmail = Readonly<{
  id: string;
  kind: EmailKind;
  status: EmailStatus;
  subject: string;
  preheader: string;
  /** A roundup's headline and line at the top. */
  headline: string;
  body: string;
  /** A written email's HTML. */
  html: string;
  /** The app's own groups it is for (Audience keys). Empty is everyone. */
  audience: readonly string[];
  /** The customer groups it is for. Empty is everyone. */
  groups: readonly CustomerGroupKey[];
  /** A copy put back in the line by Repeat or Send again. */
  repeat: boolean;
  /** False for a waiting email someone turned off: it keeps its place, and the schedule skips it. */
  active: boolean;
  /** About how many people it reaches if it went now (not counting anyone it skips for having had it within 12 weeks). Null when the app's list can't be read, or for a roundup. */
  reach: number | null;
  /** Queued: the slot it is lined up for, if the schedule reaches it. Sending: its slot. */
  slotAt: string | null;
  /** A roundup: the posts it carries now (queued) or carried (sent). */
  posts: readonly PostView[];
  /** Sending: how far it got. */
  progress: Readonly<{ sent: number; failed: number }> | null;
  /** Sending stopped for a while: what went wrong, and when it tries again. */
  lastError: string | null;
  retryAfter: string | null;
}>;

/** An email that went out (or was stopped part way). */
export type SentEmail = Readonly<{
  id: string;
  kind: EmailKind;
  status: 'sent' | 'stopped';
  subject: string;
  slotAt: string | null;
  finishedAt: string | null;
  sent: number;
  failed: number;
  unsubscribed: number;
  /** People who clicked a link in it, at least once. */
  clicked: number;
  /**
   * With customer groups: of the people it went to while Not started or Free
   * only, how many have moved on to a later group. Settled 7 days after it
   * went out; before that, so far. Null without customer groups.
   */
  movedOn: Readonly<{ n: number; of: number; settled: boolean }> | null;
}>;

export type MarketingSettings = Readonly<{
  sending: boolean;
  cadence: Cadence;
  weekday: number;
  time: string;
  firstSendOn: string | null;
  roundups: boolean;
  /** When a written email has gone out, a copy goes back to the end of the line. */
  repeat: boolean;
  timeZone: string;
}>;

/** What the email preview needs to draw an email the way it goes out. */
export type EmailBrand = Readonly<{
  name: string;
  logoUrl: string | null;
  color: string;
  /** A second color from the product's palette, for the label above the headline. Default: a warm amber. */
  accent?: string | null;
  siteUrl: string;
  postalAddress: string;
  /** The What's New page, as a full address (the site when the app has none). */
  pageUrl: string;
}>;

export type ManageEmailsAnswer = Readonly<{
  /** What the app's setup still needs before anything can go out, in plain words. Empty when it is ready. */
  missing: readonly string[];
  settings: MarketingSettings;
  /** "Every other Tuesday at 10:00 AM" */
  scheduleText: string;
  /** The next few slots. */
  nextSlots: readonly string[];
  queue: readonly QueuedEmail[];
  sending: QueuedEmail | null;
  sent: readonly SentEmail[];
  audience: Readonly<{
    /** Everyone who may get marketing emails now: not unsubscribed, and past their first 10 days. Null when the app's list can't be read. */
    count: number | null;
    unsubscribed: number;
    /** New accounts waiting out their first 10 days. */
    waiting: number;
    /** With customer groups on: people the app's list puts in no group (it doesn't say whether they reached the goal). They get only emails for everyone. */
    ungrouped: number;
  }>;
  brand: EmailBrand;
  audiences: readonly Audience[];
  /** The product's customer groups, with how many people are in each now. Empty when the app doesn't give them. */
  customerGroups: readonly (CustomerGroup & { count: number | null })[];
  /** The signed-in person's address, where "Send a test" goes to start with. */
  testTo: string | null;
  /** Live What's New posts waiting for the next roundup. */
  roundupPosts: readonly PostView[];
  /** False when the app has no What's New (or its table isn't in this database): no roundups, only written emails. */
  whatsNew: boolean;
  facts: PromptFacts;
}>;

export type EmailInput =
  | Readonly<{ kind: 'feature'; subject: string; preheader: string; html: string; audience: readonly string[]; groups: readonly CustomerGroupKey[] }>
  | Readonly<{ kind: 'roundup'; subject: string; preheader: string; headline: string; body: string }>;

export type SettingsInput = Readonly<
  Partial<{ sending: boolean; cadence: Cadence; weekday: number; time: string; roundups: boolean; repeat: boolean }>
>;

/** GET me/emails: the signed-in person's own choice. `available` is false when the app sends no marketing emails. */
export type MyEmailsAnswer = Readonly<{ available: boolean; subscribed: boolean }>;

export type ImageAnswer = Readonly<{ id: string; url: string; fullUrl: string }>;

/** GET manage/images: the pictures uploaded so far, newest first, with the links to put in HTML. */
export type ImagesAnswer = Readonly<{ images: readonly Readonly<{ id: string; url: string; fullUrl: string; type: string; bytes: number; createdAt: string }>[] }>;

export type TestAnswer = Readonly<{ to: string }>;

/** "Send a test": the email in the editor, and where to send it (default: the person asking). */
export type TestInput = EmailInput & Readonly<{ to?: string }>;
