-- Profile pictures upload straight from the browser again (v2.45.0 moved them
-- there, the same way Studio uploads diagrams). 0033 dropped every browser
-- write policy on the avatars bucket when avatars still went through the API,
-- so since v2.45.0 every direct upload was refused (403, row-level security),
-- logged as "avatar-direct-upload" under admin's recent app errors, and then
-- saved through the API fallback instead. The picture worked, but each upload
-- left a failure behind.
--
-- Insert only, and only inside the user's own folder ("<user id>/<time>.jpg").
-- No update or delete: each upload gets a new name, so nothing is overwritten,
-- and no one can touch anyone else's picture.
DO $$
BEGIN
  BEGIN
    CREATE POLICY "Users upload own avatar" ON storage.objects FOR INSERT
      WITH CHECK (
        bucket_id = 'avatars'
        AND auth.role() = 'authenticated'
        AND (storage.foldername(name))[1] = auth.uid()::text
      );
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
EXCEPTION WHEN insufficient_privilege OR undefined_table OR undefined_column OR undefined_function THEN
  RAISE NOTICE 'avatar upload policy left unchanged: %', SQLERRM;
END $$;
