'use client';
import Link from 'next/link';
import { Mail, Phone, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Text } from '@/components/ui/Text';
import { Avatar } from '@/components/insights/Insights';
import { t, useLocale } from '@/lib/i18n';
import type { AdminShopIssueDetail, OrderContact } from '@/lib/types';

type OrderContactsData = NonNullable<AdminShopIssueDetail['contacts']>;

/**
 * The three people on an order, each with a way to reach them.
 *
 * Beside a shop's report and beside a courier's incident alike: what either
 * one says is rarely settled by reading it, and usually by a call.
 */
export function OrderContacts({ contacts }: { contacts: OrderContactsData | null }) {
  useLocale();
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
