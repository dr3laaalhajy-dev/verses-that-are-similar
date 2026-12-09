-- =============================================================================
-- 06-check-players-anon.sql — فحص فقط (قراءة فقط، لا يغيّر شيئًا)
--
-- الهدف: معرفة وضع جدول players قبل منع المتصفح (anon) من قراءة عمود password.
-- يعرض جدولًا واحدًا بالأعمدة: section, item, found
--   1) صلاحيات anon على مستوى الجدول
--   2) صلاحيات anon على مستوى كل عمود
--   3) القيمة الافتراضية للعمود password
--   4) أعداد فقط (لا يطبع أي كلمة سر ولا أي قيمة من الصفوف)
--
-- ملاحظة: has_column_privilege تعطي yes لكل الأعمدة إذا كان لـ anon صلاحية
-- على الجدول كله. لذلك القسم 1 هو الأهم: إذا كان SELECT = yes هناك، فسحب
-- العمود وحده لا يكفي.
--
-- شغّله في SQL Editor. كله SELECT فقط.
-- =============================================================================

WITH
s1 AS (  -- صلاحيات anon على مستوى الجدول
  SELECT '1 table (anon)'::text AS section,
         p.priv::text            AS item,
         CASE WHEN has_table_privilege('anon', 'public.players', p.priv)
              THEN 'yes' ELSE 'no' END::text AS found,
         p.ord
  FROM (VALUES (1, 'SELECT'), (2, 'INSERT'), (3, 'UPDATE'), (4, 'DELETE'),
               (5, 'TRUNCATE'), (6, 'REFERENCES'), (7, 'TRIGGER')) AS p(ord, priv)
),
s1b AS (  -- المنح المسجّلة صراحة على الجدول (من أعطى ماذا)
  SELECT '1b table grants (anon)'::text AS section,
         g.privilege_type::text          AS item,
         ('grantor=' || g.grantor)::text AS found,
         0                               AS ord
  FROM information_schema.role_table_grants g
  WHERE g.table_schema = 'public' AND g.table_name = 'players' AND g.grantee = 'anon'
),
s2 AS (  -- صلاحيات anon على كل عمود (فعّالة: تشمل صلاحية الجدول)
  SELECT '2 column (anon)'::text AS section,
         c.column_name::text      AS item,
         ('SELECT=' || CASE WHEN has_column_privilege('anon', 'public.players', c.column_name, 'SELECT') THEN 'yes' ELSE 'no' END
          || ' | UPDATE=' || CASE WHEN has_column_privilege('anon', 'public.players', c.column_name, 'UPDATE') THEN 'yes' ELSE 'no' END
          || ' | INSERT=' || CASE WHEN has_column_privilege('anon', 'public.players', c.column_name, 'INSERT') THEN 'yes' ELSE 'no' END
         )::text AS found,
         c.ordinal_position::int AS ord
  FROM information_schema.columns c
  WHERE c.table_schema = 'public' AND c.table_name = 'players'
),
s2b AS (  -- منح صريحة على مستوى العمود فقط (بدون صلاحية الجدول)
  SELECT '2b column grants (anon)'::text AS section,
         (cp.column_name || ' ' || cp.privilege_type)::text AS item,
         ('grantor=' || cp.grantor)::text AS found,
         0 AS ord
  FROM information_schema.column_privileges cp
  WHERE cp.table_schema = 'public' AND cp.table_name = 'players' AND cp.grantee = 'anon'
    AND NOT EXISTS (
      SELECT 1 FROM information_schema.role_table_grants g
      WHERE g.table_schema = 'public' AND g.table_name = 'players'
        AND g.grantee = 'anon' AND g.privilege_type = cp.privilege_type
    )
),
s3 AS (  -- القيمة الافتراضية للعمود password
  SELECT '3 password column'::text AS section, x.item::text, x.found::text, x.ord
  FROM (
    SELECT 1 AS ord, 'column_default' AS item, coalesce(c.column_default, '(none)') AS found
    FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'players' AND c.column_name = 'password'
    UNION ALL
    SELECT 2, 'data_type', c.data_type
    FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'players' AND c.column_name = 'password'
    UNION ALL
    SELECT 3, 'is_nullable', c.is_nullable
    FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'players' AND c.column_name = 'password'
  ) x
),
s4 AS (  -- أعداد فقط، بلا أي قيمة
  SELECT '4 counts'::text AS section, x.item::text, x.found::text, x.ord
  FROM (
    SELECT 1 AS ord, 'total rows' AS item, count(*)::text AS found
    FROM public.players
    UNION ALL
    SELECT 2, 'bcrypt (starts $2a$/$2b$/$2y$)',
           count(*) FILTER (WHERE password ~ '^\$2[aby]\$[0-9]{2}\$.{53}$')::text
    FROM public.players
    UNION ALL
    SELECT 3, 'NOT bcrypt (non-empty)',
           count(*) FILTER (WHERE coalesce(password, '') <> ''
                              AND password !~ '^\$2[aby]\$[0-9]{2}\$.{53}$')::text
    FROM public.players
    UNION ALL
    SELECT 4, 'empty or NULL', count(*) FILTER (WHERE coalesce(password, '') = '')::text
    FROM public.players
    UNION ALL
    SELECT 5, 'equals ''1234''', count(*) FILTER (WHERE password = '1234')::text
    FROM public.players
  ) x
)
SELECT section, item, found
FROM (
  SELECT * FROM s1
  UNION ALL SELECT * FROM s1b
  UNION ALL SELECT * FROM s2
  UNION ALL SELECT * FROM s2b
  UNION ALL SELECT * FROM s3
  UNION ALL SELECT * FROM s4
) all_rows
ORDER BY section, ord, item;
