import type { VercelRequest, VercelResponse } from '@vercel/node'
import { authenticateAdminRequest } from './_lib/adminAuth.js'
import { supabaseAdmin } from './_lib/supabaseAdmin.js'
import { formatActorPhrase, logAdminActivity } from './_lib/adminActivity.js'
import testersHandler from './_lib/testersHandler.js'
import versionControlHandler from './_lib/versionControlHandler.js'
import wirdHandler from './_lib/wirdHandler.js'
import appRatingHandler from './_lib/appRatingHandler.js'
import whatsNewHandler from './_lib/whatsNewHandler.js'
import gameSoundHandler from './_lib/gameSound.js'
import { readHideCity, writeHideCity } from './_lib/cityVisibility.js'
import { readChatSwitches, readPrivacyOn } from './_lib/chatSwitches.js'
import { readHideGroupChallenge, writeHideGroupChallenge } from './_lib/groupChallengeVisibility.js'

const SECTION_NAMES = {
  hideAudioChallenge: 'المتشابهات',
  hideCompletionChallenge: 'تكملة الآية',
  hideSurahChallenge: 'اسم السورة',
  hideIslamicVideos: 'المكتبة المرئية',
  hideCity: 'مدينة متين',
  hideGroupChallenge: 'التحدي الجماعي',
} as const
type HiddenSections = Record<keyof typeof SECTION_NAMES, boolean>

/** What is hidden now, for the activity log: the dashboard sends every switch, changed or not. null: not read. */
async function readHidden(): Promise<HiddenSections | null> {
  try {
    const { data, error } = await supabaseAdmin.from('system_settings').select('*').eq('id', 1).maybeSingle()
    if (error) return null
    return {
      hideAudioChallenge: Boolean(data?.hideAudioChallenge),
      hideCompletionChallenge: Boolean(data?.hideCompletionChallenge),
      hideSurahChallenge: Boolean(data?.hideSurahChallenge),
      hideIslamicVideos: Boolean(data?.hideIslamicVideos),
      hideCity: await readHideCity(),
      hideGroupChallenge: await readHideGroupChallenge(supabaseAdmin, data),
    }
  } catch {
    return null
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const target = req.query.target as string | undefined;

  if (target === 'wird') {
    return wirdHandler(req, res);
  }

  if (target === 'testers') {
    return testersHandler(req, res);
  }

  if (target === 'version-control') {
    return versionControlHandler(req, res);
  }

  if (target === 'app-rating') {
    return appRatingHandler(req, res);
  }

  if (target === 'whats-new') {
    return whatsNewHandler(req, res);
  }

  if (target === 'sound') {
    return gameSoundHandler(req, res);
  }

  // Public GET: Anyone (players / visitors) can fetch system settings
  if (req.method === 'GET') {
    try {
      const [{ data: setting }, hideCity, chatSwitches, chatPrivacy] = await Promise.all([
        supabaseAdmin
          .from('system_settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle(),
        readHideCity(),
        readChatSwitches(),
        readPrivacyOn()
      ])

      const hideGroupChallenge = await readHideGroupChallenge(supabaseAdmin, setting)

      return res.status(200).json({
        hideAudioChallenge: setting?.hideAudioChallenge ?? setting?.hide_audio_challenge ?? false,
        hideCompletionChallenge: setting?.hideCompletionChallenge ?? setting?.hide_completion_challenge ?? false,
        hideSurahChallenge: setting?.hideSurahChallenge ?? setting?.hide_surah_challenge ?? false,
        hideIslamicVideos: setting?.hideIslamicVideos ?? setting?.hide_islamic_videos ?? false,
        hideCity,
        hideGroupChallenge,
        ...chatSwitches,
        // null: not read, and the app keeps what it knew
        chatPrivacy,
        updatedAt: setting?.updatedAt ?? setting?.updated_at ?? null
      })
    } catch (error: any) {
      console.error('Fetch Settings Error:', error)
      return res.status(200).json({
        hideAudioChallenge: false,
        hideCompletionChallenge: false,
        hideSurahChallenge: false,
        hideIslamicVideos: false,
        hideCity: false,
        hideGroupChallenge: false
      })
    }
  }

  // Protected POST / PUT / PATCH: only the FOUNDER (role read from the admins table)
  if (['POST', 'PUT', 'PATCH'].includes(req.method || '')) {
    const auth = await authenticateAdminRequest(req)
    if (!auth.ok) {
      return res.status(401).json({ message: 'جلسة تسجيل الدخول غير صالحة' })
    }
    const currentAdmin = auth.admin

    // Restriction: Founder check based strictly on database role
    const isFounder = currentAdmin.role === 'FOUNDER'
    if (!isFounder) {
      return res.status(403).json({ message: 'فقط المؤسس يملك صلاحية تعديل الإعدادات العامة' })
    }

    const {
      hideAudioChallenge,
      hideCompletionChallenge,
      hideSurahChallenge,
      hideIslamicVideos,
      hideCity,
      hideGroupChallenge
    } = req.body || {}

    try {
      const before = await readHidden()
      const payload: any = {
        id: 1,
        updated_at: new Date().toISOString()
      };
      if (hideAudioChallenge !== undefined) payload.hideAudioChallenge = Boolean(hideAudioChallenge);
      if (hideCompletionChallenge !== undefined) payload.hideCompletionChallenge = Boolean(hideCompletionChallenge);
      if (hideSurahChallenge !== undefined) payload.hideSurahChallenge = Boolean(hideSurahChallenge);
      if (hideIslamicVideos !== undefined) payload.hideIslamicVideos = Boolean(hideIslamicVideos);

      const { data: updated, error } = await supabaseAdmin
        .from('system_settings')
        .upsert(payload, { onConflict: 'id' })
        .select()
        .maybeSingle()

      if (error) {
        throw error;
      }

      if (hideCity !== undefined) await writeHideCity(Boolean(hideCity));
      const finalHideGroupChallenge = hideGroupChallenge !== undefined
        ? await writeHideGroupChallenge(Boolean(hideGroupChallenge), supabaseAdmin)
        : await readHideGroupChallenge(supabaseAdmin, updated);

      const shown = (hide: boolean) => (hide ? 'مخفي' : 'ظاهر')
      const changes = (Object.keys(SECTION_NAMES) as Array<keyof HiddenSections>)
        .filter((key) => req.body?.[key] !== undefined && before && Boolean(req.body[key]) !== before[key])
        .map((key) => ({ field: key, label: SECTION_NAMES[key], from: shown(before![key]), to: shown(Boolean(req.body[key])) }))
      if (changes.length || !before) {
        await logAdminActivity(supabaseAdmin, {
          actor: currentAdmin, action: 'update_settings', targetType: 'settings', targetId: 1,
          summary: `قام ${formatActorPhrase(currentAdmin)} بتغيير الأقسام الظاهرة${changes.length ? `: ${changes.map((c) => `${c.label} (${c.to})`).join('، ')}` : ''}`,
          details: changes.length ? { changes } : null,
        })
      }

      return res.status(200).json({
        success: true,
        message: 'تم تحديث الإعدادات بنجاح',
        settings: {
          ...(updated || {}),
          hideGroupChallenge: finalHideGroupChallenge
        }
      })
    } catch (error: any) {
      console.error('Update Settings Error:', error)
      return res.status(500).json({ message: 'فشل تحديث الإعدادات', error: error.message })
    }
  }

  return res.status(405).json({ message: 'Method Not Allowed' })
}
