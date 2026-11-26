'use server';

import { revalidatePath } from 'next/cache';
import { assertCapability, assertCapabilityWrite, withAdminClient } from '@/lib/ops/auth';
import { logActivity } from '@/lib/ops/activity';
import { optionalHttpUrl } from '@/lib/ops/requested-url';
import { throwDb, throwPublic } from '@/lib/ops/throw-db';
import {
  decryptSecret,
  encryptSecret,
  fromBytea,
  toByteaHex,
  type EncryptedSecret,
} from '@/lib/ops/vault-crypto';
import { isVaultCategory, type VaultItemListRow } from '@/lib/ops/vault';
import { getT } from '@/i18n/locale';

const LIST_SELECT =
  'id, title, category, username, url, notes, tags, sort_order, created_at, updated_at';

function parseTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]/)) {
    const tag = part.trim().toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag.slice(0, 40));
    if (out.length >= 20) break;
  }
  return out;
}

function mapVaultKeyError(err: unknown, t: Awaited<ReturnType<typeof getT>>): never {
  const message = err instanceof Error ? err.message : '';
  if (/VAULT_MASTER_KEY/i.test(message)) {
    throw new Error(t('ops.boveda.keyMissing'));
  }
  throw err instanceof Error ? err : new Error(t('ops.boveda.revealFailed'));
}

export async function listVaultItems(): Promise<VaultItemListRow[]> {
  const { supabase } = withAdminClient(await assertCapability('vault'));
  const { data, error } = await supabase
    .from('vault_items')
    .select(LIST_SELECT)
    .order('sort_order', { ascending: true })
    .order('title', { ascending: true });
  if (error) throw await throwDb(error);

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    category: isVaultCategory(row.category) ? row.category : 'other',
    username: row.username,
    url: row.url,
    notes: row.notes ?? '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    sort_order: row.sort_order ?? 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

export async function createVaultItem(formData: FormData) {
  const access = await assertCapabilityWrite('vault_manage');
  const t = await getT();
  const { supabase, user } = access;

  const title = String(formData.get('title') || '').trim();
  if (!title) await throwPublic('ops.boveda.titleRequired');

  const secret = String(formData.get('secret') || '');
  if (!secret.trim()) await throwPublic('ops.boveda.secretRequired');

  const categoryRaw = String(formData.get('category') || 'other');
  const category = isVaultCategory(categoryRaw) ? categoryRaw : 'other';

  let encrypted: EncryptedSecret;
  try {
    encrypted = encryptSecret(secret);
  } catch (err) {
    mapVaultKeyError(err, t);
  }

  const { data: last } = await supabase
    .from('vault_items')
    .select('sort_order')
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: created, error } = await supabase
    .from('vault_items')
    .insert({
      title,
      category,
      username: String(formData.get('username') || '').trim() || null,
      url: optionalHttpUrl(String(formData.get('url') || '')),
      notes: String(formData.get('notes') || '').trim(),
      tags: parseTags(String(formData.get('tags') || '')),
      sort_order: (last?.sort_order ?? -1) + 1,
      ciphertext: toByteaHex(encrypted!.ciphertext),
      iv: toByteaHex(encrypted!.iv),
      auth_tag: toByteaHex(encrypted!.authTag),
      key_version: encrypted!.keyVersion,
      created_by: user.id,
      updated_by: user.id,
    })
    .select('id')
    .single();
  if (error || !created) throw await throwDb(error);

  await logActivity({
    entityType: 'vault_item',
    entityId: created.id,
    action: 'created',
    actorId: user.id,
    metadata: { title, category },
  });

  revalidatePath('/boveda');
}

export async function updateVaultItem(itemId: string, formData: FormData) {
  const access = await assertCapabilityWrite('vault_manage');
  const t = await getT();
  const { supabase, user } = access;

  const title = String(formData.get('title') || '').trim();
  if (!title) await throwPublic('ops.boveda.titleRequired');

  const categoryRaw = String(formData.get('category') || 'other');
  const category = isVaultCategory(categoryRaw) ? categoryRaw : 'other';
  const secretRaw = String(formData.get('secret') || '');
  const keepSecret = formData.get('keepSecret') === 'on';
  const hasSecretInput = Boolean(secretRaw.trim());

  if (!hasSecretInput && !keepSecret) {
    await throwPublic('ops.boveda.secretRequired');
  }

  const payload: Record<string, unknown> = {
    title,
    category,
    username: String(formData.get('username') || '').trim() || null,
    url: optionalHttpUrl(String(formData.get('url') || '')),
    notes: String(formData.get('notes') || '').trim(),
    tags: parseTags(String(formData.get('tags') || '')),
    updated_by: user.id,
  };

  if (hasSecretInput) {
    let encrypted: EncryptedSecret;
    try {
      encrypted = encryptSecret(secretRaw);
    } catch (err) {
      mapVaultKeyError(err, t);
    }
    payload.ciphertext = toByteaHex(encrypted!.ciphertext);
    payload.iv = toByteaHex(encrypted!.iv);
    payload.auth_tag = toByteaHex(encrypted!.authTag);
    payload.key_version = encrypted!.keyVersion;
  }

  const { error } = await supabase.from('vault_items').update(payload).eq('id', itemId);
  if (error) throw await throwDb(error);

  await logActivity({
    entityType: 'vault_item',
    entityId: itemId,
    action: 'updated',
    actorId: user.id,
    metadata: { title, category, secret_changed: hasSecretInput },
  });

  revalidatePath('/boveda');
}

export async function deleteVaultItem(itemId: string) {
  const access = await assertCapabilityWrite('vault_manage');
  const { supabase, user } = access;

  const { data: existing } = await supabase
    .from('vault_items')
    .select('id, title')
    .eq('id', itemId)
    .maybeSingle();

  const { error } = await supabase.from('vault_items').delete().eq('id', itemId);
  if (error) throw await throwDb(error);

  await logActivity({
    entityType: 'vault_item',
    entityId: itemId,
    action: 'deleted',
    actorId: user.id,
    metadata: { title: existing?.title ?? null },
  });

  revalidatePath('/boveda');
}

export async function revealVaultSecret(itemId: string): Promise<{ secret: string }> {
  const access = withAdminClient(await assertCapability('vault'));
  const t = await getT();
  const { supabase, user } = access;

  const { data, error } = await supabase
    .from('vault_items')
    .select('id, title, ciphertext, iv, auth_tag')
    .eq('id', itemId)
    .single();
  if (error || !data) throw await throwDb(error, t('ops.boveda.notFound'));

  let secret: string;
  try {
    secret = decryptSecret({
      ciphertext: fromBytea(data.ciphertext),
      iv: fromBytea(data.iv),
      authTag: fromBytea(data.auth_tag),
    });
  } catch (err) {
    mapVaultKeyError(err, t);
  }

  await logActivity({
    entityType: 'vault_item',
    entityId: itemId,
    action: 'reveal',
    actorId: user.id,
    metadata: { title: data.title },
  });

  return { secret: secret! };
}

export async function logVaultSecretAccess(itemId: string, kind: 'copy') {
  const access = withAdminClient(await assertCapability('vault'));
  const { supabase, user } = access;

  const { data } = await supabase
    .from('vault_items')
    .select('id, title')
    .eq('id', itemId)
    .maybeSingle();
  if (!data) return;

  await logActivity({
    entityType: 'vault_item',
    entityId: itemId,
    action: kind,
    actorId: user.id,
    metadata: { title: data.title },
  });
}
