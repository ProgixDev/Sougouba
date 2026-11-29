'use client';
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Check, Clock, Copy, KeyRound, Lock, Pencil, Plus, ShieldCheck, SlidersHorizontal, Trash2, UserCog, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Skeleton } from '@/components/data/Skeleton';
import {
  createAdmin,
  createRole,
  deleteRole,
  getPermissionCatalogue,
  listAdmins,
  listRoles,
  permissionAreaLabel,
  permissionLabel,
  revokeAdmin,
  roleDescription,
  roleName,
  setAdminRole,
  updateRole,
  type AdminAccount,
  type AdminRole,
  type PermissionGroup,
} from '@/lib/api/admins';
import { formatDate, formatDateTime } from '@/lib/format';
// `t` is already the name of a tab in the lists below.
import { t as translate, useLocale } from '@/lib/i18n';
import { useAdmin } from '@/lib/permissions';
import { KpiCard, KpiGrid, PageHeader } from '@/components/insights/Insights';

const SELECT =
  'w-full cursor-pointer rounded-lg border border-border bg-background px-3 py-2 font-sans text-[0.875rem] text-foreground outline-none focus:border-forest-600';

/**
 * The back-office team and what each member may do.
 *
 * Two tabs. "Membres": who has access, with which role — add someone (a new
 * account with a one-time password), change a role, remove access. "Rôles":
 * the five built-in roles, which cannot be changed, and custom ones built from
 * the permission catalogue. Every change is in the audit log, and the API
 * refuses anything that would leave nobody able to manage administrators.
 */
export default function AdminsPage() {
  useLocale();
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-96 max-w-content rounded-card" />}>
      <Admins />
    </Suspense>
  );
}

function Admins() {
  useLocale();
  const params = useSearchParams();
  const tab = params.get('tab') === 'roles' ? 'roles' : 'members';
  const toast = useToast();
  const { can } = useAdmin();
  const manage = can('admins.manage');

  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [roles, setRoles] = useState<AdminRole[] | null>(null);
  const [catalogue, setCatalogue] = useState<PermissionGroup[]>([]);

  const load = useCallback(() => {
    Promise.all([listAdmins(), listRoles(), getPermissionCatalogue()])
      .then(([a, r, c]) => {
        setAdmins(a);
        setRoles(r);
        setCatalogue(c);
      })
      .catch((error: unknown) => {
        setAdmins([]);
        setRoles([]);
        toast('error', error instanceof Error ? error.message : translate('common.errors.loadFailed'));
      });
  }, [toast]);

  useEffect(load, [load]);

  const tabs = <AdminTabs tab={tab} admins={admins} roles={roles} />;

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <PageHeader
        icon={UserCog}
        title={translate('admins.title')}
        description={translate('admins.description')}
      />

      <KpiGrid>
        <KpiCard loading={admins === null} icon={Users} label={translate('admins.kpis.team')} value={String(admins?.length ?? 0)} hint={translate('admins.kpis.teamHint')} />
        <KpiCard
          loading={roles === null}
          icon={ShieldCheck}
          tone="forest"
          label={translate('admins.kpis.roles')}
          value={String(roles?.length ?? 0)}
          hint={translate('admins.kpis.rolesHint', {
            custom: roles?.filter((r) => !r.isSystem).length ?? 0,
            system: roles?.filter((r) => r.isSystem).length ?? 0,
          })}
        />
        <KpiCard
          loading={admins === null}
          icon={KeyRound}
          tone="mustard"
          label={translate('admins.kpis.canManage')}
          value={String(
            admins?.filter((a) => roles?.find((r) => r.id === a.role?.id)?.permissions.includes('admins.manage')).length ?? 0
          )}
          hint={translate('admins.kpis.canManageHint')}
        />
        <KpiCard
          loading={admins === null}
          icon={Clock}
          tone="neutral"
          label={translate('admins.kpis.neverSignedIn')}
          value={String(admins?.filter((a) => !a.lastSignInAt).length ?? 0)}
          hint={translate('admins.kpis.neverSignedInHint')}
        />
      </KpiGrid>

      {admins === null || roles === null ? (
        <>
          <Toolbar tabs={tabs} />
          <Skeleton className="h-96 rounded-card" />
        </>
      ) : tab === 'members' ? (
        <Members admins={admins} roles={roles} catalogue={catalogue} manage={manage} onChanged={load} tabs={tabs} />
      ) : (
        <Roles roles={roles} catalogue={catalogue} manage={manage} onChanged={load} tabs={tabs} />
      )}
    </div>
  );
}

/**
 * The tabs on the left, the tab's own action on the right — one line, as list
 * pages put "add" — rather than a button floating on its own between the tabs
 * and the table.
 */
function Toolbar({ tabs, action }: { tabs: React.ReactNode; action?: React.ReactNode }) {
  useLocale();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {tabs}
      {action}
    </div>
  );
}

function AdminTabs({ tab, admins, roles }: { tab: 'members' | 'roles'; admins: AdminAccount[] | null; roles: AdminRole[] | null }) {
  useLocale();
  const router = useRouter();
  const pathname = usePathname();
  return (
    <div className="flex max-w-full gap-1.5 overflow-x-auto rounded-full border border-border bg-card p-1 [scrollbar-width:none]">
      {[
        {
          key: 'members',
          label: admins ? translate('admins.tabs.membersCount', { count: admins.length }) : translate('admins.tabs.members'),
          icon: Users,
        },
        {
          key: 'roles',
          label: roles ? translate('admins.tabs.rolesCount', { count: roles.length }) : translate('admins.tabs.roles'),
          icon: ShieldCheck,
        },
      ].map((t) => (
        <button
          key={t.key}
          onClick={() => router.replace(`${pathname}?tab=${t.key}`)}
          className={`flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 font-sans text-[0.8125rem] font-semibold transition-colors ${
            tab === t.key ? 'bg-forest-600 text-white' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <t.icon size={14} /> {t.label}
        </button>
      ))}
    </div>
  );
}

// ── members ─────────────────────────────────────────────────────────────────

function Members({
  admins,
  roles,
  catalogue,
  manage,
  onChanged,
  tabs,
}: {
  admins: AdminAccount[];
  roles: AdminRole[];
  catalogue: PermissionGroup[];
  manage: boolean;
  onChanged: () => void;
  tabs: React.ReactNode;
}) {
  useLocale();
  const toast = useToast();
  const { me } = useAdmin();
  const [dialog, setDialog] = useState<AdminAccount | 'new' | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string; role: string } | null>(null);
  const [revoking, setRevoking] = useState<AdminAccount | null>(null);
  const [busy, setBusy] = useState(false);

  async function changeRole(admin: AdminAccount, roleId: string) {
    if (roleId === admin.role?.id) return;
    setBusy(true);
    try {
      const updated = await setAdminRole(admin.id, roleId);
      toast('success', translate('admins.members.roleChanged', { name: admin.fullName, role: updated.role ? roleName(updated.role) : '—' }));
      onChanged();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : translate('admins.members.roleChangeFailed'));
    }
    setBusy(false);
  }

  async function revoke(reason?: string) {
    if (!revoking) return;
    setBusy(true);
    try {
      await revokeAdmin(revoking.id, reason);
      toast('success', translate('admins.members.revoked', { name: revoking.fullName }));
      onChanged();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : translate('admins.members.revokeFailed'));
    }
    setBusy(false);
    setRevoking(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        tabs={tabs}
        action={
          manage && (
            <Button onClick={() => setDialog('new')}>
              <UserPlus size={15} /> {translate('admins.members.add')}
            </Button>
          )
        }
      />
      {created && (
        <Card elevated={false} className="flex flex-col gap-3 border-forest-600/40 bg-forest-600/5 p-5">
          <div className="flex items-center gap-2">
            <KeyRound size={17} className="text-primary" />
            <Text variant="subtitle">
              {translate('admins.members.created.title', { email: created.email, role: created.role })}
            </Text>
          </div>
          <Text variant="body">
            {translate('admins.members.created.body')}
          </Text>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-card px-3 py-2 font-mono text-[0.9375rem] tracking-wide">{created.password}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                navigator.clipboard
                  .writeText(created.password)
                  .then(() => toast('success', translate('admins.members.created.copied')))
                  .catch(() => toast('error', translate('admins.members.created.copyFailed')))
              }
            >
              <Copy size={14} /> {translate('admins.members.created.copy')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCreated(null)}>
              {translate('admins.members.created.dismiss')}
            </Button>
          </div>
        </Card>
      )}

      {dialog !== null && (
        <AccessDialog
          admin={dialog === 'new' ? null : dialog}
          roles={roles}
          catalogue={catalogue}
          onClose={() => setDialog(null)}
          onDone={({ created: made }) => {
            if (made) setCreated(made);
            setDialog(null);
            onChanged();
          }}
        />
      )}

      <Card elevated className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse">
          <thead>
            <tr className="border-b border-border text-left">
              {[
                translate('admins.members.columns.admin'),
                translate('admins.shared.role'),
                translate('admins.shared.lastSignIn'),
                translate('admins.shared.memberSince'),
                '',
              ].map((h) => (
                <th key={h} className="px-5 py-3 font-sans text-[0.75rem] font-semibold uppercase tracking-wide text-muted-foreground">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {admins.map((a) => {
              const isMe = a.id === me.id;
              return (
                <tr key={a.id} className="border-b border-border last:border-0">
                  <td className="px-5 py-3.5">
                    <Link href={`/admins/${a.id}`} className="flex items-center gap-3 hover:opacity-80">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-forest-100 font-display font-bold text-forest-700 dark:bg-forest-900 dark:text-forest-200">
                        {a.fullName.slice(0, 1) || 'A'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Text variant="body" className="font-semibold">
                            {a.fullName || '—'}
                          </Text>
                          {isMe && <Badge tone="primary">{translate('admins.members.you')}</Badge>}
                        </div>
                        <Text variant="caption" tone="muted">
                          {a.email ?? '—'}
                        </Text>
                      </div>
                    </Link>
                  </td>
                  <td className="px-5 py-3.5">
                    {/* Your own role is changed by someone else: one slip here
                        and you could lose the screen you are standing on. */}
                    {manage && !isMe ? (
                      <select
                        value={a.role?.id ?? ''}
                        disabled={busy}
                        onChange={(e) =>
                          e.target.value === CUSTOM ? setDialog(a) : changeRole(a, e.target.value)
                        }
                        className={`${SELECT} max-w-[220px]`}
                        aria-label={translate('admins.members.roleOf', { name: a.fullName })}
                      >
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            {roleName(r)}
                          </option>
                        ))}
                        <option value={CUSTOM}>{translate('admins.members.customize')}</option>
                      </select>
                    ) : (
                      <Badge tone={a.role?.slug === 'owner' ? 'secondary' : 'neutral'}>{a.role ? roleName(a.role) : '—'}</Badge>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    <Text variant="body" tone="muted">
                      {a.lastSignInAt ? formatDateTime(a.lastSignInAt) : translate('admins.shared.neverSignedIn')}
                    </Text>
                  </td>
                  <td className="px-5 py-3.5">
                    <Text variant="body" tone="muted">
                      {a.memberSince ? formatDate(a.memberSince) : '—'}
                    </Text>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {manage && !isMe && (
                      <Button size="sm" variant="ghost" onClick={() => setRevoking(a)} disabled={busy}>
                        <UserMinus size={14} /> {translate('admins.members.revoke')}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <ConfirmDialog
        open={revoking !== null}
        title={translate('admins.members.revokeConfirm.title', { name: revoking?.fullName ?? '' })}
        description={translate('admins.members.revokeConfirm.description')}
        confirmLabel={translate('admins.members.revokeConfirm.confirm')}
        tone="destructive"
        busy={busy}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}

const CUSTOM = '__custom';

/**
 * Who gets access, and to exactly what — one dialog for a new administrator
 * and for changing an existing one's access.
 *
 * Picking a role ticks its modules; ticking or unticking anything turns the
 * choice into "Personnalisé". On save, ticks that match an existing role use
 * that role; anything else becomes a custom role named after the person
 * ("Personnalisé — Awa Diallo"), listed in the Rôles tab like any other — so
 * every administrator still has exactly one role, and every permission still
 * lives in one place.
 */
function AccessDialog({
  admin,
  roles,
  catalogue,
  onClose,
  onDone,
}: {
  /** Null to add someone; an administrator to change their access. */
  admin: AdminAccount | null;
  roles: AdminRole[];
  catalogue: PermissionGroup[];
  onClose: () => void;
  onDone: (result: { created?: { email: string; password: string; role: string } }) => void;
}) {
  useLocale();
  const toast = useToast();
  const [fullName, setFullName] = useState(admin?.fullName ?? '');
  const [email, setEmail] = useState('');
  // The least-powerful built-in role first: access is granted, not assumed.
  const initialRole = admin?.role
    ? roles.find((r) => r.id === admin.role!.id)
    : (roles.find((r) => r.slug === 'readonly') ?? roles[0]);
  const [roleId, setRoleId] = useState(initialRole?.id ?? CUSTOM);
  const [selected, setSelected] = useState<Set<string>>(new Set(initialRole?.permissions ?? ['dashboard.view']));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** The role whose permissions are exactly these ticks, if one exists. */
  function matchingRole(set: Set<string>) {
    return roles.find((r) => r.permissions.length === set.size && r.permissions.every((p) => set.has(p)));
  }

  function pickRole(id: string) {
    setRoleId(id);
    const role = roles.find((r) => r.id === id);
    if (role) setSelected(new Set(role.permissions));
  }

  function update(next: Set<string>) {
    setSelected(next);
    setRoleId(matchingRole(next)?.id ?? CUSTOM);
  }

  /** A module's checkbox is its "view"; turning it off takes its action with it. */
  function toggleModule(group: PermissionGroup) {
    const view = group.permissions[0].key;
    const next = new Set(selected);
    if (next.has(view)) group.permissions.forEach((p) => next.delete(p.key));
    else next.add(view);
    update(next);
  }

  /** An action brings its view: acting on something you cannot see makes no sense. */
  function toggleAction(group: PermissionGroup, key: string) {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else {
      next.add(key);
      next.add(group.permissions[0].key);
    }
    update(next);
  }

  const modulesOn = catalogue.filter((g) => g.permissions.some((p) => selected.has(p.key))).length;

  async function resolveRoleId(): Promise<{ id: string; name: string }> {
    const existing = roles.find((r) => r.id === roleId) ?? matchingRole(selected);
    if (existing) return { id: existing.id, name: roleName(existing) };
    const base = translate('admins.access.customRoleName', { name: fullName.trim() }).slice(0, 40);
    const input = {
      description: translate('admins.access.customRoleDescription', { name: fullName.trim() }),
      permissions: [...selected],
    };
    try {
      const role = await createRole({ ...input, name: base });
      return { id: role.id, name: role.name };
    } catch {
      // The name is taken (same person, or a namesake): make it distinct.
      const role = await createRole({ ...input, name: `${base.slice(0, 34)} · ${Math.random().toString(36).slice(2, 6)}` });
      return { id: role.id, name: role.name };
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const role = await resolveRoleId();
      if (admin) {
        await setAdminRole(admin.id, role.id);
        toast('success', translate('admins.access.updated', { name: admin.fullName, role: role.name }));
        onDone({});
      } else {
        const result = await createAdmin({ email: email.trim(), fullName: fullName.trim(), roleId: role.id });
        onDone({ created: { email: result.admin.email ?? email.trim(), password: result.temporaryPassword, role: role.name } });
      }
    } catch (error) {
      toast('error', error instanceof Error ? error.message : translate('admins.shared.saveFailed'));
    }
    setBusy(false);
  }

  const canSubmit = selected.size > 0 && (admin !== null || (fullName.trim().length >= 2 && email.trim().length > 0));
  const title = admin ? translate('admins.access.titleFor', { name: admin.fullName }) : translate('admins.access.titleNew');
  const currentRole = roles.find((r) => r.id === roleId);
  const roleLabel = currentRole ? roleName(currentRole) : translate('admins.access.customCard');
  // The ticks are the detail of a role: folded away until asked for, open when they are what was chosen.
  const [detailOpen, setDetailOpen] = useState(roleId === CUSTOM);
  const systemRoles = roles.filter((r) => r.isSystem);
  const customRoles = roles.filter((r) => !r.isSystem);
  const modulesOf = (permissions: string[]) => catalogue.filter((g) => g.permissions.some((p) => permissions.includes(p.key))).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Head and foot stay put; only the middle scrolls — the button that finishes is always in view. */}
      <form
        onSubmit={submit}
        className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-card bg-card shadow-floating sm:max-h-[min(880px,92dvh)] sm:rounded-card"
      >
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
              {admin ? <ShieldCheck size={18} /> : <UserPlus size={18} />}
            </div>
            <div className="min-w-0">
              <Text variant="title" className="text-[1.25rem]">
                {title}
              </Text>
              <Text variant="caption" tone="muted">
                {admin ? translate('admins.access.subtitleFor') : translate('admins.access.subtitleNew')}
              </Text>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={translate('common.actions.close')}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-5 py-5 sm:px-6">
          {!admin && (
            <DialogSection step={1} title={translate('admins.access.sectionWho')}>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input label={translate('admins.access.fullName')} required value={fullName} autoFocus onChange={(e) => setFullName(e.target.value)} />
                <Input
                  label={translate('admins.access.email')}
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  helper={translate('admins.access.emailHelper')}
                />
              </div>
            </DialogSection>
          )}

          <DialogSection step={admin ? 1 : 2} title={translate('admins.access.sectionRole')} hint={translate('admins.access.sectionRoleHint')}>
            <div role="radiogroup" aria-label={translate('admins.shared.role')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[...systemRoles, ...customRoles].map((r) => {
                const chosen = r.id === roleId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    onClick={() => pickRole(r.id)}
                    className={`flex cursor-pointer flex-col gap-1 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                      chosen ? 'border-forest-600 bg-forest-50 ring-2 ring-forest-600/15 dark:bg-forest-950' : 'border-border hover:border-forest-600/40 hover:bg-muted/40'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                            chosen ? 'border-forest-600 bg-forest-600 text-white' : 'border-border-strong'
                          }`}
                        >
                          {chosen && <Check size={10} strokeWidth={3.5} />}
                        </span>
                        <span className="truncate font-sans text-[0.875rem] font-semibold">{r.isSystem ? roleName(r) : r.name}</span>
                      </span>
                      <span className="shrink-0 font-sans text-[0.6875rem] font-semibold tabular text-muted-foreground">
                        {translate('admins.access.moduleCount', { count: modulesOf(r.permissions) })}
                      </span>
                    </span>
                    <span className="line-clamp-2 pl-6 font-sans text-[0.75rem] leading-snug text-muted-foreground">
                      {r.isSystem ? roleDescription(r) : r.description || translate('admins.roles.custom')}
                    </span>
                  </button>
                );
              })}
              {roleId === CUSTOM && (
                // Not a choice to click: what the ticks below became.
                <div className="flex flex-col gap-1 rounded-xl border border-terracotta-500 bg-terracotta-50 px-3.5 py-3 ring-2 ring-terracotta-500/15 dark:bg-terracotta-950">
                  <span className="flex items-center gap-2 font-sans text-[0.875rem] font-semibold">
                    <SlidersHorizontal size={14} className="text-terracotta-700 dark:text-terracotta-300" /> {translate('admins.access.customCard')}
                  </span>
                  <span className="pl-6 font-sans text-[0.75rem] leading-snug text-muted-foreground">{translate('admins.access.customHint')}</span>
                </div>
              )}
            </div>
          </DialogSection>

          <DialogSection
            step={admin ? 2 : 3}
            title={translate('admins.access.sectionAccess')}
            hint={translate('admins.access.modules', { on: modulesOn, total: catalogue.length })}
            aside={
              <button
                type="button"
                onClick={() => setDetailOpen((open) => !open)}
                aria-expanded={detailOpen}
                className="flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-sans text-[0.8125rem] font-semibold text-primary hover:bg-muted"
              >
                <SlidersHorizontal size={14} />
                {detailOpen ? translate('admins.access.hideDetail') : translate('admins.access.customize')}
              </button>
            }
          >
            {detailOpen ? (
              <div className="overflow-hidden rounded-xl border border-border">
                <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-4 bg-muted/50 px-4 py-2 sm:grid">
                  <Text variant="label" tone="muted">{translate('admins.access.moduleColumn')}</Text>
                  <Text variant="label" tone="muted">{translate('admins.access.actColumn')}</Text>
                </div>
                <ul className="divide-y divide-border">
                  {catalogue.map((group) => {
                    const [view, ...actions] = group.permissions;
                    const on = selected.has(view.key);
                    return (
                      <li key={group.area} className="grid grid-cols-1 gap-2 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] sm:items-center sm:gap-4">
                        <label className="flex cursor-pointer items-center gap-3">
                          <MiniSwitch checked={on} onChange={() => toggleModule(group)} label={permissionAreaLabel(group)} />
                          <span className={`font-sans text-[0.875rem] font-semibold ${on ? '' : 'text-muted-foreground'}`}>{permissionAreaLabel(group)}</span>
                        </label>
                        <div className="flex flex-wrap gap-1.5 pl-12 sm:pl-0">
                          {actions.length === 0 ? (
                            <span className="font-sans text-[0.75rem] text-muted-foreground">{translate('admins.access.viewOnly')}</span>
                          ) : (
                            actions.map((action) => {
                              const granted = selected.has(action.key);
                              return (
                                <button
                                  key={action.key}
                                  type="button"
                                  aria-pressed={granted}
                                  onClick={() => toggleAction(group, action.key)}
                                  className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 font-sans text-[0.75rem] font-medium transition-colors ${
                                    granted
                                      ? 'border-forest-600 bg-forest-600 text-white'
                                      : 'border-border text-muted-foreground hover:border-forest-600/50 hover:text-foreground'
                                  }`}
                                >
                                  {granted ? <Check size={12} strokeWidth={3} /> : <Plus size={12} />}
                                  {permissionLabel(action)}
                                </button>
                              );
                            })
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              // Folded: which modules, at a glance — "act" ones marked.
              <div className="flex flex-wrap gap-1.5">
                {catalogue
                  .filter((g) => selected.has(g.permissions[0].key))
                  .map((g) => {
                    const acts = g.permissions.slice(1).some((p) => selected.has(p.key));
                    return (
                      <span
                        key={g.area}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-sans text-[0.75rem] font-medium ${
                          acts ? 'bg-forest-600 text-white' : 'bg-forest-50 text-forest-800 dark:bg-forest-950 dark:text-forest-200'
                        }`}
                        title={acts ? translate('admins.access.canAct') : translate('admins.access.canView')}
                      >
                        {acts && <Pencil size={11} />}
                        {permissionAreaLabel(g)}
                      </span>
                    );
                  })}
                {modulesOn === 0 && <Text variant="caption" tone="muted">{translate('admins.access.noModule')}</Text>}
              </div>
            )}
            {selected.has('admins.manage') && (
              <div className="mt-3 flex gap-2 rounded-xl bg-mustard-50 px-3.5 py-2.5 dark:bg-mustard-950">
                <KeyRound size={15} className="mt-0.5 shrink-0 text-mustard-700 dark:text-mustard-300" />
                <Text variant="caption" tone="accent">
                  {translate('admins.access.adminsWarning')}
                </Text>
              </div>
            )}
          </DialogSection>
        </div>

        <footer className="flex flex-col-reverse gap-3 border-t border-border bg-muted/30 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Text variant="caption" tone="muted" className="min-w-0 truncate">
            {translate('admins.access.summary', { role: roleLabel, on: modulesOn, total: catalogue.length })}
          </Text>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {translate('common.actions.cancel')}
            </Button>
            <Button type="submit" disabled={busy || !canSubmit}>
              <ShieldCheck size={15} /> {busy ? translate('admins.shared.saving') : admin ? translate('admins.access.save') : translate('admins.access.create')}
            </Button>
          </div>
        </footer>
      </form>
    </div>
  );
}

/** A numbered part of the dialog: what to fill in, in the order it is asked. */
function DialogSection({ step, title, hint, aside, children }: { step: number; title: string; hint?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  useLocale();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-forest-600 font-sans text-[0.6875rem] font-bold text-white">
            {step}
          </span>
          <div className="min-w-0">
            <Text variant="body" className="font-semibold">
              {title}
            </Text>
            {hint && (
              <Text variant="caption" tone="muted">
                {hint}
              </Text>
            )}
          </div>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function MiniSwitch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  useLocale();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${checked ? 'bg-forest-600' : 'bg-neutral-300 dark:bg-neutral-700'}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-[2px]'}`} />
    </button>
  );
}

// ── roles ───────────────────────────────────────────────────────────────────

function Roles({
  roles,
  catalogue,
  manage,
  onChanged,
  tabs,
}: {
  roles: AdminRole[];
  catalogue: PermissionGroup[];
  manage: boolean;
  onChanged: () => void;
  tabs: React.ReactNode;
}) {
  useLocale();
  const toast = useToast();
  const [editing, setEditing] = useState<AdminRole | 'new' | null>(null);
  const [deleting, setDeleting] = useState<AdminRole | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteRole(deleting.id);
      toast('success', translate('admins.roles.deleted', { name: deleting.name }));
      onChanged();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : translate('admins.roles.deleteFailed'));
    }
    setBusy(false);
    setDeleting(null);
  }

  return (
    <div className="flex flex-col gap-4">
      <Toolbar
        tabs={tabs}
        action={
          manage &&
          editing === null && (
            <Button onClick={() => setEditing('new')}>
              <Plus size={15} /> {translate('admins.roles.new')}
            </Button>
          )
        }
      />
      {editing !== null && (
        <RoleEditor
          role={editing === 'new' ? null : editing}
          roles={roles}
          catalogue={catalogue}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {roles.map((r) => (
          <Card key={r.id} className="flex flex-col gap-3 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Text variant="subtitle">{roleName(r)}</Text>
                  {r.isSystem ? (
                    <Badge tone="neutral">
                      <Lock size={11} className="mr-1 inline" />
                      {translate('admins.roles.system')}
                    </Badge>
                  ) : (
                    <Badge tone="primary">{translate('admins.roles.custom')}</Badge>
                  )}
                </div>
                <Text variant="caption" tone="muted">
                  {roleDescription(r) || '—'}
                </Text>
              </div>
              <Text variant="caption" tone="muted" className="whitespace-nowrap">
                {translate('admins.roles.memberCount', { count: r.adminCount })}
              </Text>
            </div>
            <PermissionSummary permissions={r.permissions} catalogue={catalogue} />
            {manage && !r.isSystem && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(r)}>
                  <Pencil size={14} /> {translate('common.actions.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={r.adminCount > 0}
                  title={r.adminCount > 0 ? translate('admins.roles.deleteBlocked') : undefined}
                  onClick={() => setDeleting(r)}
                >
                  <Trash2 size={14} /> {translate('common.actions.delete')}
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={deleting !== null}
        title={translate('admins.roles.deleteConfirm.title', { name: deleting?.name ?? '' })}
        description={translate('admins.roles.deleteConfirm.description')}
        confirmLabel={translate('common.actions.delete')}
        tone="destructive"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function RoleEditor({
  role,
  roles,
  catalogue,
  onCancel,
  onSaved,
}: {
  role: AdminRole | null;
  roles: AdminRole[];
  catalogue: PermissionGroup[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  useLocale();
  const toast = useToast();
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [selected, setSelected] = useState<Set<string>>(new Set(role?.permissions ?? ['dashboard.view']));
  const [busy, setBusy] = useState(false);

  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        // Acting on something you cannot see makes no sense: an action brings its view.
        const view = `${key.split('.')[0]}.view`;
        if (catalogue.some((g) => g.permissions.some((p) => p.key === view))) next.add(view);
      }
      return next;
    });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const input = { name: name.trim(), description: description.trim(), permissions: [...selected] };
      if (role) await updateRole(role.id, input);
      else await createRole(input);
      toast('success', role ? translate('admins.roles.editor.updated') : translate('admins.roles.editor.created', { name: input.name }));
      onSaved();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : translate('admins.shared.saveFailed'));
    }
    setBusy(false);
  }

  return (
    <Card className="p-5">
      <form onSubmit={save} className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <Text variant="subtitle">{role ? translate('admins.roles.editor.editTitle', { name: role.name }) : translate('admins.roles.new')}</Text>
          {!role && (
            <label className="flex items-center gap-2">
              <span className="font-sans text-[0.8125rem] text-muted-foreground">{translate('admins.roles.editor.startFrom')}</span>
              <select
                className={`${SELECT} w-auto`}
                defaultValue=""
                onChange={(e) => {
                  const base = roles.find((r) => r.id === e.target.value);
                  if (base) setSelected(new Set(base.permissions));
                }}
              >
                <option value="">{translate('admins.roles.editor.startFromNothing')}</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {roleName(r)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Input label={translate('admins.roles.editor.name')} required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          <Input
            label={translate('admins.roles.editor.description')}
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            helper={translate('admins.roles.editor.descriptionHelper')}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {catalogue.map((group) => (
            <div key={group.area} className="rounded-lg border border-border p-3">
              <Text variant="label" className="mb-2 block">
                {permissionAreaLabel(group)}
              </Text>
              <div className="flex flex-col gap-1.5">
                {group.permissions.map((p) => (
                  <label key={p.key} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selected.has(p.key)}
                      onChange={() => toggle(p.key)}
                      className="h-4 w-4 cursor-pointer accent-forest-600"
                    />
                    <span className="font-sans text-[0.8125rem]">{permissionLabel(p)}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        {selected.has('admins.manage') && (
          <Text variant="caption" tone="accent">
            {translate('admins.roles.editor.adminsWarning')}
          </Text>
        )}

        <div className="flex gap-2">
          <Button type="submit" disabled={busy || name.trim().length < 2 || selected.size === 0}>
            {busy ? translate('admins.shared.saving') : role ? translate('common.actions.save') : translate('admins.roles.editor.create')}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {translate('common.actions.cancel')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

/** Area by area: what the role can see, and what it can do there. */
function PermissionSummary({ permissions, catalogue }: { permissions: string[]; catalogue: PermissionGroup[] }) {
  useLocale();
  const held = useMemo(() => new Set(permissions), [permissions]);
  return (
    <ul className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
      {catalogue.map((group) => {
        const has = group.permissions.filter((p) => held.has(p.key));
        const all = has.length === group.permissions.length;
        return (
          <li key={group.area} className={`flex items-start gap-1.5 ${has.length === 0 ? 'opacity-45' : ''}`}>
            {has.length === 0 ? (
              <X size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
            ) : (
              <Check size={14} className={`mt-0.5 shrink-0 ${all ? 'text-primary' : 'text-mustard-600'}`} />
            )}
            <span className="font-sans text-[0.8125rem]">
              {permissionAreaLabel(group)}
              {has.length > 0 && !all && (
                <span className="text-muted-foreground"> · {has.map((p) => permissionLabel(p).toLowerCase()).join(', ')}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
