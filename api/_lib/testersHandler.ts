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

async function insertPendingTester(cleanEmail: string) {
  const nowIso = new Date().toISOString();
  const fallbackName = cleanEmail.split('@')[0] || 'tester';
  const candidates: Record<string, unknown>[] = [
    { email: cleanEmail, status: 'PENDING', updatedAt: nowIso },
    { email: cleanEmail, status: 'PENDING', updated_at: nowIso },
    { email: cleanEmail, status: 'PENDING' },
    { email: cleanEmail, name: fallbackName, status: 'PENDING', updatedAt: nowIso },
    { email: cleanEmail, name: fallbackName, status: 'PENDING' },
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

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (handleCors(req, res)) return;

  // GET: Check status of an email (e.g. ?email=user@gmail.com)
  if (req.method === 'GET') {
    try {
      const email = req.query.email as string;
      if (email) {
        const cleanEmail = email.trim().toLowerCase();
        const { data: tester, error } = await supabaseAdmin
          .from('app_testers')
          .select('*')
          .eq('email', cleanEmail)
          .maybeSingle();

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
        const isApproved = tester.status === 'APPROVED' || tester.status === 'EXPORTED' || tester.status === 'ADDED';
        return res.status(200).json({
          success: true,
          registered: true,
          status: isApproved ? 'APPROVED' : (tester.status || 'PENDING'),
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
      const { data: existing, error: lookupErr } = await supabaseAdmin
        .from('app_testers')
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (lookupErr) {
        console.error('[Testers] Lookup error:', lookupErr.code, lookupErr.message);
        return res.status(500).json({
          error: 'حدث خطأ أثناء التحقق من البريد الإلكتروني، حاول مرة أخرى'
        });
      }

      if (existing) {
        const isApproved = existing.status === 'APPROVED' || existing.status === 'EXPORTED' || existing.status === 'ADDED';
        if (isApproved) {
          return res.status(200).json({
            success: true,
            status: 'APPROVED',
            message: 'تهانينا! بريدك الإلكتروني معتمد ومقبول بالفعل في قائمة المختبرين.',
            internalTestUrl: INTERNAL_TEST_URL
          });
        }
        if (existing.status === 'REJECTED') {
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

      // Create new pending tester request
      const { error: insertErr } = await insertPendingTester(cleanEmail);
      if (insertErr) {
        // Handle concurrent duplicate email insert cleanly
        if (String(insertErr.code || '') === '23505') {
          return res.status(200).json({
            success: true,
            status: 'PENDING',
            message: 'تم إرسال طلب انضمامك للتجربة بنجاح! سيتم مراجعة الطلب والموافقة عليه من قبل الإدارة قريباً.'
          });
        }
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
