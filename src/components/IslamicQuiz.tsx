import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, RotateCcw, ChevronLeft, CheckCircle2, XCircle, Award, BookOpen, Lock, Play, ChevronRight, Eye, ExternalLink, ArrowRight, Loader2, WifiOff, Cloud, Sprout, Zap, Flame } from 'lucide-react';
import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBadge, HubBackButton, HubRowAction } from './hub/HubList';
import { quizQuestions } from '../data/quizQuestionsData';
import { islamicCategoriesData, islamicCategoriesList, CategoryQuestion } from '../data/islamicCategories';
import CertificateGenerator from './CertificateGenerator';
import { recordMilestoneAnswer } from '../services/milestoneProgressService';
import { supabase } from '../services/supabase';
import { isOnline, enqueueSyncItem, syncOfflineData } from '../services/offlineSyncManager';

const getStorageKey = (category: string | null) => `quran_quiz_progress_${category || 'general'}`;

const IslamicQuiz: React.FC<{
  onBack?: () => void,
  onWin?: () => void,
  onShowCertificate?: (category: 'seerah' | 'general') => void,
  claimedCategories?: string[]
}> = ({ onBack, onWin, onShowCertificate, claimedCategories = [] }) => {
  const [gameStatus, setGameStatus] = useState<'categories' | 'difficulty' | 'levels' | 'playing' | 'result' | 'review'>('categories');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedLevelNum, setSelectedLevelNum] = useState<1 | 2 | 3>(1);
  const [questions, setQuestions] = useState<CategoryQuestion[]>([]);
  const [difficulty, setDifficulty] = useState<'easy' | 'hard' | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<number>(1);
  const [unlockedLevels, setUnlockedLevels] = useState<{ easy: number; hard: number }>({ easy: 1, hard: 1 });
  const [completedTopics, setCompletedTopics] = useState<Record<number, number[]>>({ 1: [], 2: [], 3: [] });
  const [currentIndex, setCurrentIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [showCertificate, setShowCertificate] = useState(false);
  const [isSavingProgress, setIsSavingProgress] = useState(false);
  const [certSaveSuccess, setCertSaveSuccess] = useState<boolean>(false);
  const [certSaveError, setCertSaveError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // مستمع لتحديث إشعار المزامنة عند عودة الاتصال ومزامنة البيانات المعلقة
  useEffect(() => {
    const handleSyncComplete = (e: any) => {
      const count = e?.detail?.syncedCount;
      if (count && count > 0) {
        setSyncNotice('تمت مزامنة النتائج والشهادات بنجاح مع الخادم ☁️✅');
        setTimeout(() => setSyncNotice(null), 5000);
      }
    };
    window.addEventListener('offline_sync_completed', handleSyncComplete);
    return () => window.removeEventListener('offline_sync_completed', handleSyncComplete);
  }, []);

  // Check if selected category is one of the new Islamic categories from IslamicQuizAPI
  const isCustomCategory = !!(selectedCategory && selectedCategory in islamicCategoriesData);
  const customCatData = isCustomCategory ? islamicCategoriesData[selectedCategory!] : null;
  const isSeerah = selectedCategory === 'seerah';
  const isGeneral = selectedCategory === 'general';

  // Total topics/groups for selected category
  const totalGroups = isCustomCategory && customCatData
    ? customCatData.topics.length
    : (isSeerah ? 3 : 5);

  const isCertAlreadySaved = (category: string) => {
    try {
      const savedCerts = JSON.parse(localStorage.getItem('quran_user_certificates') || '[]');
      return savedCerts.some((c: any) => c.category === category);
    } catch {
      return false;
    }
  };

  const saveGroupProgressToDB = async (
    cat: string,
    groupNum: number,
    correct: number,
    wrong: number,
    levelNum: number = 1
  ) => {
    // 1. التخزين المحلي لدرجات المجموعات
    try {
      const scoreKey = `quran_group_scores_${cat}`;
      const existing = JSON.parse(localStorage.getItem(scoreKey) || '{}');
      existing[groupNum] = { correct, wrong };
      localStorage.setItem(scoreKey, JSON.stringify(existing));
    } catch (_) {}

    // 2. إرسال طلب الحفظ (Upsert) إلى جدول challenge_progress في Supabase أو وضعه في طابور الأوفلاين
    const pUnique = localStorage.getItem('quran_unique_player_id');
    const pUser = localStorage.getItem('quran_player_username');
    const pName = localStorage.getItem('quran_player_name');
    const pId = localStorage.getItem('quran_player_id');
    const canonicalUserId = pUnique || (pId && /^\d+$/.test(pId) ? pId : null) || pUser || pName;

    if (!canonicalUserId) return;

    const progressPayload = {
      user_id: canonicalUserId,
      category: cat,
      group_num: groupNum,
      level_num: levelNum,
      correct_answers: correct,
      wrong_answers: wrong,
      is_passed: true,
      updated_at: new Date().toISOString()
    };

    // التحقق من حالة الاتصال (Offline Sync Queue)
    if (!isOnline()) {
      enqueueSyncItem('GROUP_PROGRESS', progressPayload);
      setSyncNotice('تم حفظ النتيجة محلياً وستتم مزامنتها عند عودة الاتصال');
      return;
    }

    try {
      const { error } = await supabase.from('challenge_progress').upsert(progressPayload, {
        onConflict: 'user_id,category,group_num,level_num'
      });
      if (error) {
        console.warn('[IslamicQuiz] challenge_progress upsert error, queueing offline:', error);
        enqueueSyncItem('GROUP_PROGRESS', progressPayload);
        setSyncNotice('تم حفظ النتيجة محلياً وستتم مزامنتها عند عودة الاتصال');
      } else {
        setSyncNotice(null);
      }
    } catch (err) {
      console.warn('[IslamicQuiz] Network failure, queueing offline:', err);
      enqueueSyncItem('GROUP_PROGRESS', progressPayload);
      setSyncNotice('تم حفظ النتيجة محلياً وستتم مزامنتها عند عودة الاتصال');
    }
  };

  const handleSaveChallengeCompletion = async (
    categoryToSave: string,
    realScore: string = '100%',
    totalCorrect: number = 0,
    totalQuestions: number = 0
  ): Promise<boolean> => {
    setIsSavingProgress(true);
    setCertSaveError(null);

    const pUnique = localStorage.getItem('quran_unique_player_id');
    const pUser = localStorage.getItem('quran_player_username');
    const pName = localStorage.getItem('quran_player_name');
    const pId = localStorage.getItem('quran_player_id');
    const canonicalUserId = pUnique || (pId && /^\d+$/.test(pId) ? pId : null) || pUser || pName;

    const serialNum = `${parseInt(realScore) || 100}-${pId || 'USR'}`;
    const certPayload = {
      user_id: canonicalUserId || 'local_user',
      category: categoryToSave,
      title: categoryToSave === 'seerah' ? 'ختم مسابقة السيرة النبوية الشريفة' : 'ختم مسابقة الفقه والمعلومات الإسلامية',
      score: realScore,
      total_correct: totalCorrect,
      total_questions: totalQuestions,
      serial: `MTN-${categoryToSave.toUpperCase()}-${serialNum}`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const updateData: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };
    if (categoryToSave === 'seerah') updateData.seerahCompleted = true;
    if (categoryToSave === 'general') updateData.generalCompleted = true;

    const playerIdFilter = [
      pUnique ? `uniquePlayerId.eq.${pUnique}` : null,
      pUser ? `username.eq.${pUser}` : null,
      pName ? `name.eq.${pName}` : null,
      (pId && /^\d+$/.test(pId)) ? `id.eq.${pId}` : null
    ].filter(Boolean).join(',');

    const storeCertificateLocally = () => {
      const savedCerts = JSON.parse(localStorage.getItem('quran_user_certificates') || '[]');
      const existingIdx = savedCerts.findIndex((c: any) => c.category === categoryToSave);
      const certItem = {
        category: categoryToSave,
        date: new Date().toLocaleDateString('ar-SA'),
        name: pName || 'البطل القرآني',
        score: realScore,
        totalCorrect,
        totalQuestions
      };
      if (existingIdx >= 0) {
        savedCerts[existingIdx] = { ...savedCerts[existingIdx], ...certItem };
      } else {
        savedCerts.push(certItem);
      }
      localStorage.setItem('quran_user_certificates', JSON.stringify(savedCerts));
      window.dispatchEvent(new CustomEvent('milestones_updated'));
      window.dispatchEvent(new CustomEvent('quran_certificates_updated'));
    };

    // في حالة انقطاع الإنترنت: الإدراج في طابور الأوفلاين مباشرة
    if (!isOnline()) {
      enqueueSyncItem('CERTIFICATE', {
        certificate: certPayload,
        playerUpdate: updateData,
        playerIdFilter: playerIdFilter || undefined
      });
      storeCertificateLocally();
      setCertSaveSuccess(true);
      setSyncNotice('تم حفظ النتيجة محلياً وستتم مزامنتها عند عودة الاتصال');
      setIsSavingProgress(false);
      return true;
    }

    let writeSucceeded = false;
    let writeError: any = null;

    try {
      if (pUnique || pUser || pName || pId) {
        let q = supabase.from('players').update(updateData);
        if (pUnique) q = q.eq('uniquePlayerId', pUnique);
        else if (pUser) q = q.eq('username', pUser);
        else if (pName) q = q.eq('name', pName);
        else if (pId && /^\d+$/.test(pId)) q = q.eq('id', Number(pId));

        const { data, error } = await q.select('id, seerahCompleted, generalCompleted');
        if (error) {
          writeError = error;
          console.error('[IslamicQuiz] Supabase save error:', error);
        } else if (data && data.length > 0) {
          writeSucceeded = true;
        } else if (playerIdFilter) {
          const fallbackRes = await supabase.from('players').update(updateData).or(playerIdFilter).select('id');
          if (!fallbackRes.error && fallbackRes.data && fallbackRes.data.length > 0) {
            writeSucceeded = true;
          } else {
            writeError = fallbackRes.error || new Error('Player row not found in database');
          }
        }
      } else {
        // Guest user without account in database
        writeSucceeded = true;
      }

      // حفظ النسبة المئوية الحقيقية في جدول الشهادات (certificates) في Supabase
      if (canonicalUserId) {
        try {
          const { error: certErr } = await supabase.from('certificates').upsert(certPayload, { onConflict: 'user_id,category' });
          if (certErr) console.warn('[IslamicQuiz] certificates table upsert notice:', certErr);
        } catch (certErr) {
          console.warn('[IslamicQuiz] certificates table upsert error:', certErr);
        }
      }

      if (writeSucceeded) {
        storeCertificateLocally();
        setCertSaveSuccess(true);
        setSyncNotice(null);
        return true;
      } else {
        // إذا فشل الاتصال بقاعدة البيانات، الحفظ في طابور الأوفلاين
        enqueueSyncItem('CERTIFICATE', {
          certificate: certPayload,
          playerUpdate: updateData,
          playerIdFilter: playerIdFilter || undefined
        });
        storeCertificateLocally();
        setCertSaveSuccess(true);
        setSyncNotice('تم حفظ النتيجة محلياً وستتم مزامنتها عند عودة الاتصال');
        return true;
      }
    } catch (e: any) {
      console.warn('[IslamicQuiz] Network error saving certificate, enqueued offline:', e);
      enqueueSyncItem('CERTIFICATE', {
        certificate: certPayload,
        playerUpdate: updateData,
        playerIdFilter: playerIdFilter || undefined
      });
      storeCertificateLocally();
      setCertSaveSuccess(true);
      setSyncNotice('تم حفظ النتيجة محلياً وستتم مزامنتها عند عودة الاتصال');
      return true;
    } finally {
      setIsSavingProgress(false);

      // Secondary background push to API if reachable
      if (pName || pUser) {
        try {
          fetch('/api/player-score', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: pName,
              username: pUser,
              seerahCompleted: categoryToSave === 'seerah' ? true : undefined,
              generalCompleted: categoryToSave === 'general' ? true : undefined
            })
          }).catch(() => {});
        } catch (_) {}
      }
    }
  };

  // Load progress when category changes
  useEffect(() => {
    if (!selectedCategory) return;

    let initialLevels = { easy: 1, hard: 1 };

    if (isCustomCategory) {
      const key = `quran_quiz_topics_${selectedCategory}`;
      const saved = localStorage.getItem(key);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setCompletedTopics({
            1: Array.isArray(parsed[1]) ? parsed[1] : [],
            2: Array.isArray(parsed[2]) ? parsed[2] : [],
            3: Array.isArray(parsed[3]) ? parsed[3] : [],
          });
        } catch {
          setCompletedTopics({ 1: [], 2: [], 3: [] });
        }
      } else {
        setCompletedTopics({ 1: [], 2: [], 3: [] });
      }
    } else {
      const key = getStorageKey(selectedCategory);
      const saved = localStorage.getItem(key);

      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.easy && parsed.hard) {
            initialLevels = parsed;
            setUnlockedLevels(parsed);
          }
        } catch {
          setUnlockedLevels({ easy: 1, hard: 1 });
        }
      } else {
        setUnlockedLevels({ easy: 1, hard: 1 });
      }

      // Check local certificates for completed status
      try {
        const rawCerts = localStorage.getItem('quran_user_certificates');
        if (rawCerts) {
          const certs = JSON.parse(rawCerts);
          if (Array.isArray(certs)) {
            if (isSeerah && certs.some((c: any) => c.category === 'seerah')) {
              initialLevels = { ...initialLevels, easy: Math.max(initialLevels.easy || 1, 4) };
              setUnlockedLevels(initialLevels);
            }
            if (isGeneral && certs.some((c: any) => c.category === 'general')) {
              initialLevels = { ...initialLevels, easy: Math.max(initialLevels.easy || 1, 6), hard: Math.max(initialLevels.hard || 1, 6) };
              setUnlockedLevels(initialLevels);
            }
          }
        }
      } catch (_) {}

      // Check local correct answers count (fallback calculation for group unlocks: 20 per group)
      try {
        const answersKey = isSeerah ? 'quran_correct_answers_seerah' : (isGeneral ? 'quran_correct_answers_figh' : null);
        if (answersKey) {
          const rawAnswers = localStorage.getItem(answersKey);
          if (rawAnswers) {
            const count = (JSON.parse(rawAnswers) || []).length;
            if (isSeerah) {
              const unlockedByAnswers = count >= 60 ? 4 : (count >= 40 ? 3 : (count >= 20 ? 2 : 1));
              if (unlockedByAnswers > (initialLevels.easy || 1)) {
                initialLevels = { ...initialLevels, easy: unlockedByAnswers };
                setUnlockedLevels(initialLevels);
              }
            } else if (isGeneral) {
              const unlockedByAnswers = count >= 100 ? 6 : (count >= 80 ? 5 : (count >= 60 ? 4 : (count >= 40 ? 3 : (count >= 20 ? 2 : 1))));
              if (unlockedByAnswers > (initialLevels.easy || 1)) {
                initialLevels = { ...initialLevels, easy: unlockedByAnswers, hard: unlockedByAnswers };
                setUnlockedLevels(initialLevels);
              }
            }
          }
        }
      } catch (_) {}
    }

    // Authoritative live synchronization with Supabase (players table)
    const fetchUserChallengeProgress = async () => {
      const pUnique = localStorage.getItem('quran_unique_player_id');
      const pUser = localStorage.getItem('quran_player_username');
      const pName = localStorage.getItem('quran_player_name');
      const pId = localStorage.getItem('quran_player_id');

      if (!pUnique && !pUser && !pName && !pId) return;

      try {
        const orFilter = [
          pUnique ? `uniquePlayerId.eq.${pUnique}` : null,
          pUser ? `username.eq.${pUser}` : null,
          pName ? `name.eq.${pName}` : null,
          (pId && /^\d+$/.test(pId)) ? `id.eq.${pId}` : null
        ].filter(Boolean).join(',');

        if (orFilter) {
          const { data: dbPlayer, error } = await supabase
            .from('players')
            .select('id, seerahCompleted, generalCompleted, activeFrame, completedChallengeIds')
            .or(orFilter)
            .limit(1)
            .maybeSingle();

          if (!error && dbPlayer) {
            if (isSeerah && (dbPlayer.seerahCompleted || dbPlayer.activeFrame === 'seerah')) {
              setUnlockedLevels(prev => {
                const next = { ...prev, easy: Math.max(prev.easy || 1, 4) };
                localStorage.setItem(getStorageKey('seerah'), JSON.stringify(next));
                return next;
              });
            } else if (isGeneral && (dbPlayer.generalCompleted || dbPlayer.activeFrame === 'general')) {
              setUnlockedLevels(prev => {
                const next = { ...prev, easy: Math.max(prev.easy || 1, 6), hard: Math.max(prev.hard || 1, 6) };
                localStorage.setItem(getStorageKey('general'), JSON.stringify(next));
                return next;
              });
            }
          }
        }

        // استعادة تقدم المجموعات من جدول challenge_progress في Supabase
        const canonicalUserId = pUnique || (pId && /^\d+$/.test(pId) ? pId : null) || pUser || pName;
        if (canonicalUserId && selectedCategory) {
          try {
            const { data: progressRows } = await supabase
              .from('challenge_progress')
              .select('group_num, correct_answers, wrong_answers, is_passed')
              .eq('user_id', canonicalUserId)
              .eq('category', selectedCategory);

            if (progressRows && progressRows.length > 0) {
              const scoreKey = `quran_group_scores_${selectedCategory}`;
              let existing: Record<number, { correct: number, wrong: number }> = {};
              try {
                existing = JSON.parse(localStorage.getItem(scoreKey) || '{}');
              } catch (_) {}

              let maxPassedGroup = 0;
              for (const row of progressRows) {
                if (row.is_passed) {
                  existing[row.group_num] = {
                    correct: row.correct_answers ?? 12,
                    wrong: row.wrong_answers ?? 0
                  };
                  if (row.group_num > maxPassedGroup) {
                    maxPassedGroup = row.group_num;
                  }
                }
              }
              localStorage.setItem(scoreKey, JSON.stringify(existing));

              if (maxPassedGroup > 0) {
                const nextGroupToUnlock = maxPassedGroup + 1;
                setUnlockedLevels(prev => {
                  const next = {
                    ...prev,
                    easy: Math.max(prev.easy || 1, nextGroupToUnlock),
                    ...(isGeneral ? { hard: Math.max(prev.hard || 1, nextGroupToUnlock) } : {})
                  };
                  localStorage.setItem(getStorageKey(selectedCategory), JSON.stringify(next));
                  return next;
                });
              }
            }
          } catch (progressErr) {
            console.warn('[IslamicQuiz] Could not query user_challenge_progress:', progressErr);
          }
        }
      } catch (err) {
        console.warn('[IslamicQuiz] Could not restore progress from Supabase:', err);
      }
    };

    fetchUserChallengeProgress();
  }, [selectedCategory, isCustomCategory, isSeerah, isGeneral]);

  // Sync state to storage helper
  const syncProgress = (newProgress: { easy: number, hard: number }) => {
    if (!selectedCategory) return;
    localStorage.setItem(getStorageKey(selectedCategory), JSON.stringify(newProgress));

    const pUnique = localStorage.getItem('quran_unique_player_id');
    const pUser = localStorage.getItem('quran_player_username');
    const pName = localStorage.getItem('quran_player_name');
    const pId = localStorage.getItem('quran_player_id');

    if (pUnique || pUser || pName || pId) {
      try {
        const updateData: Record<string, any> = { updatedAt: new Date().toISOString() };
        if (isSeerah && newProgress.easy > 3) updateData.seerahCompleted = true;
        if (isGeneral && newProgress.easy > 5) updateData.generalCompleted = true;

        if (Object.keys(updateData).length > 1) {
          let q = supabase.from('players').update(updateData);
          if (pUnique) q = q.eq('uniquePlayerId', pUnique);
          else if (pUser) q = q.eq('username', pUser);
          else if (pName) q = q.eq('name', pName);
          else if (pId && /^\d+$/.test(pId)) q = q.eq('id', Number(pId));
          q.then(() => {}, () => {});
        }
      } catch (_) {}
    }
  };

  const syncCustomTopics = (newTopics: Record<number, number[]>) => {
    if (!selectedCategory) return;
    localStorage.setItem(`quran_quiz_topics_${selectedCategory}`, JSON.stringify(newTopics));
  };

  // Level unlock conditions for custom categories:
  // Level 1: Always unlocked
  // Level 2: Unlocked only if ALL topics in Level 1 are completed
  // Level 3: Unlocked only if ALL topics in Level 2 are completed
  const isLvl1Completed = isCustomCategory && (completedTopics[1]?.length || 0) >= totalGroups;
  const isLvl2Completed = isCustomCategory && (completedTopics[2]?.length || 0) >= totalGroups;
  const isLvl3Completed = isCustomCategory && (completedTopics[3]?.length || 0) >= totalGroups;

  const isLevelUnlocked = (lvl: 1 | 2 | 3): boolean => {
    if (lvl === 1) return true;
    if (lvl === 2) return isLvl1Completed;
    if (lvl === 3) return isLvl2Completed;
    return false;
  };

  const handleDifficultySelect = (selectedLevel: 'easy' | 'hard') => {
    setDifficulty(selectedLevel);
    setGameStatus('levels');
  };

  const handleCustomLevelSelect = (levelNum: 1 | 2 | 3) => {
    if (!isLevelUnlocked(levelNum)) return;
    setSelectedLevelNum(levelNum);
    setGameStatus('levels');
  };

  const getGroupQuestions = (groupNum: number): CategoryQuestion[] => {
    if (selectedCategory === 'general') {
      if (!difficulty) return [];
      const allFiltered = quizQuestions.filter(q => (q.category || 'general') === 'general' && q.difficulty === difficulty);
      return allFiltered.slice((groupNum - 1) * 20, groupNum * 20);
    } else if (selectedCategory === 'seerah') {
      const allFiltered = quizQuestions.filter(q => q.category === 'seerah');
      return allFiltered.slice((groupNum - 1) * 20, groupNum * 20);
    } else if (isCustomCategory && customCatData) {
      const topic = customCatData.topics[groupNum - 1];
      if (topic && topic.levels && topic.levels[selectedLevelNum]) {
        return topic.levels[selectedLevelNum];
      }
    }
    return [];
  };

  const getGroupName = (groupNum: number): string => {
    if (isCustomCategory && customCatData) {
      const topic = customCatData.topics[groupNum - 1];
      return topic ? topic.name : `الموضوع ${groupNum}`;
    }
    return `المجموعة ${groupNum}`;
  };

  // For General & Seerah linear progression
  const generalProgress = isSeerah ? unlockedLevels.easy : (difficulty ? unlockedLevels[difficulty] : 1);

  const handleStartGroup = (groupNum: number) => {
    if (!isCustomCategory) {
      if (groupNum < generalProgress) {
        handleReviewGroup(groupNum);
        return;
      }
    }

    const groupQuestions = getGroupQuestions(groupNum);
    if (groupQuestions.length === 0) return;

    setQuestions(groupQuestions);
    setSelectedGroup(groupNum);
    setGameStatus('playing');
    setCurrentIndex(0);
    setScore(0);
    setSelectedAnswer(null);
  };

  const handleReviewGroup = (groupNum: number) => {
    const groupQuestions = getGroupQuestions(groupNum);
    if (groupQuestions.length === 0) return;

    setQuestions(groupQuestions);
    setSelectedGroup(groupNum);
    setGameStatus('review');
  };

  const handleAnswerSelect = (option: string) => {
    if (selectedAnswer || isAnimating) return;

    setSelectedAnswer(option);
    const isCorrect = option === questions[currentIndex].answer;
    if (isCorrect) {
      setScore(prev => prev + 1);
      if (selectedCategory) {
        recordMilestoneAnswer({
          category: selectedCategory,
          questionId: questions[currentIndex]?.id || `${selectedCategory}_${currentIndex}`,
          isCorrect: true
        });
      }
    }

    setIsAnimating(true);
    setTimeout(async () => {
      const isLastQuestion = currentIndex >= questions.length - 1;

      if (!isLastQuestion) {
        setCurrentIndex(prev => prev + 1);
        setSelectedAnswer(null);
        setIsAnimating(false);
      } else {
        const finalScore = isCorrect ? score + 1 : score;
        const isPassed = finalScore >= 12;
        const correctAnswers = finalScore;
        const wrongAnswers = Math.max(0, 20 - finalScore);

        // شرط 2: إذا كان عدد الإجابات الصحيحة أقل من 12: لا تقم بإرسال أي طلب (No API Call) لحفظ النتيجة في Supabase.
        // فقط اعرض للمستخدم أنه رسب وعليه إعادة المحاولة.
        if (!isPassed) {
          setGameStatus('result');
          setIsAnimating(false);
          return;
        }

        // شرط 2: إذا كان عدد الإجابات الصحيحة 12 فما فوق: قم بإرسال طلب الحفظ (Upsert) إلى Supabase،
        // وتخزين الـ correct_answers والـ wrong_answers الخاصة بهذه المجموعة تحديداً
        await saveGroupProgressToDB(
          selectedCategory,
          selectedGroup,
          correctAnswers,
          wrongAnswers,
          isCustomCategory ? selectedLevelNum : (difficulty === 'hard' ? 2 : 1)
        );

        if (isCustomCategory) {
          const currentList = completedTopics[selectedLevelNum] || [];
          if (!currentList.includes(selectedGroup)) {
            const updatedList = [...currentList, selectedGroup];
            const updatedTopics = {
              ...completedTopics,
              [selectedLevelNum]: updatedList
            };
            setCompletedTopics(updatedTopics);
            syncCustomTopics(updatedTopics);
          }
          if (onWin) onWin();
        } else if (isGeneral || isSeerah) {
          const progressKey = isSeerah ? 'easy' : (difficulty as 'easy' | 'hard');
          const maxGroups = isSeerah ? 3 : 5;
          const currentMaxUnlocked = unlockedLevels[progressKey] || 1;

          if (selectedGroup === maxGroups) {
            const updatedProgress = {
              ...unlockedLevels,
              [progressKey]: maxGroups + 1
            };
            setUnlockedLevels(updatedProgress);
            syncProgress(updatedProgress);

            // شرط 3: حساب النسبة المئوية الحقيقية للشهادة بجمع correct_answers من كافة المجموعات
            const scoreKey = `quran_group_scores_${selectedCategory}`;
            let savedScores: Record<number, { correct: number, wrong: number }> = {};
            try {
              savedScores = JSON.parse(localStorage.getItem(scoreKey) || '{}');
            } catch (_) {}
            savedScores[selectedGroup] = { correct: correctAnswers, wrong: wrongAnswers };

            let totalCorrectAnswers = 0;
            for (let g = 1; g <= maxGroups; g++) {
              if (savedScores[g]?.correct !== undefined) {
                totalCorrectAnswers += savedScores[g].correct;
              } else {
                totalCorrectAnswers += (g === selectedGroup ? correctAnswers : 12);
              }
            }
            const totalQuestions = maxGroups * 20;
            const realPercentage = Math.min(100, Math.round((totalCorrectAnswers / totalQuestions) * 100));
            const realScoreStr = `${realPercentage}%`;

            // Await rigorous Supabase upsert/update and verify before unlocking certificate
            const certCategory = isSeerah ? 'seerah' : 'general';
            await handleSaveChallengeCompletion(certCategory, realScoreStr, totalCorrectAnswers, totalQuestions);
          } else if (selectedGroup === currentMaxUnlocked && currentMaxUnlocked < maxGroups) {
            const updatedProgress = {
              ...unlockedLevels,
              [progressKey]: currentMaxUnlocked + 1
            };
            setUnlockedLevels(updatedProgress);
            syncProgress(updatedProgress);
          }
          if (onWin) onWin();
        }

        setGameStatus('result');
        setIsAnimating(false);
      }
    }, 1500);
  };

  // 1. Categories Selection Screen
  if (gameStatus === 'categories') {
    return (
      <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} dir="rtl">
        <HubScreen>
          {onBack && (
            <div className="mb-3">
              <HubBackButton label="العودة للتحديات" onClick={onBack} />
            </div>
          )}
          <HubHeader
            title="تحدي معلومات إسلامية"
            sub="حدد المجال الإسلامي الذي تود التنافس واختبار معلوماتك فيه"
          />

          <HubGroupLabel>أقسام المسابقة</HubGroupLabel>
          <HubGroup>
            {islamicCategoriesList.map((cat) => (
              <HubRow
                key={cat.id}
                id={`quiz-cat-${cat.id}`}
                icon={<img src={cat.icon} alt="" className="w-7 h-7 object-contain" />}
                bg="#faf8f2"
                color="#065f46"
                title={cat.title}
                sub={cat.type === 'custom' ? `${cat.topicsCount} موضوعاً • 3 مستويات` : (cat.id === 'seerah' ? '3 مجموعات • 60 سؤالاً' : '5 مجموعات • 100 سؤال')}
                badge={claimedCategories.includes(cat.id) ? <HubBadge><Award className="w-3 h-3" />وسام</HubBadge> : undefined}
                onClick={() => {
                  setSelectedCategory(cat.id);
                  if (cat.id === 'seerah') {
                    setGameStatus('levels');
                  } else {
                    setGameStatus('difficulty');
                  }
                }}
              />
            ))}
          </HubGroup>

          {/* DEV TOOL: Only visible for Super Admin for testing */}
          {localStorage.getItem('is_super_admin') === 'true' && (
            <div className="mt-6 text-center">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('seerah');
                  setShowCertificate(true);
                }}
                className="px-4 py-2 bg-[#fef3c7] text-[#92400e] rounded-xl text-[11px] font-medium opacity-70 hover:opacity-100 transition-all"
              >
                زر المطور: تجربة الشهادة
              </button>
            </div>
          )}
        </HubScreen>

        {/* Certificate Generator Modal Component for Testing */}
        <AnimatePresence>
          {showCertificate && (
            <CertificateGenerator
              category={selectedCategory || 'seerah'}
              onClose={() => setShowCertificate(false)}
            />
          )}
        </AnimatePresence>
      </motion.div>
    );
  }

  // 2. Difficulty / Level Selection Screen
  if (gameStatus === 'difficulty') {
    if (isCustomCategory && customCatData) {
      const levelsInfo: Array<{
        level: 1 | 2 | 3;
        title: string;
        subtitle: string;
        icon: React.ReactNode;
        bg: string;
        color: string;
        isUnlocked: boolean;
        completedCount: number;
      }> = [
        {
          level: 1,
          title: 'المستوى الأول',
          subtitle: 'جميع الموضوعات مفتوحة • ميسر لترسيخ الأساسيات',
          icon: <Sprout className="w-5 h-5" />,
          bg: '#d1fae5',
          color: '#065f46',
          isUnlocked: true,
          completedCount: completedTopics[1]?.length || 0
        },
        {
          level: 2,
          title: 'المستوى الثاني',
          subtitle: isLvl1Completed
            ? 'متوسط لاختبار الفهم وتوسيع الحصيلة العلمية'
            : `يُفتح بعد إتمام جميع موضوعات المستوى الأول (متبقي ${totalGroups - (completedTopics[1]?.length || 0)})`,
          icon: <Zap className="w-5 h-5" />,
          bg: '#fef3c7',
          color: '#b45309',
          isUnlocked: isLvl1Completed,
          completedCount: completedTopics[2]?.length || 0
        },
        {
          level: 3,
          title: 'المستوى الثالث',
          subtitle: isLvl2Completed
            ? 'متقدم ومتعمق للمتقنين والباحثين عن التميز'
            : `يُفتح بعد إتمام جميع موضوعات المستوى الثاني (متبقي ${totalGroups - (completedTopics[2]?.length || 0)})`,
          icon: <Flame className="w-5 h-5" />,
          bg: '#ffe4e6',
          color: '#be123c',
          isUnlocked: isLvl2Completed,
          completedCount: completedTopics[3]?.length || 0
        }
      ];

      return (
        <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} dir="rtl">
          <HubScreen>
            <div className="mb-3">
              <HubBackButton label="العودة للأقسام" onClick={() => setGameStatus('categories')} />
            </div>
            <HubHeader
              title={customCatData.title}
              sub="اختر المستوى للبدء • يجب إتمام كل مستوى لفتح المستوى الذي يليه"
            />

            <HubGroupLabel>المستويات</HubGroupLabel>
            <HubGroup>
              {levelsInfo.map((lvl) => {
                const isDone = lvl.completedCount >= totalGroups;
                return (
                  <HubRow
                    key={lvl.level}
                    id={`quiz-level-${lvl.level}`}
                    icon={lvl.isUnlocked ? lvl.icon : <Lock className="w-5 h-5" />}
                    bg={lvl.isUnlocked ? lvl.bg : '#f5f5f4'}
                    color={lvl.isUnlocked ? lvl.color : '#a8a29e'}
                    title={lvl.title}
                    sub={lvl.subtitle}
                    badge={
                      !lvl.isUnlocked ? <HubBadge tone="stone">مغلق</HubBadge>
                        : isDone ? <HubBadge>مكتمل</HubBadge>
                        : <HubBadge tone="stone">{lvl.completedCount}/{totalGroups}</HubBadge>
                    }
                    dim={!lvl.isUnlocked}
                    disabled={!lvl.isUnlocked}
                    onClick={() => lvl.isUnlocked && handleCustomLevelSelect(lvl.level)}
                  />
                );
              })}
            </HubGroup>
          </HubScreen>
        </motion.div>
      );
    }

    // General difficulty
    return (
      <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} dir="rtl">
        <HubScreen>
          <div className="mb-3">
            <HubBackButton label="العودة للأقسام" onClick={() => setGameStatus('categories')} />
          </div>
          <HubHeader title="تحدي المراحل الإسلامية" sub="اختر مستوى الصعوبة لبدء رحلتك العلمية" />

          <HubGroupLabel>مستوى الصعوبة</HubGroupLabel>
          <HubGroup>
            <HubRow
              id="quiz-easy"
              icon={<Sprout className="w-5 h-5" />}
              bg="#d1fae5"
              color="#065f46"
              title="مستوى سهل"
              sub="معلومات إسلامية أساسية"
              onClick={() => handleDifficultySelect('easy')}
            />
            <HubRow
              id="quiz-hard"
              icon={<Flame className="w-5 h-5" />}
              bg="#ffe4e6"
              color="#be123c"
              title="مستوى صعب"
              sub="معلومات دقيقة وتفصيلية"
              onClick={() => handleDifficultySelect('hard')}
            />
          </HubGroup>
        </HubScreen>
      </motion.div>
    );
  }

  // 3. Topics / Levels Screen
  if (gameStatus === 'levels') {
    if (isCustomCategory && customCatData) {
      const currentCompletedList = completedTopics[selectedLevelNum] || [];
      const completedCount = currentCompletedList.length;
      const isLevelFinished = completedCount >= totalGroups;
      const levelName = selectedLevelNum === 1 ? 'المستوى الأول' : selectedLevelNum === 2 ? 'المستوى الثاني' : 'المستوى الثالث';
      const progressPercent = Math.round((completedCount / totalGroups) * 100);

      return (
        <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} dir="rtl">
          <HubScreen>
            <div className="mb-3">
              <HubBackButton label="تغيير المستوى" onClick={() => setGameStatus('difficulty')} />
            </div>
            <HubHeader
              title={customCatData.title}
              sub={`${levelName} • أتممت ${completedCount} من ${totalGroups} موضوعاً (${progressPercent}%)`}
            />
            <div className="mx-1.5 mt-3 h-1.5 bg-[#efeae0] dark:bg-obsidian-800 rounded-full overflow-hidden">
              <div className="h-full bg-[#065f46] dark:bg-holyEmerald-500 transition-all duration-500" style={{ width: `${progressPercent}%` }} />
            </div>

            {/* Level Finished Banner */}
            {isLevelFinished && (
              <div className="mt-4 p-3.5 rounded-[18px] bg-[#ecfdf5] dark:bg-obsidian-900 border-[0.5px] border-[#065f46]/25 dark:border-holyEmerald-500/30 flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-[#065f46] text-white flex items-center justify-center shrink-0">
                  <Award className="w-5 h-5" />
                </span>
                <div className="flex-1 min-w-0">
                  <b className="block text-sm font-medium text-[#1c1917] dark:text-regalGold-100">مبارك! أتممت جميع موضوعات هذا المستوى</b>
                  <span className="block text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                    {selectedLevelNum < 3
                      ? `تم فتح المستوى ${selectedLevelNum === 1 ? 'الثاني' : 'الثالث'}`
                      : 'أتممت كافة مستويات هذا القسم، بارك الله في علمك'}
                  </span>
                </div>
                {selectedLevelNum < 3 && (
                  <HubRowAction primary onClick={() => handleCustomLevelSelect((selectedLevelNum + 1) as 1 | 2 | 3)}>
                    <span>التالي</span>
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </HubRowAction>
                )}
              </div>
            )}

            <HubGroupLabel>الموضوعات</HubGroupLabel>
            <HubGroup>
              {customCatData.topics.map((topic, idx) => {
                const num = idx + 1;
                const isPassed = currentCompletedList.includes(num);

                if (isPassed) {
                  return (
                    <HubRow
                      key={num}
                      as="div"
                      id={`quiz-topic-${num}`}
                      icon={<CheckCircle2 className="w-5 h-5" />}
                      bg="#d1fae5"
                      color="#065f46"
                      title={topic.name}
                      sub="20 سؤالاً • تم الاجتياز"
                      trailing={
                        <span className="flex items-center gap-1.5 shrink-0">
                          <HubRowAction onClick={() => handleReviewGroup(num)} title="استعراض الأسئلة والإجابات">
                            <Eye className="w-3.5 h-3.5" />
                            <span>الأسئلة</span>
                          </HubRowAction>
                          <HubRowAction onClick={() => handleStartGroup(num)} title="إعادة التدريب">
                            <RotateCcw className="w-3.5 h-3.5" />
                          </HubRowAction>
                        </span>
                      }
                    />
                  );
                }

                return (
                  <HubRow
                    key={num}
                    id={`quiz-topic-${num}`}
                    icon={<span className="text-sm font-bold">{num}</span>}
                    bg="#f5f5f4"
                    color="#44403c"
                    title={topic.name}
                    sub="20 سؤالاً • اضغط للبدء"
                    onClick={() => handleStartGroup(num)}
                  />
                );
              })}
            </HubGroup>
          </HubScreen>
        </motion.div>
      );
    }

    // General and Seerah Linear System
    const isAllCompleted = generalProgress > totalGroups;
    const claimed = claimedCategories.includes(selectedCategory || 'general');

    return (
      <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} dir="rtl">
        <HubScreen>
          <div className="mb-3">
            <HubBackButton
              label={isSeerah ? 'العودة للأقسام' : 'تغيير مستوى الصعوبة'}
              onClick={() => {
                if (isSeerah) setGameStatus('categories');
                else setGameStatus('difficulty');
              }}
            />
          </div>
          <HubHeader
            title="اختر المجموعة"
            sub={`${isSeerah ? 'السيرة النبوية' : (difficulty === 'easy' ? 'مستوى سهل' : 'مستوى صعب')} • ${Math.min(generalProgress, totalGroups)} من ${totalGroups} مجموعات مفتوحة`}
          />

          {/* Certificate Reward - Only shown when all groups are passed */}
          {isAllCompleted && !claimed && (
            <button
              type="button"
              onClick={() => setShowCertificate(true)}
              className="mt-4 w-full p-3.5 rounded-[18px] bg-[#fffbeb] dark:bg-obsidian-900 border-[0.5px] border-[#f59e0b]/40 dark:border-amber-500/35 flex items-center gap-3 text-right cursor-pointer hover:bg-[#fef3c7] transition-colors"
            >
              <span className="w-10 h-10 rounded-xl bg-[#f59e0b] text-white flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </span>
              <span className="flex-1 min-w-0">
                <b className="block text-sm font-medium text-[#1c1917] dark:text-regalGold-100">مبارك الإتمام!</b>
                <span className="block text-xs text-[#92400e] dark:text-amber-300 mt-0.5">اضغط لاستلام الوسام</span>
              </span>
              <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] shrink-0" />
            </button>
          )}

          <HubGroupLabel>المجموعات</HubGroupLabel>
          <HubGroup>
            {Array.from({ length: totalGroups }).map((_, i) => {
              const num = i + 1;
              const isPassed = num < generalProgress;
              const isLocked = num > generalProgress;

              if (isPassed) {
                return (
                  <HubRow
                    key={num}
                    as="div"
                    id={`quiz-group-${num}`}
                    icon={<CheckCircle2 className="w-5 h-5" />}
                    bg="#d1fae5"
                    color="#065f46"
                    title={`المجموعة ${num}`}
                    sub="20 سؤالاً • تم الاجتياز"
                    trailing={
                      <HubRowAction onClick={() => handleReviewGroup(num)} title="استعراض الأسئلة والإجابات">
                        <Eye className="w-3.5 h-3.5" />
                        <span>الأسئلة</span>
                      </HubRowAction>
                    }
                  />
                );
              }

              if (isLocked) {
                return (
                  <HubRow
                    key={num}
                    id={`quiz-group-${num}`}
                    icon={<Lock className="w-[18px] h-[18px]" />}
                    bg="#f5f5f4"
                    color="#a8a29e"
                    title={`المجموعة ${num}`}
                    sub="20 سؤالاً • تُفتح بعد اجتياز ما قبلها"
                    dim
                    disabled
                  />
                );
              }

              // Current Active Group
              return (
                <HubRow
                  key={num}
                  id={`quiz-group-${num}`}
                  icon={<Play className="w-[18px] h-[18px] fill-current" />}
                  bg="#064e3b"
                  color="#ffffff"
                  title={`المجموعة ${num}`}
                  badge={<HubBadge tone="amber">التحدي التالي</HubBadge>}
                  sub="20 سؤالاً • اضغط للبدء"
                  onClick={() => handleStartGroup(num)}
                />
              );
            })}
          </HubGroup>
        </HubScreen>

        {/* Certificate Generator Modal Component */}
        <AnimatePresence>
          {showCertificate && (
            <CertificateGenerator
              category={selectedCategory || 'general'}
              onClose={() => setShowCertificate(false)}
            />
          )}
        </AnimatePresence>
      </motion.div>
    );
  }

  // 4. Result Screen
  if (gameStatus === 'result') {
    const percentage = (score / questions.length) * 100;
    const isPassed = score >= 12;

    let message = score >= 12
      ? "أحسنت! لقد اجتزت هذا الموضوع بنجاح وتم تسجيله في إنجازاتك 🔓"
      : "للأسف، لم تصل للحد الأدنى (12 من 20). أعد المحاولة لتثبيت المعلومات واجتياز الموضوع 🔒";
    if (percentage === 100) message = "ما شاء الله! إجابة مثالية وتم اجتياز الموضوع بنجاح تام 🌟";

    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="max-w-md mx-auto bg-white rounded-[2.5rem] p-8 shadow-2xl border border-slate-100 text-center islamic-watermark overflow-hidden relative"
        dir="rtl"
      >
        <div className="relative z-10">
          {percentage >= 60 ? (
            <Trophy className="w-20 h-20 text-brand-gold mx-auto mb-6 drop-shadow-lg" />
          ) : (
            <Award className="w-20 h-20 text-emerald-500 mx-auto mb-6 drop-shadow-lg" />
          )}

          <h2 className="text-3xl font-black mb-2 text-slate-800">
            {percentage >= 60 ? 'اكتمل التحدي!' : 'انتهى الاختبار'}
          </h2>

          <div className="flex flex-wrap gap-2 justify-center mb-6">
            <span className="px-3 py-1 rounded-lg text-xs font-black bg-emerald-100 text-emerald-800">
              {isCustomCategory && customCatData ? customCatData.title : (isSeerah ? 'السيرة النبوية' : 'الأسئلة العامة')}
            </span>
            <span className="px-3 py-1 bg-slate-100 text-slate-700 rounded-lg text-xs font-black">
              {getGroupName(selectedGroup)}
            </span>
          </div>

          <div className={`text-6xl font-black mb-4 tabular-nums ${percentage >= 60 ? 'text-emerald-600' : 'text-amber-500'}`}>
            {score}/{questions.length}
          </div>
          <p className="text-base text-slate-600 font-bold mb-6 leading-relaxed">{message}</p>

          {/* تنبيه حالة الحفظ وطابور الأوفلاين */}
          {syncNotice && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center justify-center gap-2 py-3 px-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl text-xs font-bold mb-6 shadow-sm"
            >
              <WifiOff className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>{syncNotice}</span>
            </motion.div>
          )}

          <div className="flex flex-col gap-3 mt-4">
            {isPassed && selectedGroup === (isSeerah ? 3 : 5) && (
              (certSaveSuccess || isCertAlreadySaved(isSeerah ? 'seerah' : 'general')) ? (
                <button
                  onClick={() => {
                    if (onShowCertificate) {
                      onShowCertificate(isSeerah ? 'seerah' : 'general');
                    }
                  }}
                  className="flex items-center justify-center gap-2 py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-2xl font-black text-base hover:from-amber-600 hover:to-amber-700 transition-all shadow-xl shadow-amber-200"
                >
                  <Award className="w-5 h-5 text-yellow-200" />
                  <span>🎉 عرض وتحميل وسام الشهادة المعتمد</span>
                </button>
              ) : isSavingProgress ? (
                <div className="flex items-center justify-center gap-2 py-3.5 bg-amber-50 text-amber-800 rounded-2xl font-bold text-sm border border-amber-200">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                  <span>جارٍ توثيق واعتماد الشهادة في السيرفر...</span>
                </div>
              ) : (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl text-center space-y-2">
                  <p className="text-xs font-bold text-rose-700">
                    {certSaveError || 'تعذر تأكيد حفظ الشهادة في الخادم. تأكد من اتصال الإنترنت ثم أعد المحاولة.'}
                  </p>
                  <button
                    onClick={() => handleSaveChallengeCompletion(isSeerah ? 'seerah' : 'general')}
                    className="w-full py-2 px-4 bg-rose-600 text-white rounded-xl font-bold text-xs hover:bg-rose-700 transition-all flex items-center justify-center gap-1.5 shadow-md shadow-rose-200"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة محاولة توثيق الشهادة</span>
                  </button>
                </div>
              )
            )}

            {isPassed && (
              <button
                onClick={() => handleReviewGroup(selectedGroup)}
                className="flex items-center justify-center gap-2 py-3.5 bg-emerald-600 text-white rounded-2xl font-black text-base hover:bg-emerald-700 transition-all shadow-xl shadow-emerald-200"
              >
                <Eye className="w-5 h-5" />
                <span>عرض أسئلة الموضوع وإجاباتها</span>
              </button>
            )}

            {!isPassed && (
              <button
                onClick={() => handleStartGroup(selectedGroup)}
                className="flex items-center justify-center gap-2 py-3.5 bg-red-600 text-white rounded-2xl font-black text-base hover:bg-red-700 transition-all shadow-xl shadow-red-200"
              >
                <RotateCcw className="w-5 h-5" />
                <span>إعادة المحاولة الآن</span>
              </button>
            )}

            <button
              onClick={() => setGameStatus('levels')}
              className="flex items-center justify-center gap-2 py-3.5 bg-slate-100 text-slate-600 rounded-2xl font-black text-base hover:bg-slate-200 transition-all"
            >
              <span>العودة لقائمة الموضوعات</span>
            </button>
          </div>
        </div>
      </motion.div>
    );
  }

  // 5. Review Screen
  if (gameStatus === 'review') {
    const title = isCustomCategory && customCatData
      ? `${customCatData.title} (المستوى ${selectedLevelNum})`
      : (isSeerah ? 'السيرة النبوية' : `الأسئلة العامة (${difficulty === 'easy' ? 'المستوى السهل' : 'المستوى الصعب'})`);

    return (
      <div className="max-w-2xl mx-auto px-4 py-4 md:py-6" dir="rtl">
        {/* Header Bar */}
        <div className="bg-white rounded-3xl p-5 md:p-6 shadow-md border border-slate-100 mb-6 islamic-watermark">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-100 text-emerald-800">
                  {title}
                </span>
                <span className="text-xs font-black text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  تم الاجتياز ✓
                </span>
              </div>
              <h2 className="text-xl md:text-2xl font-black text-slate-800">
                مراجعة: {getGroupName(selectedGroup)}
              </h2>
              <p className="text-xs md:text-sm text-slate-400 font-bold mt-1">
                استعراض كامل لجميع الأسئلة ({questions.length} سؤالاً) مع الإجابات المعتمدة والمصادر
              </p>
            </div>

            <button
              onClick={() => setGameStatus('levels')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 font-bold text-xs md:text-sm transition-all shrink-0"
            >
              <ChevronLeft className="w-4 h-4 rotate-180" />
              <span>العودة للموضوعات</span>
            </button>
          </div>
        </div>

        {/* Questions List */}
        <div className="space-y-4">
          {questions.map((q, idx) => (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.03, 0.4) }}
              className="bg-white rounded-2xl md:rounded-3xl p-5 md:p-6 shadow-xs border border-slate-100 hover:shadow-md transition-all relative overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-black text-xs">
                  السؤال {idx + 1} من {questions.length}
                </span>
                {q.link && (
                  <a
                    href={q.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:text-emerald-800 transition-colors"
                  >
                    <span>المصدر: الدرر السنية</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              <h3 className="text-base md:text-lg font-black text-slate-800 leading-snug mb-4">
                {q.question}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {q.options.map((opt, optIdx) => {
                  const isCorrect = opt === q.answer;
                  return (
                    <div
                      key={optIdx}
                      className={`p-3 rounded-xl border-2 text-right font-bold text-xs sm:text-sm flex items-center justify-between transition-all ${
                        isCorrect
                          ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-xs'
                          : 'bg-slate-50/70 border-slate-100 text-slate-600'
                      }`}
                    >
                      <span className={isCorrect ? 'font-black text-emerald-950' : ''}>{opt}</span>
                      {isCorrect && (
                        <div className="flex items-center gap-1 shrink-0 text-emerald-600 mr-2">
                          <span className="text-[10px] font-black bg-emerald-200/60 px-1.5 py-0.5 rounded">صحيح</span>
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </motion.div>
          ))}
        </div>

        <div className="text-center mt-8 pb-8">
          <button
            onClick={() => setGameStatus('levels')}
            className="px-8 py-3.5 bg-emerald-600 text-white rounded-2xl font-black text-sm md:text-base hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-600/20 active:scale-95 flex items-center gap-2 mx-auto"
          >
            <ChevronLeft className="w-4 h-4 rotate-180" />
            <span>العودة للموضوعات</span>
          </button>
        </div>
      </div>
    );
  }

  // 6. Playing Quiz Screen
  const currentQuestion = questions[currentIndex];
  if (!currentQuestion) return null;

  const progress = ((currentIndex + 1) / questions.length) * 100;

  return (
    <div className="max-w-xl mx-auto px-3 py-2 md:py-3" dir="rtl">
      {/* Header & Progress */}
      <div className="mb-3 md:mb-4">
        <div className="flex justify-between items-center mb-2 md:mb-3">
          <button
            onClick={() => setGameStatus('levels')}
            className="flex items-center gap-1.5 text-slate-400 font-bold hover:text-emerald-600 transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5 rotate-180" />
            <span className="text-xs">الموضوعات</span>
          </button>
          <div className="flex items-center gap-2">
            <span className="px-3 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
              {getGroupName(selectedGroup)}
            </span>
          </div>
        </div>

        <div className="flex justify-between items-end mb-2">
          <div className="flex flex-col">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-0.5">التقدم</span>
            <span className="text-base font-black text-emerald-600 tabular-nums">
              السؤال {currentIndex + 1} <span className="text-slate-300 text-xs">من {questions.length}</span>
            </span>
          </div>
          <div className="flex flex-col items-end">
            <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider mb-0.5">النقاط</span>
            <span className="text-base font-black text-brand-gold tabular-nums">{score}</span>
          </div>
        </div>
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            className="h-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.3)]"
          />
        </div>
      </div>

      {/* Question Card */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentIndex}
          initial={{ opacity: 0, x: 15 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -15 }}
          className="bg-white rounded-2xl md:rounded-3xl p-4 md:p-6 shadow-xl border border-slate-100 relative overflow-hidden card-hover islamic-watermark"
        >
          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-2.5">
              <div className="w-6 h-6 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-600">
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <span className="font-bold text-slate-400 text-xs">
                {isCustomCategory && customCatData ? `${customCatData.title} • المستوى ${selectedLevelNum}` : 'تحدي المعلومات الإسلامية'}
              </span>
            </div>

            <h3 className="text-base md:text-lg font-black text-slate-800 leading-snug mb-4">
              {currentQuestion.question}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 md:gap-2.5">
              {currentQuestion.options.map((option, idx) => {
                const isSelected = selectedAnswer === option;
                const isCorrect = option === currentQuestion.answer;
                const isWrong = isSelected && !isCorrect;

                let btnClass = "bg-slate-50 border-slate-100 text-slate-700 hover:border-emerald-200 hover:bg-emerald-50/50";
                if (selectedAnswer) {
                  if (isCorrect) btnClass = "bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-200";
                  else if (isWrong) btnClass = "bg-red-500 border-red-500 text-white shadow-md shadow-red-200";
                  else btnClass = "bg-slate-50 border-slate-100 text-slate-300 opacity-50";
                }

                return (
                  <button
                    key={idx}
                    disabled={!!selectedAnswer}
                    onClick={() => handleAnswerSelect(option)}
                    className={`group relative p-2.5 md:p-3 rounded-xl border-2 transition-all duration-200 text-right font-bold text-xs sm:text-sm md:text-base flex items-center justify-between ${btnClass}`}
                  >
                    <span>{option}</span>
                    {selectedAnswer && isCorrect && <CheckCircle2 className="w-4 h-4 md:w-5 md:h-5 shrink-0" />}
                    {selectedAnswer && isWrong && <XCircle className="w-4 h-4 md:w-5 md:h-5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="mt-4 md:mt-6 flex flex-col items-center gap-3">
        <button
          onClick={() => setGameStatus('levels')}
          className="flex items-center gap-1.5 text-slate-400 font-bold hover:text-emerald-600 transition-colors text-xs md:text-sm"
        >
          <RotateCcw className="w-4 h-4 rotate-180" />
          <span>تغيير الموضوع</span>
        </button>

        {onBack && (
          <button
            onClick={onBack}
            className="flex items-center gap-1 text-slate-400 font-bold hover:text-slate-600 transition-colors text-xs"
          >
            <span>للرجوع للقائمة الرئيسية</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default IslamicQuiz;
