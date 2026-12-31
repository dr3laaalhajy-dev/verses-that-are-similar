/**
 * "بلّغ عن خطأ في السؤال" (SQL: supabase/hotfix/22-question-reports.sql).
 *   POST /api/friends?action=report-question { source, questionId, reason, note?, questionText?, answer?, roomId? }
 *     questionText and answer are read only for source 'static' (questions in the app's code)
 *     always with the player's session (requirePlayer): the reporter is the session's player
 *   /api/admin?action=question-reports, behind authenticateAdminRequest (api/admin.ts)
 *     GET  ?status=new|reviewed|dismissed   the list and the number of new reports
 *     POST { reportId, status: 'reviewed' | 'dismissed', replyTemplate?, replyText? }
 * The question itself is only read here; it is edited by the existing questions screens.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import { requirePlayer } from './playerSession.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { NONE_HIDDEN, countHiddenOpen, isHidden, type HiddenReports } from './hiddenReports.js';
import { handledNow, reportHandlers } from './reportHandlers.js';
import { insertReport, reportRoomId } from './reportRoom.js';
import { notifyReporterOfReply, replyPatch } from './reportReplies.js';
import { isReplyRequest, parseReply } from './reportReplyRules.js';
import {
  QUESTION_TEXT_MAX,
  cleanLine,
  cleanQuestionId,
  cleanQuestionNote,
  cutText,
  isQuestionReportReason,
  questionPlace,
  type QuestionSource,
} from './questionReportRules.js';

export const QUESTION_REPORT_ACTIONS: ReadonlySet<string> = new Set(['report-question']);

const DAY_MS = 24 * 60 * 60 * 1000;
/** Reports of one player in the last 24 hours. */
export const QUESTION_REPORTS_PER_DAY = 20;
export const QUESTION_REPORTS_LIST_LIMIT = 200;

export const MSG = {
  badReason: 'اختر سبب البلاغ',
  notFound: 'السؤال غير موجود',
  repeated: 'أبلغت عن هذا السؤال خلال آخر 24 ساعة، وبلاغك قيد المراجعة',
  tooMany: 'وصلت إلى الحد اليومي للبلاغات، حاول غداً',
  reported: 'شكراً لك، وصل بلاغك للإدارة',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;

type TableSource = Exclude<QuestionSource, 'static'>;

const textOf = (source: TableSource, row: any): string =>
  cutText(
    source === 'challenges'
      ? String(row.keyword ?? '').trim()
      : [row.hint_1, row.hint_2].map((h) => String(h ?? '').trim()).filter(Boolean).join(' / '),
    QUESTION_TEXT_MAX
  );

/** The saved text of a question in the database: the database's, never the app's. Null: not there. */
async function databaseText(source: TableSource, id: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from(source)
    .select(source === 'challenges' ? 'id, keyword' : 'id, hint_1, hint_2')
    .eq('id', source === 'challenges' ? Number(id) : id)
    .maybeSingle();
  if (error) throw new Error('question');
  return data ? textOf(source, data) : null;
}

export async function handleQuestionReport(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const session = await requirePlayer(req, res);
  if (!session) return;
  const me = session.playerId;

  try {
    const { reason, source } = req.body || {};
    if (!isQuestionReportReason(reason)) return res.status(400).json({ error: MSG.badReason });
    const note = cleanQuestionNote(req.body?.note);
    const questionId = cleanQuestionId(source, req.body?.questionId);
    if (!questionId) return res.status(404).json({ error: MSG.notFound });

    // A static question is not in the database: its text and answer come from the player's device,
    // cleaned and cut, and are only ever shown to the admins as text.
    const isStatic = source === 'static';
    const text = isStatic
      ? cleanLine(req.body?.questionText, QUESTION_TEXT_MAX)
      : await databaseText(source as TableSource, questionId);
    if (text === null) return res.status(404).json({ error: MSG.notFound });
    const answer = isStatic ? cleanLine(req.body?.answer, QUESTION_TEXT_MAX) : null;

    const since = new Date(Date.now() - DAY_MS).toISOString();
    const { data: recent, error: recentErr } = await supabaseAdmin
      .from('question_reports')
      .select('question_source, question_id')
      .eq('reporter_id', me)
      .gte('created_at', since)
      .limit(QUESTION_REPORTS_PER_DAY);
    if (recentErr) throw new Error('recent');
    const mine: any[] = Array.isArray(recent) ? recent : [];
    if (mine.some((r) => r.question_source === source && String(r.question_id) === questionId)) {
      return res.status(409).json({ error: MSG.repeated });
    }
    if (mine.length >= QUESTION_REPORTS_PER_DAY) return res.status(429).json({ error: MSG.tooMany });

    const roomId = await reportRoomId(req.body?.roomId, me);
    const { error } = await insertReport('question_reports', {
      reporter_id: me,
      question_id: questionId,
      question_source: source,
      question_text: text,
      question_answer: answer,
      reason,
      note,
    }, roomId);
    if (error) throw new Error('insert');
    return res.status(200).json({ success: true, message: MSG.reported });
  } catch {
    // Also the answer before SQL 22 runs (no table): no database detail goes out.
    console.error('[questionReports] report-question failed');
    return res.status(500).json({ error: MSG.failed });
  }
}

const LIST_FAILED = 'تعذر تحميل بلاغات الأسئلة';
const STATUSES = ['new', 'reviewed', 'dismissed'];
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Rows of `table` by id, as a map keyed by the id's text. */
async function rowsById(table: string, columns: string, ids: Array<string | number>): Promise<Map<string, any>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabaseAdmin.from(table).select(columns).in('id', ids);
  if (error) throw new Error(table);
  return new Map((data || []).map((r: any) => [String(r.id), r]));
}

/** Any admin adminAuth accepts, as for the players' reports (api/admin.ts). hidden: what the founder hid (hiddenReports.ts). */
export async function handleAdminQuestionReports(req: VercelRequest, res: VercelResponse, currentAdmin: any, hidden: HiddenReports) {
  if (req.method === 'GET') {
    const without = currentAdmin.role === 'FOUNDER' ? NONE_HIDDEN : hidden;
    try {
      const status = STATUSES.includes(String(req.query?.status)) ? String(req.query.status) : null;
      let query = supabaseAdmin
        .from('question_reports')
        .select('*'); // The reply columns come with SQL 23. Only the fields below go out.
      if (status) query = query.eq('status', status);
      const { data, error } = await query.order('created_at', { ascending: false }).limit(QUESTION_REPORTS_LIST_LIMIT + without.size);
      if (error) throw new Error('list');
      const { count, error: countErr } = await supabaseAdmin
        .from('question_reports')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'new');
      if (countErr) throw new Error('count');

      const hiddenOpen = await countHiddenOpen('question_reports', without);

      const list: any[] = (Array.isArray(data) ? data : []).filter((r) => !isHidden(without, r.id)).slice(0, QUESTION_REPORTS_LIST_LIMIT);
      const idsOf = (source: QuestionSource) =>
        [...new Set(list.filter((r) => r.question_source === source).map((r) => String(r.question_id)))];
      const handlers = await reportHandlers(currentAdmin, list);
      const [players, challenges, whoAmI] = await Promise.all([
        rowsById('players', 'id, name, username', [...new Set(list.map((r) => Number(r.reporter_id)).filter((n) => n > 0))]),
        rowsById('challenges', '*', idsOf('challenges').map(Number)),
        rowsById('who_am_i_questions', 'id, category, hint_1, hint_2, answer', idsOf('who_am_i_questions')),
      ]);

      return res.status(200).json({
        newCount: Math.max(0, (count ?? 0) - hiddenOpen),
        reports: list.map((r) => {
          const isChallenge = r.question_source === 'challenges';
          // The question as it is now, for the edit screen; null when it was deleted.
          const question = (isChallenge ? challenges : whoAmI).get(String(r.question_id)) ?? null;
          const player = r.reporter_id == null ? null : players.get(String(r.reporter_id));
          return {
            id: r.id,
            source: r.question_source,
            questionId: r.question_id,
            questionText: r.question_text ?? '',
            // Static questions only: there is no row to open.
            answer: r.question_answer ?? null,
            place: !question ? '' : isChallenge ? questionPlace(question) : String(question.category ?? ''),
            question,
            reason: r.reason,
            note: r.note ?? null,
            status: r.status,
            createdAt: r.created_at,
            reviewedAt: r.reviewed_at ?? null,
            ...(isHidden(hidden, r.id) ? { hidden: true } : {}),
            adminReply: r.admin_reply ?? null,
            adminRepliedAt: r.replied_at ?? null,
            ...handlers(r),
            reporter: player ? { id: Number(player.id), name: player.name ?? '', username: player.username ?? '' } : null,
          };
        }),
      });
    } catch {
      console.error('[questionReports] list failed');
      return res.status(500).json({ message: LIST_FAILED });
    }
  }

  if (req.method === 'POST') {
    const reportId = typeof req.body?.reportId === 'string' ? req.body.reportId.trim() : '';
    const status = req.body?.status;
    if (!UUID_RE.test(reportId) || (status !== 'reviewed' && status !== 'dismissed')) {
      return res.status(400).json({ message: 'طلب غير صالح' });
    }
    const reply = isReplyRequest(req.body) ? parseReply('question', req.body) : null;
    if (reply && !reply.ok) return res.status(400).json({ message: (reply as { message: string }).message });
    const nowIso = new Date().toISOString();
    const { data, error } = await supabaseAdmin
      .from('question_reports')
      .update({
        status,
        reviewed_at: nowIso,
        reviewed_by: Number(currentAdmin.id),
        ...(reply?.ok ? replyPatch(reply, currentAdmin.id, nowIso) : {}),
      })
      .eq('id', reportId)
      .select('id, status, reviewed_at, reporter_id')
      .maybeSingle();
    if (error) return res.status(500).json({ message: 'تعذر تحديث البلاغ' });
    if (!data) return res.status(404).json({ message: 'البلاغ غير موجود' });
    await logAdminActivity(supabaseAdmin, {
      actor: currentAdmin,
      action: reply?.ok ? 'reply_question_report' : status === 'reviewed' ? 'review_question_report' : 'dismiss_question_report',
      summary: reply?.ok
        ? `قام ${formatActorPhrase(currentAdmin)} بالرد على بلاغ عن سؤال (${data.id}): "${reply.text.slice(0, 80)}"`
        : `قام ${formatActorPhrase(currentAdmin)} بـ${status === 'reviewed' ? 'مراجعة' : 'رفض'} بلاغ عن سؤال (${data.id})`,
      targetType: 'question_report',
      targetId: data.id,
      ...(reply?.ok ? { details: { adminReply: reply.text } } : {}),
    });
    if (reply?.ok && data.reporter_id) await notifyReporterOfReply({ reporterId: data.reporter_id, reportId: data.id, replyText: reply.text, db: supabaseAdmin });
    return res.status(200).json({
      id: data.id,
      status: data.status,
      reviewedAt: data.reviewed_at,
      ...(reply?.ok ? { adminReply: reply.text, adminRepliedAt: nowIso } : {}),
      ...handledNow(currentAdmin, !!reply?.ok),
    });
  }

  return res.status(405).json({ message: 'Method not allowed' });
}
