-- Drops three tables nothing uses. They came from the Mercado Libre OAuth and job-queue work (phase 4), which was
-- reverted, and from a legal-acceptance table that a file (data/legal-acceptance.json) replaced.
-- The guard stops the migration if any of them holds rows, so it can never delete data by surprise.
DO $$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['ml_accounts', 'publishing_jobs', 'legal_acceptance'] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('SELECT count(*) FROM %I', t) INTO n;
      IF n > 0 THEN
        RAISE EXCEPTION 'Table % has % rows; check it before dropping', t, n;
      END IF;
    END IF;
  END LOOP;
END $$;

DROP TABLE IF EXISTS ml_accounts, publishing_jobs, legal_acceptance;
