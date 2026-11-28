'use client';

// Admin › Marketing emails: what goes out and when. At the top, whether
// sending is on, the next email and how many people it reaches, the schedule,
// and New email. Then the email going out now (with Stop), and three tabs:
// Coming up (the line, each email on its slot, who it is for, on or off, and
// how often Repeat brings it back), Sent (what each reached, who clicked, who
// moved on, and Send again), Pictures (the pictures bank) and Ideas (how to
// write a good one, with examples).
import { ArrowDown, ArrowUp, CalendarClock, Mail, Pencil, Plus, Repeat2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { CustomerGroupKey, ManageEmailsAnswer, QueuedEmail } from '../shared/api';
import { comesBackWeeks, REPEAT_GAP_DAYS } from '../shared/groups';
import { formatSlot } from '../shared/schedule';
import {
  Button,
  Card,
  cn,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  ErrorState,
  formatNumber,
  InlineError,
  Skeleton,
  StatusDot,
  Switch,
  Tab,
  Table,
  TabList,
  Tabs,
  TBody,
  Td,
  Th,
  THead,
  Tip,
  Tr,
} from '../ui/ui-deps';
import { useEmailAction, useManageEmails, useSaveSettings, useSentEmail } from './api';
import { MarketingEmailsProvider } from './context';
import { draftOf, EmailEditor, EMPTY_DRAFT, type EmailDraft } from './email-editor';
import { EmailFrame } from './email-preview';
import { Ideas } from './ideas';
import { PicturesTab } from './pictures';
import { ScheduleDialog, zoneName } from './schedule-dialog';

export type MarketingEmailsManagerProps = Readonly<{ basePath?: string | undefined }>;

export function MarketingEmailsManager({ basePath }: MarketingEmailsManagerProps) {
  return (
    <MarketingEmailsProvider basePath={basePath}>
      <Marketing />
    </MarketingEmailsProvider>
  );
}

function emailTitle(email: Pick<QueuedEmail, 'kind' | 'subject' | 'posts'>, brandName: string): string {
  if (email.kind === 'roundup') return email.subject || (email.posts.length === 1 && email.posts[0] ? `New in ${brandName}: ${email.posts[0].title}` : `What's new in ${brandName}`);
  return email.subject || 'No subject yet';
}

const GROUP_LABELS: Record<CustomerGroupKey, string> = { 'not-started': 'Not started', free: 'Free only', paying: 'Paying', started: 'Started' };

/** Who an email goes to, in words: its customer groups and the app's own groups, or Everyone. */
function whoText(email: Pick<QueuedEmail, 'kind' | 'groups' | 'audience'>, data: ManageEmailsAnswer): string {
  if (email.kind === 'roundup') return 'Each person gets their posts';
  const groups = data.customerGroups.length ? [...new Set(email.groups.map((key) => data.customerGroups.find((g) => g.key === key)?.label ?? GROUP_LABELS[key] ?? key))] : [];
  const own = email.audience.map((key) => data.audiences.find((a) => a.key === key)?.label ?? key);
  const parts = [groups.join(', '), own.join(', ')].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Everyone';
}

function percent(part: number, whole: number): string {
  if (!whole) return '';
  const value = (part / whole) * 100;
  return `${value > 0 && value < 1 ? '<1' : Math.round(value)}%`;
}

function peopleText(n: number): string {
  return `${formatNumber(n)} ${n === 1 ? 'person' : 'people'}`;
}

function KindChip({ kind }: { kind: 'roundup' | 'feature' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        kind === 'roundup' ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-muted text-muted-foreground',
      )}
    >
      {kind === 'roundup' ? "What's New roundup" : 'Written email'}
    </span>
  );
}

export function MarketingSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading marketing emails">
      <Skeleton className="h-28 w-full rounded-xl" />
      <Skeleton className="h-10 w-80" />
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

type Editing = { id: string | null; draft: EmailDraft } | null;

function Marketing() {
  const query = useManageEmails();
  const [editing, setEditing] = useState<Editing>(null);
  const [schedule, setSchedule] = useState(false);
  const [confirmOn, setConfirmOn] = useState(false);
  const [tab, setTab] = useState<string>('coming');
  const settingsSave = useSaveSettings();

  if (query.isPending) return <MarketingSkeleton />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isRefetching} />;
  const data = query.data;
  const ready = data.missing.length === 0;
  const tz = data.settings.timeZone;
  // The next email that goes out: the first in line that is on.
  const next = data.queue.find((email) => email.active) ?? null;
  const people = data.audience.count;
  const nextPeople = next?.reach ?? people;

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex items-center gap-2">
            <StatusDot tone={!ready ? 'warn' : data.settings.sending ? 'ok' : 'neutral'} pulse={ready && data.settings.sending} />
            <p className="text-sm font-semibold text-foreground">{!ready ? 'Not set up yet' : data.settings.sending ? 'Sending is on' : 'Sending is off'}</p>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {data.settings.sending && next?.slotAt ? (
              <>
                Next: <span className="font-medium text-foreground">{emailTitle(next, data.brand.name)}</span> on {formatSlot(next.slotAt, tz)}
                {nextPeople !== null ? <>, to {peopleText(nextPeople)}</> : null}.
              </>
            ) : data.settings.sending ? (
              data.whatsNew ? "Nothing is waiting. Write an email, or publish a post on What's New and a roundup joins the line." : 'Nothing is waiting. Write an email and it takes the next date.'
            ) : (
              <>
                Nothing goes out until you turn sending on.
                {people !== null ? (
                  <>
                    {' '}
                    {formatNumber(people)} {people === 1 ? 'person allows' : 'people allow'} marketing emails
                    {data.audience.waiting ? (
                      <>
                        , and {formatNumber(data.audience.waiting)} new {data.audience.waiting === 1 ? 'account joins' : 'accounts join'} after their first 10 days
                      </>
                    ) : null}
                    .
                  </>
                ) : null}
              </>
            )}
          </p>
          <button
            type="button"
            onClick={() => setSchedule(true)}
            className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-primary outline-none hover:underline focus-visible:underline"
          >
            <CalendarClock className="size-3.5" aria-hidden />
            {data.scheduleText}, {zoneName(tz)}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[13px] font-medium text-foreground">
            <Switch
              label="Sending"
              checked={data.settings.sending}
              disabled={!ready || settingsSave.isPending}
              onCheckedChange={(on) => (on ? setConfirmOn(true) : settingsSave.mutate({ sending: false }))}
            />
            Sending
          </label>
          <Button variant="primary" onClick={() => setEditing({ id: null, draft: EMPTY_DRAFT })} disabled={!ready && data.missing[0]?.includes('not set up')}>
            <Plus aria-hidden />
            New email
          </Button>
        </div>
        {settingsSave.error ? <InlineError error={settingsSave.error} className="w-full" /> : null}
      </Card>

      {!ready ? (
        <div role="alert" className="rounded-xl border border-warning-border bg-warning-soft p-4 text-[13px] text-warning-strong">
          <p className="font-semibold">Before anything can go out, the app&apos;s setup needs:</p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
            {data.missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-warning-strong/80">A developer adds these in the app&apos;s server file for What&apos;s New.</p>
        </div>
      ) : null}

      {data.sending ? <GoingOut email={data.sending} data={data} /> : null}

      <Tabs.Root value={tab} onValueChange={(value: unknown) => setTab(String(value))}>
        <TabList>
          <Tab value="coming">Coming up {data.queue.length ? `(${data.queue.length})` : ''}</Tab>
          <Tab value="sent">Sent {data.sent.length ? `(${data.sent.length})` : ''}</Tab>
          <Tab value="pictures">Pictures</Tab>
          <Tab value="ideas">Ideas</Tab>
        </TabList>
      </Tabs.Root>

      {tab === 'coming' ? <ComingUp data={data} onEdit={(email) => setEditing({ id: email.id, draft: draftOf(email) })} onNew={() => setEditing({ id: null, draft: EMPTY_DRAFT })} /> : null}
      {tab === 'sent' ? <Sent data={data} /> : null}
      {tab === 'pictures' ? <PicturesTab /> : null}
      {tab === 'ideas' ? <Ideas brand={data.brand} whatsNew={data.whatsNew} onUse={(draft) => setEditing({ id: null, draft })} /> : null}

      {editing ? (
        <EmailEditor
          key={editing.id ?? 'new'}
          id={editing.id}
          initial={editing.draft}
          brand={data.brand}
          facts={data.facts}
          audiences={data.audiences}
          customerGroups={data.customerGroups}
          roundupPosts={data.roundupPosts}
          testTo={data.testTo}
          canSend={ready}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {schedule ? <ScheduleDialog settings={data.settings} whatsNew={data.whatsNew} onClose={() => setSchedule(false)} /> : null}
      <ConfirmDialog
        open={confirmOn}
        onOpenChange={setConfirmOn}
        title="Start sending marketing emails?"
        consequence={
          next?.slotAt
            ? `"${emailTitle(next, data.brand.name)}" goes out on ${formatSlot(next.slotAt, tz)}${nextPeople !== null ? ` to ${peopleText(nextPeople)}` : ''}. Then one email each time: ${data.scheduleText.toLowerCase()}. Turn it off any time.`
            : `Emails go out ${data.scheduleText.toLowerCase()}, one each time, to everyone who allows them. Nothing is waiting yet. Turn it off any time.`
        }
        confirmLabel="Start sending"
        pendingLabel="Starting…"
        pending={settingsSave.isPending}
        onConfirm={() => settingsSave.mutate({ sending: true }, { onSuccess: () => setConfirmOn(false) })}
      />
    </div>
  );
}

function GoingOut({ email, data }: { email: QueuedEmail; data: ManageEmailsAnswer }) {
  const action = useEmailAction();
  const [confirm, setConfirm] = useState(false);
  const done = email.progress?.sent ?? 0;
  const failed = email.progress?.failed ?? 0;
  const total = email.reach ?? data.audience.count;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Going out now</p>
          <p className="mt-1 text-sm font-semibold [overflow-wrap:anywhere] text-foreground">{emailTitle(email, data.brand.name)}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {formatNumber(done)} sent{total ? ` of about ${formatNumber(total)}` : ''}
            {failed ? `, ${formatNumber(failed)} failed` : ''}
          </p>
        </div>
        <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>
          Stop sending
        </Button>
      </div>
      {total ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.min(100, Math.round(((done + failed) / total) * 100))}%` }} />
        </div>
      ) : null}
      {email.lastError ? (
        <div role="alert" className="mt-3 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-[13px] text-warning-strong">
          <p className="font-medium">Paused: {email.lastError}</p>
          {email.retryAfter ? <p className="mt-0.5 text-warning-strong/80">It tries again at {formatSlot(email.retryAfter, data.settings.timeZone)}. Nobody is skipped while it waits.</p> : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        danger
        title="Stop this email?"
        consequence="Nobody it hasn't reached yet will get it. The people it already reached keep it. This can't be undone."
        confirmLabel="Stop sending"
        pendingLabel="Stopping…"
        pending={action.isPending}
        onConfirm={() => action.mutate({ id: email.id, action: 'stop' }, { onSuccess: () => setConfirm(false) })}
      >
        {action.error ? <InlineError error={action.error} /> : null}
      </ConfirmDialog>
    </Card>
  );
}

function ComingUp({ data, onEdit, onNew }: { data: ManageEmailsAnswer; onEdit: (email: QueuedEmail) => void; onNew: () => void }) {
  const action = useEmailAction();
  const [removing, setRemoving] = useState<QueuedEmail | null>(null);
  const tz = data.settings.timeZone;
  if (!data.queue.length) {
    return (
      <EmptyState
        icon={Mail}
        title="Nothing waiting to go out"
        action={
          <Button variant="primary" onClick={onNew}>
            <Plus aria-hidden />
            New email
          </Button>
        }
      >
        {data.whatsNew
          ? "Write an email about a feature, or publish a post on What's New: a roundup of the new posts joins the line on its own. Ideas has examples to start from."
          : 'Write an email about a feature, made with the prompt. Ideas has examples to start from.'}
      </EmptyState>
    );
  }
  const showWho = data.audiences.length > 0 || data.customerGroups.length > 0;
  // Only emails that are on go round the line.
  const on = data.queue.filter((e) => e.active);
  const back = data.settings.repeat ? comesBackWeeks(data.settings.cadence, on.length) : null;
  const gapWeeks = REPEAT_GAP_DAYS / 7;
  const perGroup = data.customerGroups.length
    ? [
        ...data.customerGroups.map((group) => ({ label: group.label, n: on.filter((e) => e.kind === 'feature' && e.groups.includes(group.key)).length })),
        { label: 'everyone', n: on.filter((e) => e.kind === 'roundup' || !e.groups.length).length },
      ]
    : [];
  const offCount = data.queue.length - on.length;
  return (
    <>
      {action.error ? <InlineError error={action.error} /> : null}
      {data.audience.ungrouped > 0 ? (
        <div role="status" className="rounded-xl border border-warning-border bg-warning-soft px-4 py-3 text-[13px] text-warning-strong">
          {peopleText(data.audience.ungrouped)} {data.audience.ungrouped === 1 ? "isn't" : "aren't"} in a customer group: the app&apos;s list doesn&apos;t say whether they reached the goal. They get only emails for everyone until a developer fixes the list.
        </div>
      ) : null}
      <Table label="Emails waiting to go out">
        <THead>
          <Th>Goes out</Th>
          <Th>Email</Th>
          {showWho ? <Th>Who gets it</Th> : null}
          <Th align="right">
            <span className="sr-only">Actions</span>
          </Th>
        </THead>
        <TBody>
          {data.queue.map((email, i) => (
            <Tr key={email.id} className={email.active ? undefined : 'bg-muted/40'}>
              <Td className="text-[13px] whitespace-nowrap">
                {!email.active ? (
                  <>
                    <span className="font-medium text-muted-foreground">Off</span>
                    <p className="text-xs text-muted-foreground/80">Skipped until it&apos;s on</p>
                  </>
                ) : (
                  <>
                    {email.slotAt ? <span className={data.settings.sending ? 'text-foreground' : 'text-muted-foreground'}>{formatSlot(email.slotAt, tz)}</span> : <span className="text-muted-foreground">Later</span>}
                    {!data.settings.sending ? <p className="text-xs text-muted-foreground/80">If sending is on</p> : null}
                  </>
                )}
              </Td>
              <Td>
                <button type="button" onClick={() => onEdit(email)} className="flex min-w-0 cursor-pointer flex-col items-start gap-1 text-left outline-none focus-visible:underline">
                  <span className="font-medium [overflow-wrap:anywhere] text-foreground">{emailTitle(email, data.brand.name)}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    <KindChip kind={email.kind} />
                    {email.repeat ? (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Repeat2 className="size-3.5" aria-hidden />
                        Again
                      </span>
                    ) : null}
                    {email.kind === 'roundup' ? (
                      <span className="text-xs text-muted-foreground">
                        {email.posts.length} {email.posts.length === 1 ? 'post' : 'posts'} so far
                      </span>
                    ) : null}
                  </span>
                </button>
              </Td>
              {showWho ? (
                <Td className="text-[13px] text-muted-foreground">
                  <span className="text-foreground">{whoText(email, data)}</span>
                  {email.reach !== null ? <p className="text-xs tabular-nums">{peopleText(email.reach)} now</p> : null}
                </Td>
              ) : null}
              <Td align="right">
                <div className="flex items-center justify-end gap-0.5">
                  {email.kind === 'feature' ? (
                    <Tip content={email.active ? 'On: it goes out in its turn. Turn it off to skip it and keep its place.' : 'Off: the schedule skips it. Turn it on to send it in its turn.'}>
                      <span className="mr-2 inline-flex">
                        <Switch label={email.active ? 'Turn this email off' : 'Turn this email on'} checked={email.active} disabled={action.isPending} onCheckedChange={(next) => action.mutate({ id: email.id, action: next ? 'on' : 'off' })} />
                      </span>
                    </Tip>
                  ) : null}
                  <Tip content="Send it sooner">
                    <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0 || action.isPending} onClick={() => action.mutate({ id: email.id, action: 'up' })}>
                      <ArrowUp aria-hidden />
                    </Button>
                  </Tip>
                  <Tip content="Send it later">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Move down"
                      disabled={i === data.queue.length - 1 || action.isPending}
                      onClick={() => action.mutate({ id: email.id, action: 'down' })}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                  </Tip>
                  <Tip content="Edit">
                    <Button size="icon-sm" variant="ghost" aria-label="Edit" onClick={() => onEdit(email)}>
                      <Pencil aria-hidden />
                    </Button>
                  </Tip>
                  {email.kind === 'feature' ? (
                    <Tip content="Remove from the line">
                      <Button size="icon-sm" variant="ghost" aria-label="Remove" onClick={() => setRemoving(email)}>
                        <Trash2 aria-hidden />
                      </Button>
                    </Tip>
                  ) : null}
                </div>
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>One email goes out each time, the first in the line that is on. Use the arrows to change the order, and the switch to skip one without losing it.{offCount ? ` ${offCount} ${offCount === 1 ? 'is' : 'are'} off.` : ''}</p>
        {perGroup.length ? <p>In line: {perGroup.map((g) => `${g.n} for ${g.label}`).join(' · ')}. Take turns between the groups so each hears from you every few weeks.</p> : null}
        {back !== null ? (
          back >= gapWeeks ? (
            <p className="inline-flex items-center gap-1.5">
              <Repeat2 className="size-3.5" aria-hidden />
              Repeat is on: each written email comes back after about {back} weeks.
            </p>
          ) : (
            <p className="font-medium text-warning-strong">
              Repeat is on, but each email would come back after about {back} {back === 1 ? 'week' : 'weeks'}. Nobody gets the same email twice within {gapWeeks} weeks, so the people who got it last time are skipped. Add emails until the line is {gapWeeks} weeks long.
            </p>
          )
        ) : null}
      </div>
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => (!open ? setRemoving(null) : undefined)}
        danger
        title="Remove this email?"
        consequence={removing ? `"${emailTitle(removing, data.brand.name)}" leaves the line and won't go out. This can't be undone.` : ''}
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={action.isPending}
        onConfirm={() => removing && action.mutate({ id: removing.id, action: 'remove' }, { onSuccess: () => setRemoving(null) })}
      />
    </>
  );
}

function Sent({ data }: { data: ManageEmailsAnswer }) {
  const [viewing, setViewing] = useState<string | null>(null);
  const [again, setAgain] = useState<readonly string[]>([]);
  const view = useSentEmail(viewing);
  const action = useEmailAction();
  const grouped = data.customerGroups.length > 0;
  if (!data.sent.length) {
    return (
      <EmptyState icon={Mail} title="Nothing has gone out yet">
        Each email shows here once it goes out, with how many people it reached.
      </EmptyState>
    );
  }
  return (
    <>
      {action.error ? <InlineError error={action.error} /> : null}
      <Table label="Emails that went out">
        <THead>
          <Th>Went out</Th>
          <Th>Email</Th>
          <Th align="right">Reached</Th>
          <Th align="right">Clicked</Th>
          {grouped ? <Th align="right">Moved on</Th> : null}
          <Th align="right">Unsubscribed</Th>
          <Th align="right">Failed</Th>
          <Th align="right">
            <span className="sr-only">Actions</span>
          </Th>
        </THead>
        <TBody>
          {data.sent.map((email) => (
            <Tr key={email.id} interactive>
              <Td className="text-[13px] whitespace-nowrap text-muted-foreground">{email.slotAt ? formatSlot(email.slotAt, data.settings.timeZone) : ''}</Td>
              <Td>
                <button type="button" onClick={() => setViewing(email.id)} className="flex min-w-0 cursor-pointer flex-col items-start gap-1 text-left outline-none focus-visible:underline">
                  <span className="font-medium [overflow-wrap:anywhere] text-foreground">{email.subject || (email.kind === 'roundup' ? "What's New roundup" : 'No subject')}</span>
                  <span className="flex items-center gap-2">
                    <KindChip kind={email.kind} />
                    {email.status === 'stopped' ? <span className="text-xs font-medium text-danger-strong">Stopped part way</span> : null}
                  </span>
                </button>
              </Td>
              <Td align="right" className="tabular-nums">{formatNumber(email.sent)}</Td>
              <Td align="right" className="tabular-nums">
                {formatNumber(email.clicked)}
                {email.sent ? <span className="ml-1 text-xs text-muted-foreground">{percent(email.clicked, email.sent)}</span> : null}
              </Td>
              {grouped ? (
                <Td align="right" className="tabular-nums">
                  {email.movedOn && email.movedOn.of ? (
                    <>
                      {formatNumber(email.movedOn.n)}
                      <span className="text-muted-foreground"> of {formatNumber(email.movedOn.of)}</span>
                      <p className="text-xs text-muted-foreground">{email.movedOn.settled ? 'in 7 days' : 'so far'}</p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">None to move</span>
                  )}
                </Td>
              ) : null}
              <Td align="right" className="text-muted-foreground tabular-nums">{formatNumber(email.unsubscribed)}</Td>
              <Td align="right" className={cn('tabular-nums', email.failed ? 'text-danger-strong' : 'text-muted-foreground')}>{formatNumber(email.failed)}</Td>
              <Td align="right">
                {email.kind === 'feature' ? (
                  again.includes(email.id) ? (
                    <span className="text-xs whitespace-nowrap text-muted-foreground">Back in the line</span>
                  ) : (
                    <Tip content={`Put it back at the end of the line. Nobody gets it twice within ${REPEAT_GAP_DAYS / 7} weeks.`}>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={action.isPending}
                        onClick={() => action.mutate({ id: email.id, action: 'again' }, { onSuccess: () => setAgain((now) => [...now, email.id]) })}
                      >
                        <Repeat2 aria-hidden />
                        Send again
                      </Button>
                    </Tip>
                  )
                ) : null}
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Clicked</span>: people who clicked a link in it, at least once. Some work email filters open links on their own, so read it as a little high.
        {grouped ? (
          <>
            {' '}
            <span className="font-medium text-foreground">Moved on</span>: of the people it went to while Not started or Free only, how many are further along now. It settles 7 days after it went out, so emails compare fairly.
          </>
        ) : null}
      </p>
      {viewing ? (
        <Dialog.Root open onOpenChange={(open) => (!open ? setViewing(null) : undefined)}>
          <DialogContent size="lg" title={view.data?.subject ?? 'Email'} description="As it went out. Links and the unsubscribe link are off in this copy.">
            {view.isPending ? <Skeleton className="h-[520px] w-full rounded-xl" /> : view.isError ? <ErrorState compact error={view.error} /> : <EmailFrame html={view.data.html} title="Sent email" height={520} />}
          </DialogContent>
        </Dialog.Root>
      ) : null}
    </>
  );
}
