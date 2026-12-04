-- ============================================================================
-- DressCode ERP — Migration 027: AI Model Design Studio & Dispatch Slip Images
-- Target: PostgreSQL 15+ / Supabase (100% idempotent)
-- ============================================================================
-- 1) Adds design image & prompt columns to `public.models`:
--      - `design_image_url TEXT`   (Supabase Storage public URL or compact data URL)
--      - `design_prompt TEXT`      (final approved design brief / pattern notes)
--      - `design_updated_at TIMESTAMPTZ`
-- 2) Creates a public-read Supabase Storage bucket `model-designs` (5 MB max,
--    images only) with RLS policies allowing approved ERP users to upload,
--    update, and delete model design images without bloating PostgreSQL storage.
-- ============================================================================

-- 1) Extend `models` table with design columns
ALTER TABLE public.models
  ADD COLUMN IF NOT EXISTS design_image_url  TEXT,
  ADD COLUMN IF NOT EXISTS design_prompt     TEXT,
  ADD COLUMN IF NOT EXISTS design_updated_at TIMESTAMPTZ;

-- 2) Create Supabase Storage bucket `model-designs` & policies (safe if storage schema exists)
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'model-designs',
      'model-designs',
      TRUE,
      5242880, -- 5 MB
      ARRAY['image/webp', 'image/png', 'image/jpeg', 'image/jpg']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = TRUE,
          file_size_limit = 5242880,
          allowed_mime_types = ARRAY['image/webp', 'image/png', 'image/jpeg', 'image/jpg'];
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    DROP POLICY IF EXISTS "model_designs_public_read" ON storage.objects;
    DROP POLICY IF EXISTS "model_designs_auth_insert" ON storage.objects;
    DROP POLICY IF EXISTS "model_designs_auth_update" ON storage.objects;
    DROP POLICY IF EXISTS "model_designs_auth_delete" ON storage.objects;

    CREATE POLICY "model_designs_public_read"
      ON storage.objects FOR SELECT
      USING (bucket_id = 'model-designs');

    IF to_regprocedure('public.is_my_account_approved()') IS NOT NULL THEN
      CREATE POLICY "model_designs_auth_insert"
        ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'model-designs' AND public.is_my_account_approved());

      CREATE POLICY "model_designs_auth_update"
        ON storage.objects FOR UPDATE TO authenticated
        USING (bucket_id = 'model-designs' AND public.is_my_account_approved())
        WITH CHECK (bucket_id = 'model-designs' AND public.is_my_account_approved());

      CREATE POLICY "model_designs_auth_delete"
        ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'model-designs' AND public.is_my_account_approved());
    ELSE
      CREATE POLICY "model_designs_auth_insert"
        ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'model-designs');

      CREATE POLICY "model_designs_auth_update"
        ON storage.objects FOR UPDATE TO authenticated
        USING (bucket_id = 'model-designs')
        WITH CHECK (bucket_id = 'model-designs');

      CREATE POLICY "model_designs_auth_delete"
        ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'model-designs');
    END IF;
  END IF;
END $$;
