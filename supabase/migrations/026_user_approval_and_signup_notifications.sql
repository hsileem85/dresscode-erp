-- ============================================================================
-- DressCode ERP — Migration 026: Admin Approval Gate for New Signups
-- Target: PostgreSQL 15+ / Supabase (100% idempotent)
-- ============================================================================
-- What this migration does:
-- 1) Adds approval workflow columns to `public.user_roles`:
--      - `approval_status` ('approved' | 'pending' | 'rejected', default 'pending')
--      - `requested_at`, `approved_at`, `approved_by`, `request_notes`, `notified_at`
-- 2) On first run, automatically approves ALL EXISTING team members already
--    registered in `auth.users` and `public.user_roles` so no active team
--    member loses access.
-- 3) Adds an `AFTER INSERT ON auth.users` trigger so every future self-signup
--    is automatically inserted into `public.user_roles` with `role = 'staff'`
--    and `approval_status = 'pending'` (unless pre-approved by Admin).
-- 4) Adds SECURITY DEFINER RPCs:
--      - `get_my_access_status()`  -> returns current user's role & approval_status
--      - `is_my_account_approved()` -> boolean gate used by RLS on all ERP tables
--      - `approve_user_account(p_email, p_role, p_display_name)` -> Admin-only approval
--        (also auto-confirms `auth.users.email_confirmed_at` for instant activation)
--      - `reject_user_account(p_email)` -> Admin-only rejection + session revocation
-- 5) Tightens RLS across ALL ERP tables so ONLY approved users can read/write
--    business data; pending/rejected accounts are completely blocked at DB level.
-- ============================================================================

-- 1) Ensure `public.user_roles` exists and add approval columns idempotently
CREATE TABLE IF NOT EXISTS public.user_roles (
  email        TEXT PRIMARY KEY,
  role         TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  display_name TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DO $$
DECLARE
  v_first_run BOOLEAN := FALSE;
BEGIN
  SELECT NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'user_roles'
      AND column_name = 'approval_status'
  ) INTO v_first_run;

  ALTER TABLE public.user_roles
    ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending',
    ADD COLUMN IF NOT EXISTS requested_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS approved_at     TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS approved_by     TEXT,
    ADD COLUMN IF NOT EXISTS request_notes   TEXT,
    ADD COLUMN IF NOT EXISTS notified_at     TIMESTAMPTZ;

  -- Add CHECK constraint on approval_status idempotently
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_roles_approval_status_check'
      AND conrelid = 'public.user_roles'::regclass
  ) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT user_roles_approval_status_check
      CHECK (approval_status IN ('approved', 'pending', 'rejected'));
  END IF;

  -- On first run ONLY: auto-approve ALL existing team members already in the system
  IF v_first_run THEN
    UPDATE public.user_roles
    SET
      approval_status = 'approved',
      approved_at = COALESCE(approved_at, updated_at, NOW()),
      approved_by = COALESCE(approved_by, 'existing_team_migration_026');

    -- Import any existing auth.users accounts not yet in user_roles as approved staff
    INSERT INTO public.user_roles (
      email,
      role,
      display_name,
      approval_status,
      requested_at,
      approved_at,
      approved_by,
      updated_at
    )
    SELECT
      LOWER(u.email) AS email,
      CASE
        WHEN LOWER(u.email) = 'admin@erp.dresscode-clothing.com' THEN 'admin'
        ELSE 'staff'
      END AS role,
      COALESCE(
        NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(TRIM(u.raw_user_meta_data ->> 'username'), ''),
        LOWER(u.email)
      ) AS display_name,
      'approved' AS approval_status,
      COALESCE(u.created_at, NOW()) AS requested_at,
      NOW() AS approved_at,
      'existing_team_migration_026' AS approved_by,
      NOW() AS updated_at
    FROM auth.users u
    WHERE u.email IS NOT NULL AND TRIM(u.email) <> ''
    ON CONFLICT (email) DO UPDATE
      SET approval_status = 'approved',
          approved_at = COALESCE(public.user_roles.approved_at, NOW()),
          approved_by = COALESCE(public.user_roles.approved_by, 'existing_team_migration_026');
  END IF;

  -- Always guarantee the built-in admin account stays approved & admin
  INSERT INTO public.user_roles (
    email, role, display_name, approval_status, requested_at, approved_at, approved_by, updated_at
  ) VALUES (
    'admin@erp.dresscode-clothing.com',
    'admin',
    'admin',
    'approved',
    NOW(),
    NOW(),
    'system',
    NOW()
  )
  ON CONFLICT (email) DO UPDATE
    SET role = 'admin',
        approval_status = 'approved',
        approved_at = COALESCE(public.user_roles.approved_at, NOW()),
        updated_at = NOW();
END $$;

CREATE INDEX IF NOT EXISTS idx_user_roles_approval_status
  ON public.user_roles (approval_status, requested_at DESC);

-- 2) Trigger on auth.users: auto-register new signups as 'pending' staff
CREATE OR REPLACE FUNCTION public.handle_new_auth_user_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email   TEXT;
  v_display TEXT;
  v_notes   TEXT;
  v_status  TEXT;
  v_role    TEXT;
BEGIN
  v_email := LOWER(NULLIF(TRIM(NEW.email), ''));
  IF v_email IS NULL THEN
    RETURN NEW;
  END IF;

  v_display := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'username'), ''),
    v_email
  );
  v_notes := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'request_notes'), '');

  IF v_email = 'admin@erp.dresscode-clothing.com' THEN
    v_role := 'admin';
    v_status := 'approved';
  ELSE
    v_role := 'staff';
    v_status := 'pending';
  END IF;

  INSERT INTO public.user_roles (
    email,
    role,
    display_name,
    approval_status,
    requested_at,
    approved_at,
    approved_by,
    request_notes,
    updated_at
  ) VALUES (
    v_email,
    v_role,
    v_display,
    v_status,
    NOW(),
    CASE WHEN v_status = 'approved' THEN NOW() ELSE NULL END,
    CASE WHEN v_status = 'approved' THEN 'system' ELSE NULL END,
    v_notes,
    NOW()
  )
  -- If Admin pre-added this email as approved before signup, preserve that record
  ON CONFLICT (email) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auth_user_pending_approval ON auth.users;
CREATE TRIGGER trg_auth_user_pending_approval
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user_approval();

-- 3) Access & role helper functions
CREATE OR REPLACE FUNCTION public.get_my_user_role()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims JSONB := NULL;
  v_email  TEXT  := NULL;
  v_role   TEXT  := NULL;
  v_status TEXT  := NULL;
BEGIN
  BEGIN
    v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    v_claims := NULL;
  END;

  v_email := LOWER(NULLIF(v_claims ->> 'email', ''));
  IF v_email IS NULL THEN
    RETURN 'staff';
  END IF;

  IF v_email = 'admin@erp.dresscode-clothing.com' THEN
    RETURN 'admin';
  END IF;

  SELECT role, approval_status INTO v_role, v_status
  FROM public.user_roles
  WHERE LOWER(email) = v_email
  LIMIT 1;

  IF v_role = 'admin' AND v_status = 'approved' THEN
    RETURN 'admin';
  END IF;

  RETURN 'staff';
END;
$$;

CREATE OR REPLACE FUNCTION public.is_my_account_approved()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims JSONB := NULL;
  v_email  TEXT  := NULL;
BEGIN
  BEGIN
    v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    v_claims := NULL;
  END;

  v_email := LOWER(NULLIF(v_claims ->> 'email', ''));
  IF v_email IS NULL THEN
    RETURN FALSE;
  END IF;

  IF v_email = 'admin@erp.dresscode-clothing.com' THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE LOWER(email) = v_email
      AND approval_status = 'approved'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_access_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims JSONB := NULL;
  v_email  TEXT  := NULL;
  v_rec    public.user_roles%ROWTYPE;
BEGIN
  BEGIN
    v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
  EXCEPTION WHEN OTHERS THEN
    v_claims := NULL;
  END;

  v_email := LOWER(NULLIF(v_claims ->> 'email', ''));
  IF v_email IS NULL THEN
    RETURN jsonb_build_object(
      'role', 'staff',
      'approval_status', 'pending'
    );
  END IF;

  IF v_email = 'admin@erp.dresscode-clothing.com' THEN
    RETURN jsonb_build_object(
      'role', 'admin',
      'approval_status', 'approved',
      'display_name', 'admin'
    );
  END IF;

  SELECT * INTO v_rec
  FROM public.user_roles
  WHERE LOWER(email) = v_email
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'role', CASE WHEN v_rec.role = 'admin' AND v_rec.approval_status = 'approved' THEN 'admin' ELSE 'staff' END,
      'approval_status', v_rec.approval_status,
      'display_name', v_rec.display_name,
      'requested_at', v_rec.requested_at,
      'approved_at', v_rec.approved_at,
      'request_notes', v_rec.request_notes
    );
  END IF;

  -- Fail closed: unlisted new account defaults to pending
  RETURN jsonb_build_object(
    'role', 'staff',
    'approval_status', 'pending'
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_user_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_my_account_approved() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_access_status() TO authenticated;

-- 4) Admin-only RPCs: Approve & Reject user signup requests
CREATE OR REPLACE FUNCTION public.approve_user_account(
  p_email        TEXT,
  p_role         TEXT DEFAULT 'staff',
  p_display_name TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_claims      JSONB := NULL;
  v_admin_email TEXT  := NULL;
  v_clean_email TEXT  := LOWER(NULLIF(TRIM(p_email), ''));
  v_safe_role   TEXT  := CASE WHEN p_role = 'admin' THEN 'admin' ELSE 'staff' END;
BEGIN
  IF public.get_my_user_role() <> 'admin' THEN
    RAISE EXCEPTION 'هذه العملية متاحة لمدير النظام (Admin) فقط.';
  END IF;

  IF v_clean_email IS NULL THEN
    RAISE EXCEPTION 'البريد الإلكتروني أو اسم المستخدم مطلوب.';
  END IF;

  BEGIN
    v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
    v_admin_email := LOWER(NULLIF(v_claims ->> 'email', ''));
  EXCEPTION WHEN OTHERS THEN
    v_admin_email := 'admin';
  END;

  INSERT INTO public.user_roles (
    email,
    role,
    display_name,
    approval_status,
    requested_at,
    approved_at,
    approved_by,
    updated_at
  ) VALUES (
    v_clean_email,
    v_safe_role,
    NULLIF(TRIM(COALESCE(p_display_name, '')), ''),
    'approved',
    NOW(),
    NOW(),
    COALESCE(v_admin_email, 'admin'),
    NOW()
  )
  ON CONFLICT (email) DO UPDATE
    SET role = v_safe_role,
        display_name = COALESCE(
          NULLIF(TRIM(COALESCE(p_display_name, '')), ''),
          public.user_roles.display_name
        ),
        approval_status = 'approved',
        approved_at = NOW(),
        approved_by = COALESCE(v_admin_email, 'admin'),
        updated_at = NOW();

  -- Also confirm email in auth.users so approved users (including username accounts) can sign in immediately
  UPDATE auth.users
  SET
    email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
    updated_at = NOW()
  WHERE LOWER(email) = v_clean_email;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_user_account(p_email TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_claims      JSONB := NULL;
  v_admin_email TEXT  := NULL;
  v_clean_email TEXT  := LOWER(NULLIF(TRIM(p_email), ''));
  v_target_uid  UUID;
BEGIN
  IF public.get_my_user_role() <> 'admin' THEN
    RAISE EXCEPTION 'هذه العملية متاحة لمدير النظام (Admin) فقط.';
  END IF;

  IF v_clean_email IS NULL THEN
    RAISE EXCEPTION 'البريد الإلكتروني أو اسم المستخدم مطلوب.';
  END IF;

  IF v_clean_email = 'admin@erp.dresscode-clothing.com' THEN
    RAISE EXCEPTION 'لا يمكن رفض أو تعطيل حساب مدير النظام الرئيسي.';
  END IF;

  BEGIN
    v_claims := NULLIF(current_setting('request.jwt.claims', true), '')::JSONB;
    v_admin_email := LOWER(NULLIF(v_claims ->> 'email', ''));
  EXCEPTION WHEN OTHERS THEN
    v_admin_email := NULL;
  END;

  IF v_admin_email IS NOT NULL AND v_clean_email = v_admin_email THEN
    RAISE EXCEPTION 'لا يمكنك رفض أو تعطيل حسابك الحالي.';
  END IF;

  INSERT INTO public.user_roles (
    email,
    role,
    approval_status,
    requested_at,
    updated_at
  ) VALUES (
    v_clean_email,
    'staff',
    'rejected',
    NOW(),
    NOW()
  )
  ON CONFLICT (email) DO UPDATE
    SET role = 'staff',
        approval_status = 'rejected',
        approved_at = NULL,
        approved_by = COALESCE(v_admin_email, 'admin'),
        updated_at = NOW();

  -- Immediately revoke any active sessions for the rejected user
  SELECT id INTO v_target_uid
  FROM auth.users
  WHERE LOWER(email) = v_clean_email
  LIMIT 1;

  IF v_target_uid IS NOT NULL THEN
    DELETE FROM auth.sessions WHERE user_id = v_target_uid;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.approve_user_account(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_user_account(TEXT) TO authenticated;

-- 5) Tighten RLS policies on all ERP tables so unapproved accounts cannot read/write data
DO $$
DECLARE
  tbl TEXT;
  has_auth_role BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_auth_role;
  IF NOT has_auth_role THEN
    RETURN;
  END IF;

  -- A) Core ERP operational tables: require approved account
  FOREACH tbl IN ARRAY ARRAY[
    'app_settings',
    'suppliers',
    'workshops',
    'customers',
    'fabrics',
    'trims',
    'outsourced_operations',
    'models',
    'model_variants',
    'model_fabrics',
    'model_trims',
    'model_labor_steps',
    'overhead_items',
    'purchase_orders',
    'purchase_order_items',
    'production_orders',
    'production_order_variants',
    'production_workshop_logs',
    'sales_orders',
    'sales_order_items',
    'inventory_movements',
    'financial_transactions',
    'expenses',
    'partner_contributions',
    'lookup_values',
    'reconciliation_sessions'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "authenticated_full_access_%I" ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE POLICY "authenticated_full_access_%I" ON public.%I FOR ALL TO authenticated '
        'USING (public.is_my_account_approved()) WITH CHECK (public.is_my_account_approved());',
        tbl, tbl
      );
    END IF;
  END LOOP;

  -- B) audit_logs: approved users can read/insert; only Admins can delete/archive
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "authenticated_read_audit_logs" ON public.audit_logs;
    DROP POLICY IF EXISTS "authenticated_insert_audit_logs" ON public.audit_logs;
    DROP POLICY IF EXISTS "authenticated_delete_audit_logs" ON public.audit_logs;

    CREATE POLICY "authenticated_read_audit_logs"
      ON public.audit_logs FOR SELECT TO authenticated
      USING (public.is_my_account_approved());

    CREATE POLICY "authenticated_insert_audit_logs"
      ON public.audit_logs FOR INSERT TO authenticated
      WITH CHECK (public.is_my_account_approved());

    CREATE POLICY "authenticated_delete_audit_logs"
      ON public.audit_logs FOR DELETE TO authenticated
      USING (public.get_my_user_role() = 'admin');
  END IF;

  -- C) user_roles: Admins see & manage all rows; normal/pending users only see their own row
  ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "authenticated_manage_user_roles" ON public.user_roles;
  DROP POLICY IF EXISTS "authenticated_read_user_roles" ON public.user_roles;
  DROP POLICY IF EXISTS "admin_manage_user_roles" ON public.user_roles;

  CREATE POLICY "authenticated_read_user_roles"
    ON public.user_roles FOR SELECT TO authenticated
    USING (
      public.get_my_user_role() = 'admin'
      OR LOWER(email) = LOWER(COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::JSONB ->> 'email', ''))
    );

  CREATE POLICY "admin_manage_user_roles"
    ON public.user_roles FOR ALL TO authenticated
    USING (public.get_my_user_role() = 'admin')
    WITH CHECK (public.get_my_user_role() = 'admin');
END $$;
