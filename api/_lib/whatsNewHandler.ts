import type { VercelRequest, VercelResponse } from '@vercel/node';
import { randomUUID } from 'node:crypto';
import { authenticateAdminRequest } from './adminAuth.js';
import { supabaseAdmin } from './supabaseAdmin.js';
import { logAdminActivity, formatActorPhrase } from './adminActivity.js';

export interface WhatsNewHighlight {
  title: string;
  desc?: string;
}

export interface WhatsNewSlide {
  id: string;
  tag: string;
  title: string;
  subtitle: string;
  icon: string;
  highlights: WhatsNewHighlight[];
  imageUrl?: string | null;
  ctaLabel?: string | null;
  ctaRoute?: string | null;
}

export interface WhatsNewAlbum {
  id: string;
  title: string;
  versionLabel: string;
  isActive: boolean;
  revision: number;
  slides: WhatsNewSlide[];
  createdAt: string;
  updatedAt: string;
}

const FALLBACK_SETTINGS_ROW_ID = 5;
const MAX_SLIDES_PER_ALBUM = 12;
const MAX_HIGHLIGHTS_PER_SLIDE = 6;
const MAX_DATA_IMAGE_CHARS = 700_000;

export const ALLOWED_WHATS_NEW_ICONS = new Set([
  'sparkles',
  'book',
  'shield',
  'clock',
  'flag',
  'activity',
  'rocket',
  'gift',
  'users',
  'star',
]);

export const ALLOWED_CTA_ROUTES = new Set([
  '/encyclopedia',
  '/mushaf',
  '/leaderboard',
  '/challenges',
  '/settings',
  '/adhkar',
  '/friends',
]);

function isMissingTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('app_update_albums') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isColumnErr(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return code === '42703' || code === 'PGRST204' || msg.includes('column') || msg.includes('schema cache');
}

export function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const val = raw.trim();
  if (!val) return null;
  if (/^https:\/\/[^\s]+$/i.test(val) && val.length <= 2000) return val;
  if (/^\/[^\s]+$/.test(val) && !val.startsWith('//') && val.length <= 500) return val;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val) && val.length <= MAX_DATA_IMAGE_CHARS) {
    return val;
  }
  return null;
}

export function sanitizeSlides(rawSlides: unknown): WhatsNewSlide[] {
  if (!Array.isArray(rawSlides)) return [];
  const out: WhatsNewSlide[] = [];
  for (let i = 0; i < Math.min(rawSlides.length, MAX_SLIDES_PER_ALBUM); i++) {
    const item = rawSlides[i];
    if (!item || typeof item !== 'object') continue;
    const title = String((item as any).title || '').trim().slice(0, 120);
    if (!title) continue;
    const tag = String((item as any).tag || 'ميزة جديدة').trim().slice(0, 40) || 'ميزة جديدة';
    const subtitle = String((item as any).subtitle || '').trim().slice(0, 280);
    const rawIcon = String((item as any).icon || 'sparkles').trim();
    const icon = ALLOWED_WHATS_NEW_ICONS.has(rawIcon) ? rawIcon : 'sparkles';

    const rawHighlights = Array.isArray((item as any).highlights) ? (item as any).highlights : [];
    const highlights: WhatsNewHighlight[] = [];
    for (let j = 0; j < Math.min(rawHighlights.length, MAX_HIGHLIGHTS_PER_SLIDE); j++) {
      const h = rawHighlights[j];
      if (!h || typeof h !== 'object') continue;
      const hTitle = String((h as any).title || '').trim().slice(0, 90);
      const hDesc = String((h as any).desc || '').trim().slice(0, 220);
      if (!hTitle && !hDesc) continue;
      highlights.push({ title: hTitle || hDesc, ...(hTitle && hDesc ? { desc: hDesc } : {}) });
    }

    const imageUrl = sanitizeImageUrl((item as any).imageUrl);
    const rawRoute = String((item as any).ctaRoute || '').trim();
    const ctaRoute = ALLOWED_CTA_ROUTES.has(rawRoute) ? rawRoute : null;
    const ctaLabel = ctaRoute
      ? String((item as any).ctaLabel || 'انتقل الآن').trim().slice(0, 50)
      : null;

    out.push({
      id: String((item as any).id || `slide-${i + 1}-${Date.now()}`).slice(0, 80),
      tag,
      title,
      subtitle,
      icon,
      highlights,
      ...(imageUrl ? { imageUrl } : {}),
      ...(ctaRoute && ctaLabel ? { ctaRoute, ctaLabel } : {}),
    });
  }
  return out;
}

function normalizeAlbumRow(r: any): WhatsNewAlbum {
  return {
    id: String(r.id),
    title: String(r.title || ''),
    versionLabel: String(r.version_label ?? r.versionLabel ?? ''),
    isActive: Boolean(r.is_active ?? r.isActive),
    revision: Math.max(1, Number(r.revision) || 1),
    slides: sanitizeSlides(r.slides),
    createdAt: String(r.created_at ?? r.createdAt ?? new Date().toISOString()),
    updatedAt: String(r.updated_at ?? r.updatedAt ?? new Date().toISOString()),
  };
}

async function readFallbackAlbums(db: any = supabaseAdmin): Promise<WhatsNewAlbum[]> {
  try {
    const { data, error } = await db
      .from('system_settings')
      .select('*')
      .eq('id', FALLBACK_SETTINGS_ROW_ID)
      .maybeSingle();
    if (error || !data) return [];
    const list =
      data?.version_control?.whatsNewAlbums ??
      data?.versionControl?.whatsNewAlbums;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeAlbumRow);
  } catch {
    return [];
  }
}

async function writeFallbackAlbums(albums: WhatsNewAlbum[], db: any = supabaseAdmin): Promise<void> {
  const payload = { whatsNewAlbums: albums };
  const nowIso = new Date().toISOString();

  let { error } = await db.from('system_settings').upsert(
    {
      id: FALLBACK_SETTINGS_ROW_ID,
      version_control: payload,
      versionControl: payload,
      updated_at: nowIso,
    },
    { onConflict: 'id' }
  );

  if (error && isColumnErr(error)) {
    ({ error } = await db.from('system_settings').upsert(
      {
        id: FALLBACK_SETTINGS_ROW_ID,
        version_control: payload,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    ));
  }

  if (error && isColumnErr(error)) {
    ({ error } = await db.from('system_settings').upsert(
      {
        id: FALLBACK_SETTINGS_ROW_ID,
        versionControl: payload,
        updatedAt: nowIso,
      },
      { onConflict: 'id' }
    ));
  }

  if (error) throw error;
}

export async function listWhatsNewAlbums(db: any = supabaseAdmin): Promise<{ albums: WhatsNewAlbum[]; usingFallback: boolean }> {
  try {
    const { data, error } = await db
      .from('app_update_albums')
      .select('id, title, version_label, is_active, revision, slides, created_at, updated_at')
      .order('updated_at', { ascending: false });
    if (!error && Array.isArray(data)) {
      return { albums: data.map(normalizeAlbumRow), usingFallback: false };
    }
    if (!isMissingTableError(error)) {
      throw error;
    }
  } catch (err: any) {
    if (!isMissingTableError(err)) throw err;
  }

  const fallback = await readFallbackAlbums(db);
  return {
    albums: [...fallback].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
    usingFallback: true,
  };
}

export async function getActiveWhatsNewAlbum(db: any = supabaseAdmin): Promise<WhatsNewAlbum | null> {
  const { albums } = await listWhatsNewAlbums(db);
  return albums.find((a) => a.isActive && a.slides.length > 0) || null;
}

async function persistAlbumChanges(
  db: any,
  nextAlbum: WhatsNewAlbum,
  isNew: boolean
): Promise<WhatsNewAlbum[]> {
  const { albums, usingFallback } = await listWhatsNewAlbums(db);

  if (usingFallback) {
    let nextList = albums.map((a) =>
      nextAlbum.isActive && a.id !== nextAlbum.id ? { ...a, isActive: false } : a
    );
    const existingIdx = nextList.findIndex((a) => a.id === nextAlbum.id);
    if (existingIdx >= 0) {
      nextList[existingIdx] = nextAlbum;
    } else {
      nextList = [nextAlbum, ...nextList];
    }
    await writeFallbackAlbums(nextList, db);
    return nextList.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  if (nextAlbum.isActive) {
    // Enforce single active album rule across the table before saving this one as active
    await db
      .from('app_update_albums')
      .update({ is_active: false })
      .neq('id', nextAlbum.id)
      .eq('is_active', true);
  }

  const dbRow = {
    id: nextAlbum.id,
    title: nextAlbum.title,
    version_label: nextAlbum.versionLabel,
    is_active: nextAlbum.isActive,
    revision: nextAlbum.revision,
    slides: nextAlbum.slides,
    updated_at: nextAlbum.updatedAt,
  };

  if (isNew) {
    const { error } = await db
      .from('app_update_albums')
      .insert({ ...dbRow, created_at: nextAlbum.createdAt });
    if (error) throw error;
  } else {
    const { error } = await db
      .from('app_update_albums')
      .update(dbRow)
      .eq('id', nextAlbum.id);
    if (error) throw error;
  }

  return (await listWhatsNewAlbums(db)).albums;
}

export async function deleteWhatsNewAlbum(db: any, albumId: string): Promise<WhatsNewAlbum[]> {
  const { albums, usingFallback } = await listWhatsNewAlbums(db);
  if (usingFallback) {
    const nextList = albums.filter((a) => a.id !== albumId);
    await writeFallbackAlbums(nextList, db);
    return nextList;
  }
  const { error } = await db.from('app_update_albums').delete().eq('id', albumId);
  if (error) throw error;
  return (await listWhatsNewAlbums(db)).albums;
}

export default async function whatsNewHandler(req: VercelRequest, res: VercelResponse, db: any = supabaseAdmin) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'GET') {
    try {
      if (req.query.scope === 'all') {
        const auth = await authenticateAdminRequest(req, db);
        if (!auth.ok) {
          return res.status(401).json({ message: 'Unauthorized' });
        }
        if (auth.admin.role !== 'FOUNDER') {
          return res.status(403).json({ message: 'إدارة التحديثات الجديدة متاحة للمؤسس فقط' });
        }
        const { albums } = await listWhatsNewAlbums(db);
        return res.status(200).json({ albums });
      }

      const activeAlbum = await getActiveWhatsNewAlbum(db);
      return res.status(200).json({ activeAlbum });
    } catch (err: any) {
      console.error('[whats-new GET error]:', err?.message || err);
      return res.status(500).json({ message: 'تعذر جلب التحديثات الجديدة' });
    }
  }

  // Founder-only mutations
  const auth = await authenticateAdminRequest(req, db);
  if (!auth.ok) {
    return res.status(401).json({ message: 'انتهت صلاحية الجلسة' });
  }
  if (auth.admin.role !== 'FOUNDER') {
    return res.status(403).json({ message: 'إدارة التحديثات الجديدة متاحة للمؤسس فقط' });
  }

  try {
    if (req.method === 'POST') {
      const { id, title, versionLabel, isActive, slides, bumpRevision } = req.body || {};
      const cleanTitle = String(title || '').trim().slice(0, 120);
      const cleanVersion = String(versionLabel || '').trim().slice(0, 40) || 'جديد';
      const cleanSlides = sanitizeSlides(slides);

      if (!cleanTitle) {
        return res.status(400).json({ message: 'يرجى كتابة عنوان التحديث' });
      }
      if (cleanSlides.length === 0) {
        return res.status(400).json({ message: 'أضف شريحة واحدة على الأقل داخل ألبوم التحديث' });
      }

      const { albums: existingList } = await listWhatsNewAlbums(db);
      const existing = id ? existingList.find((a) => a.id === String(id)) : undefined;
      const nowIso = new Date().toISOString();
      const targetId = existing ? existing.id : `upd-${Date.now()}-${randomUUID().slice(0, 6)}`;
      const nextRevision = existing
        ? (bumpRevision ? existing.revision + 1 : existing.revision)
        : 1;

      const album: WhatsNewAlbum = {
        id: targetId,
        title: cleanTitle,
        versionLabel: cleanVersion,
        isActive: Boolean(isActive),
        revision: nextRevision,
        slides: cleanSlides,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      const albums = await persistAlbumChanges(db, album, !existing);
      await logAdminActivity(db, {
        actor: auth.admin,
        action: existing ? 'update_whats_new_album' : 'create_whats_new_album',
        summary: `قام ${formatActorPhrase(auth.admin)} بـ${existing ? 'تعديل' : 'إنشاء'} ألبوم التحديثات «${album.title}» (${album.slides.length} شرائح${album.isActive ? '، مفعّل للمستخدمين' : ''})`,
        targetType: 'whats_new',
        targetId: album.id,
        targetName: album.title,
      });

      return res.status(existing ? 200 : 201).json({
        success: true,
        album,
        albums,
      });
    }

    if (req.method === 'PUT') {
      const { id, isActive, bumpRevision } = req.body || {};
      const targetId = String(id || '').trim();
      if (!targetId) {
        return res.status(400).json({ message: 'معرّف التحديث مطلوب' });
      }
      const { albums: existingList } = await listWhatsNewAlbums(db);
      const existing = existingList.find((a) => a.id === targetId);
      if (!existing) {
        return res.status(404).json({ message: 'ألبوم التحديث غير موجود' });
      }

      const nextActive = Boolean(isActive);
      if (nextActive && existing.slides.length === 0) {
        return res.status(400).json({ message: 'لا يمكن إظهار ألبوم فارغ بدون شرائح' });
      }

      const nextAlbum: WhatsNewAlbum = {
        ...existing,
        isActive: nextActive,
        revision: bumpRevision ? existing.revision + 1 : existing.revision,
        updatedAt: new Date().toISOString(),
      };

      const albums = await persistAlbumChanges(db, nextAlbum, false);
      await logAdminActivity(db, {
        actor: auth.admin,
        action: nextActive ? 'activate_whats_new_album' : 'deactivate_whats_new_album',
        summary: nextActive
          ? `قام ${formatActorPhrase(auth.admin)} بتفعيل ألبوم التحديثات «${nextAlbum.title}» ليظهر للمستخدمين`
          : `قام ${formatActorPhrase(auth.admin)} بإيقاف ظهور ألبوم التحديثات «${nextAlbum.title}»`,
        targetType: 'whats_new',
        targetId: nextAlbum.id,
        targetName: nextAlbum.title,
      });

      return res.status(200).json({ success: true, album: nextAlbum, albums });
    }

    if (req.method === 'DELETE') {
      const targetId = String(req.query.id || req.body?.id || '').trim();
      if (!targetId) {
        return res.status(400).json({ message: 'معرّف التحديث مطلوب' });
      }
      const { albums: existingList } = await listWhatsNewAlbums(db);
      const existing = existingList.find((a) => a.id === targetId);
      if (!existing) {
        return res.status(404).json({ message: 'ألبوم التحديث غير موجود' });
      }

      const albums = await deleteWhatsNewAlbum(db, targetId);
      await logAdminActivity(db, {
        actor: auth.admin,
        action: 'delete_whats_new_album',
        summary: `قام ${formatActorPhrase(auth.admin)} بحذف ألبوم التحديثات «${existing.title}»`,
        targetType: 'whats_new',
        targetId: existing.id,
        targetName: existing.title,
      });
      return res.status(200).json({ success: true, albums });
    }

    return res.status(405).json({ message: 'Method Not Allowed' });
  } catch (err: any) {
    console.error('[whats-new mutation error]:', err?.message || err);
    return res.status(500).json({ message: 'تعذر حفظ ألبوم التحديثات' });
  }
}
