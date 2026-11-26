import OpsPageHeader from '@/components/ops/OpsPageHeader';
import OpsVaultBoard from '@/components/ops/vault/OpsVaultBoard';
import { requireCapability } from '@/lib/ops/auth';
import { can } from '@/lib/ops/permissions';
import { listVaultItems } from '@/lib/ops/vault-actions';
import { getT } from '@/i18n/locale';

export const dynamic = 'force-dynamic';

export default async function VaultPage() {
  const access = await requireCapability('vault');
  const t = await getT();
  const items = await listVaultItems();

  return (
    <div>
      <OpsPageHeader title={t('ops.pages.boveda')} description={t('ops.pages.bovedaDesc')} />
      <OpsVaultBoard items={items} canManage={can(access.staff, 'vault_manage')} />
    </div>
  );
}
