-- 028: automatically grant newly created non-owner users access to the main branch.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_assign_new_user_to_main_branch()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.business_id IS NOT NULL AND COALESCE(NEW.role,'') <> 'admin' THEN
    INSERT INTO public.app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate)
    SELECT NEW.business_id,NEW.id,b.id,TRUE,TRUE
    FROM public.app_branches b
    WHERE b.business_id=NEW.business_id AND b.is_main=TRUE AND b.active=TRUE
    ON CONFLICT(business_id,user_id,branch_id) DO NOTHING;
  END IF;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS app_user_default_branch_access_trigger ON public.app_users;
CREATE TRIGGER app_user_default_branch_access_trigger
AFTER INSERT OR UPDATE OF business_id,role ON public.app_users
FOR EACH ROW
EXECUTE FUNCTION public.app_assign_new_user_to_main_branch();

INSERT INTO schema_migrations(version)
VALUES('028_user_main_branch_access')
ON CONFLICT(version) DO NOTHING;

COMMIT;
