'use client';

// "Who gets it" in the email editor: the product's customer groups as
// buttons (Everyone, Not started, Free only, Paying, each with how many
// people are in it now), then, if the app has its own groups (Agencies,
// Creators), ticks that narrow it further. No group picked is everyone.
import type { Audience, CustomerGroup, CustomerGroupKey } from '../shared/api';
import { Checkbox, cn, formatNumber } from '../ui/ui-deps';

function GroupButton({ pressed, onClick, label, count }: { pressed: boolean; onClick: () => void; label: string; count?: number | null }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-muted',
      )}
    >
      {label}
      {typeof count === 'number' ? <span className="text-xs tabular-nums opacity-75">{formatNumber(count)}</span> : null}
    </button>
  );
}

export function WhoGetsIt({
  groups,
  audiences,
  pickedGroups,
  pickedAudience,
  onGroups,
  onAudience,
  appName,
}: {
  groups: readonly (CustomerGroup & { count?: number | null })[];
  audiences: readonly Audience[];
  pickedGroups: readonly CustomerGroupKey[];
  pickedAudience: readonly string[];
  onGroups: (groups: CustomerGroupKey[]) => void;
  onAudience: (audience: string[]) => void;
  appName: string;
}) {
  const toggle = (key: CustomerGroupKey) => onGroups(pickedGroups.includes(key) ? pickedGroups.filter((k) => k !== key) : [...pickedGroups, key]);
  const picked = groups.filter((group) => pickedGroups.includes(group.key));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-[13px] font-medium text-foreground">Who gets it</legend>
      {groups.length ? (
        <>
          <div role="group" aria-label="Customer groups" className="flex flex-wrap gap-1.5">
            <GroupButton pressed={!pickedGroups.length} onClick={() => onGroups([])} label="Everyone" />
            {groups.map((group) => (
              <GroupButton key={group.key} pressed={pickedGroups.includes(group.key)} onClick={() => toggle(group.key)} label={group.label} count={group.count} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground/80">
            {picked.length ? picked.map((group) => `${group.label}: ${group.description}`).join(' · ') : 'Everyone who allows marketing emails, whatever their group.'}
          </p>
        </>
      ) : null}
      {audiences.length ? (
        <>
          {groups.length ? (
            <p className="mt-1 text-[13px] font-medium text-foreground">
              Narrow it to {appName}&apos;s own groups <span className="font-normal text-muted-foreground">(optional)</span>
            </p>
          ) : null}
          {audiences.map((a) => (
            <Checkbox key={a.key} checked={pickedAudience.includes(a.key)} onCheckedChange={(checked) => onAudience(checked ? [...pickedAudience, a.key] : pickedAudience.filter((k) => k !== a.key))}>
              {a.label}
            </Checkbox>
          ))}
          <p className="text-xs text-muted-foreground/80">{pickedAudience.length ? 'Only the groups ticked get it.' : groups.length ? 'None ticked: all of them.' : 'None ticked: everyone who allows marketing emails gets it.'}</p>
        </>
      ) : null}
    </fieldset>
  );
}
