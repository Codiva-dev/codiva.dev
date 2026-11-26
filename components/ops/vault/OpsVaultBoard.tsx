'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import ToastForm from '@/components/ops/ToastForm';
import {
  createVaultItem,
  deleteVaultItem,
  logVaultSecretAccess,
  revealVaultSecret,
  updateVaultItem,
} from '@/lib/ops/vault-actions';
import { VAULT_CATEGORIES, type VaultCategory, type VaultItemListRow } from '@/lib/ops/vault';
import { toUserErrorMessage } from '@/lib/user-error';

const REVEAL_TTL_MS = 30_000;

type Props = {
  items: VaultItemListRow[];
  canManage: boolean;
};

export default function OpsVaultBoard({ items, canManage }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<VaultItemListRow | null>(null);
  const [revealed, setRevealed] = useState<Record<string, { value: string; hideAt: number }>>({});
  const [busyReveal, setBusyReveal] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((row) => {
      if (category && row.category !== category) return false;
      if (!q) return true;
      const hay = [row.title, row.username ?? '', row.notes, ...(row.tags ?? [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [items, query, category]);

  function categoryLabel(value: string) {
    return t(`ops.boveda.categoryLabels.${value}`, { defaultValue: value });
  }

  async function onReveal(id: string) {
    const current = revealed[id];
    if (current && current.hideAt > Date.now()) {
      setRevealed((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }

    setBusyReveal(id);
    try {
      const result = await revealVaultSecret(id);
      const hideAt = Date.now() + REVEAL_TTL_MS;
      setRevealed((prev) => ({ ...prev, [id]: { value: result.secret, hideAt } }));
      window.setTimeout(() => {
        setRevealed((prev) => {
          const entry = prev[id];
          if (!entry || entry.hideAt !== hideAt) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }, REVEAL_TTL_MS);
    } catch (err) {
      toast.error(toUserErrorMessage(err, t('ops.boveda.revealFailed')));
    } finally {
      setBusyReveal(null);
    }
  }

  async function onCopy(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
      void logVaultSecretAccess(id, 'copy').catch(() => {});
    } catch {
      toast.error(t('common.status.actionFailed'));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('ops.boveda.searchPlaceholder')}
            className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm sm:max-w-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">{t('ops.boveda.allCategories')}</option>
            {VAULT_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {categoryLabel(value)}
              </option>
            ))}
          </select>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setShowCreate(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-codiva-primary px-4 py-2 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t('ops.boveda.create')}
          </button>
        ) : null}
      </div>

      {showCreate && canManage ? (
        <VaultItemForm
          mode="create"
          onCancel={() => setShowCreate(false)}
          onDone={() => {
            setShowCreate(false);
            router.refresh();
          }}
        />
      ) : null}

      {editing && canManage ? (
        <VaultItemForm
          mode="edit"
          item={editing}
          onCancel={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      ) : null}

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-300 bg-white px-4 py-10 text-center text-sm text-zinc-600">
          {items.length === 0 ? t('ops.boveda.empty') : t('ops.boveda.emptyFiltered')}
        </p>
      ) : (
        <ul className="space-y-3">
          {filtered.map((row) => {
            const open = revealed[row.id];
            const secretVisible = Boolean(open && open.hideAt > Date.now());
            return (
              <li
                key={row.id}
                className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-semibold text-zinc-900">{row.title}</h2>
                      <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
                        {categoryLabel(row.category)}
                      </span>
                    </div>
                    {row.username ? (
                      <p className="font-mono text-sm text-zinc-700">{row.username}</p>
                    ) : null}
                    {row.url ? (
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-codiva-primary hover:underline"
                      >
                        {t('ops.boveda.openUrl')}
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                      </a>
                    ) : null}
                  </div>
                  {canManage ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowCreate(false);
                          setEditing(row);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                        {t('ops.boveda.edit')}
                      </button>
                      <ToastForm
                        success={t('ops.boveda.deleted')}
                        confirmMessage={t('ops.boveda.deleteConfirm')}
                        confirmTone="danger"
                        confirmLabel={t('ops.boveda.delete')}
                        action={async () => {
                          await deleteVaultItem(row.id);
                          router.refresh();
                        }}
                      >
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          {t('ops.boveda.delete')}
                        </button>
                      </ToastForm>
                    </div>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-zinc-500">{t('ops.boveda.secret')}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="rounded-md bg-zinc-100 px-2.5 py-1.5 font-mono text-sm text-zinc-800">
                      {secretVisible ? open!.value : '••••••••••••'}
                    </code>
                    <button
                      type="button"
                      disabled={busyReveal === row.id}
                      onClick={() => void onReveal(row.id)}
                      className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
                    >
                      {busyReveal === row.id
                        ? t('ops.boveda.revealing')
                        : secretVisible
                          ? t('ops.boveda.hide')
                          : t('ops.boveda.show')}
                    </button>
                    {secretVisible ? (
                      <button
                        type="button"
                        onClick={() => void onCopy(row.id, open!.value)}
                        className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        {copiedId === row.id ? t('ops.boveda.copied') : t('ops.boveda.copy')}
                      </button>
                    ) : null}
                  </div>
                </div>

                {row.notes ? <p className="text-sm text-zinc-600 whitespace-pre-wrap">{row.notes}</p> : null}
                {row.tags?.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {row.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-md bg-zinc-50 px-2 py-0.5 text-xs text-zinc-600 ring-1 ring-zinc-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function VaultItemForm({
  mode,
  item,
  onCancel,
  onDone,
}: {
  mode: 'create' | 'edit';
  item?: VaultItemListRow;
  onCancel: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();

  return (
    <ToastForm
      success={mode === 'create' ? t('ops.boveda.created') : t('ops.boveda.saved')}
      action={async (fd) => {
        if (mode === 'create') await createVaultItem(fd);
        else if (item) await updateVaultItem(item.id, fd);
        onDone();
      }}
      validate={(fd) => {
        if (!String(fd.get('title') || '').trim()) return t('ops.boveda.titleRequired');
        if (mode === 'create' && !String(fd.get('secret') || '').trim()) {
          return t('ops.boveda.secretRequired');
        }
        if (mode === 'edit') {
          const keep = fd.get('keepSecret') === 'on';
          const hasSecret = Boolean(String(fd.get('secret') || '').trim());
          if (!keep && !hasSecret) return t('ops.boveda.secretRequired');
        }
        return null;
      }}
      className="rounded-xl border border-zinc-200 bg-white p-5 space-y-3"
    >
      <h3 className="font-semibold text-zinc-900">
        {mode === 'create' ? t('ops.boveda.create') : t('ops.boveda.edit')}
      </h3>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.titleLabel')}</span>
        <input
          name="title"
          required
          defaultValue={item?.title ?? ''}
          placeholder={t('ops.boveda.titlePlaceholder')}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          autoComplete="off"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.category')}</span>
        <select
          name="category"
          defaultValue={(item?.category as VaultCategory) ?? 'other'}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
        >
          {VAULT_CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {t(`ops.boveda.categoryLabels.${value}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.username')}</span>
        <input
          name="username"
          defaultValue={item?.username ?? ''}
          placeholder={t('ops.boveda.usernamePlaceholder')}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          autoComplete="off"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.url')}</span>
        <input
          name="url"
          type="text"
          inputMode="url"
          defaultValue={item?.url ?? ''}
          placeholder={t('ops.boveda.urlPlaceholder')}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          autoComplete="off"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.secret')}</span>
        <input
          name="secret"
          type="password"
          placeholder={t('ops.boveda.secretPlaceholder')}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          autoComplete="new-password"
          required={mode === 'create'}
        />
      </label>
      {mode === 'edit' ? (
        <label className="flex items-center gap-2 text-sm text-zinc-700">
          <input name="keepSecret" type="checkbox" defaultChecked className="rounded border-zinc-300" />
          {t('ops.boveda.secretKeep')}
        </label>
      ) : null}
      {mode === 'edit' ? (
        <p className="text-xs text-zinc-500">{t('ops.boveda.secretChangeHint')}</p>
      ) : null}
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.notes')}</span>
        <textarea
          name="notes"
          rows={3}
          defaultValue={item?.notes ?? ''}
          placeholder={t('ops.boveda.notesPlaceholder')}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-zinc-700">{t('ops.boveda.tags')}</span>
        <input
          name="tags"
          defaultValue={(item?.tags ?? []).join(', ')}
          placeholder={t('ops.boveda.tagsPlaceholder')}
          className="w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
          autoComplete="off"
        />
      </label>
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="submit" className="rounded-lg bg-codiva-primary px-4 py-2 text-sm text-white">
          {t('ops.boveda.save')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-zinc-300 px-4 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
        >
          {t('ops.boveda.cancel')}
        </button>
      </div>
    </ToastForm>
  );
}
