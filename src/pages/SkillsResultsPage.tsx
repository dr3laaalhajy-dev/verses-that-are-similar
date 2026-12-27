import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, Coins, History, Zap, XCircle, CheckCircle2, ChevronDown, ChevronUp, Award } from 'lucide-react';
import { renderQuranText } from '../utils/quranUtils';
import { normalizeSurahName } from '../utils/arabic';
import { ChallengeCertificate } from '../components/ChallengeCertificate';
import { HubBadge, HubGroup, HubGroupLabel, HubHeader, HubRow, HubScreen } from '../components/hub/HubList';
import {
  SOLO_CARD, SOLO_PRIMARY_BUTTON, SOLO_RIGHT_BOX, SOLO_SECONDARY_BUTTON, SOLO_TEXT, SOLO_WRONG_BOX,
} from '../components/challenge/soloUi';
import { QuestionReportButton } from '../components/challenge/QuestionReport';
import type { ReportableQuestion } from '../lib/questionReports';
import { useBackLayer } from '../lib/backLayers';

export interface SkillsResultsPageProps {
  sessionCorrect: number;
  sessionScore?: number;
  sessionWrong: number;
  skillsType: any;
  totalPoints: number;
  cups: number;
  sessionMistakes?: any[];
  /** The questions shown in the session, for reporting a mistake in one. */
  reportQuestions?: ReportableQuestion[];
  showMistakes?: boolean;
  setShowMistakes?: (show: boolean) => void;
  onBackToChallenges: () => void;
}

/** What the app stores instead of an answer (not Quran text). */
const NO_ANSWER = /^(تخطي السؤال|لم يتم اختيار|لا يوجد إجابة)/;

/** One labelled box inside a reviewed question: the player's answer or the right one. */
function AnswerBox({ right, label, children }: { right: boolean; label: string; children: React.ReactNode }) {
  const Icon = right ? CheckCircle2 : XCircle;
  return (
    <div className={`flex items-start gap-2 p-2.5 rounded-xl border-[0.5px] ${right ? SOLO_RIGHT_BOX : SOLO_WRONG_BOX}`}>
      <Icon className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <span className="block text-[11px] text-[#57534e] dark:text-regalGold-200 mb-0.5">{label}</span>
        {children}
      </div>
    </div>
  );
}

function SurahChip({ right, children }: { right: boolean; children: React.ReactNode }) {
  const Icon = right ? CheckCircle2 : XCircle;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold ${
      right
        ? 'bg-[#d1fae5] text-[#065f46] dark:bg-emerald-500/15 dark:text-emerald-300'
        : 'bg-[#fee2e2] text-[#b91c1c] dark:bg-rose-500/15 dark:text-rose-300'
    }`}>
      <Icon className="w-3 h-3" aria-hidden="true" />
      {children}
    </span>
  );
}

/** One question in "عرض تفاصيل الإجابات". */
function AnswerReview({ m }: { m: any }) {
  const isFullyCorrect = Boolean(m.isFullyCorrect);
  const keywordText = m.keyword || m.text || m.challenge?.keyword || m.challenge?.verseText || m.challenge?.text || '';
  const correctList: any[] = Array.isArray(m.correctSurahsList) ? m.correctSurahsList : [];
  const inputs: string[] = (Array.isArray(m.userInputs) ? m.userInputs : [])
    .map((u: any) => (typeof u === 'string' ? u.trim() : String(u || '')));
  const userAnswer = m.userAnswer || 'لم يتم اختيار إجابة';
  const verse = m.challenge?.verses?.[0];

  return (
    <div data-answer-review={isFullyCorrect ? 'right' : 'wrong'} className={`${SOLO_CARD} p-3.5 space-y-2.5`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`quran-text text-lg leading-loose flex-1 min-w-0 break-words ${SOLO_TEXT}`}>{keywordText}</p>
        <HubBadge tone={isFullyCorrect ? 'emerald' : 'amber'}>
          <span className="tabular-nums">{m.pointsEarned ?? (isFullyCorrect ? 1 : 0)} من {m.totalPossible || 1}</span>
        </HubBadge>
      </div>

      {m.type === 'AUDIO' ? (
        (m.verses || []).map((v: any, idx: number) => (
          <AnswerBox key={idx} right={v.opened} label={v.opened ? (v.missed.length > 0 ? 'تلوتها، وتعثرت في الكلمات الحمراء:' : 'تلوتها دون تعثر:') : 'لم تكملها:'}>
            <span className="quran-text block text-lg font-bold leading-loose break-words">
              {String(v.text || '').split(' ').filter(Boolean).map((word, w) => (
                <span key={w} data-missed-word={v.missed.includes(w) || undefined} className={v.opened && v.missed.includes(w) ? 'text-[#dc2626] dark:text-rose-400' : undefined}>
                  {renderQuranText(word)}{' '}
                </span>
              ))}
            </span>
            {v.surah && <span className="block text-[11px] mt-0.5">سورة {v.surah} · آية {v.number}</span>}
          </AnswerBox>
        ))
      ) : m.type === 'AUDIO_MISS' ? (
        <AnswerBox right={false} label="نتيجة التلاوة:">
          <b className="text-sm font-bold tabular-nums">{m.matchedCount || 0} من {m.totalPossible || 1}</b>
          <p className="text-xs mt-0.5">
            تم التعرف على {m.matchedCount || 0} آيات، وفاتك {m.missedCount || 0} آيات بسبب ضيق الوقت.
          </p>
        </AnswerBox>
      ) : m.type === 'SURAH' || correctList.length > 0 ? (
        <>
          <AnswerBox right={isFullyCorrect} label="ما اخترته/أدخلته أنت:">
            {inputs.some(Boolean) ? (
              <div className="flex flex-wrap gap-1.5">
                {inputs.map((input, idx) => (
                  <SurahChip key={idx} right={correctList.some((c) => normalizeSurahName(String(c || '').trim()) === normalizeSurahName(input))}>
                    {input || '(فارغ)'}
                  </SurahChip>
                ))}
              </div>
            ) : (
              <span className="text-xs font-bold">لم تُدخل أي إجابة</span>
            )}
          </AnswerBox>
          <AnswerBox right label="الإجابات الصحيحة (أسماء السور):">
            <div className="flex flex-wrap gap-1.5">
              {correctList.map((s, idx) => <SurahChip key={idx} right>{String(s || '')}</SurahChip>)}
            </div>
          </AnswerBox>
        </>
      ) : (
        <>
          <AnswerBox right={isFullyCorrect} label="إجابتك التي اخترتها:">
            <span className={NO_ANSWER.test(userAnswer) ? 'text-xs font-bold' : 'quran-text block text-lg font-bold leading-loose break-words'}>{userAnswer}</span>
          </AnswerBox>
          <AnswerBox right label="الإجابة الصحيحة (تكملة الآية):">
            <span className="quran-text block text-lg font-bold leading-loose break-words">
              {m.correctAnswer || m.correctText || m.challenge?.correctText || m.challenge?.options?.find((o: any) => o?.isCorrect)?.text || 'غير متوفر'}
            </span>
            {verse?.surah && (
              <span className="block text-[11px] mt-0.5">سورة {verse.surah}{verse.juz ? ` · الجزء ${verse.juz}` : ''}</span>
            )}
          </AnswerBox>
        </>
      )}
    </div>
  );
}

export const SkillsResultsPage: React.FC<SkillsResultsPageProps> = ({
  sessionCorrect = 0,
  sessionScore,
  sessionWrong = 0,
  skillsType,
  totalPoints = 0,
  cups = 0,
  sessionMistakes = [],
  reportQuestions = [],
  showMistakes: externalShowMistakes,
  setShowMistakes: externalSetShowMistakes,
  onBackToChallenges
}) => {
  // 1. Resilient internal state for details toggle
  const [showDetails, setShowDetails] = React.useState<boolean>(Boolean(externalShowMistakes));
  const [showCertificateModal, setShowCertificateModal] = React.useState<boolean>(false);
  useBackLayer(showCertificateModal, () => setShowCertificateModal(false));

  // Sync with prop when external state changes
  React.useEffect(() => {
    if (externalShowMistakes !== undefined) {
      setShowDetails(Boolean(externalShowMistakes));
    }
  }, [externalShowMistakes]);

  // Body scroll lock when certificate modal is open
  React.useEffect(() => {
    if (showCertificateModal) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [showCertificateModal]);

  // Active state: prioritize prop if passed, otherwise use local state
  const isDetailsOpen = externalShowMistakes !== undefined ? externalShowMistakes : showDetails;

  const handleToggleDetails = () => {
    const nextState = !isDetailsOpen;
    setShowDetails(nextState);
    if (typeof externalSetShowMistakes === 'function') {
      try {
        externalSetShowMistakes(nextState);
      } catch (err) {
        console.warn('[SkillsResultsPage] Error in externalSetShowMistakes:', err);
      }
    }
  };

  const mistakesList = Array.isArray(sessionMistakes) ? sessionMistakes : [];
  const hasAnswers = mistakesList.length > 0 || (sessionCorrect + sessionWrong > 0);

  // Unified scoring: accurately reflect points from sessionScore or pointsEarned per question
  const earnedPoints = typeof sessionScore === 'number' && sessionScore > 0
    ? sessionScore
    : (mistakesList.length > 0
        ? mistakesList.reduce((acc, m) => acc + (m.pointsEarned ?? (m.isFullyCorrect ? 1 : 0)), 0)
        : sessionCorrect * 1);

  // Real-time total balance: ensures total balance incorporates newly earned points and matches the database
  const [liveTotalPoints, setLiveTotalPoints] = React.useState<number>(() => {
    return Math.max(Number(totalPoints || 0), earnedPoints);
  });

  React.useEffect(() => {
    setLiveTotalPoints(prev => Math.max(prev, Number(totalPoints || 0), earnedPoints));
  }, [totalPoints, earnedPoints]);

  React.useEffect(() => {
    // Live query to fetch actual points from Supabase database
    const pName = localStorage.getItem('quran_player_name');
    const pUsername = localStorage.getItem('quran_player_username');
    const pId = localStorage.getItem('quran_player_id');
    const params = new URLSearchParams();
    if (pId) params.append('playerId', pId);
    if (pUsername) params.append('username', pUsername);
    if (pName) params.append('name', pName);

    if (pId || pUsername || pName) {
      fetch(`/api/player-score?${params.toString()}`, { cache: 'no-store' })
        .then(res => res.json())
        .then(player => {
          if (player && typeof player.points === 'number') {
            const dbPoints = player.points;
            setLiveTotalPoints(prev => Math.max(prev, dbPoints, earnedPoints));
            try {
              localStorage.setItem('quran_total_points', String(dbPoints));
            } catch (_) {}
          }
        })
        .catch(err => console.warn('[SkillsResultsPage] Error syncing live balance from DB:', err));
    }
  }, [earnedPoints]);

  const displayTotalPoints = Math.max(liveTotalPoints, earnedPoints);

  // شرط استحقاق الشهادة للإنجازات الكبرى فقط (Milestone Condition)
  const totalQuestions = sessionCorrect + sessionWrong;
  const isMajorMilestone = totalQuestions >= 100 || (totalQuestions >= 20 && sessionWrong === 0);
  const certificateChallenge = skillsType === 'surah' ? 'تحدي تحديد اسم السورة' : skillsType === 'audio' ? 'تحدي التلاوة' : 'تحدي إكمال الآية الكريمة';
  const milestoneChallengeName = totalQuestions >= 100
    ? `إتمام 100 سؤال في ${certificateChallenge}`
    : `ختم جولة متقنة بدرجة امتياز في ${certificateChallenge}`;

  return (
    <motion.div
      key="skills_results"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      dir="rtl"
    >
      <HubScreen>
        <HubHeader title="اكتمل التحدي!" sub="بارك الله فيك، إليك ملخص أدائك في هذا التحدي">
          <QuestionReportButton questions={reportQuestions} />
        </HubHeader>

        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <div className={`rounded-[18px] border-[0.5px] p-4 text-center ${SOLO_RIGHT_BOX}`}>
            <span className="block text-3xl font-bold tabular-nums">{sessionCorrect}</span>
            <span className="text-xs">{skillsType === 'surah' ? 'سورة صحيحة' : skillsType === 'audio' ? 'سؤال أكملته' : 'إجابة صحيحة'}</span>
          </div>
          <div className={`rounded-[18px] border-[0.5px] p-4 text-center ${SOLO_WRONG_BOX}`}>
            <span className="block text-3xl font-bold tabular-nums">{sessionWrong}</span>
            <span className="text-xs">{skillsType === 'surah' ? 'سورة خاطئة' : skillsType === 'audio' ? 'سؤال لم تكمله' : 'إجابة خاطئة'}</span>
          </div>
        </div>

        <HubGroupLabel>النقاط</HubGroupLabel>
        <HubGroup>
          <HubRow id="earned" as="div" disabled icon={<Coins className="w-5 h-5" />} bg="#d1fae5" color="#065f46" title="النقاط المكتسبة"
            trailing={(
              <b className="text-base font-bold text-[#065f46] dark:text-emerald-300 tabular-nums shrink-0">
                +{earnedPoints} {earnedPoints === 1 ? 'نقطة' : earnedPoints === 2 ? 'نقطتان' : (earnedPoints >= 3 && earnedPoints <= 10) ? 'نقاط' : 'نقطة'}
              </b>
            )} />
          <HubRow id="balance" as="div" disabled icon={<Trophy className="w-5 h-5" />} bg="#fef3c7" color="#92400e" title="إجمالي رصيدك"
            trailing={<span className={`text-sm font-medium tabular-nums shrink-0 ${SOLO_TEXT}`}>{displayTotalPoints} نقطة · {cups} كأس</span>} />
        </HubGroup>

        <div className="mt-4 space-y-2">
          {/* إظهار زر استلام الشهادة فقط عند تحقق شرط الإنجاز الكبير */}
          {isMajorMilestone && (
            <button type="button" onClick={() => setShowCertificateModal(true)} className={SOLO_PRIMARY_BUTTON}>
              <Award className="w-4 h-4" aria-hidden="true" />
              <span>مبارك! استلم شهادة الإنجاز الرسمي</span>
            </button>
          )}
          {hasAnswers && (
            <button type="button" onClick={handleToggleDetails} aria-expanded={isDetailsOpen} className={isMajorMilestone ? SOLO_SECONDARY_BUTTON : SOLO_PRIMARY_BUTTON}>
              <History className="w-4 h-4" aria-hidden="true" />
              <span>{isDetailsOpen ? 'إخفاء التفاصيل' : 'عرض تفاصيل الإجابات'}</span>
              {isDetailsOpen ? <ChevronUp className="w-4 h-4" aria-hidden="true" /> : <ChevronDown className="w-4 h-4" aria-hidden="true" />}
            </button>
          )}
          <button type="button" onClick={onBackToChallenges} className={SOLO_SECONDARY_BUTTON}>
            <Zap className="w-4 h-4" aria-hidden="true" />
            <span>العودة للتحديات</span>
          </button>
        </div>

        <AnimatePresence>
          {isDetailsOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3 }}
              className="overflow-hidden"
            >
              <HubGroupLabel>
                مراجعة الإجابات ({mistakesList.length} {mistakesList.length === 1 ? 'سؤال' : 'أسئلة'})
              </HubGroupLabel>
              {mistakesList.length === 0 ? (
                <div className={`p-4 rounded-[18px] border-[0.5px] text-center text-sm font-medium ${SOLO_RIGHT_BOX}`}>
                  <CheckCircle2 className="w-6 h-6 mx-auto mb-2" aria-hidden="true" />
                  ما شاء الله! جميع إجاباتك كانت صحيحة، لا توجد أخطاء مسجلة.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {mistakesList.map((m: any, i: number) => m && <AnswerReview key={i} m={m} />)}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </HubScreen>

      {/* نافذة شهادة الإنجاز المنبثقة */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {showCertificateModal && (
            <div
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto"
              onClick={() => setShowCertificateModal(false)}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                transition={{ duration: 0.25, ease: 'easeOut' }}
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-5xl max-h-[92vh] overflow-y-auto flex flex-col items-center"
              >
                <ChallengeCertificate
                  playerName={localStorage.getItem('quran_user_triple_name') || localStorage.getItem('quran_player_name') || 'فارس القرآن'}
                  challengeName={milestoneChallengeName}
                  score={`${sessionCorrect} من ${sessionCorrect + sessionWrong}`}
                  surahOrJuz="ضبط المتشابهات القرآنية"
                  onClose={() => setShowCertificateModal(false)}
                  showControls={true}
                  allowNameEdit={true}
                />
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </motion.div>
  );
};

export default SkillsResultsPage;
