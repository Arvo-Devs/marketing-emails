-- @arvo/marketing-emails 0002: the customer group each email is for, and
-- Repeat.
--
-- groups: the customer groups an email is for (README, "Customer groups"):
-- 'not-started', 'free', 'paying', or 'started' in a product with no free
-- plan or trial. Empty is everyone. The app's own groups stay in audience.
--
-- repeat_of: a copy of an email that went out, put back in the line by
-- Repeat or by Send again, points at the first one of its family, so
-- nobody gets the same email twice within 12 weeks.
--
-- marketing_settings.repeat: the Repeat switch. Off in every install until
-- someone turns it on.
--
-- Safe to run again. Never edit this file once applied: a later version
-- adds a new one.

alter table marketing_emails add column if not exists groups text[] not null default '{}';
alter table marketing_emails add column if not exists repeat_of uuid references marketing_emails (id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'marketing_emails_groups_check') then
    alter table marketing_emails add constraint marketing_emails_groups_check
      check (groups <@ array['not-started', 'free', 'paying', 'started']::text[]);
  end if;
end $$;

create index if not exists marketing_emails_repeat_idx on marketing_emails (repeat_of) where repeat_of is not null;

alter table marketing_settings add column if not exists repeat boolean not null default false;
