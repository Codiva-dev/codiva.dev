-- Internal shared password vault for Ops staff + vault/vault_manage capabilities.

ALTER TABLE public.staff_profiles
  DROP CONSTRAINT IF EXISTS staff_profiles_capabilities_known;

ALTER TABLE public.staff_profiles
  ADD CONSTRAINT staff_profiles_capabilities_known
  CHECK (
    capabilities <@ ARRAY[
      'leads',
      'inbox',
      'quotes',
      'charges',
      'portal_users',
      'organizations',
      'workload',
      'time_entries',
      'team',
      'careers_review',
      'legal_publish',
      'projects_all',
      'projects_create',
      'milestones_write',
      'sprints_plan',
      'sprints_update_own',
      'documents',
      'deliverables',
      'site_access',
      'tickets',
      'dashboard_finance',
      'saas_licenses',
      'settings_profile',
      'assignments',
      'assignments_manage',
      'vault',
      'vault_manage'
    ]::text[]
  );

UPDATE public.staff_profiles
SET capabilities = capabilities || ARRAY['vault']
WHERE NOT ('vault' = ANY (capabilities))
  AND role IN ('admin', 'pm', 'dev');

UPDATE public.staff_profiles
SET capabilities = capabilities || ARRAY['vault_manage']
WHERE NOT ('vault_manage' = ANY (capabilities))
  AND role = 'admin';

CREATE TABLE public.vault_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  category text NOT NULL DEFAULT 'other'
    CHECK (category IN ('infra', 'saas', 'banking', 'social', 'other')),
  username text,
  url text,
  notes text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  sort_order int NOT NULL DEFAULT 0,
  ciphertext bytea NOT NULL,
  iv bytea NOT NULL,
  auth_tag bytea NOT NULL,
  key_version int NOT NULL DEFAULT 1 CHECK (key_version >= 1),
  created_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX vault_items_sort_idx ON public.vault_items (sort_order, title);
CREATE INDEX vault_items_category_idx ON public.vault_items (category);

COMMENT ON TABLE public.vault_items IS
  'Shared Codiva staff secrets. Ciphertext is AES-256-GCM; never return ciphertext to clients in list payloads.';
COMMENT ON COLUMN public.vault_items.ciphertext IS
  'AES-256-GCM ciphertext of the secret. Decrypt only in Server Actions with VAULT_MASTER_KEY.';
COMMENT ON COLUMN public.vault_items.key_version IS
  'Vault master key version used to encrypt this row (for future rotation).';

CREATE TRIGGER vault_items_set_updated_at
  BEFORE UPDATE ON public.vault_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.vault_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.vault_items FROM anon;
REVOKE ALL ON TABLE public.vault_items FROM authenticated;

-- Ciphertext must not be readable via the browser JWT client.
-- All vault reads/writes go through Server Actions with service_role after capability checks.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.vault_items TO service_role;
