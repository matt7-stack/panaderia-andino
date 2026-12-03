-- State UPSERTs evaluate the id default even when business_id conflicts.
-- A SMALLINT sequence therefore exhausts after 32767 attempted allocations,
-- not after 32767 businesses. Widen the existing column and owned sequence
-- without resetting the sequence, replacing rows, or changing either key.
BEGIN;
SET LOCAL lock_timeout='5s';

DO $migration$
DECLARE
  id_attribute SMALLINT;
  sequence_name TEXT;
BEGIN
  SELECT attnum INTO id_attribute FROM pg_attribute
  WHERE attrelid='public.app_state'::regclass AND attname='id' AND NOT attisdropped;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE contype='f' AND confrelid='public.app_state'::regclass AND id_attribute=ANY(confkey)
  ) THEN
    RAISE EXCEPTION 'Revisar las claves foráneas que referencian app_state.id antes de ampliar su tipo.';
  END IF;
  sequence_name:=pg_get_serial_sequence('public.app_state','id');
  IF sequence_name IS NULL THEN
    RAISE EXCEPTION 'app_state.id debe conservar su secuencia propia antes de ampliar su tipo.';
  END IF;

  ALTER TABLE public.app_state ALTER COLUMN id TYPE BIGINT USING id::BIGINT;
  EXECUTE format('ALTER SEQUENCE %s AS BIGINT NO MAXVALUE',sequence_name::regclass);
END
$migration$;

INSERT INTO public.schema_migrations(version)
VALUES('064_app_state_bigint')
ON CONFLICT(version) DO NOTHING;
COMMIT;
