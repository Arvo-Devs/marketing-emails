/**
 * The routes, mounted under basePath (default /api/marketing-emails) by one
 * catch-all route file in the app.
 *
 * Anyone signed in:
 *   GET    me/emails              their own yes or no to marketing emails
 *   POST   me/emails { subscribed }
 *
 * Admin › Marketing emails (canManage):
 *   GET    manage                 the schedule, the line, what went out
 *   POST   manage/settings
 *   POST   manage/emails          a new written email, at the end of the line
 *   POST   manage/emails/<id>     a change to a waiting email
 *   DELETE manage/emails/<id>
 *   POST   manage/emails/<id>/move { direction: 'up' | 'down' }
 *   POST   manage/emails/<id>/stop
 *   POST   manage/emails/<id>/again  a written email that went out, back at the end of the line
 *   POST   manage/emails/<id>/active { on }  turns a waiting written email on or off
 *   GET    manage/emails/<id>/view  a sent email as it went out
 *   POST   manage/test            sends the email in the body, marked as a test, to `to` (default: the person asking)
 *   GET    manage/images          the pictures so far, with their links
 *   POST   manage/images          a picture, as the request body
 *
 * Anyone, no sign-in:
 *   GET    images/<id>            a picture (they go out in emails)
 *   GET    unsubscribe?t=         the page an email's Unsubscribe link opens
 *   GET    c/<token>/<link>       a link in a sent email: counts the click, goes on to where the email pointed
 *   POST   unsubscribe?t=         its button, and inboxes' one-click Unsubscribe
 *
 * Changes are only taken from the site's own pages (siteHosts), except the
 * unsubscribe link, which carries its own secret. Every answer is no-store
 * except pictures.
 */
import type { MarketingSql, MarketingUser, ResolvedConfig } from '../config';
import { emailBrand, isForPerson } from '../config';
import type { CustomerGroupKey, ManageEmailsAnswer, PromptFacts, QueuedEmail, SentEmail } from '../shared/api';
import { campaignName, renderEmail } from '../shared/email';
import { LIMITS } from '../shared/limits';
import { groupOf, isNewAccount, movedOn } from '../shared/groups';
import { describeSchedule } from '../shared/schedule';
import { isFieldError, isUuid } from './fields';
import { apiError, fromOwnPage, invalid, json, manager, noContent, notFound, oneLine, readBytesUpTo, readJson, signedIn, unavailable } from './http';
import { imageResponse, listImages, saveImage, sniffImage } from './images';
import {
  createEmail,
  deleteEmail,
  isUnsubscribed,
  moveEmail,
  postsOf,
  queueCopy,
  queueView,
  readEmailInput,
  readSettings,
  readSettingsInput,
  resubscribe,
  saveSettings,
  sendingView,
  sentEmail,
  sentView,
  setActive,
  stopEmail,
  syncRoundup,
  unsubscribe,
  unsubscribedCount,
  updateEmail,
} from './marketing';
import { htmlPage, UNSUBSCRIBE_WORDS } from './pages';
import { whatsNewInstalled } from './roundup';
import type { Sender } from './sender';

export type RouteHandler = (request: Request) => Promise<Response>;
export type MarketingRouteHandlers = Readonly<{ GET: RouteHandler; POST: RouteHandler; DELETE: RouteHandler }>;

const AUDIENCE_CACHE_MS = 5 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{10,100}$/;
const LINK_ID = /^[0-9a-f]{16}$/;
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** One person on the app's list, as the page counts them: never an address. */
type Counted = Readonly<{ id: string; group: CustomerGroupKey | null; audiences: readonly string[]; signedUpAt: Date | string | null }>;

/** Who the page counts now: everyone on the app's list who has not unsubscribed, the new accounts apart. */
type Audience = Readonly<{ ready: readonly Counted[]; waiting: number; unsubscribed: number }> | null;
/** A request that carries an email's HTML: the page itself, written as JSON (quotes and line breaks escaped), plus the other fields. */
const HTML_BODY_MAX = LIMITS.html * 2 + 64 * 1024;

/** The address a picture is served at: on the site (for the page), or in full (for emails and for pasting into HTML). */
export function imagePath(config: Pick<ResolvedConfig, 'basePath' | 'siteUrl'>, id: string, full = false): string {
  const path = `${config.basePath}/images/${id}`;
  return full && config.siteUrl ? `${config.siteUrl}${path}` : path;
}

export function createRouteHandlers<User extends MarketingUser>(config: ResolvedConfig<User>, sender: Sender): MarketingRouteHandlers {
  let audienceCache: { at: number; people: Counted[] | null } | null = null;
  const facts: PromptFacts = { appName: config.brand.name, siteUrl: config.siteUrl, brandColor: config.brand.color, groups: config.customerGroups };

  function fieldError(error: { error: string; field: string }): Response {
    return invalid(error.error, error.field);
  }

  /** The app's list, read at most every 5 minutes, as the page counts it. Null when the app can't list them right now. */
  async function audience(sql: MarketingSql): Promise<Audience> {
    if (!audienceCache || Date.now() - audienceCache.at > AUDIENCE_CACHE_MS) {
      let people: Counted[] | null = null;
      try {
        const list = await config.recipients();
        if (Array.isArray(list)) {
          const emails = new Set<string>();
          people = [];
          for (const person of list) {
            const email = typeof person?.email === 'string' ? person.email.trim().toLowerCase() : '';
            if (!person?.id || !email.includes('@') || emails.has(email)) continue;
            emails.add(email);
            people.push({
              id: person.id,
              group: groupOf(config.customerGroups, person),
              audiences: Array.isArray(person.audiences) ? person.audiences : [],
              signedUpAt: person.signedUpAt ?? null,
            });
          }
        }
      } catch (error) {
        config.log('[Marketing emails] the app could not list who gets the emails', error);
      }
      audienceCache = { at: Date.now(), people };
    }
    if (!audienceCache.people) return null;
    const unsubscribed = new Set((await sql<{ user_id: string }[]>`select user_id from marketing_unsubscribes`).map((row) => row.user_id));
    const now = new Date();
    const allowed = audienceCache.people.filter((person) => !unsubscribed.has(person.id));
    const ready = allowed.filter((person) => !isNewAccount(person.signedUpAt, now));
    return { ready, waiting: allowed.length - ready.length, unsubscribed: unsubscribed.size };
  }

  /**
   * "Moved on so far" for sent emails whose count isn't settled yet: of the
   * people each went to while Not started or Free only, how many are further
   * along now, by the app's list as last read. Settled counts stay as they are.
   */
  async function fillMovedOn(sql: MarketingSql, sent: readonly SentEmail[]): Promise<SentEmail[]> {
    const people = audienceCache?.people;
    if (!config.customerGroups.length || !people) return sent.map((email) => (config.customerGroups.length ? email : { ...email, movedOn: null }));
    const open = sent.filter((email) => !email.movedOn).map((email) => email.id);
    if (!open.length) return [...sent];
    const groupNow = new Map(people.map((person) => [person.id, person.group]));
    const rows = await sql<{ email_id: string; user_id: string; group_at_send: string }[]>`
      select email_id, user_id, group_at_send from marketing_deliveries
      where email_id = any(${open}::uuid[]) and status = 'sent' and group_at_send in ('not-started', 'free')
    `;
    const counts = new Map<string, { n: number; of: number }>();
    for (const row of rows) {
      const count = counts.get(row.email_id) ?? { n: 0, of: 0 };
      count.of += 1;
      if (movedOn(row.group_at_send, groupNow.get(row.user_id) ?? null)) count.n += 1;
      counts.set(row.email_id, count);
    }
    return sent.map((email) => (email.movedOn ? email : { ...email, movedOn: { ...(counts.get(email.id) ?? { n: 0, of: 0 }), settled: false } }));
  }

  /** How many people a written email reaches now; null for a roundup (each person gets their posts) or when the list can't be read. */
  function reachOf(people: Audience, email: QueuedEmail): number | null {
    if (!people || email.kind !== 'feature') return null;
    return people.ready.filter((person) => isForPerson(config, email, person)).length;
  }

  // ---- anyone signed in ----

  async function myEmails(request: Request): Promise<Response> {
    const ctx = await signedIn(request, config);
    if (ctx instanceof Response) return ctx;
    return json({ available: true, subscribed: !(await isUnsubscribed(ctx.sql, ctx.user.id)) });
  }

  async function setMyEmails(request: Request): Promise<Response> {
    const ctx = await signedIn(request, config);
    if (ctx instanceof Response) return ctx;
    const body = await readJson(request, 1024);
    if (body instanceof Response) return body;
    if (typeof body.subscribed !== 'boolean') return invalid('Say yes or no.', 'subscribed');
    if (ctx.user.viewedAs) return apiError('permission', 'viewing_as', "You're viewing as someone else, so their email choice stays theirs.");
    if (body.subscribed) await resubscribe(ctx.sql, ctx.user.id);
    else await unsubscribe(ctx.sql, ctx.user.id, null);
    return json({ available: true, subscribed: body.subscribed });
  }

  // ---- Admin › Marketing emails ----

  async function manage(request: Request): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const { sql } = ctx;
    const settings = await readSettings(sql, config);
    await syncRoundup(sql, config, settings);
    const [queue, sending, sent, people, unsubscribed, hasWhatsNew] = await Promise.all([
      queueView(sql, config, settings),
      sendingView(sql, config),
      sentView(sql, config),
      audience(sql),
      unsubscribedCount(sql),
      config.whatsNew ? whatsNewInstalled(sql) : Promise.resolve(false),
    ]);
    const grouped = config.customerGroups.length > 0;
    const answer: ManageEmailsAnswer = {
      missing: config.missing,
      settings,
      scheduleText: describeSchedule(settings),
      nextSlots: queue.nextSlots,
      queue: queue.queue.map((email) => ({ ...email, reach: reachOf(people, email) })),
      sending: sending ? { ...sending, reach: reachOf(people, sending) } : null,
      sent: await fillMovedOn(sql, sent),
      audience: {
        count: people ? people.ready.length : null,
        unsubscribed,
        waiting: people?.waiting ?? 0,
        ungrouped: grouped && people ? people.ready.filter((person) => person.group === null).length : 0,
      },
      brand: emailBrand(config),
      audiences: config.audiences,
      customerGroups: config.customerGroups.map((group) => ({ ...group, count: people ? people.ready.filter((person) => person.group === group.key).length : null })),
      testTo: typeof ctx.user.email === 'string' && ctx.user.email.includes('@') ? ctx.user.email : null,
      roundupPosts: queue.roundupPosts,
      whatsNew: hasWhatsNew,
      facts,
    };
    return json(answer);
  }

  async function changeSettings(request: Request): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const body = await readJson(request, 2048);
    if (body instanceof Response) return body;
    const input = readSettingsInput(body);
    if (isFieldError(input)) return fieldError(input);
    if (input.sending && config.missing.length) {
      return apiError('invalid_request', 'not_set_up', "Sending can't start until the setup is finished.", { hint: config.missing.join('; ') });
    }
    const settings = await saveSettings(ctx.sql, config, input, ctx.user.id);
    await syncRoundup(ctx.sql, config, settings);
    return json({ settings });
  }

  async function newEmail(request: Request): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const body = await readJson(request, HTML_BODY_MAX);
    if (body instanceof Response) return body;
    const input = readEmailInput(body, config);
    if (isFieldError(input)) return fieldError(input);
    if (input.kind !== 'feature') return invalid("The roundup is made from What's New posts on its own.", 'kind');
    return json({ id: await createEmail(ctx.sql, input, ctx.user.id) }, 201);
  }

  async function changeEmail(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const body = await readJson(request, HTML_BODY_MAX);
    if (body instanceof Response) return body;
    const input = readEmailInput(body, config);
    if (isFieldError(input)) return fieldError(input);
    const out = await updateEmail(ctx.sql, id, input, ctx.user.id);
    if (out === null) return apiError('not_found', 'email_not_waiting', 'That email is not waiting anymore: it went out or was removed.');
    if (out === 'kind') return invalid('That is the other kind of email.', 'kind');
    return json({ id });
  }

  async function removeEmail(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    if (!(await deleteEmail(ctx.sql, id))) return apiError('not_found', 'email_not_waiting', 'That email is not waiting anymore: it went out or was removed.');
    return noContent();
  }

  async function move(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const body = await readJson(request, 1024);
    if (body instanceof Response) return body;
    if (body.direction !== 'up' && body.direction !== 'down') return invalid('Move it up or down.', 'direction');
    if (!(await moveEmail(ctx.sql, id, body.direction))) return apiError('invalid_request', 'cannot_move', "It can't move that way.");
    return noContent();
  }

  async function stop(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    if (!(await stopEmail(ctx.sql, id, ctx.user.id))) return apiError('not_found', 'email_not_sending', 'That email is not going out right now.');
    return noContent();
  }

  async function again(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const copy = await queueCopy(ctx.sql, id, ctx.user.id);
    if (copy === null) return apiError('not_found', 'email_not_sent', "That email hasn't gone out, so there is nothing to send again.");
    if (copy === 'roundup') return invalid('A roundup goes out once: its posts are news.', 'kind');
    return json({ id: copy }, 201);
  }

  async function active(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const body = await readJson(request, 1024);
    if (body instanceof Response) return body;
    if (typeof body.on !== 'boolean') return invalid('Turn it on or off.', 'on');
    const out = await setActive(ctx.sql, id, body.on, ctx.user.id);
    if (out === null) return apiError('not_found', 'email_not_waiting', 'That email is not waiting anymore: it went out or was removed.');
    if (out === 'roundup') return invalid("The roundup goes with What's New: turn roundups off under Change schedule.", 'on');
    return noContent();
  }

  async function view(request: Request, id: string): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const row = await sentEmail(ctx.sql, id);
    if (!row) return apiError('not_found', 'email_not_found', 'That email is gone.');
    const content =
      row.kind === 'roundup'
        ? { kind: 'roundup' as const, subject: row.subject, preheader: row.preheader, headline: row.headline, body: row.body, posts: await postsOf(ctx.sql, config, row.id, true) }
        : { kind: 'feature' as const, subject: row.subject, preheader: row.preheader, html: row.html };
    const rendered = renderEmail(content, emailBrand(config), { unsubscribeUrl: '#', campaign: campaignName(content, row.slot_at ?? new Date()) });
    return json({ subject: rendered.subject, html: rendered.html });
  }

  async function test(request: Request): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    if (config.missing.length) {
      return apiError('invalid_request', 'not_set_up', "Tests can't go out until the setup is finished.", { hint: config.missing.join('; ') });
    }
    const body = await readJson(request, HTML_BODY_MAX);
    if (body instanceof Response) return body;
    // Any address the person types, or their own.
    const typed = typeof body.to === 'string' ? body.to.trim() : '';
    if (typed && (!ADDRESS.test(typed) || typed.length > 320)) return invalid('That isn\'t an email address. Check it and try again.', 'to');
    const to = typed || (typeof ctx.user.email === 'string' ? ctx.user.email.trim() : '');
    if (!to.includes('@')) return invalid('Type the address to send the test to.', 'to');
    const input = readEmailInput(body, config);
    if (isFieldError(input)) return fieldError(input);
    if (!sender.mayTest(ctx.user.id)) return apiError('rate_limited', 'rate_limited', 'That is 10 tests this hour. Try again later.');
    try {
      await sender.sendTest(ctx.sql, input, to);
    } catch (error) {
      config.log('[Marketing emails] a test did not send', error);
      return apiError('invalid_request', 'test_failed', `The test didn't send: ${oneLine(error)}`);
    }
    return json({ to });
  }

  async function uploadImage(request: Request): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const bytes = await readBytesUpTo(request, LIMITS.imageBytes);
    if (!bytes) return apiError('invalid_request', 'image_too_big', 'That picture is over 2 MB. Make it smaller and add it again.');
    if (!bytes.byteLength) return invalid('Add a picture.', 'image');
    const type = sniffImage(bytes);
    if (!type) return apiError('invalid_request', 'image_type', 'Use a PNG, JPG, GIF or WebP picture.');
    const id = await saveImage(ctx.sql, bytes, type, ctx.user.id);
    return json({ id, url: imagePath(config, id), fullUrl: imagePath(config, id, true) }, 201);
  }

  async function images(request: Request): Promise<Response> {
    const ctx = await manager(request, config);
    if (ctx instanceof Response) return ctx;
    const list = await listImages(ctx.sql);
    return json({ images: list.map((image) => ({ ...image, url: imagePath(config, image.id), fullUrl: imagePath(config, image.id, true) })) });
  }

  // ---- anyone ----

  async function image(id: string): Promise<Response> {
    try {
      const sql = await config.db();
      if (!sql) return notFound();
      return (await imageResponse(sql, id)) ?? notFound();
    } catch (error) {
      config.log('[Marketing emails] a picture did not load', error);
      return unavailable();
    }
  }

  /** A link in a sent email: counts the person's click, then goes where the email pointed. Anything unknown goes to the site. */
  async function click(token: string, id: string): Promise<Response> {
    const go = (url: string) => new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
    const home = config.siteUrl || '/';
    if (!TOKEN.test(token) || !LINK_ID.test(id)) return go(home);
    try {
      const sql = await config.db();
      if (!sql) return go(home);
      const found = await sql<{ url: string }[]>`
        select l.url from marketing_deliveries d join marketing_links l on l.email_id = d.email_id and l.link_id = ${id}
        where d.token = ${token}
      `;
      const url = found[0]?.url ?? '';
      if (!/^https?:\/\//i.test(url)) return go(home);
      await sql`update marketing_deliveries set clicked_at = coalesce(clicked_at, now()), clicks = clicks + 1 where token = ${token}`;
      return go(url);
    } catch (error) {
      config.log('[Marketing emails] a click was not counted', error);
      return go(home);
    }
  }

  async function deliveryOf(sql: MarketingSql, token: string) {
    const rows = await sql<{ user_id: string; email_id: string }[]>`select user_id, email_id from marketing_deliveries where token = ${token}`;
    return rows[0] ?? null;
  }

  async function unsubscribePage(request: Request): Promise<Response> {
    const brand = config.brand.name;
    const token = new URL(request.url).searchParams.get('t') ?? '';
    if (token === 'test') return htmlPage(brand, UNSUBSCRIBE_WORDS.test());
    try {
      const sql = await config.db();
      const delivery = sql && token ? await deliveryOf(sql, token) : null;
      if (!sql || !delivery) return htmlPage(brand, UNSUBSCRIBE_WORDS.unknown());
      return htmlPage(brand, (await isUnsubscribed(sql, delivery.user_id)) ? UNSUBSCRIBE_WORDS.done(brand) : UNSUBSCRIBE_WORDS.ask(brand));
    } catch (error) {
      config.log('[Marketing emails] the unsubscribe page did not load', error);
      return htmlPage(brand, UNSUBSCRIBE_WORDS.failed(), 503);
    }
  }

  async function unsubscribePost(request: Request): Promise<Response> {
    const brand = config.brand.name;
    const token = new URL(request.url).searchParams.get('t') ?? '';
    const bytes = await readBytesUpTo(request, 2048);
    const form = new URLSearchParams(bytes ? Buffer.from(bytes).toString('utf8') : '');
    const oneClick = form.get('List-Unsubscribe') === 'One-Click';
    if (token === 'test') return oneClick ? new Response('This was a test email.', { status: 200 }) : htmlPage(brand, UNSUBSCRIBE_WORDS.test());
    try {
      const sql = await config.db();
      const delivery = sql && token ? await deliveryOf(sql, token) : null;
      if (!sql || !delivery) return oneClick ? new Response('Unknown link.', { status: 404 }) : htmlPage(brand, UNSUBSCRIBE_WORDS.unknown());
      if (!oneClick && form.get('action') === 'resubscribe') {
        await resubscribe(sql, delivery.user_id);
        return htmlPage(brand, UNSUBSCRIBE_WORDS.back(brand));
      }
      await unsubscribe(sql, delivery.user_id, delivery.email_id);
      return oneClick ? new Response('Unsubscribed.', { status: 200, headers: { 'cache-control': 'no-store' } }) : htmlPage(brand, UNSUBSCRIBE_WORDS.done(brand));
    } catch (error) {
      config.log('[Marketing emails] an unsubscribe did not go through', error);
      return oneClick ? new Response('Try again later.', { status: 503 }) : htmlPage(brand, UNSUBSCRIBE_WORDS.failed(), 503);
    }
  }

  // ---- routing ----

  /** The route under basePath as its parts: [] is the base itself. Null outside basePath. */
  function partsOf(request: Request): string[] | null {
    const { pathname } = new URL(request.url);
    const base = config.basePath;
    if (base && pathname !== base && !pathname.startsWith(`${base}/`)) return null;
    return pathname
      .slice(base.length)
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
  }

  async function route(method: 'GET' | 'POST' | 'DELETE', request: Request): Promise<Response> {
    const parts = partsOf(request);
    if (!parts) return notFound();
    const path = parts.join('/');
    const [a, b, c, d] = parts;

    if (method === 'GET') {
      if (path === 'me/emails') return myEmails(request);
      if (path === 'manage') return manage(request);
      if (path === 'manage/images') return images(request);
      if (path === 'unsubscribe') return unsubscribePage(request);
      if (a === 'images' && b && parts.length === 2) return image(b);
      if (a === 'c' && b && c && parts.length === 3) return click(b, c);
      if (a === 'manage' && b === 'emails' && isUuid(c) && d === 'view' && parts.length === 4) return view(request, c);
      return notFound();
    }

    if (path === 'unsubscribe' && method === 'POST') return unsubscribePost(request);
    // Every other change comes from the site's own pages, never from another site the person happens to have open.
    if (!fromOwnPage(request.headers, config.siteHosts)) {
      return apiError('permission', 'missing_permission', 'This request came from a page we do not trust.');
    }

    if (method === 'POST') {
      if (path === 'me/emails') return setMyEmails(request);
      if (path === 'manage/settings') return changeSettings(request);
      if (path === 'manage/test') return test(request);
      if (path === 'manage/emails') return newEmail(request);
      if (path === 'manage/images') return uploadImage(request);
      if (a === 'manage' && b === 'emails' && isUuid(c) && parts.length === 3) return changeEmail(request, c);
      if (a === 'manage' && b === 'emails' && isUuid(c) && d === 'move' && parts.length === 4) return move(request, c);
      if (a === 'manage' && b === 'emails' && isUuid(c) && d === 'stop' && parts.length === 4) return stop(request, c);
      if (a === 'manage' && b === 'emails' && isUuid(c) && d === 'again' && parts.length === 4) return again(request, c);
      if (a === 'manage' && b === 'emails' && isUuid(c) && d === 'active' && parts.length === 4) return active(request, c);
      return notFound();
    }

    if (a === 'manage' && b === 'emails' && isUuid(c) && parts.length === 3) return removeEmail(request, c);
    return notFound();
  }

  function handler(method: 'GET' | 'POST' | 'DELETE'): RouteHandler {
    return async (request: Request) => {
      try {
        return await route(method, request);
      } catch (error) {
        // An app hook or the database threw where nothing else caught it: still a plain answer, never a crash.
        config.log('[Marketing emails] a request was not answered', error);
        return unavailable();
      }
    };
  }

  return { GET: handler('GET'), POST: handler('POST'), DELETE: handler('DELETE') };
}
