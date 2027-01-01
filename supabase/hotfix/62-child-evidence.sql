-- =============================================================================
-- 62-child-evidence.sql
--
-- لا يُشغَّل قبل المراجعة. يُشغَّل بعد 58، على matin-test أولاً، ثم على الإنتاج بموافقة في المرحلة 8.
-- (59 محجوز للمجموعات، و60 للخصوصية، و61 لمسارات الإشعارات. لا يحتاج أياً منها)
--
-- دليل بلاغ "خطر على طفل" (صورة أو صوت) لا يُحذف مع حذف الحساب:
--   بلاغ أُغلق بـ"مخالفة صحيحة": يبقى الدليل سنة من تاريخ البلاغ، ثم يُحذف في التنظيف اليومي
--   بلاغ ما زال مفتوحاً: يبقى الدليل حتى المراجعة، وأقصاه سنة من تاريخ البلاغ
--   بلاغ أُغلق بـ"بلاغ غير صحيح"، وكل بلاغ لسبب آخر: كما كان، يذهب مع الحساب
--
-- chat_child_evidence   جدول جديد. يُحفظ فيه الضروري فقط: رقم الحساب واسم المستخدم وقت البلاغ، وتاريخ الرسالة والبلاغ، والقرار
-- chat_child_note       مشغّل بعد كل بلاغ من هذا النوع: يكتب اسم المستخدم وقت البلاغ. إن فشل يُحفظ البلاغ كالمعتاد
-- chat_child_keep       مشغّل قبل حذف حساب، من أي مكان حُذف: يحفظ الدليل في المعاملة نفسها. إن فشل لا يُحذف الحساب
-- chat_child_decide     قرار المؤسس في بلاغ بقي مفتوحاً بعد حذف الحساب
--
-- لا يغيّر دالة سابقة، ويتأكد من ذلك: الدليل يبقى بعمود hold_until الذي تحترمه chat_images_take من 52.
-- الملف نفسه في B2، وقاعدة 400 يوم فيه أطول من السنة.
-- الجدول والدوال للخادم فقط (service_role): RLS بلا سياسات، ولا إضافة إلى Realtime.
-- لا يحذف صفاً ولا يعدّل بلاغاً. يمكن تشغيله مرتين بلا ضرر. التراجع: 62-rollback.sql
-- =============================================================================

BEGIN;
SET LOCAL lock_timeout = '3s';

DO $do$
BEGIN
  IF to_regclass('public.chat_auto_stops') IS NULL THEN
    RAISE EXCEPTION 'شغّل 58 أولاً: لم يتغير شيء';
  END IF;
  IF to_regclass('public.chat_child_evidence') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'chat_child_evidence' AND column_name = 'account_deleted') THEN
    RAISE EXCEPTION 'يوجد جدول باسم chat_child_evidence لشيء آخر: لم يتغير شيء';
  END IF;
  IF pg_get_functiondef('public.chat_images_take(integer)'::regprocedure) NOT LIKE '%i.hold_until is null or i.hold_until < now()%' THEN
    RAISE EXCEPTION 'دالة الحذف اليومي ليست كما في 52: لم يتغير شيء';
  END IF;
  PERFORM set_config('matin.before_62', (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> ALL (ARRAY['chat_child_note', 'chat_child_keep', 'chat_child_decide'])), true);
END
$do$;

CREATE TABLE IF NOT EXISTS public.chat_child_evidence (
  report_id       uuid        NOT NULL,
  report_kind     text        NOT NULL,                    -- chat: player_reports، group: group_reports
  account_id      integer     NOT NULL,                    -- بلا ربط عن قصد: يبقى بعد حذف الحساب
  username        text,                                    -- وقت البلاغ
  reported_at     timestamptz NOT NULL,
  message_at      timestamptz,
  decision        text,                                    -- قبل حذف الحساب فارغ، والقرار في البلاغ نفسه
  account_deleted boolean     NOT NULL DEFAULT false,
  CONSTRAINT chat_child_evidence_pkey PRIMARY KEY (report_id),
  CONSTRAINT chat_child_evidence_kind_check CHECK (report_kind IN ('chat', 'group')),
  CONSTRAINT chat_child_evidence_decision_check CHECK (decision IS NULL OR decision IN ('new', 'reviewed')),
  CONSTRAINT chat_child_evidence_deleted_check CHECK (account_deleted = (decision IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_chat_child_evidence_account ON public.chat_child_evidence (account_id);
ALTER TABLE public.chat_child_evidence ENABLE ROW LEVEL SECURITY;  -- بلا سياسات عن قصد
REVOKE ALL ON public.chat_child_evidence FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_child_evidence TO service_role;

CREATE OR REPLACE FUNCTION public.chat_child_note()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  begin
    insert into public.chat_child_evidence (report_id, report_kind, account_id, username, reported_at)
    select new.id, tg_argv[0], p.id, p.username, new.created_at from public.players p where p.id = new.reported_id
    on conflict (report_id) do nothing;
  exception when others then
    raise warning 'chat_child_note: %', sqlstate;  -- البلاغ أهم. chat_child_keep تكتب الاسم الذي تجده عند الحذف
  end;
  return null;
end
$function$;

CREATE OR REPLACE FUNCTION public.chat_child_keep()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
begin
  insert into public.chat_child_evidence as t (report_id, report_kind, account_id, username, reported_at, message_at, decision, account_deleted)
  select r.id, r.kind, old.id, old.username, r.created_at, r.sent_at, r.status, true
    from (
      select a.id, 'chat' as kind, a.created_at, a.chat_sent_at as sent_at, a.status
        from public.player_reports a where a.reported_id = old.id and a.reason = 'child_danger'
      union all
      select b.id, 'group', b.created_at, (select m.sent_at from public.group_report_messages m where m.report_id = b.id and m.is_reported limit 1), b.status
        from public.group_reports b where b.reported_id = old.id and b.reason = 'child_danger'
    ) r
   where r.status in ('new', 'reviewed') and r.created_at > now() - interval '1 year'
     and exists (select 1 from public.chat_images i where i.kind = 'evidence' and i.report_kind = r.kind and i.report_id = r.id and not i.dropped)
  -- الاسم الذي كُتب وقت البلاغ يبقى
  on conflict (report_id) do update set message_at = excluded.message_at, decision = excluded.decision, account_deleted = true;
  update public.chat_images i set hold_until = e.reported_at + interval '1 year'
    from public.chat_child_evidence e
   where e.account_id = old.id and e.account_deleted and i.kind = 'evidence' and i.report_kind = e.report_kind and i.report_id = e.report_id;
  delete from public.chat_child_evidence e where e.account_id = old.id and not e.account_deleted;
  return old;
end
$function$;

-- ok، أو not_found: لا دليل محفوظاً لهذا البلاغ، أو closed: فيه قرار من قبل
CREATE OR REPLACE FUNCTION public.chat_child_decide(p_report uuid, p_decision text, p_admin integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path = public, pg_temp
AS $function$
declare
  e public.chat_child_evidence;
begin
  if p_decision is null or p_decision not in ('reviewed', 'dismissed') then return 'invalid'; end if;
  select * into e from public.chat_child_evidence x where x.report_id = p_report and x.account_deleted for update;
  if e.report_id is null then return 'not_found'; end if;
  if e.decision <> 'new' then return 'closed'; end if;
  if p_decision = 'reviewed' then
    update public.chat_child_evidence x set decision = 'reviewed' where x.report_id = p_report;
  else
    -- لا يُفتح بعد الآن، ويُحذف ملفه في تنظيف الليلة
    update public.chat_images i set hold_until = null, dropped = true where i.kind = 'evidence' and i.report_kind = e.report_kind and i.report_id = p_report;
    delete from public.chat_child_evidence x where x.report_id = p_report;
  end if;
  -- بلاغ المجموعة يبقى بعد حذف الحساب، فيُغلق معه
  if e.report_kind = 'group' then
    update public.group_reports r set status = p_decision, reviewed_at = now(), reviewed_by = p_admin where r.id = p_report and r.status = 'new';
  end if;
  return 'ok';
end
$function$;

REVOKE ALL ON FUNCTION public.chat_child_note() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_child_keep() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.chat_child_decide(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_child_note() TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_child_keep() TO service_role;
GRANT EXECUTE ON FUNCTION public.chat_child_decide(uuid, text, integer) TO service_role;

DROP TRIGGER IF EXISTS chat_child_note ON public.player_reports;
CREATE TRIGGER chat_child_note AFTER INSERT ON public.player_reports
  FOR EACH ROW WHEN (NEW.reason = 'child_danger') EXECUTE FUNCTION public.chat_child_note('chat');
DROP TRIGGER IF EXISTS chat_child_note ON public.group_reports;
CREATE TRIGGER chat_child_note AFTER INSERT ON public.group_reports
  FOR EACH ROW WHEN (NEW.reason = 'child_danger' AND NEW.reported_id IS NOT NULL) EXECUTE FUNCTION public.chat_child_note('group');
DROP TRIGGER IF EXISTS chat_child_keep ON public.players;
CREATE TRIGGER chat_child_keep BEFORE DELETE ON public.players
  FOR EACH ROW EXECUTE FUNCTION public.chat_child_keep();

-- البلاغات السابقة: اسم المستخدم وقتها غير محفوظ، فيُكتب اسمه الآن
INSERT INTO public.chat_child_evidence (report_id, report_kind, account_id, username, reported_at)
SELECT r.id, r.kind, p.id, p.username, r.created_at
  FROM (SELECT a.id, 'chat' AS kind, a.reported_id, a.created_at FROM public.player_reports a WHERE a.reason = 'child_danger'
        UNION ALL
        SELECT b.id, 'group', b.reported_id, b.created_at FROM public.group_reports b WHERE b.reason = 'child_danger') r
  JOIN public.players p ON p.id = r.reported_id
 WHERE r.created_at > now() - interval '1 year'
ON CONFLICT (report_id) DO NOTHING;

DO $do$
BEGIN
  IF current_setting('matin.before_62') IS DISTINCT FROM (
    SELECT coalesce(md5(string_agg(pg_get_functiondef(p.oid), '|' ORDER BY p.oid::regprocedure::text)), 'none') FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p') AND p.proname <> ALL (ARRAY['chat_child_note', 'chat_child_keep', 'chat_child_decide'])) THEN
    RAISE EXCEPTION 'تغيّرت دالة سابقة: لم يتغير شيء';
  END IF;
END
$do$;

COMMIT;

NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): صف واحد، والمتوقع في أول تشغيل:
-- evidence_table = 1، rls = true، policies = 0، in_realtime = 0، functions = 3، unsafe_functions = 0، triggers = 3،
-- browser_can_use = false، browser_can_run = false، server_can_use = true، server_can_run = true، noted_reports = رقم child_reports في 62-check، kept = 0
WITH f AS (
  SELECT p.oid, p.prosecdef, p.proconfig FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('chat_child_note', 'chat_child_keep', 'chat_child_decide')
)
SELECT
  (SELECT count(*) FROM pg_class c WHERE c.oid = 'public.chat_child_evidence'::regclass AND c.relkind = 'r') AS evidence_table,
  (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.chat_child_evidence'::regclass) AS rls,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = 'chat_child_evidence') AS policies,
  (SELECT count(*) FROM pg_publication_tables p WHERE p.pubname = 'supabase_realtime' AND p.schemaname = 'public' AND p.tablename = 'chat_child_evidence') AS in_realtime,
  (SELECT count(*) FROM f) AS functions,
  (SELECT count(*) FROM f WHERE prosecdef OR NOT coalesce('search_path=public, pg_temp' = ANY (proconfig), false)) AS unsafe_functions,
  (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND (t.tgrelid::regclass, t.tgname) IN (
    ('public.player_reports'::regclass, 'chat_child_note'), ('public.group_reports'::regclass, 'chat_child_note'), ('public.players'::regclass, 'chat_child_keep'))) AS triggers,
  (SELECT bool_or(has_table_privilege(r, 'public.chat_child_evidence', 'SELECT, INSERT, UPDATE, DELETE')) FROM unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_use,
  (SELECT bool_or(has_function_privilege(r, f.oid, 'EXECUTE')) FROM f, unnest(ARRAY['anon', 'authenticated']) r) AS browser_can_run,
  has_table_privilege('service_role', 'public.chat_child_evidence', 'INSERT') AND has_table_privilege('service_role', 'public.chat_child_evidence', 'DELETE') AS server_can_use,
  (SELECT bool_and(has_function_privilege('service_role', oid, 'EXECUTE')) FROM f) AS server_can_run,
  (SELECT count(*) FROM public.chat_child_evidence) AS noted_reports,
  (SELECT count(*) FROM public.chat_child_evidence WHERE account_deleted) AS kept;
