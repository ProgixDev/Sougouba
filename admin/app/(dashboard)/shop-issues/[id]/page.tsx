'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Info, Mail, Phone, type LucideIcon } from 'lucide-react';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Skeleton } from '@/components/data/Skeleton';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Avatar } from '@/components/insights/Insights';
import { OrderContextCard } from '@/components/orders/OrderContextCard';
import { useToast } from '@/components/Toast';
import { getShopIssue, resolveShopIssue } from '@/lib/api/shopIssues';
import { courierIssueStatusMeta, SHOP_ISSUE_REASON_LABELS } from '@/lib/statusMeta';
import { formatDateTime } from '@/lib/format';
import { t, useLocale } from '@/lib/i18n';
import type { AdminShopIssueDetail, OrderContact } from '@/lib/types';
import { useAdmin } from '@/lib/permissions';

/**
 * One problem a shop reported on one of its orders.
 *
 * The report alone is a sentence — often "call me" — so the page puts next to
 * it what acting on it needs: how to reach the shop, the customer and the
 * courier, and the order itself, as a dispute shows it.
 */
export default function ShopIssueDetailPage() {
  useLocale();
  const { id } = useParams<{ id: string }>();
  const { can } = useAdmin();
  const toast = useToast();
  const [issue, setIssue] = useState<AdminShopIssueDetail | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState(false);

  async function load() {
    // Anything but the report itself reads as "not found": a mistyped address
    // should say so rather than leave a skeleton up.
    setIssue(await getShopIssue(id).catch(() => null));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (issue === undefined) {
    return (
      <div className="mx-auto flex max-w-content flex-col gap-4">
        <Skeleton className="h-6 w-64" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-48 rounded-card lg:col-span-2" />
          <Skeleton className="h-72 rounded-card" />
        </div>
      </div>
    );
  }
  if (issue === null) {
    return (
      <div className="mx-auto max-w-content">
        <Text variant="title">{t('shopIssues.detail.notFound')}</Text>
      </div>
    );
  }

  const meta = courierIssueStatusMeta(issue.status);
  const open = issue.status === 'open';

  async function handleResolve(note?: string) {
    setBusy(true);
    try {
      // The note is mandatory server-side (min 5 chars): it is the answer the
      // shop reads under its own message.
      await resolveShopIssue(issue!.orderId, note ?? '');
      setDialog(false);
      toast('success', t('shopIssues.detail.resolved'));
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <Breadcrumbs items={[{ label: t('shopIssues.list.title'), href: '/shop-issues' }, { label: `#${issue.orderId.slice(0, 8)}` }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Text as="h1" variant="display">
              {t('shopIssues.detail.title', { reason: SHOP_ISSUE_REASON_LABELS[issue.reason] ?? issue.reason })}
            </Text>
            <StatusBadge label={open ? meta.label : t('shopIssues.detail.statusResolved')} tone={meta.tone} />
          </div>
          <Text variant="body" tone="muted" className="mt-1">
            {t('shopIssues.detail.reportedBy', { shop: issue.vendorName, date: formatDateTime(issue.at) })} ·{' '}
            <Link href={`/orders/${issue.orderId}`} className="text-primary hover:underline">
              {t('shopIssues.detail.orderLink', { id: issue.orderId.slice(0, 8) })}
            </Link>
          </Text>
        </div>
        {open && can('courier_issues.resolve') && (
          <Button variant="primary" onClick={() => setDialog(true)} disabled={busy}>
            <CheckCircle2 size={16} /> {t('shopIssues.detail.markResolved')}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <Card className="flex flex-col gap-4 p-5 lg:col-span-2" as="section">
          <Text variant="subtitle">{t('shopIssues.detail.report')}</Text>

          <div className="flex items-start gap-3">
            <Avatar name={issue.vendorName} size={36} />
            <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-muted px-4 py-3">
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
                <Text variant="body" className="font-semibold">
                  {issue.vendorName}
                </Text>
                <Text variant="caption" tone="muted">
                  {formatDateTime(issue.at)}
                </Text>
              </div>
              <Text variant="body" className="whitespace-pre-line [overflow-wrap:anywhere]">
                {issue.message}
              </Text>
            </div>
          </div>

          {!open && issue.resolution && (
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-forest-500 to-forest-700 font-display text-[0.875rem] font-bold text-white">
                S
              </div>
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-forest-50 px-4 py-3 dark:bg-forest-950">
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3">
                  <Text variant="body" className="font-semibold">
                    {t('shopIssues.detail.answer')}
                  </Text>
                  {issue.resolvedAt && (
                    <Text variant="caption" tone="muted">
                      {t('shopIssues.detail.resolvedOn', { date: formatDateTime(issue.resolvedAt) })}
                    </Text>
                  )}
                </div>
                <Text variant="body" className="whitespace-pre-line [overflow-wrap:anywhere]">
                  {issue.resolution}
                </Text>
              </div>
            </div>
          )}

          {open && (
            <div className="flex gap-2 rounded-xl border border-dashed border-border px-3.5 py-3">
              <Info size={15} className="mt-[2px] shrink-0 text-muted-foreground" />
              <Text variant="caption" tone="muted">
                {t('shopIssues.detail.openHint')}
              </Text>
            </div>
          )}
        </Card>

        <div className="flex flex-col gap-6">
          {issue.contacts !== undefined && <Contacts issue={issue} />}
          {issue.context && <OrderContextCard context={issue.context} status={issue.orderStatus} />}
        </div>
      </div>

      <ConfirmDialog
        open={dialog}
        title={t('shopIssues.detail.confirm.title')}
        description={t('shopIssues.detail.confirm.description')}
        confirmLabel={t('shopIssues.detail.markResolved')}
        tone="primary"
        requireReason
        reasonLabel={t('shopIssues.detail.confirm.noteLabel')}
        busy={busy}
        onConfirm={handleResolve}
        onCancel={() => setDialog(false)}
      />
    </div>
  );
}

/** The three people on the order, each with a way to reach them. */
function Contacts({ issue }: { issue: AdminShopIssueDetail }) {
  useLocale();
  const contacts = issue.contacts;
  return (
    <Card className="flex flex-col gap-4 p-5" as="section">
      <Text variant="subtitle">{t('shopIssues.detail.contacts.title')}</Text>
      {contacts ? (
        <ul className="flex flex-col divide-y divide-border">
          <Person
            role={t('shopIssues.detail.contacts.shop')}
            contact={contacts.shop}
            href={contacts.shop.id ? `/merchants/${contacts.shop.id}` : undefined}
            note={contacts.shop.contactName ? t('shopIssues.detail.contacts.contactName', { name: contacts.shop.contactName }) : undefined}
          />
          <Person
            role={t('shopIssues.detail.contacts.customer')}
            contact={contacts.customer}
            href={contacts.customer.id ? `/users/${contacts.customer.id}` : undefined}
          />
          {contacts.courier ? (
            <Person role={t('shopIssues.detail.contacts.courier')} contact={contacts.courier} href={contacts.courier.id ? `/couriers/${contacts.courier.id}` : undefined} />
          ) : (
            <li className="py-3 first:pt-0 last:pb-0">
              <Text variant="label" tone="muted">
                {t('shopIssues.detail.contacts.courier')}
              </Text>
              <Text variant="body" tone="muted" className="mt-1">
                {t('shopIssues.detail.contacts.noCourier')}
              </Text>
            </li>
          )}
        </ul>
      ) : (
        <Text variant="body" tone="muted">
          {t('shopIssues.detail.contacts.unavailable')}
        </Text>
      )}
    </Card>
  );
}

function Person({ role, contact, href, note }: { role: string; contact: OrderContact; href?: string; note?: string }) {
  useLocale();
  const name = contact.name ?? '—';
  return (
    <li className="flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0">
      <Text variant="label" tone="muted">
        {role}
      </Text>
      <div className="flex items-center gap-2.5">
        <Avatar name={name} size={30} />
        <div className="min-w-0">
          {href ? (
            <Link href={href} className="block truncate font-sans text-[0.875rem] font-semibold text-primary hover:underline">
              {name}
            </Link>
          ) : (
            <Text variant="body" className="truncate font-semibold">
              {name}
            </Text>
          )}
          {note && (
            <Text variant="caption" tone="muted" className="truncate">
              {note}
            </Text>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1 pl-[40px]">
        {contact.phone ? (
          <ContactLink icon={Phone} href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} label={t('shopIssues.detail.contacts.call', { name })}>
            {contact.phone}
          </ContactLink>
        ) : (
          <Text variant="caption" tone="muted">
            {t('shopIssues.detail.contacts.noPhone')}
          </Text>
        )}
        {contact.email && (
          <ContactLink icon={Mail} href={`mailto:${contact.email}`} label={t('shopIssues.detail.contacts.write', { name })}>
            {contact.email}
          </ContactLink>
        )}
      </div>
    </li>
  );
}

function ContactLink({ icon: Icon, href, label, children }: { icon: LucideIcon; href: string; label: string; children: string }) {
  useLocale();
  return (
    <a
      href={href}
      title={label}
      aria-label={`${label} — ${children}`}
      className="flex w-fit max-w-full items-center gap-2 rounded-md font-sans text-[0.8125rem] text-foreground hover:text-primary"
    >
      <Icon size={14} className="shrink-0 text-muted-foreground" />
      <span className="truncate tabular">{children}</span>
    </a>
  );
}
