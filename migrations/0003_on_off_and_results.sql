-- @arvo/marketing-emails 0003: turning a waiting email off, and what each
-- email led to: who clicked, and who moved on to the next customer group.
--
-- marketing_emails.paused: a waiting email that is off keeps its place in
-- the line, and the schedule skips it until it is on again.
--
-- marketing_deliveries.group_at_send: the customer group the person was in
-- when the email went to them. With their group now, it says whether they
-- moved on (Not started to Free only or Paying, Free only to Paying).
-- marketing_emails.moved_on / moved_of / moved_counted_at: that count,
-- settled 7 days after the email went out, so emails compare fairly.
--
-- marketing_deliveries.clicked_at / clicks: when the person first clicked a
-- link in the email, and how many times. marketing_links: the addresses an
-- email's links go to, by a short id, so a click link can only ever lead
-- where the email itself pointed.
--
-- Safe to run again. Never edit this file once applied: a later version
-- adds a new one.

alter table marketing_emails add column if not exists paused boolean not null default false;
alter table marketing_emails add column if not exists moved_on integer;
alter table marketing_emails add column if not exists moved_of integer;
alter table marketing_emails add column if not exists moved_counted_at timestamptz;

alter table marketing_deliveries add column if not exists group_at_send text;
alter table marketing_deliveries add column if not exists clicked_at timestamptz;
alter table marketing_deliveries add column if not exists clicks integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'marketing_deliveries_group_check') then
    alter table marketing_deliveries add constraint marketing_deliveries_group_check
      check (group_at_send is null or group_at_send in ('not-started', 'free', 'paying', 'started'));
  end if;
end $$;

create table if not exists marketing_links (
  email_id uuid not null references marketing_emails (id) on delete cascade,
  link_id text not null,
  url text not null,
  primary key (email_id, link_id),
  constraint marketing_links_url_check check (char_length(url) between 1 and 4000)
);
