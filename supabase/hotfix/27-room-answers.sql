-- =============================================================================
-- 27-room-answers.sql
--
-- يُشغَّل أولاً على matin-test، ثم على الإنتاج بموافقة.
--
-- ينشئ جدولاً واحداً: ما أجاب به كل لاعب عن كل سؤال في الغرف الجماعية، ليراجعه المؤسس عند الشكوى
-- (الإحصائيات، التحديات، السهم تحت السؤال). «من أنا؟» لها جدولها من قبل.
--   answer_text   ما اختاره أو كتبه، و NULL: لم يختر شيئاً
--   was_correct   حكم الخادم على الإجابة نفسها
--   points        النقاط التي حُسبت
--   away          كان خارج الشاشة، فلا نقاط
--   late          وصلت بعد انتهاء السؤال، فلم تُحسب
--
-- للخادم وحده: لا يقرؤه اللاعبون، كي لا يرى أحد إجابة غيره أثناء اللعب.
-- حذف حساب لاعب يحذف إجاباته. لا يمس أي جدول موجود، والكود يعمل قبله وبعده: قبله لا تُحفظ الإجابات.
-- كله داخل معاملة واحدة، و IF NOT EXISTS: يمكن تشغيله مرتين بلا ضرر.
-- التراجع: 27-rollback.sql
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.room_answers (
  room_id         text        NOT NULL,
  question_index  integer     NOT NULL CHECK (question_index >= 0),
  player_id       integer     NOT NULL REFERENCES public.players(id) ON DELETE CASCADE,
  answer_text     text        CHECK (char_length(answer_text) <= 500),
  was_correct     boolean     NOT NULL,
  points          integer     NOT NULL DEFAULT 0,
  away            boolean     NOT NULL DEFAULT false,
  late            boolean     NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT room_answers_pkey PRIMARY KEY (room_id, question_index, player_id)
);

CREATE INDEX IF NOT EXISTS idx_room_answers_player ON public.room_answers (player_id);

ALTER TABLE public.room_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.room_answers FROM PUBLIC;
REVOKE ALL ON public.room_answers FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.room_answers TO service_role;

COMMIT;

-- كي يظهر الجدول للخادم فوراً
NOTIFY pgrst, 'reload schema';

-- التحقق (قراءة فقط): سطر واحد، rls = true و open_to_players = false
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls,
       (has_table_privilege('anon', c.oid, 'SELECT') OR has_table_privilege('authenticated', c.oid, 'SELECT')) AS open_to_players
FROM pg_class c
WHERE c.oid = 'public.room_answers'::regclass;
