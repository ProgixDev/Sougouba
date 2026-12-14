'use client';
import { useEffect, useState } from 'react';
import { Download, MailPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable, type Column } from '@/components/data/DataTable';
import { PageHeader } from '@/components/insights/Insights';
import { useToast } from '@/components/Toast';
import { getWaitlist, type WaitlistEntry } from '@/lib/api/waitlist';
import { formatDateTime } from '@/lib/format';
import { t, tMaybe, useLocale } from '@/lib/i18n';

/** A CSV cell: quoted, its quotes doubled — an address can hold almost anything. */
const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;

/**
 * The web site's « Me prévenir » list (migration 0093): who wants to be told
 * when the apps open. Read only, with an export for the launch-day email.
 */
export default function WaitlistPage() {
  useLocale();
  const toast = useToast();
  const [entries, setEntries] = useState<WaitlistEntry[] | null>(null);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    getWaitlist()
      .then((list) => {
        setEntries(list.entries);
        setTotal(list.total);
      })
      .catch(() => {
        setEntries([]);
        toast('error', t('waitlist.loadFailed'));
      });
    // `toast` is stable for the page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function exportCsv() {
    if (!entries?.length) {
      toast('info', t('waitlist.exportEmpty'));
      return;
    }
    const lines = [
      ['email', 'source', 'created_at'].join(','),
      ...entries.map((e) => [cell(e.email), cell(e.source), cell(e.createdAt)].join(',')),
    ];
    const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sougouba-liste-attente-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const columns: Column<WaitlistEntry>[] = [
    { key: 'email', header: t('waitlist.email'), sortable: true, sortValue: (e) => e.email, render: (e) => e.email },
    {
      key: 'source',
      header: t('waitlist.source'),
      render: (e) => tMaybe(`waitlist.sources.${e.source}`, e.source),
    },
    {
      key: 'date',
      header: t('waitlist.date'),
      sortable: true,
      sortValue: (e) => e.createdAt,
      render: (e) => formatDateTime(e.createdAt),
    },
  ];

  return (
    <div className="mx-auto flex max-w-content flex-col gap-6">
      <PageHeader
        icon={MailPlus}
        title={t('waitlist.title')}
        description={t('waitlist.description')}
        actions={
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-muted px-3 py-1.5 font-sans text-[0.8125rem] font-semibold tabular">
              {t('waitlist.count', { count: total })}
            </span>
            <Button variant="outline" size="sm" onClick={exportCsv} disabled={entries === null}>
              <Download size={15} />
              {t('waitlist.export')}
            </Button>
          </div>
        }
      />
      <Card elevated>
        <DataTable
          columns={columns}
          rows={entries ?? []}
          keyField={(e) => e.id}
          loading={entries === null}
          emptyIcon={MailPlus}
          emptyTitle={t('waitlist.emptyTitle')}
          emptyDescription={t('waitlist.emptyDescription')}
        />
      </Card>
    </div>
  );
}
