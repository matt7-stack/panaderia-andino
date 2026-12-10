-- Archive is non-destructive and personal to each recipient.
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS archived_at timestamptz;
CREATE INDEX IF NOT EXISTS app_notifications_inbox_page_idx ON public.app_notifications(user_id,created_at DESC,id DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS app_notifications_archive_page_idx ON public.app_notifications(user_id,created_at DESC,id DESC) WHERE archived_at IS NOT NULL;
INSERT INTO public.schema_migrations(version) VALUES('113_notification_inbox') ON CONFLICT DO NOTHING;
