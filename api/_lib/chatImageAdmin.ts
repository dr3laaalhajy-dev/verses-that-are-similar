/**
 * The reported images and voice messages for the admins: part of /api/admin?action=reports, whose permissions api/admin.ts has checked ('view' for
 * a GET, 'handle' for a POST, and never a plain ADMIN).
 *   GET  view=image | voice &reportId               the file itself, from the copy of the report. Each opening is logged
 *   POST op: 'images-stop' { playerId, stopped }    no new images and voice messages from this player, or again (SQL 53). Texts go on
 *   POST op: 'image-delete' | 'voice-delete' { reportId }   the original, for both sides. The copy of the report stays
 * The same three in /api/admin?action=groups, for the reports of the groups and with their permissions (groupAdmin.ts).
 * There is no address to a file: its bytes are the answer to a request of an admin, and only of a report that this admin may read.
 * The number of a file, its name and the original are never told.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { supabaseAdmin } from './supabaseAdmin.js';
import type { CurrentAdmin } from './adminAuth.js';
import { formatActorPhrase, logAdminActivity } from './adminActivity.js';
import { B2Error, EVIDENCE_PREFIX, LIVE_PREFIX, deleteFile, getPart } from './b2Storage.js';
import { IMAGE_REMOVED_LABEL, VOICE_REMOVED_LABEL, packContent, readContent, type ChatContent } from './chatContent.js';
import { openChat, sealChat } from './chatCrypto.js';
import { signalChange } from './chatLive.js';
import { signalGroup } from './groupCommon.js';
import { openGroup, sealGroup } from './groupMessages.js';
import { liftAutoStop } from './chatAutoStop.js';
import { imageStops, keepEvidence, mediaOf, type Media } from './chatImageEvidence.js';
import { openImagePart, partRange } from './chatImageCrypto.js';
import { openVoice } from './chatVoiceCrypto.js';
import { VOICE_MIME } from './chatVoiceFile.js';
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
  notCopied: 'لم تُحفظ نسخة الدليل بعد، فلم تُحذف الصورة. حاول بعد قليل',
  failed: 'تعذر تنفيذ الطلب، حاول مرة أخرى',
} as const;
type Words = Record<'noImage' | 'gone' | 'unavailable' | 'notCopied', string>;
export const VOICE_ADMIN_MSG: Words = {
  noImage: 'هذا البلاغ ليس عن رسالة صوتية',
  gone: 'لم تعد نسخة الرسالة الصوتية محفوظة',
  unavailable: 'تعذر تشغيل الرسالة الآن. حاول بعد قليل',
  notCopied: 'لم تُحفظ نسخة الدليل بعد، فلم يُحذف الصوت. حاول بعد قليل',
};
/** What differs between the two. The rest is one way. */
const KIND: Record<Media, { msg: Words; removed: ChatContent; open: [action: string, words: string]; drop: [action: string, words: string] }> = {
  image: { msg: IMAGE_ADMIN_MSG, removed: { text: IMAGE_REMOVED_LABEL, imageRemoved: true }, open: ['open_report_image', 'فتح # صورة'], drop: ['delete_report_image', 'حذف # الصورة المبلَّغ عنها في'] },
  voice: { msg: VOICE_ADMIN_MSG, removed: { text: VOICE_REMOVED_LABEL, voiceRemoved: true }, open: ['open_report_voice', 'استمع # إلى الرسالة الصوتية في'], drop: ['delete_report_voice', 'حذف # الرسالة الصوتية المبلَّغ عنها في'] },
};
const placeOf = (kind: 'chat' | 'group') => (kind === 'group' ? 'بلاغ المجموعات' : 'البلاغ');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STOPS_MAX = 200;
const refuse = (res: VercelResponse, status: number, message: string) => res.status(status).json({ message });

interface Reported {
  body: string | null; sender: number; open: (body: string) => string | null; seal: (text: string) => string;
  /** The conversation or the group, and the message in it. */
  place: number; seq: number;
}
/** What was reported, still encrypted. body null: its copy is gone. undefined: not a message. null: no such report. */
async function reported(kind: 'chat' | 'group', id: string): Promise<Reported | undefined | null> {
  if (kind === 'chat') {
    const report = await must<any>(supabaseAdmin.from('player_reports').select('*').eq('id', id).maybeSingle());
    return report && (report.chat_seq == null ? undefined : {
      body: report.chat_body ?? null, sender: Number(report.reported_id), place: Number(report.chat_conversation_id), seq: Number(report.chat_seq),
      open: (body) => openChat(body, Number(report.reported_id)), seal: (text) => sealChat(text, Number(report.reported_id)),
    });
  }
  const report = await must<any>(supabaseAdmin.from('group_reports').select('*').eq('id', id).maybeSingle());
  if (!report || report.kind !== 'message') return report ? undefined : null;
  const copy = await must<any>(supabaseAdmin.from('group_report_messages').select('sender_id, body').eq('report_id', id).eq('is_reported', true).maybeSingle());
  const sender = Number(copy?.sender_id);
  const place = Number(report.group_id);
  return { body: copy?.body ?? null, sender, place, seq: Number(report.seq), open: (body) => openGroup(body, place, sender), seal: (text) => sealGroup(text, place, sender) };
}

export async function handleReportImage(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin, kind: 'chat' | 'group' = 'chat', media: Media = 'image') {
  const { msg, open: [action, words] } = KIND[media];
  res.setHeader('Cache-Control', 'private, no-store');
  const reportId = String(req.query.reportId || '');
  try {
    const report = UUID.test(reportId) ? await reported(kind, reportId) : null;
    if (report === null) return refuse(res, 404, IMAGE_ADMIN_MSG.noReport);
    if (!report) return refuse(res, 400, msg.noImage);
    // Six months after the review: the copy of the image goes with the text
    if (report.body === null) return refuse(res, 410, msg.gone);
    const { sender } = report;
    const opened = report.open(report.body);
    if (opened === null) return refuse(res, 503, msg.unavailable);
    const content = readContent(opened);
    const imageId = content?.[media]?.id;
    if (!imageId) return refuse(res, 400, msg.noImage);

    const copy = () => must<any>(supabaseAdmin.from('chat_images').select('*').eq('kind', 'evidence').eq('report_kind', kind).eq('report_id', reportId).maybeSingle());
    let row = await copy();
    if (!row?.version_id) {
      // The copy failed when it was reported, and the night has not come yet
      if (await keepEvidence(reportId, imageId, kind) === 'gone') return refuse(res, 410, msg.gone);
      row = await copy();
    }
    if (!row?.version_id || row.dropped || mediaOf(row) !== media || row.source_id !== imageId || Number(row.sender_id) !== sender) return refuse(res, 410, msg.gone);

    const owner = { id: row.source_id, senderId: sender };
    const [start, length] = media === 'voice' ? [0, Number(row.full_bytes)] : (({ start, length }) => [start, length])(partRange('full', Number(row.thumb_bytes), Number(row.full_bytes)));
    const sealed = await getPart(EVIDENCE_PREFIX + row.id, row.version_id, start, length);
    const bytes = media === 'voice' ? openVoice(sealed, owner) : openImagePart(sealed, owner, 'full');
    if (!bytes) throw new Error('did not open');
    // Before it goes out
    await logAdminActivity(supabaseAdmin, {
      actor: admin, action, summary: `${words.replace('#', formatActorPhrase(admin))} ${placeOf(kind)} (${reportId})`, targetType: kind === 'group' ? 'group_report' : 'report', targetId: reportId,
    });
    res.setHeader('Content-Type', media === 'voice' ? VOICE_MIME[content!.voice!.kind] : 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).send(bytes);
  } catch (e: any) {
    if (e instanceof B2Error && e.kind === 'missing') return refuse(res, 410, msg.gone);
    console.error(`[chatImages] the ${media} of a report did not open (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 20)})`);
    return refuse(res, 503, msg.unavailable);
  }
}

/** Every report that waits for its copy of this image, not only this one. False: one of them did not get it now. */
async function allCopied(imageId: string): Promise<boolean> {
  const waiting = await must<any[]>(supabaseAdmin.from('chat_images').select('report_kind, report_id').eq('kind', 'evidence').eq('source_id', imageId).eq('dropped', false).is('version_id', null));
  for (const w of waiting || []) if (await keepEvidence(w.report_id, imageId, w.report_kind) !== 'kept') return false;
  return true;
}

/**
 * The original goes at once, for both sides, and "تم حذف الصورة" takes the place of its message. First the copy of the report: without it
 * nothing is deleted. Each step can be done again: a second request finishes what the first one did not.
 * A file that B2 did not delete now is opened for nobody any more, and goes with the daily cleanup (dropped).
 */
export async function handleImageDelete(req: VercelRequest, res: VercelResponse, admin: CurrentAdmin, kind: 'chat' | 'group' = 'chat', media: Media = 'image') {
  const { msg, removed, drop: [action, words] } = KIND[media];
  const reportId = String(req.body?.reportId || '');
  try {
    const report = UUID.test(reportId) ? await reported(kind, reportId) : null;
    if (report === null) return refuse(res, 404, IMAGE_ADMIN_MSG.noReport);
    if (!report) return refuse(res, 400, msg.noImage);
    if (report.body === null) return refuse(res, 410, msg.gone);
    const opened = report.open(report.body);
    if (opened === null) return refuse(res, 503, IMAGE_ADMIN_MSG.failed);
    const imageId = readContent(opened)?.[media]?.id;
    if (!imageId) return refuse(res, 400, msg.noImage);

    const live = () => must<any>(supabaseAdmin.from('chat_images').select('*').eq('id', imageId).eq('kind', 'live').maybeSingle());
    let row = await live();
    if (row && Number(row.sender_id) !== report.sender) return refuse(res, 400, msg.noImage);
    if (row && !row.dropped) {
      const copied = await (async () => await keepEvidence(reportId, imageId, kind) === 'kept' && await allCopied(imageId))().catch((e) => {
        console.error(`[chatImages] not deleted: its copy was not made (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 20)})`);
        return false;
      });
      if (!copied) return refuse(res, 503, msg.notCopied);
      // hold_until: another report came this very moment, and its copy is being made. One that has passed holds nothing
      const now = new Date().toISOString();
      const held = (await live())?.hold_until;
      const drop = supabaseAdmin.from('chat_images').update({ dropped: true }).eq('id', imageId);
      const dropped = await must<any[]>((held ? drop.lt('hold_until', now) : drop.is('hold_until', null)).select('id'));
      if (!dropped?.length) return refuse(res, 503, msg.notCopied);
      row = { ...row, dropped: true };
    }

    // Its message, if it still is this image: one its sender deleted stays deleted
    const messages = () => (kind === 'chat' ? supabaseAdmin.from('chat_messages') : supabaseAdmin.from('group_messages'));
    const [column, signal] = kind === 'chat' ? ['conversation_id', signalChange] as const : ['group_id', signalGroup] as const;
    const message = await must<any>(messages().select('sender_id, body').eq(column, report.place).eq('seq', report.seq).maybeSingle());
    const text = message?.body && Number(message.sender_id) === report.sender ? report.open(message.body) : null;
    const shows = text !== null && readContent(text)?.[media]?.id === imageId;
    if (shows) {
      await must(messages().update({ body: report.seal(packContent(removed)) }).eq(column, report.place).eq('seq', report.seq).eq('body', message.body));
    }
    let left = false;
    if (row) {
      try {
        if (row.version_id) await deleteFile(LIVE_PREFIX + imageId, row.version_id);
        await must(supabaseAdmin.from('chat_images').delete().eq('id', imageId));
      } catch (e: any) {
        left = true;
        console.error(`[chatImages] a deleted image waits for the cleanup (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 16)})`);
      }
    }
    if (row || shows) {
      await logAdminActivity(supabaseAdmin, {
        actor: admin, action, summary: `${words.replace('#', formatActorPhrase(admin))} ${placeOf(kind)} (${reportId})، وبقيت نسخة الدليل`,
        targetType: kind === 'group' ? 'group_report' : 'report', targetId: reportId,
      });
      await signal(report.place);
    }
    // left: out of the chat, and its file goes in the night
    return res.status(200).json({ success: true, removed: true, ...(left ? { fileLeft: true } : {}) });
  } catch (e: any) {
    console.error(`[chatImages] a reported image was not deleted (${e instanceof B2Error ? e.message : String(e?.message).slice(0, 20)})`);
    return refuse(res, 503, IMAGE_ADMIN_MSG.failed);
  }
}

/** Of these images and recordings, those that are in no chat any more: deleted by an admin, by their sender, or after their 60 days. */
export async function imagesGone(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const { data, error } = await supabaseAdmin.from('chat_images').select('id, dropped').eq('kind', 'live').in('id', ids);
  if (error) throw new Error(String(error.code || 'db'));
  const there = new Set((data || []).filter((r: any) => !r.dropped).map((r: any) => r.id));
  return new Set(ids.filter((id) => !there.has(id)));
}
/** The same for the rows of player_reports: the numbers of the reports whose file is gone. */
export async function reportsWithoutFile(rows: any[]): Promise<Set<string>> {
  const images = new Map<string, string>();
  for (const r of rows) {
    const opened = r.chat_seq == null || r.chat_body == null ? null : openChat(r.chat_body, Number(r.reported_id));
    const content = opened === null ? null : readContent(opened);
    const id = (content?.image ?? content?.voice)?.id;
    if (id) images.set(String(r.id), id);
  }
  const gone = await imagesGone([...new Set(images.values())]);
  return new Set([...images].filter(([, id]) => gone.has(id)).map(([report]) => report));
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
        summary: stopped ? `أوقف ${formatActorPhrase(admin)} إرسال الصور والصوت من اللاعب: ${name}` : `رفع ${formatActorPhrase(admin)} إيقاف الصور والصوت عن اللاعب: ${name}`,
        targetType: 'player', targetId: id, targetName: name,
      });
    }
    // Allowed again by an admin, it may still wait for the review of its reports. After a confirmed one, this is the decision it waited for
    let left = stopped ? 'admin' as const : (await imageStops([id])).get(id);
    if (left === 'kept' && (await liftAutoStop(id, Number(admin.id)))) left = undefined;
    return res.status(200).json({ success: true, stopped, ...(left ? { imagesStopped: left } : {}) });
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
