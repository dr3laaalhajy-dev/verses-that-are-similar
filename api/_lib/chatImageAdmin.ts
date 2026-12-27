/**
 * The reported images for the admins: part of /api/admin?action=reports, whose permissions api/admin.ts has checked ('view' for
 * a GET, 'handle' for a POST, and never a plain ADMIN).
 *   GET  view=image &reportId                       the image, as image/jpeg, from the copy of the report. Each opening is logged
 *   POST op: 'images-stop' { playerId, stopped }    no new images from this player, or again (SQL 53). Texts go on
 * The number of an image, a name of a file and the original are never told.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { B2Error, EVIDENCE_PREFIX, getPart } from './b2Storage.js';
import { readContent } from './chatContent.js';
import { openChat } from './chatCrypto.js';
import { keepEvidence } from './chatImageEvidence.js';
import { openImagePart, partRange } from './chatImageCrypto.js';
import { isNotThereYet } from './chatSwitches.js';
import { must, positive } from './support.js';

export const IMAGE_ADMIN_MSG = {
  noReport: 'البلاغ غير موجود',
  noImage: 'هذا البلاغ ليس عن صورة',
  gone: 'لم تعد نسخة الصورة محفوظة',
  unavailable: 'تعذر فتح الصورة الآن. حاول بعد قليل',
  badRequest: 'طلب غير صالح',
  noPlayer: 'اللاعب غير موجود',
  needsSql: 'إيقاف الصور يحتاج تشغيل ملف 53-chat-images-safety.sql أولاً',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STOPS_MAX = 200;
const refuse = (res: VercelResponse, status: number, message: string) => res.status(status).json({ message });

export async function handleReportImage(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  res.setHeader('Cache-Control', 'private, no-store');
  const reportId = String(req.query.reportId || '');
  try {
    const report = UUID.test(reportId) ? await must<any>(supabaseAdmin.from('player_reports').select('*').eq('id', reportId).maybeSingle()) : null;
    if (!report) return refuse(res, 404, IMAGE_ADMIN_MSG.noReport);
    if (report.chat_seq == null) return refuse(res, 400, IMAGE_ADMIN_MSG.noImage);
    // Six months after the review: the copy of the image goes with the text
    if (report.chat_body == null) return refuse(res, 410, IMAGE_ADMIN_MSG.gone);
    const sender = Number(report.reported_id);
    const opened = openChat(report.chat_body, sender);
    if (opened === null) return refuse(res, 503, IMAGE_ADMIN_MSG.unavailable);
    const imageId = readContent(opened)?.image?.id;
    if (!imageId) return refuse(res, 400, IMAGE_ADMIN_MSG.noImage);

    const copy = () => must<any>(supabaseAdmin.from('chat_images').select('*').eq('kind', 'evidence').eq('report_kind', 'chat').eq('report_id', report.id).maybeSingle());
    let row = await copy();
    if (!row?.version_id) {
      // The copy failed when it was reported, and the night has not come yet
      if (await keepEvidence(report.id, imageId) === 'gone') return refuse(res, 410, IMAGE_ADMIN_MSG.gone);
      row = await copy();
    }
    if (!row?.version_id || row.dropped || row.source_id !== imageId || Number(row.sender_id) !== sender) return refuse(res, 410, IMAGE_ADMIN_MSG.gone);

    const { start, length } = partRange('full', Number(row.thumb_bytes), Number(row.full_bytes));
    const bytes = openImagePart(await getPart(EVIDENCE_PREFIX + row.id, row.version_id, start, length), { id: row.source_id, senderId: sender }, 'full');
    if (!bytes) throw new Error('did not open');
    // Before it goes out
    await logAdminActivity(supabaseAdmin, {
      actor: admin, action: 'open_report_image', summary: `فتح ${formatActorPhrase(admin)} صورة البلاغ (${report.id})`, targetType: 'report', targetId: report.id,
    });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(bytes);
  } catch (e: any) {
    if (e instanceof B2Error && e.kind === 'missing') return refuse(res, 410, IMAGE_ADMIN_MSG.gone);
    console.error(`[chatImages] the image of a report did not open (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 20)})`);
    return refuse(res, 503, IMAGE_ADMIN_MSG.unavailable);
  }
}

export async function handleImagesStop(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin) {
  const id = positive(req.body?.playerId);
  const stopped = req.body?.stopped;
  if (!id || typeof stopped !== 'boolean') return refuse(res, 400, IMAGE_ADMIN_MSG.badRequest);
  const stops = () => supabaseAdmin.from('chat_image_stops');
  try {
    const player = await must<any>(supabaseAdmin.from('players').select('id, name, username').eq('id', id).maybeSingle());
    if (!player) return refuse(res, 404, IMAGE_ADMIN_MSG.noPlayer);
    const before = await must<any>(stops().select('player_id').eq('player_id', id).maybeSingle());
    if (Boolean(before) !== stopped) {
      if (stopped) {
        const { error } = await stops().insert({ player_id: id, stopped_by: Number(admin.id) });
        // 23505: another admin, at the same moment
        if (error && error.code !== '23505') throw new Error(String(error.code || 'db'));
      } else await must(stops().delete().eq('player_id', id));
      const name = player.name || player.username || `#${id}`;
      await logAdminActivity(supabaseAdmin, {
        actor: admin, action: stopped ? 'stop_player_images' : 'resume_player_images',
        summary: stopped ? `أوقف ${formatActorPhrase(admin)} إرسال الصور من اللاعب: ${name}` : `رفع ${formatActorPhrase(admin)} إيقاف الصور عن اللاعب: ${name}`,
        targetType: 'player', targetId: id, targetName: name,
      });
    }
    return res.status(200).json({ success: true, stopped });
  } catch (e: any) {
    if (isNotThereYet(e?.message)) return refuse(res, 503, IMAGE_ADMIN_MSG.needsSql);
    console.error(`[chatImages] stopping the images failed (${String(e?.message).slice(0, 20)})`);
    return refuse(res, 503, IMAGE_ADMIN_MSG.failed);
  }
}

/** Those an admin stopped, the last first: their report may be too old for the list. Before SQL 53: nobody. */
export async function stoppedPlayers(): Promise<{ id: number; name: string; username: string }[]> {
  const { data, error } = await supabaseAdmin.from('chat_image_stops').select('player_id, stopped_at').order('stopped_at', { ascending: false }).limit(STOPS_MAX);
  if (error && !isNotThereYet(error.code)) throw new Error(String(error.code || 'db'));
  const ids = (data || []).map((r: any) => Number(r.player_id));
  if (ids.length === 0) return [];
  const players = await must<any[]>(supabaseAdmin.from('players').select('id, name, username').in('id', ids)) || [];
  return ids.flatMap((id) => players.filter((p) => Number(p.id) === id).map((p) => ({ id, name: p.name ?? '', username: p.username ?? '' })));
}
