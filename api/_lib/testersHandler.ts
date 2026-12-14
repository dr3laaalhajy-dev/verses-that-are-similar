import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleCors } from './cors.js';
import { supabaseAdmin } from './supabaseAdmin.js';

const INTERNAL_TEST_URL = 'https://play.google.com/apps/testing/com.mateen.game';

const SCHEMA_COLUMN_ERRORS = new Set(['42703', 'PGRST204']);

function isColumnError(err: any): boolean {
  const code = String(err?.code || '');
  return SCHEMA_COLUMN_ERRORS.has(code) || /column .* does not exist|schema cache/i.test(String(err?.message || ''));
}

async function updateTesterFields(id: number | string, patch: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  const candidates: Record<string, unknown>[] = [
    { ...patch, updatedAt: nowIso },
    { ...patch, updated_at: nowIso },
    patch,
  ];
  let lastError: any = null;
  for (const payload of candidates) {
    const { data, error } = await supabaseAdmin
      .from('app_testers')
      .update(payload)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (!error) return { data, error: null };
    lastError = error;
    if (!isColumnError(error)) break;
  }
  return { data: null, error: lastError };
}

async function insertWithSchemaFallback(basePayload: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  const email = String(basePayload.email || '');
  const fallbackName = email.split('@')[0] || 'tester';
  const candidates: Record<string, unknown>[] = [
    { ...basePayload, updatedAt: nowIso },
    { ...basePayload, updated_at: nowIso },
    { ...basePayload },
    { ...basePayload, createdAt: nowIso, updatedAt: nowIso },
    { ...basePayload, created_at: nowIso, updated_at: nowIso },
    { ...basePayload, name: fallbackName, updatedAt: nowIso },
    { ...basePayload, name: fallbackName, updated_at: nowIso },
    { ...basePayload, name: fallbackName },
  ];
  let lastError: any = null;
  for (const payload of candidates) {
    const { data, error } = await supabaseAdmin
      .from('app_testers')
      .insert(payload)
      .select()
      .maybeSingle();
    if (!error) return { data, error: null };
    lastError = error;
    const code = String(error?.code || '');
    if (!isColumnError(error) && code !== '23502') break;
  }
  return { data: null, error: lastError };
}

async function findTesterByEmail(cleanEmail: string) {
  return supabaseAdmin
    .from('app_testers')
    .select('*')
    .eq('email', cleanEmail)
    .maybeSingle();
}

async function insertPendingTester(cleanEmail: string) {
  let attempt = await insertWithSchemaFallback({ email: cleanEmail, status: 'PENDING' });
  if (!attempt.error) return { data: attempt.data, error: null, alreadyExists: false };

  // A 23505 after migrate-data.js (explicit id inserts) can mean app_testers_pkey collided
  // because app_testers_id_seq was left behind MAX(id), OR email was concurrently inserted.
  for (let i = 0; i < 5 && String(attempt.error?.code || '') === '23505'; i++) {
    const { data: byEmail, error: checkErr } = await findTesterByEmail(cleanEmail);
    if (!checkErr && byEmail) {
      return { data: byEmail, error: null, alreadyExists: true };
    }
    const { data: topRows } = await supabaseAdmin
      .from('app_testers')
      .select('id')
      .order('id', { ascending: false })
      .limit(1);
    const maxId = Array.isArray(topRows) && topRows.length > 0 ? Number(topRows[0]?.id) : 0;
    const nextId = (Number.isFinite(maxId) && maxId > 0 ? maxId : 0) + 1 + i;
    attempt = await insertWithSchemaFallback({ id: nextId, email: cleanEmail, status: 'PENDING' });
    if (!attempt.error) return { data: attempt.data, error: null, alreadyExists: false };
  }

  return { data: null, error: attempt.error, alreadyExists: false };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  // GET: Check status of an email (e.g. ?email=user@gmail.com)
  if (req.method === 'GET') {
    try {
      const email = req.query.email as string;
      if (email) {
        const cleanEmail = email.trim().toLowerCase();
        const { data: tester, error } = await findTesterByEmail(cleanEmail);

        if (error) {
          console.error('[Testers] Supabase query error:', error.code, error.message);
          return res.status(500).json({ error: 'تعذر التحقق من حالة الطلب حالياً' });
        }

        if (!tester) {
          return res.status(200).json({
            success: true,
            registered: false,
            status: 'NOT_FOUND'
          });
        }
        const normStatus = String(tester.status || 'PENDING').trim().toUpperCase();
        const isApproved = normStatus === 'APPROVED' || normStatus === 'EXPORTED' || normStatus === 'ADDED';
        return res.status(200).json({
          success: true,
          registered: true,
          status: isApproved ? 'APPROVED' : normStatus,
          internalTestUrl: isApproved ? INTERNAL_TEST_URL : null,
          createdAt: tester.created_at || tester.createdAt || null,
          approvedAt: tester.approved_at || tester.approvedAt || null
        });
      }

      return res.status(200).json({
        success: true,
        message: 'Google Play Testing Registration Endpoint'
      });
    } catch (error: any) {
      console.error('Fetch tester status error:', error);
      return res.status(500).json({ error: 'Failed to fetch tester status' });
    }
  }

  // POST: Submit request to join beta test
  if (req.method === 'POST') {
    try {
      const rawBody =
        typeof req.body === 'string'
          ? (() => {
              try {
                return JSON.parse(req.body);
              } catch {
                return {};
              }
            })()
          : req.body;
      const { email } = rawBody || {};
      const cleanEmail = String(email || '').trim().toLowerCase();

      if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
        return res.status(400).json({
          error: 'يرجى إدخال بريد إلكتروني صحيح (Gmail)'
        });
      }

      // Check if already registered
      const { data: existing, error: lookupErr } = await findTesterByEmail(cleanEmail);

      if (lookupErr) {
        console.error('[Testers] Lookup error:', lookupErr.code, lookupErr.message);
        return res.status(500).json({
          error: 'حدث خطأ أثناء التحقق من البريد الإلكتروني، حاول مرة أخرى'
        });
      }

      if (existing) {
        const normStatus = String(existing.status || 'PENDING').trim().toUpperCase();
        const isApproved = normStatus === 'APPROVED' || normStatus === 'EXPORTED' || normStatus === 'ADDED';
        if (isApproved) {
          return res.status(200).json({
            success: true,
            status: 'APPROVED',
            message: 'تهانينا! بريدك الإلكتروني معتمد ومقبول بالفعل في قائمة المختبرين.',
            internalTestUrl: INTERNAL_TEST_URL
          });
        }
        if (normStatus === 'REJECTED') {
          const { error: updErr } = await updateTesterFields(existing.id, { status: 'PENDING' });
          if (updErr) {
            console.error('[Testers] Re-activate update error:', updErr.code, updErr.message);
            return res.status(500).json({
              error: 'حدث خطأ أثناء إعادة إرسال طلب الانضمام'
            });
          }

          return res.status(200).json({
            success: true,
            status: 'PENDING',
            message: 'تم إعادة إرسال طلب انضمامك للتجربة بنجاح! طلبك قيد المراجعة حالياً من قبل الإدارة.'
          });
        }
        return res.status(200).json({
          success: true,
          status: 'PENDING',
          message: 'طلبك مسجل مسبقاً وهو قيد المراجعة حالياً من قبل الإدارة. سيتم تفعيله قريباً.'
        });
      }

      // Create new pending tester request (handling pkey sequence lag if migrated with explicit ids)
      const { error: insertErr } = await insertPendingTester(cleanEmail);
      if (insertErr) {
        console.error('[Testers] Insert error:', insertErr.code, insertErr.message);
        return res.status(500).json({
          error: 'حدث خطأ أثناء حفظ طلب الانضمام، يرجى المحاولة مرة أخرى'
        });
      }

      return res.status(200).json({
        success: true,
        status: 'PENDING',
        message: 'تم إرسال طلب انضمامك للتجربة بنجاح! سيتم مراجعة الطلب والموافقة عليه من قبل الإدارة قريباً.'
      });
    } catch (error: any) {
      console.error('Register tester request error:', error);
      return res.status(500).json({
        error: error.message || 'حدث خطأ أثناء حفظ طلب الانضمام'
      });
    }
  }

  return res.status(405).json({ message: 'Method not allowed' });
}
