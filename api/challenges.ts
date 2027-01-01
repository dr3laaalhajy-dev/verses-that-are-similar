import type { VercelRequest, VercelResponse } from '@vercel/node'
import { AUDIO_HIDDEN, isAudioType } from './_lib/audioChallengeVisibility.js'
import { supabaseAdmin } from './_lib/supabaseAdmin.js'
import { authenticateAdminRequest, type CurrentAdmin } from './_lib/adminAuth.js'
import { NOT_ALLOWED, can, questionSection } from './_lib/adminPermissions.js'
import { isTakenStart, readVersePlace, saveWithPlace, takenStart } from './_lib/versePlace.js'
import { MAX_IMPORT, importCompletion, optionsProblem } from './_lib/completionImport.js'
import { importSurah } from './_lib/surahImport.js'
import { logAdminActivity, formatActorPhrase, challengeTypeArabic } from './_lib/adminActivity.js'

const normalizeSurahField = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^سورة\s+/, '').trim();
  return cleaned || null;
};

const normalizeJuzField = (raw: unknown): number | null => {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  const intVal = Math.trunc(num);
  return intVal >= 1 && intVal <= 30 ? intVal : null;
};

const resolveSurahAndJuz = (bodySurah: unknown, bodyJuz: unknown, verses: unknown) => {
  let surah = normalizeSurahField(bodySurah);
  let juz = normalizeJuzField(bodyJuz);
  if (Array.isArray(verses) && verses.length > 0) {
    const v0 = verses[0] as any;
    if (surah === null && v0?.surah) surah = normalizeSurahField(String(v0.surah));
    if (juz === null && v0?.juz !== undefined) juz = normalizeJuzField(v0.juz);
  }
  return { surah, juz };
};

const mapChallenges = (challenges: any[]) => 
  (challenges || []).map(c => {
    let category = c.category || '';
    if (!category && c.type === 'COMPLETION') {
      if (Array.isArray(c.verses) && c.verses[0]?.surah) {
        const v = c.verses[0];
        const sName = String(v.surah).replace(/^سورة\s+/, '').trim();
        const jNum = v.juz ?? c.juz;
        category = jNum ? `سورة ${sName} - الجزء ${jNum}` : `سورة ${sName}`;
      } else if (c.surah) {
        const sName = String(c.surah).replace(/^سورة\s+/, '').trim();
        category = c.juz ? `سورة ${sName} - الجزء ${c.juz}` : `سورة ${sName}`;
      }
    }
    return { 
      ...c, 
      category,
      verseText: c.verseText || c.keyword || c.text || '',
      text: c.verseText || c.keyword || c.text || '' 
    };
  });

/** May this admin make this change to a question of this type? `row` is null when it could not be read. */
const mayChange = (admin: CurrentAdmin, change: 'add' | 'edit' | 'delete', row: { type?: unknown } | null): boolean =>
  can(admin, 'questions', change) && (row ? can(admin, 'questions', questionSection(row.type)) : !admin.permissions?.questions);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // If id is provided in query or path (rewritten as ?id=...), handle single challenge
  const id = req.query.id as string | undefined;

  if (id) {
    // Admin token checked against the admins table (not revoked, current token_version).
    const auth = await authenticateAdminRequest(req);
    if (!auth.ok) {
      return res.status(401).json({ message: 'Unauthorized' })
    }

    // Protected PUT
    if (req.method === 'PUT') {
      const { keyword, verses, category, level, type, audioUrl, options, correctText, surah, juz } = req.body
      try {
        const { data: beforeRow } = await supabaseAdmin
          .from('challenges')
          .select('id, keyword, type, category, surah')
          .eq('id', Number(id))
          .maybeSingle();
        if (!mayChange(auth.admin, 'edit', beforeRow) || (type !== undefined && !mayChange(auth.admin, 'edit', { type }))) {
          return res.status(403).json({ message: NOT_ALLOWED })
        }

        const updateData: any = {};
        if (keyword !== undefined) updateData.keyword = keyword;
        if (verses !== undefined) updateData.verses = verses;
        if (category !== undefined) updateData.category = category;
        if (level !== undefined) updateData.level = level;
        if (type !== undefined) updateData.type = type;
        if (audioUrl !== undefined) updateData.audioUrl = audioUrl;
        if (options !== undefined) updateData.options = options;
        if (correctText !== undefined) updateData.correctText = correctText;
        if (surah !== undefined) {
          updateData.surah = normalizeSurahField(surah);
        } else if (Array.isArray(verses) && verses.length > 0 && verses[0]?.surah) {
          updateData.surah = normalizeSurahField(String(verses[0].surah));
        }
        if (juz !== undefined) {
          updateData.juz = normalizeJuzField(juz);
        } else if (Array.isArray(verses) && verses.length > 0 && verses[0]?.juz !== undefined) {
          updateData.juz = normalizeJuzField(verses[0].juz);
        }
        updateData.updatedAt = new Date().toISOString();
        const place = String(type ?? beforeRow?.type) === 'COMPLETION'
          ? readVersePlace(req.body, updateData.surah !== undefined ? updateData.surah : beforeRow?.surah ?? null)
          : { columns: {} };
        if ('refused' in place) return res.status(400).json({ message: place.refused })
        const problem = String(type ?? beforeRow?.type) === 'COMPLETION' && options !== undefined ? optionsProblem(options, correctText) : null;
        if (problem) return res.status(400).json({ message: problem })

        const { data: challenge, error } = await saveWithPlace(updateData, place.columns, (row) => supabaseAdmin
          .from('challenges')
          .update(row)
          .eq('id', Number(id))
          .select()
          .single());

        if (isTakenStart(error)) return res.status(409).json(await takenStart(supabaseAdmin, keyword))
        if (error) throw error;
        const typeLabel = challengeTypeArabic(challenge?.type || beforeRow?.type);
        const label = String(challenge?.keyword || beforeRow?.keyword || `#${id}`).slice(0, 60);
        await logAdminActivity(supabaseAdmin, {
          actor: auth.admin,
          action: 'update_challenge',
          summary: `قام ${formatActorPhrase(auth.admin)} بتعديل سؤال في قسم ${typeLabel}: «${label}»`,
          targetType: 'challenge',
          targetId: id,
          targetName: label,
        });
        return res.status(200).json(challenge)
      } catch (error: any) {
        console.error('Update Challenge API Crash:', {
          id,
          message: error.message,
          stack: error.stack
        })
        return res.status(500).json({ 
          message: 'Failed to update challenge',
          error: error.message 
        })
      }
    }

    // Protected DELETE
    if (req.method === 'DELETE') {
      try {
        const { data: beforeRow } = await supabaseAdmin
          .from('challenges')
          .select('id, keyword, type, category, surah')
          .eq('id', Number(id))
          .maybeSingle();
        if (!mayChange(auth.admin, 'delete', beforeRow)) return res.status(403).json({ message: NOT_ALLOWED })

        const { error } = await supabaseAdmin
          .from('challenges')
          .delete()
          .eq('id', Number(id));

        if (error) throw error;
        const typeLabel = challengeTypeArabic(beforeRow?.type);
        const label = String(beforeRow?.keyword || `#${id}`).slice(0, 60);
        await logAdminActivity(supabaseAdmin, {
          actor: auth.admin,
          action: 'delete_challenge',
          summary: `قام ${formatActorPhrase(auth.admin)} بحذف سؤال من قسم ${typeLabel}: «${label}»`,
          targetType: 'challenge',
          targetId: id,
          targetName: label,
        });
        return res.status(200).json({ message: 'Challenge deleted successfully' })
      } catch (error: any) {
        console.error('Delete Challenge API Crash:', {
          id,
          message: error.message,
          stack: error.stack
        })
        return res.status(500).json({ 
          message: 'Failed to delete challenge',
          error: error.message 
        })
      }
    }

    return res.status(405).json({ message: 'Method not allowed' })
  }

  // Public GET
  if (req.method === 'GET') {
    const { type, limit, excludeIds, category } = req.query
    
    // Parse parameters robustly
    const effectiveType = Array.isArray(type) ? type[0] : (type as string)
    const rawLimit = Array.isArray(limit) ? limit[0] : (limit as string)
    const take = rawLimit ? parseInt(rawLimit) : undefined
    const effectiveCategory = Array.isArray(category) ? category[0] : (category as string)

    let excluded: number[] = []
    if (excludeIds) {
      const rawExclude = Array.isArray(excludeIds) ? excludeIds[0] : (excludeIds as string)
      excluded = rawExclude.split(',').map(id => parseInt(id.trim())).filter(id => !isNaN(id))
    }

    try {
      // Check system settings for hidden challenge types
      let hiddenTypes: string[] = [];
      let hideAudio = false;
      try {
        const { data: setting } = await supabaseAdmin.from('system_settings').select('*').eq('id', 1).maybeSingle();
        if (setting?.hideAudioChallenge) hiddenTypes.push('AUDIO');
        hideAudio = Boolean(setting?.hideAudioChallenge ?? setting?.hide_audio_challenge);
        if (setting?.hideCompletionChallenge) hiddenTypes.push('COMPLETION');
        if (setting?.hideSurahChallenge) hiddenTypes.push('SURAH');
      } catch (e) {
        // Fallback silently if table not ready
      }

      // Asking for the audio questions starts an audio session. The list without a type keeps its
      // STANDARD rows: older versions of the app build the surah challenge from them too.
      if (hideAudio && isAudioType(effectiveType)) {
        return res.status(403).json(AUDIO_HIDDEN);
      }

      let query = supabaseAdmin.from('challenges').select('*');
      
      if (effectiveType) {
        query = query.eq('type', effectiveType);
      } else if (hiddenTypes.length > 0) {
        // Exclude hidden types
        query = query.not('type', 'in', `(${hiddenTypes.map(t => `"${t}"`).join(',')})`);
      }

      if (excluded.length > 0) {
        query = query.not('id', 'in', `(${excluded.join(',')})`);
      }

      if (effectiveCategory) {
        query = query.eq('category', effectiveCategory);
      }

      query = query.order('id', { ascending: false });

      if (take) {
        query = query.limit(take);
      }

      const { data: challenges, error } = await query;
      if (error) throw error;
      
      const mapped = mapChallenges(challenges || []);
      return res.status(200).json(mapped)
    } catch (error: any) {
      console.error('Fetch Challenges API Crash:', {
        type: effectiveType,
        limit: take,
        category: effectiveCategory,
        message: error.message,
        stack: error.stack
      })
      return res.status(500).json({ 
        message: 'Failed to fetch challenges',
        error: error.message 
      })
    }
  }

  // Protected POST (Admin Only)
  if (req.method === 'POST') {
    // Admin token checked against the admins table (not revoked, current token_version).
    const auth = await authenticateAdminRequest(req);
    if (!auth.ok) {
      return res.status(401).json({ message: 'Unauthorized' })
    }

    // Many questions of one section at once: the good ones are saved, the others come back with why
    if (req.body?.import !== undefined) {
      const section = req.body.type === 'SURAH' ? 'SURAH' : 'COMPLETION';
      if (!mayChange(auth.admin, 'add', { type: section })) return res.status(403).json({ message: NOT_ALLOWED })
      // The pasted import is the founder's alone; the suggestions of the mushaf (SURAH) follow the permission
      if (section === 'COMPLETION' && auth.admin.role !== 'FOUNDER') return res.status(403).json({ message: NOT_ALLOWED })
      const questions = req.body.import;
      if (!Array.isArray(questions) || !questions.length) return res.status(400).json({ message: 'لا توجد أسئلة للحفظ' })
      if (questions.length > MAX_IMPORT) return res.status(400).json({ message: `الحد ${MAX_IMPORT} سؤالاً في المرة` })
      try {
        const results = await (section === 'SURAH' ? importSurah : importCompletion)(supabaseAdmin, questions);
        const saved = results.filter((r) => r.saved);
        if (saved.length) {
          await logAdminActivity(supabaseAdmin, {
            actor: auth.admin,
            action: 'import_challenges',
            summary: `قام ${formatActorPhrase(auth.admin)} باستيراد أسئلة في قسم ${challengeTypeArabic(section)}، عددها ${saved.length}`,
            targetType: 'challenge',
            details: { ids: saved.map((r) => r.id) },
          });
        }
        return res.status(200).json({ results })
      } catch (error: any) {
        console.error('Import Challenges API Crash:', { message: error.message, stack: error.stack })
        return res.status(500).json({ message: 'تعذر حفظ الأسئلة الآن' })
      }
    }

    const { keyword, verses, category, level, type, audioUrl, options, correctText, surah: bodySurah, juz: bodyJuz } = req.body

    if (!mayChange(auth.admin, 'add', { type })) return res.status(403).json({ message: NOT_ALLOWED })

    // Use explicit surah and juz when supplied, falling back to verses[0]
    const { surah, juz } = resolveSurahAndJuz(bodySurah, bodyJuz, verses);
    const place = type === 'COMPLETION' ? readVersePlace(req.body, surah) : { columns: {} };
    if ('refused' in place) return res.status(400).json({ message: place.refused })
    const problem = type === 'COMPLETION' ? optionsProblem(options, correctText) : null;
    if (problem) return res.status(400).json({ message: problem })

    try {
      const { data: challenge, error } = await saveWithPlace({
        keyword: keyword || '',
        verses: verses || [],
        category: category || '',
        level: level || '',
        type: type || 'STANDARD',
        audioUrl: audioUrl || null,
        options: options || null,
        correctText: correctText || null,
        juz,
        surah
      }, place.columns, (row) => supabaseAdmin
        .from('challenges')
        .insert(row)
        .select()
        .single());

      if (isTakenStart(error)) return res.status(409).json(await takenStart(supabaseAdmin, keyword || ''))
      if (error) throw error;
      const typeLabel = challengeTypeArabic(challenge?.type || type);
      const label = String(challenge?.keyword || keyword || surah || `#${challenge?.id}`).slice(0, 60);
      await logAdminActivity(supabaseAdmin, {
        actor: auth.admin,
        action: 'create_challenge',
        summary: `قام ${formatActorPhrase(auth.admin)} بإضافة سؤال جديد في قسم ${typeLabel}: «${label}»`,
        targetType: 'challenge',
        targetId: challenge?.id,
        targetName: label,
      });
      return res.status(201).json(challenge)
    } catch (error: any) {
      console.error('Create Challenge API Crash:', {
        body: req.body,
        message: error.message,
        stack: error.stack
      })
      return res.status(500).json({ 
        message: 'Failed to create challenge',
        error: error.message 
      })
    }
  }

  return res.status(405).json({ message: 'Method not allowed' })
}
