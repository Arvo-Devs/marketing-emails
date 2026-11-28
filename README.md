# @arvo/marketing-emails

**Marketing emails** for your app, on a steady schedule. Built like
[@arvo/traffic](https://github.com/Arvo-Devs/traffic) and
[@arvo/signup-funnel](https://github.com/Arvo-Devs/signup-funnel): one
package, installed in each app pinned to a commit.

It gives an app five things:

- **Admin › Marketing emails**: a steady schedule ("every other Tuesday at
  10 AM"), a line of emails each lined up on its date, and a switch. While
  sending is on, the first email in line goes out on each date to everyone
  who allows marketing emails, with nobody clicking anything.
- **Customer groups, the same in every product**: **Not started** (signed
  up, hasn't reached the product's goal), **Free only** (reached it, doesn't
  pay) and **Paying**. Each email can be for some of them, the page counts
  each one, and the prompt writes for where those people are. **Repeat**
  keeps the line going: a written email that went out goes back to the end,
  and nobody gets the same one twice within 12 weeks. Nobody gets a
  marketing email in their first 10 days, while Retention emails writes to
  them. Each product fills the groups in from its own data (section 1,
  "Customer groups").
- **Written emails as HTML**: **Copy the prompt**, run it in the product's repo with the best AI model at the
  time, paste the email it makes (or drop its file), and see it exactly as it
  arrives. **The prompt asks for the house look** (`src/shared/look.ts`): a
  header band in the brand color with a small label and a big headline,
  numbers in a real table with the product's column picked out, side points
  in grey boxes with an emoji, one centered button, fitting every screen
  from a small phone up. The AI takes the colors, shapes and feel from the
  product's own repo, so each email looks like its website, never a
  template. The roundup and the Ideas examples use the same layout, in the
  brand's `color` and `accent`. **The unsubscribe link, the postal address and the inbox's own
  one-click Unsubscribe are added to every email**, so the pasted HTML never
  carries them. **Send a test** to any address, a switch to turn any waiting
  email off without losing its place, **Sent** with what each email led to
  (reached, clicked, and how many moved on to the next customer group),
  **Pictures** (the bank of pictures emails use, with their links to copy)
  and **Ideas**: the rules of a good marketing email and examples to start
  from, for a made-up product.
- **The roundup**, with [@arvo/whats-new](https://github.com/Arvo-Devs/whats-new)
  in the same app: new What's New posts go out in a roundup email on their
  own, each with its title, its one line and its picture, linked to the post.
- **Pictures** to put in an email by link, and **a settings switch** for
  each person's own yes or no, the same list the emails' Unsubscribe links
  change.

**Every app keeps its own rows in its own database, and sends with its own
email service.** Nothing goes to a central server, and no name or email
address is ever stored: people are kept by account id, and the app's own
tables are read live.

## Installing

Pin to a **commit SHA** (tags move; the SHA is the pin):

```jsonc
// package.json
"dependencies": {
  "@arvo/marketing-emails": "github:Arvo-Devs/marketing-emails#<full-commit-sha>"
}
```

```ts
// next.config.ts: the package ships TypeScript source, and the app compiles it
transpilePackages: ["@arvo/marketing-emails"],
```

Copy every file in `migrations/` (`0001_marketing_emails.sql`,
`0002_customer_groups_and_repeat.sql`, `0003_on_off_and_results.sql`) into
the app's migrations, unchanged, in order. Updating means reading `git diff <old-sha>..<new-sha>` here,
moving the SHA, installing, committing the lockfile, and copying any new
migration.

## Requirements

- **Next.js (App Router) and React 19**, with **@tanstack/react-query v5**
  around the page (your `QueryClientProvider`).
- **Postgres** through a [postgres.js](https://github.com/porsager/postgres)
  client nothing wraps with drizzle.
- **Tailwind CSS v4**, with `@source "../node_modules/@arvo/marketing-emails/src";`.
- **The app's pg-boss worker** (the framework's `apps/worker`), or its own
  server where it has no worker: one pass a minute sends the emails on time
  (section 4).
- **An email service the app already sends with** (Resend in most of ours),
  a From address on a domain it has verified, and the company's postal
  address (the law requires it in every marketing email).

The page's libraries (Next.js, React, react-query and the UI kit) are
optional peers: the app that shows the pages has them already, and a server
that only answers the routes and sends, apart from the website, installs
none of them.

## Theming

The page uses the same color names as the other imports, the shadcn way.
An app that already maps them has nothing to add; otherwise import
`@arvo/marketing-emails/styles/tokens.css` once. Adapting to another design
system means editing one file, `src/ui/ui-deps.ts`.

## 1. One server file

```ts
// lib/marketing-emails/marketing-emails.server.ts
import { createMarketingEmails } from '@arvo/marketing-emails';
import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);

export const marketingEmails = createMarketingEmails({
  db: () => siteSql, // postgres.js, not wrapped by drizzle
  signedInUser: async (request) => {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) return null;
    return {
      id: session.user.id,
      email: session.user.email, // where "Send a test" goes to start with
      viewedAs: Boolean(session.session.impersonatedBy), // staff looking as a customer can't change their choice
    };
  },
  canManage: (user) => hasMassAccess(user.id),
  siteUrl: 'https://yourapp.com',
  // The logo sits on the brand color: give one that reads there (usually white), or leave it out for the name.
  // color and accent: the product's own main and second colors, from its theme.
  brand: { name: 'Your app', logoUrl: 'https://yourapp.com/email-logo.png', color: '#4f46e5', accent: '#f5b544' },
  from: 'Your app <updates@news.yourapp.com>',
  replyTo: 'support@yourapp.com',
  postalAddress: '123 Example Street, Anytown, CA 90000',
  // The customer groups, in the product's own words ("Customer groups" below).
  customerGroups: { goal: 'Linked a creator', paying: 'Pays for an account' },
  // Everyone who may get marketing email: active accounts with a confirmed email,
  // each with whether they reached the goal, whether they pay, and when they signed up.
  // The package leaves out whoever unsubscribed. The tables are this product's own.
  recipients: async () => siteSql`
    select u.id, u.email, u.created_at as "signedUpAt",
      exists (select 1 from linked_accounts a where a.owner_id = u.id) as "reachedGoal",
      exists (select 1 from subscriptions s where s.user_id = u.id and s.status = 'active' and s.amount_cents > 0) as "paying"
    from users u
    where u.email_verified and u.banned is not true and u.deleted_at is null
  `,
  send: async (email) => {
    const { error } = await resend.emails.send({
      from: email.from,
      to: email.to,
      replyTo: email.replyTo ?? undefined,
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: email.headers, // List-Unsubscribe: Gmail and Yahoo show their own button
    });
    if (error) throw new Error(error.message);
  },
  whatsNew: { pageUrl: '/dashboard/whats-new' }, // only with @arvo/whats-new
});
```

| It asks for | What to give it |
|---|---|
| `db` | The app's own Postgres, through a client drizzle doesn't wrap. |
| `signedInUser` | The app's own sign-in, checked on every request, with the person's email. |
| `canManage(user)` | Who may manage **Admin › Marketing emails**: Mass Access, or the Team import's check for that page. Everyone else gets "not found". |
| `siteUrl`, `brand` | The site's public address (links, pictures and the unsubscribe page) and the name, logo and color the roundup is drawn with. |
| `from`, `replyTo`, `postalAddress` | The sending address (on its own subdomain where you can, so complaints about marketing can't hurt sign-in codes and receipts), where replies go, and the address the law requires. |
| `recipients`, `send` | Who may get the emails, read live, with each person's `reachedGoal`, `paying` and `signedUpAt` ("Customer groups" below), and how the app sends one. `perSecond` (default 2) keeps under the email service's limit. |
| `customerGroups` | The product's goal and what paying means, in its own words: `{ goal: 'Linked a creator', paying: 'Pays for an account' }`, or `paying: null` with no free plan or trial. Leave it out until `recipients` answers for each person: every email then goes to everyone. |
| `audiences` | Optional groups of the app's own (Agencies, Creators), with the same keys What's New uses: on an email they narrow its customer groups. Give each person's keys in `recipients`. |
| `whatsNew` | The app's What's New page, when it has @arvo/whats-new in the same database. Turns on the roundup. `imagesPath` if its pictures aren't at `/api/whats-new/images`. |
| `timeZone` | The time zone the schedule is in. Default `America/Los_Angeles`. |

The page lists what is still missing ("The company's postal address…"), and
sending can't be switched on until the list is empty.

### Customer groups: fitting them to the product

**Every product has the same three groups, and each product fills them in
from its own data.** If you are the AI agent adding this import, answer the
three questions below from the product's own code and tables, then check the
counts on the page. Never guess an answer: when the code doesn't say, ask the
Product Lead.

| Group | Who | What its emails are about |
|---|---|---|
| **Not started** | Signed up, hasn't reached the goal yet | The one step to start, and what it gets them |
| **Free only** | Reached the goal, doesn't pay | What paying gets them |
| **Paying** | Pays | What's new, getting more out of it, the next thing to add |

1. **The goal** (`customerGroups.goal`, and `reachedGoal` for each person):
   the first thing that makes a sign-up a real user, the moment they get
   what they came for. It is the **last step of the product's Sign-up
   funnel**. With [@arvo/signup-funnel](https://github.com/Arvo-Devs/signup-funnel)
   installed, use its goal step's words and read it from the same tables its
   accounts query reads, so the two pages never disagree. Write it the way
   the product says it, as something done: "Linked a creator", "Sent a first
   request", "Voted". Give `reachedGoal` as true or false for everyone: a
   person with neither is in no group, gets only emails for everyone, and the
   page warns about them.
2. **Paying** (`customerGroups.paying`, and `paying` for each person): pays
   now, by the product's own billing tables: an active paid plan or
   subscription. A free plan, a trial, or a plan that ended is not paying.
   Where paying means something else (one-off purchases, say), ask the
   Product Lead what counts, and write that rule in a comment above the
   query. Write it in the product's words: "Pays for an account". **No free
   plan and no trial:** give `paying: null`, and the groups are **Not
   started** and **Started**.
3. **When they signed up** (`signedUpAt`): when the account was made.
   Nobody gets a marketing email in their first 10 days, roundups included:
   Retention emails writes to them then.

**The app's own groups stay as they are** (`audiences`: Agencies,
Creators). On an email they narrow its customer groups: "Free only,
agencies only".

**Check it before sending goes on.** Admin › Marketing emails shows each
group with how many people are in it. Count the goal and the paying in the
database yourself and compare. The groups add up to everyone past their
first 10 days, less anyone in no group; a warning there means the query
leaves `reachedGoal` out for someone.

## 2. Routes

```ts
// app/api/marketing-emails/[[...route]]/route.ts
import { marketingEmails } from '@/lib/marketing-emails/marketing-emails.server';

export const dynamic = 'force-dynamic';
export const { GET, POST, DELETE } = marketingEmails.routeHandlers;
```

**Three of its addresses are public**, because emails link to them:
`/api/marketing-emails/images/<id>`, `/api/marketing-emails/unsubscribe` and
the click links, `/api/marketing-emails/c/<token>/<link>`. If the app's
middleware sends signed-out requests to a sign-in page, let these three
through.

## 3. Pages

```tsx
import { MarketingEmailsManager, MarketingEmailsSetting } from '@arvo/marketing-emails/client';
```

| Where | What |
|---|---|
| Admin › Marketing emails | `<MarketingEmailsManager />` under the page title |
| The account settings page | `<MarketingEmailsSetting />` |

The calls go to `/api/marketing-emails` unless the `basePath` prop (or one
`<MarketingEmailsProvider>` around them) says otherwise.

## 4. Sending on its own

**In the app's pg-boss worker, every minute.** Scheduled work goes in the
worker, never in a cron job, so a big send can never slow the website:

```ts
// apps/worker: the app's pg-boss worker, with the same server file as the routes
import { marketingEmails } from '@repo/client/marketing-emails';

await boss.createQueue('marketing-emails');
await boss.schedule('marketing-emails', '* * * * *');
await boss.work('marketing-emails', async () => {
  await marketingEmails.sendDue();
});
```

- **A pass sends for about 50 seconds at most** and leaves the rest to the
  next minute, so a big list goes out over a few passes.
- **Several workers at once are safe**: one email per slot, and nobody ever
  gets the same email twice.
- **Nothing goes out unless the worker runs in production** (`NODE_ENV`), so
  a laptop with a copy of the database never emails real people. A test
  setup whose email service goes to a test inbox sets
  `sendOutsideProduction: true`. "Send a test" works anywhere: it only
  reaches the one address typed.

An app with no worker runs the passes inside its web server instead, from
`instrumentation.ts` with `marketingEmails.startSending()`.

## 5. Deleting an account

Call `marketingEmails.forgetAccount(userId)` from the app's delete-account
code. It removes the account's unsubscribe and the record of the emails it
got. It never throws; false means try again later.

## 6. One unsubscribe list per app

One click stops every email someone can say no to. The list is this
package's (`marketing_unsubscribes`, kept by account id), and
`marketingEmails.unsubscribes` hands it to the app's other email imports,
like Retention emails:

```ts
// Retention emails' server file, in an app that has Marketing emails too
unsubscribes: marketingEmails.unsubscribes,
```

| Call | What it does |
|---|---|
| `unsubscribed(userIds)` | The accounts among these that said no. |
| `add(userId)` | Records a no. Twice is the same as once. |
| `remove(userId)` | Takes it back ("Subscribe again"). |

Each call throws when the database can't be reached, so the other import
sends nothing rather than guess. In an app with both, word the settings
switch for both: `<MarketingEmailsSetting description="..." />`.

## 7. The rules

**Sending**

- A new install starts with sending **off**. Nothing goes out until someone
  with the page turns it on, and the page says which email goes first, when,
  and to how many people before it does.
- The schedule names its dates ("slots"). Each slot takes the first email in
  line that is on, one email per slot, ever. Servers claim a slot one at a
  time, so with several running it is still always the first one. A slot missed while the server was down can
  still go out up to 6 hours late; later than that, it waits for the next.
- Everyone `recipients` lists gets each email once: not anyone who
  unsubscribed, not a bad address, not the same address twice. The record of
  each person is written before their email is sent, so a crash or a second
  server can never send anyone the same email twice. One left unconfirmed for
  15 minutes counts as failed and is never sent again.
- **Five refusals in a row** means the email service is refusing everything
  (a bad key, a domain not verified): those five are given back, the page
  says why, and it tries again in 10 minutes. Nobody is skipped for it.
  **Stop sending** ends an email part way: nobody it hasn't reached gets it.
- A written email for some customer groups reaches only them, and the app's
  own groups narrow it further. No group picked is everyone. An email for
  **Started** reaches **Free only** and **Paying**, and the other way round,
  so emails keep their people when a product adds or drops a free plan. With
  `customerGroups` left out, every email goes to everyone.
- **New accounts wait 10 days**: nobody whose `signedUpAt` is under 10 days
  old gets a marketing email. An account with no date doesn't wait.

**Repeat**

- Off in every install. **Change schedule › Repeat the line** turns it on.
- While it's on, a written email that has gone out goes back to the end of
  the line as a copy, once, by whichever server finished it. A roundup goes
  out once (its posts are news), and a stopped email doesn't come back.
- **Send again** on **Sent** puts one written email back at the end of the
  line by hand, Repeat on or off.
- **Nobody gets the same email twice within 12 weeks.** A copy skips everyone
  who got that email, or another copy of it, in the last 12 weeks, and
  reaches everyone else, like people who joined since. A copy you change
  still counts as the same email.
- **Coming up** says about how many weeks until each email comes back (the
  line's length times the schedule), how many emails wait for each group,
  and warns when it's under 12 weeks.

**Written emails**

- The HTML someone pasted (up to 1 MB), with a subject and a preview line.
  When it goes out, scripts, frames and forms are taken out, the site's own
  links are tagged `utm_source=email` for Traffic, and the hidden preview
  line and the footer (why they got it, Unsubscribe, the postal address) are
  added. A fragment without `<html>` gets a page around it.
- Email apps throw away drawings made of HTML and CSS, so pictures are real
  images, added under **Pictures** and used by their link. They are kept in
  the app's database and served to anyone, so never anything private.
- **Send a test** sends what is in the editor to the address typed beside
  it (the person editing, to start with), marked as a test, at most 10 an
  hour per person. A test's links are the real ones, never counted.
- A waiting written email can be turned **off**: it keeps its place in the
  line, gets no date, and the schedule skips it until it's on again. Turning
  off a Repeat copy takes that email out of the rotation without losing it.

**What each email led to** (the **Sent** tab)

- **Clicked**: people who clicked a link in it, at least once. Every web
  link in a sent email goes through the person's own click link
  (`c/<token>/<link>`), which counts the click and goes on to the address the
  email pointed at; the link's address is kept by a short id, so a click link
  can only ever lead where the email did. The plain text part keeps the real
  addresses. Some work email filters open links on their own, so read it as
  a little high. Opens are not counted: Apple Mail opens every email by
  itself, so they mean little.
- **Moved on** (with customer groups): of the people it went to while Not
  started or Free only, how many are further along now. Each delivery keeps
  the person's group at the time. It settles 7 days after the email went out
  (the worker counts it once, from the app's list), so emails compare fairly;
  before that the page shows it "so far".
- These are counted here because Traffic leaves out signed-in visitors, and
  nearly everyone a marketing email reaches has an account. The site's own
  links still carry `utm_source=email` for the few who arrive signed out.

**The roundup** (with @arvo/whats-new)

- While roundups are on, a roundup joins the end of the line as soon as a
  live What's New post with "Put it in the next roundup" ticked is waiting,
  and gathers every waiting post until it goes. Drafts and scheduled posts
  never wait for it.
- It freezes its posts when it starts sending; later posts wait for the next
  one. Each post goes in one roundup, once (kept here, in
  `marketing_roundup_posts`: this package never writes What's New's tables).
- Each person gets only the posts for their groups, and someone who may see
  none of them is skipped. A roundup can be moved but not removed (leave a
  post out from its editor on What's New, or turn roundups off).

**Unsubscribing**

- Every email has the person's own link in its footer, and the
  `List-Unsubscribe` headers Gmail and Yahoo ask bulk senders for. Opening
  the link only asks (mail scanners open every link); the button, or the
  inbox's own Unsubscribe button, does it. **Subscribe again** undoes it.
- `<MarketingEmailsSetting />` changes the same list, so the two always agree.
- It is the app's one list (section 6): a no recorded by another of the
  app's email imports stops these emails too, and the other way round.

## Tests

`bun test` runs the rules without a database. With
`MARKETING_TEST_PG_URL` (a Postgres the tests may create databases on) it
also runs everything against a real database, with a copy of What's New's
posts table for the roundup: the line, the sender with two servers at once,
crashes, refusals, stopping and unsubscribing, the customer groups, the
10-day wait, Repeat and the 12-week rule, turning an email off, click links
and the moved-on count. CI runs both.
