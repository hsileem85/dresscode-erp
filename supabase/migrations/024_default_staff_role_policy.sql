-- ============================================================================
-- DressCode ERP — Migration 024: Least-Privilege Role Policy (Default = Staff)
-- Target: PostgreSQL 15+ / Supabase (idempotent)
-- ============================================================================
-- 1) Keeps `admin` (`admin@erp.dresscode-clothing.com`) as full Admin.
-- 2) Explicitly sets normal email accounts (`hsileem@outlook.com`,
--    `homaaboshita@gmail.com`) as `staff`.
-- 3) Changes the default role for any unlisted user/email from `admin` to
--    `staff` inside `user_roles` and `get_my_user_role()`.
-- 4) Restricts INSERT / UPDATE / DELETE on `user_roles` to Admins only.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_roles (
  email        TEXT PRIMARY KEY,
  role         TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff')),
  display_name TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_roles
  ALTER COLUMN role SET DEFAULT 'staff';

-- 1) Ensure dedicated `admin` username account is Admin
INSERT INTO public.user_roles (email, role, display_name, updated_at)
VALUES ('admin@erp.dresscode-clothing.com', 'admin', 'admin', NOW())
ON CONFLICT (email) DO UPDATE
  SET role = 'admin',
      display_name = COALESCE(NULLIF(public.user_roles.display_name, ''), 'admin'),
      updated_at = NOW();

-- 2) Ensure normal email accounts are Staff (NOT Admin)
INSERT INTO public.user_roles (email, role, display_name, updated_at)
VALUES
  ('hsileem@outlook.com', 'staff', 'hsileem@outlook.com', NOW()),
  ('homaaboshita@gmail.com', 'staff', 'homaaboshita@gmail.com', NOW())
ON CONFLICT (email) DO UPDATE
  SET role = 'staff',
      updated_at = NOW();

-- 3) Update get_my_user_role() so ONLY explicit admins (or `admin` account) are Admin;
--    every other email/user defaults safely to `staff`.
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

  SELECT role INTO v_role
  FROM public.user_roles
  WHERE LOWER(email) = v_email
  LIMIT 1;

  IF v_role IS NOT NULL THEN
    RETURN CASE WHEN v_role = 'admin' THEN 'admin' ELSE 'staff' END;
  END IF;

  IF v_email = 'admin@erp.dresscode-clothing.com' THEN
    RETURN 'admin';
  END IF;

  RETURN 'staff';
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_user_role() TO authenticated;

-- 4) Harden RLS on user_roles: everyone can read roles, ONLY Admins can modify roles
DO $$
DECLARE
  has_auth_role BOOLEAN;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') INTO has_auth_role;
  ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

  IF has_auth_role THEN
    DROP POLICY IF EXISTS "authenticated_manage_user_roles" ON public.user_roles;
    DROP POLICY IF EXISTS "authenticated_read_user_roles" ON public.user_roles;
    DROP POLICY IF EXISTS "admin_manage_user_roles" ON public.user_roles;

    CREATE POLICY "authenticated_read_user_roles"
      ON public.user_roles FOR SELECT TO authenticated
      USING (true);

    CREATE POLICY "admin_manage_user_roles"
      ON public.user_roles FOR ALL TO authenticated
      USING (public.get_my_user_role() = 'admin')
      WITH CHECK (public.get_my_user_role() = 'admin');
  END IF;
END $$;
