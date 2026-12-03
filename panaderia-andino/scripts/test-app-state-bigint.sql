-- Catalog-only validation after 064. Does not call nextval/setval or write data.
BEGIN READ ONLY;
DO $test$
DECLARE
  sequence_name TEXT:=pg_get_serial_sequence('public.app_state','id');
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid='public.app_state'::regclass AND attname='id'
      AND atttypid='bigint'::regtype AND attnotnull
  ) THEN RAISE EXCEPTION 'app_state.id must be BIGINT NOT NULL'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_sequence
    WHERE seqrelid=sequence_name::regclass AND seqtypid='bigint'::regtype
      AND seqmax=9223372036854775807 AND seqincrement=1 AND NOT seqcycle
  ) THEN RAISE EXCEPTION 'app_state owned sequence must allow the BIGINT range'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.app_state'::regclass AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (id)'
  ) THEN RAISE EXCEPTION 'app_state primary key must be preserved'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.app_state'::regclass AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (business_id)'
  ) THEN RAISE EXCEPTION 'app_state business uniqueness must be preserved'; END IF;
END
$test$;
SELECT 4 AS passed_checks,s.data_type,s.max_value,s.last_value,
  (SELECT COUNT(*) FROM public.app_state) AS row_count,
  (SELECT MAX(id) FROM public.app_state) AS max_id
FROM pg_sequences s
WHERE (quote_ident(s.schemaname)||'.'||quote_ident(s.sequencename))=pg_get_serial_sequence('public.app_state','id');
ROLLBACK;
