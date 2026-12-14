BEGIN;
DROP TABLE IF EXISTS public.app_ratings;
COMMIT;

SELECT to_regclass('public.app_ratings') AS app_ratings_after_rollback;
