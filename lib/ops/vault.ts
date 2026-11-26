export const VAULT_CATEGORIES = ['infra', 'saas', 'banking', 'social', 'other'] as const;
export type VaultCategory = (typeof VAULT_CATEGORIES)[number];

export type VaultItemListRow = {
  id: string;
  title: string;
  category: VaultCategory;
  username: string | null;
  url: string | null;
  notes: string;
  tags: string[];
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export function isVaultCategory(value: string): value is VaultCategory {
  return (VAULT_CATEGORIES as readonly string[]).includes(value);
}
