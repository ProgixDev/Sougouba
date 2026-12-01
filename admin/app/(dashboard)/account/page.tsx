'use client';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Activity as ActivityIcon,
  Check,
  Clock,
  KeyRound,
  Languages,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Sun,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useToast } from '@/components/Toast';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Dialog } from '@/components/Dialog';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Skeleton } from '@/components/data/Skeleton';
import { LanguageSwitch } from '@/components/layout/LanguageSwitch';
import {
  getMyActivity,
  getPermissionCatalogue,
  permissionAreaLabel,
  permissionLabel,
  roleDescription,
  roleName,
  updateMyName,
  type PermissionGroup,
} from '@/lib/api/admins';
import type { AuditEntry } from '@/lib/api/audit';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime } from '@/lib/format';
import { t, tMaybe, lazy, useLocale } from '@/lib/i18n';
import { useAdmin } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';
import { usePagedList } from '@/lib/usePagedList';
import { Pagination } from '@/components/data/Pagination';

/** Long enough that a one-time password from "Administrateurs" is not kept by default. */
const MIN_LENGTH = 12;

/** The key the top bar's theme switch and `app/layout.tsx` read. */
const THEME_KEY = 'sougouba-admin-theme';

/** Same wording as the audit page (the `audit` dictionary). */
const ACTION_LABELS: Record<string, string> = lazy(() => ({
  'vendor.approve': t('audit.actions.vendor_approve'),
  'vendor.reject': t('audit.actions.vendor_reject'),
  'vendor.suspend': t('audit.actions.vendor_suspend'),
  'vendor.request_changes': t('audit.actions.vendor_request_changes'),
  'courier.approve': t('audit.actions.courier_approve'),
  'courier.reject': t('audit.actions.courier_reject'),
  'courier.suspend': t('audit.actions.courier_suspend'),
  'courier.request_changes': t('audit.actions.courier_request_changes'),
  'courier.change_approve': t('audit.actions.courier_change_approve'),
  'courier.change_reject': t('audit.actions.courier_change_reject'),
  'user.block': t('audit.actions.user_block'),
  'user.unblock': t('audit.actions.user_unblock'),
  'dispute.resolve': t('audit.actions.dispute_resolve'),
  'dispute.request': t('audit.actions.dispute_request'),
  'courier_issue.resolve': t('audit.actions.courier_issue_resolve'),
  'vendor_issue.resolve': t('audit.actions.vendor_issue_resolve'),
  'vendor_issue.message': t('audit.actions.vendor_issue_message'),
  'courier_issue.message': t('audit.actions.courier_issue_message'),
  'order.refund': t('audit.actions.order_refund'),
  'order.receipt_resend': t('audit.actions.order_receipt_resend'),
  'settings.update': t('audit.actions.settings_update'),
  'specialty.create': t('audit.actions.specialty_create'),
  'specialty.update': t('audit.actions.specialty_update'),
  'support.reply': t('audit.actions.support_reply'),
  'support.resolve': t('audit.actions.support_resolve'),
  'review.moderate': t('audit.actions.review_moderate'),
  'coupon.deactivate': t('audit.actions.coupon_deactivate'),
  'product.hide': t('audit.actions.product_hide'),
  'product.unhide': t('audit.actions.product_unhide'),
  'admin.create': t('audit.actions.admin_create'),
  'admin.revoke': t('audit.actions.admin_revoke'),
  'admin.role_change': t('audit.actions.admin_role_change'),
  'role.create': t('audit.actions.role_create'),
  'role.update': t('audit.actions.role_update'),
  'role.delete': t('audit.actions.role_delete'),
}));

type SectionKey = 'profile' | 'security' | 'access' | 'activity' | 'preferences';

const SECTIONS: { key: SectionKey; icon: LucideIcon }[] = [
  { key: 'profile', icon: UserRound },
  { key: 'security', icon: ShieldCheck },
  { key: 'access', icon: KeyRound },
  { key: 'activity', icon: ActivityIcon },
  { key: 'preferences', icon: SlidersHorizontal },
];

function isSection(value: string): value is SectionKey {
  return SECTIONS.some((s) => s.key === value);
}

/**
 * The signed-in administrator's own page, laid out as account settings are in
 * the tools people already know: who they are on top, then one section at a
 * time — profile, security, role, activity, preferences — chosen from a side
 * menu (tabs on a phone). Each section is a list of settings, the action on the
 * right of the line it changes. The section is kept in the address
 * (`/account#security`), so a link can open the right one.
 *
 * Password and sessions go to Supabase Auth directly — the API never sees a
 * password. The name goes through the API's ordinary profile endpoint.
 */
export default function AccountPage() {
  useLocale();
  const [section, setSection] = useState<SectionKey>('profile');

  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1);
      if (isSection(hash)) setSection(hash);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  const open = useCallback((key: SectionKey) => {
    setSection(key);
    window.history.replaceState(null, '', `#${key}`);
  }, []);

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Header onSecurity={() => open('security')} />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <SectionNav current={section} onOpen={open} />
        <div className="min-w-0">
          {section === 'profile' && <ProfileSection />}
          {section === 'security' && <SecuritySection />}
          {section === 'access' && <AccessSection />}
          {section === 'activity' && <ActivitySection />}
          {section === 'preferences' && <PreferencesSection />}
        </div>
      </div>
    </div>
  );
}

function Header({ onSecurity }: { onSecurity: () => void }) {
  useLocale();
  const { me } = useAdmin();
  const name = me.fullName || t('account.header.fallbackName');
  return (
    <Card elevated className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
      <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-forest-500 to-forest-700 font-display text-[1.75rem] font-bold text-white shadow-card">
        {initials(name)}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Text as="h1" variant="title" className="truncate">
            {name}
          </Text>
          {me.role && <Badge tone={me.role.slug === 'owner' ? 'secondary' : 'primary'}>{roleName(me.role)}</Badge>}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <Meta icon={Mail} text={me.email ?? '—'} />
          <Meta icon={Star} text={me.memberSince ? t('account.header.memberSince', { date: formatDate(me.memberSince) }) : t('account.header.member')} />
          <Meta icon={Clock} text={me.lastSignInAt ? t('account.header.lastSignIn', { date: formatDateTime(me.lastSignInAt) }) : '—'} />
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onSecurity}>
        <ShieldCheck size={15} /> {t('account.header.securityShortcut')}
      </Button>
    </Card>
  );
}

function Meta({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  useLocale();
  return (
    <span className="flex items-center gap-1.5 font-sans text-[0.8125rem] text-muted-foreground">
      <Icon size={14} /> {text}
    </span>
  );
}

function SectionNav({ current, onOpen }: { current: SectionKey; onOpen: (key: SectionKey) => void }) {
  useLocale();
  return (
    <nav aria-label={t('account.nav.label')} className="lg:sticky lg:top-6">
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
        {SECTIONS.map(({ key, icon: Icon }) => {
          const active = key === current;
          return (
            <li key={key} className="shrink-0">
              <button
                type="button"
                onClick={() => onOpen(key)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-full px-3.5 py-2 font-sans text-[0.8125rem] font-semibold transition-colors lg:rounded-xl lg:py-2.5',
                  active ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon size={16} className={active ? 'text-primary' : undefined} />
                {t(`account.nav.${key}`)}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A card of settings: a heading, then one row per setting. */
function Section({ icon: Icon, title, subtitle, children }: { icon: LucideIcon; title: string; subtitle: string; children: React.ReactNode }) {
  useLocale();
  return (
    <Card as="section" className="overflow-hidden">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-200">
          <Icon size={17} strokeWidth={2} />
        </div>
        <div className="min-w-0">
          <Text as="h2" variant="subtitle">
            {title}
          </Text>
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        </div>
      </div>
      <div className="divide-y divide-border">{children}</div>
    </Card>
  );
}

/** One setting: what it is on the left, its value and its action on the right. */
function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  useLocale();
  return (
    <div className="grid grid-cols-1 gap-3 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6 sm:px-6">
      <div className="min-w-0">
        <Text variant="body" className="font-semibold">
          {label}
        </Text>
        {hint && (
          <Text variant="caption" tone="muted" className="mt-0.5">
            {hint}
          </Text>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

// ── Profil ──────────────────────────────────────────────────────────────────

function ProfileSection() {
  useLocale();
  const { me } = useAdmin();
  return (
    <Section icon={UserRound} title={t('account.nav.profile')} subtitle={t('account.profile.subtitle')}>
      <NameRow key={me.fullName} />
      <Row label={t('account.info.emailLabel')} hint={t('account.info.emailHelper')}>
        <span className="flex min-w-0 items-center gap-2 font-sans text-[0.875rem]">
          <Lock size={14} className="shrink-0 text-muted-foreground" />
          <span className="truncate">{me.email ?? '—'}</span>
        </span>
      </Row>
      <Row label={t('account.profile.memberSince')}>
        <Text variant="body" tone="muted">
          {me.memberSince ? formatDate(me.memberSince) : '—'}
        </Text>
      </Row>
    </Section>
  );
}

/** Shown as text with "Modifier"; edited in place, saved or put back. */
function NameRow() {
  useLocale();
  const { me, reload } = useAdmin();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(me.fullName);
  const [busy, setBusy] = useState(false);
  const changed = name.trim() !== me.fullName && name.trim().length >= 2;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!changed) return;
    setBusy(true);
    try {
      await updateMyName(name.trim());
      await reload();
      toast('success', t('account.info.saved'));
      setEditing(false);
    } catch (error) {
      toast('error', error instanceof Error ? error.message : t('account.info.saveFailed'));
    }
    setBusy(false);
  }

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-col gap-3 px-5 py-4 sm:px-6">
        <Input label={t('account.info.nameLabel')} value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} helper={t('account.info.nameHelper')} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setName(me.fullName);
              setEditing(false);
            }}
          >
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" size="sm" disabled={busy || !changed}>
            {busy ? t('account.saving') : t('common.actions.save')}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <Row label={t('account.info.nameLabel')} hint={t('account.info.nameHelper')}>
      <Text variant="body" className="truncate">
        {me.fullName || '—'}
      </Text>
      <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
        <Pencil size={14} /> {t('account.profile.edit')}
      </Button>
    </Row>
  );
}

// ── Sécurité ────────────────────────────────────────────────────────────────

function SecuritySection() {
  useLocale();
  const { me } = useAdmin();
  const toast = useToast();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function signOutOthers() {
    setSigningOut(true);
    const { error } = await supabase().auth.signOut({ scope: 'others' });
    setSigningOut(false);
    setConfirmSignOut(false);
    if (error) toast('error', t('account.sessions.signOutFailed'));
    else toast('success', t('account.sessions.signedOut'));
  }

  return (
    <>
      <Section icon={ShieldCheck} title={t('account.nav.security')} subtitle={t('account.security.subtitle')}>
        <Row label={t('account.password.title')} hint={t('account.security.passwordHint', { min: MIN_LENGTH })}>
          <span className="font-sans text-[0.875rem] tracking-[0.2em] text-muted-foreground" aria-hidden>
            ••••••••••••
          </span>
          <Button variant="outline" size="sm" onClick={() => setPasswordOpen(true)}>
            <KeyRound size={14} /> {t('account.security.change')}
          </Button>
        </Row>
        <Row label={t('account.security.lastSignIn')} hint={t('account.security.lastSignInHint')}>
          <Text variant="body" tone="muted">
            {me.lastSignInAt ? formatDateTime(me.lastSignInAt) : '—'}
          </Text>
        </Row>
        <Row
          label={t('account.sessions.title')}
          hint={
            <>
              {t('account.sessions.body')}{' '}
              <Link href="/audit" className="underline-offset-2 hover:text-foreground hover:underline">
                {t('account.sessions.auditLink')}
              </Link>
            </>
          }
        >
          <Button variant="outline" size="sm" onClick={() => setConfirmSignOut(true)} disabled={signingOut}>
            <LogOut size={14} /> {signingOut ? t('account.sessions.signingOut') : t('account.security.signOutOthers')}
          </Button>
        </Row>
      </Section>
      <PasswordDialog open={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <ConfirmDialog
        open={confirmSignOut}
        title={t('account.security.signOutTitle')}
        description={t('account.security.signOutBody')}
        confirmLabel={t('account.security.signOutOthers')}
        tone="primary"
        busy={signingOut}
        onConfirm={() => void signOutOthers()}
        onCancel={() => setConfirmSignOut(false)}
      />
    </>
  );
}

/**
 * The current password is checked first, by signing in with it: a dashboard
 * left open on someone's desk must not be enough to take the account over.
 */
function PasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  useLocale();
  const { me } = useAdmin();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  function close() {
    if (busy) return;
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(undefined);
    onClose();
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    if (next.length < MIN_LENGTH) return setError(t('account.password.minLength', { min: MIN_LENGTH }));
    if (next !== confirm) return setError(t('account.password.mismatch'));
    if (next === current) return setError(t('account.password.same'));
    if (!me.email) return setError(t('account.password.noSession'));

    setBusy(true);
    const check = await supabase().auth.signInWithPassword({ email: me.email, password: current });
    if (check.error) {
      setBusy(false);
      return setError(t('account.password.wrongCurrent'));
    }
    const { error: updateError } = await supabase().auth.updateUser({ password: next });
    setBusy(false);
    if (updateError) return setError(t('account.password.changeFailed'));

    toast('success', t('account.password.changed'));
    setCurrent('');
    setNext('');
    setConfirm('');
    onClose();
  }

  const longEnough = next.length >= MIN_LENGTH;
  const matches = next.length > 0 && next === confirm;

  return (
    <Dialog
      open={open}
      title={t('account.password.dialogTitle')}
      description={t('account.password.dialogBody')}
      onClose={close}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" form="account-password" disabled={busy || !current || !next || !confirm}>
            {busy ? t('account.saving') : t('account.password.submit')}
          </Button>
        </>
      }
    >
      <form id="account-password" onSubmit={save} className="flex flex-col gap-3">
        <Input
          label={t('account.password.current')}
          type="password"
          required
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          helper={t('account.password.currentHelper')}
        />
        <Input
          label={t('account.password.next')}
          type="password"
          required
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        <Input
          label={t('account.password.confirm')}
          type="password"
          required
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={error}
        />
        {/* What "valid" means, ticked off as it is typed rather than told after a failed submit. */}
        <ul className="flex flex-col gap-1">
          <Rule ok={longEnough} text={t('account.password.minLength', { min: MIN_LENGTH })} />
          <Rule ok={matches} text={t('account.password.rules.match')} />
        </ul>
      </form>
    </Dialog>
  );
}

function Rule({ ok, text }: { ok: boolean; text: string }) {
  useLocale();
  return (
    <li className={cn('flex items-center gap-2 font-sans text-[0.75rem]', ok ? 'text-primary' : 'text-muted-foreground')}>
      <span className={cn('flex h-4 w-4 items-center justify-center rounded-full', ok ? 'bg-primary text-white' : 'border border-border')}>
        {ok && <Check size={11} strokeWidth={3} />}
      </span>
      {text}
    </li>
  );
}

// ── Rôle et accès ───────────────────────────────────────────────────────────

function AccessSection() {
  useLocale();
  const { me } = useAdmin();
  const [catalogue, setCatalogue] = useState<PermissionGroup[] | null>(null);
  const held = useMemo(() => new Set(me.permissions), [me.permissions]);

  useEffect(() => {
    // The catalogue sits behind `admins.view`; without it the summary falls
    // back to the raw permission list rather than failing the page.
    getPermissionCatalogue()
      .then(setCatalogue)
      .catch(() => setCatalogue([]));
  }, []);

  const granted = (catalogue ?? []).filter((g) => g.permissions.some((p) => held.has(p.key)));
  const withheld = (catalogue ?? []).filter((g) => !g.permissions.some((p) => held.has(p.key)));

  return (
    <Section icon={KeyRound} title={t('account.nav.access')} subtitle={t('account.role.assignedBy')}>
      <Row
        label={me.role ? roleName(me.role) : '—'}
        hint={me.role?.description ? roleDescription(me.role) : undefined}
      >
        <Badge tone="primary">{t('account.role.permissionCount', { count: me.permissions.length })}</Badge>
      </Row>

      {catalogue === null ? (
        <div className="px-5 py-4 sm:px-6">
          <Skeleton className="h-40" />
        </div>
      ) : catalogue.length === 0 ? (
        <div className="flex flex-wrap gap-1.5 px-5 py-4 sm:px-6">
          {me.permissions.map((p) => (
            <span key={p} className="rounded-full bg-muted px-2.5 py-1 font-mono text-[0.6875rem]">
              {p}
            </span>
          ))}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {granted.map((group) => (
            <li key={group.area} className="grid grid-cols-1 gap-2 px-5 py-3 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center sm:gap-6 sm:px-6">
              <span className="flex items-center gap-2 font-sans text-[0.875rem] font-semibold">
                <Check size={15} className="shrink-0 text-primary" />
                {permissionAreaLabel(group)}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {group.permissions.map((p) => (
                  <span
                    key={p.key}
                    className={cn(
                      'rounded-sm px-2 py-0.5 font-sans text-[0.75rem]',
                      held.has(p.key) ? 'bg-forest-50 text-forest-800 dark:bg-forest-950 dark:text-forest-200' : 'bg-muted text-muted-foreground line-through'
                    )}
                  >
                    {permissionLabel(p)}
                  </span>
                ))}
              </span>
            </li>
          ))}
          {withheld.length > 0 && (
            <li className="px-5 py-3 sm:px-6">
              <Text variant="caption" tone="muted">
                {t('account.role.withheld', { areas: withheld.map(permissionAreaLabel).join(', ') })}
              </Text>
            </li>
          )}
        </ul>
      )}
    </Section>
  );
}

// ── Activité ────────────────────────────────────────────────────────────────

function ActivitySection() {
  useLocale();
  // Newest first, a page at a time from the audit log.
  const list = usePagedList<AuditEntry>(({ offset, limit }) => getMyActivity(offset, limit), 'me', { pageSize: 10 });
  const rows = list.rows;
  const total = list.total;

  return (
    <Section icon={ActivityIcon} title={t('account.nav.activity')} subtitle={t('account.activity.subtitle', { count: total })}>
      {rows === null ? (
        <div className="px-5 py-4 sm:px-6">
          <Skeleton className="h-32" />
        </div>
      ) : rows.length === 0 ? (
        <div className="px-5 py-8 text-center sm:px-6">
          <Text variant="body" tone="muted">
            {t('account.activity.empty')}
          </Text>
        </div>
      ) : (
        <ol className="px-5 py-2 sm:px-6">
          {rows.map((e, index) => (
            <li key={e.id} className="relative flex gap-4 pb-4 pt-2 last:pb-2">
              {/* The timeline: a dot per action, joined to the next by a line. */}
              <span className="relative flex w-3 shrink-0 justify-center pt-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-forest-50 dark:ring-forest-950" />
                {index < rows.length - 1 && <span className="absolute top-5 h-[calc(100%-4px)] w-px bg-border" />}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <Text variant="body" className="font-medium">
                    {ACTION_LABELS[e.action] ?? tMaybe(`audit.actions.${e.action.replace(/\./g, '_')}`, e.action)}
                  </Text>
                  <Text variant="caption" tone="muted" className="line-clamp-1">
                    {[e.subjectLabel, e.reason ? t('account.activity.quotedReason', { reason: e.reason }) : null].filter(Boolean).join(' · ') || '—'}
                  </Text>
                </div>
                <Text variant="caption" tone="muted" className="whitespace-nowrap">
                  {formatDateTime(e.createdAt)}
                </Text>
              </div>
            </li>
          ))}
        </ol>
      )}
      {total > list.pageSize && <Pagination page={list.page} pageSize={list.pageSize} total={total} onPage={list.setPage} />}
    </Section>
  );
}

// ── Préférences ─────────────────────────────────────────────────────────────

type Theme = 'light' | 'dark' | 'system';

function PreferencesSection() {
  useLocale();
  const [theme, setTheme] = useState<Theme>('system');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      setTheme(saved === 'dark' || saved === 'light' ? saved : 'system');
    } catch {}
  }, []);

  function choose(next: Theme) {
    setTheme(next);
    const dark = next === 'system' ? window.matchMedia('(prefers-color-scheme: dark)').matches : next === 'dark';
    document.documentElement.classList.toggle('dark', dark);
    try {
      // The key the top bar's switch writes; no key at all is "follow the computer" (`app/layout.tsx`).
      if (next === 'system') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {}
  }

  const options: { value: Theme; label: string; icon: LucideIcon }[] = [
    { value: 'light', label: t('account.appearance.light'), icon: Sun },
    { value: 'dark', label: t('account.appearance.dark'), icon: Moon },
    { value: 'system', label: t('account.appearance.system'), icon: Monitor },
  ];

  return (
    <Section icon={SlidersHorizontal} title={t('account.nav.preferences')} subtitle={t('account.preferences.subtitle')}>
      <Row label={t('account.preferences.language')} hint={t('account.preferences.languageHint')}>
        <Languages size={16} className="text-muted-foreground" aria-hidden />
        <LanguageSwitch />
      </Row>
      <Row label={t('account.appearance.title')} hint={t('account.preferences.themeHint')}>
        <div role="radiogroup" aria-label={t('account.appearance.title')} className="flex gap-1 rounded-full border border-border bg-card p-1">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={theme === o.value}
              onClick={() => choose(o.value)}
              className={cn(
                'flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 font-sans text-[0.75rem] font-semibold transition-colors',
                theme === o.value ? 'bg-forest-600 text-white' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <o.icon size={14} /> {o.label}
            </button>
          ))}
        </div>
      </Row>
    </Section>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? 'A') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
