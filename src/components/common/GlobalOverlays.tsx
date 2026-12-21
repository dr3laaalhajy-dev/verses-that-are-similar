import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Confetti from 'react-confetti';
import {
  Flame, X, Quote, AlertCircle, Lock, Loader2, BookOpen, RefreshCw, Smartphone, Share2, Check, Code2, Lightbulb, Heart, Clock, ChevronLeft, Trophy
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { supabase } from '../../services/supabase';

import ConfirmModal from '../ConfirmModal';
import { LibrarySettingsModal } from '../LibrarySettingsModal';
import { StreakModal } from '../StreakModal';
import IslamicOccasionsModal from '../IslamicOccasionsModal';
import { GooglePlayTesterModal, GooglePlayLogo } from '../GooglePlayTesterModal';
import AyahActionSheet from '../AyahActionSheet';
import { PrivacyModal } from '../PrivacyModal';
import IslamicRoomConfigModal from '../IslamicRoomConfigModal';
import CertificateGenerator from '../CertificateGenerator';
import { FriendsModal } from '../friends/FriendsModal';
import { PublicProfileModal } from '../profile/PublicProfileModal';
import { RoomInviteModal } from '../friends/RoomInviteModal';
import { GuideButton } from '../guide/GuideModal';
import WhatsNewModal from '../WhatsNewModal';

export const GlobalOverlays: React.FC = () => {
  const app = useApp();
  const [aboutTab, setAboutTab] = React.useState<'overview' | 'team'>('overview');

  React.useEffect(() => {
    if (app.showAboutModal) {
      setAboutTab('overview');
    }
  }, [app.showAboutModal]);

  // Body scroll lock for modal dialogs in GlobalOverlays
  React.useEffect(() => {
    const isAnyModalOpen = Boolean(
      app.privateRoomModal?.isOpen ||
      app.showTafsirModal ||
      app.showCertificate ||
      app.isSettingsOpen ||
      app.isStreakModalOpen ||
      app.showDownloadModal ||
      app.showGooglePlayModal ||
      app.showPrivacyModal ||
      app.showIslamicConfigModal
    );

    if (isAnyModalOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [
    app.privateRoomModal?.isOpen,
    app.showTafsirModal,
    app.showCertificate,
    app.isSettingsOpen,
    app.isStreakModalOpen,
    app.showDownloadModal,
    app.showGooglePlayModal,
    app.showPrivacyModal,
    app.showIslamicConfigModal
  ]);

  return (
    <>
      {/* 1. Confetti Celebration */}
      {app.isComplete && (
        <Confetti
          width={app.width}
          height={app.height}
          recycle={false}
          numberOfPieces={400}
          gravity={0.15}
          colors={['#064e3b', '#d4af37', '#fdfbf7', '#10b981']}
        />
      )}

      {/* 2. Floating Streak Flame Badge on Home */}
      {app.view === 'home' && (
        <motion.div
          data-refresh-hides
          initial={{ scale: 0, x: 20 }}
          animate={{ scale: 1, x: 0 }}
          onClick={() => app.setIsStreakModalOpen(true)}
          className="fixed bottom-20 right-4 sm:bottom-24 sm:right-6 md:bottom-28 md:right-8 z-40 group cursor-pointer"
          title="شعلة الاستمرار اليومية - انقر لعرض التفاصيل"
        >
          <div className="relative">
            {app.streakInfo.status === 'active' && (
              <div className="absolute inset-0 bg-orange-500/30 blur-2xl rounded-full scale-110 streak-pulse" />
            )}
            {app.streakInfo.status === 'warning' && (
              <div className="absolute inset-0 bg-amber-500/40 blur-2xl rounded-full scale-110 animate-pulse" />
            )}
            <div className={`glass p-2 md:p-3 rounded-2xl md:rounded-[2rem] shadow-2xl flex items-center gap-2 md:gap-3 relative z-10 transition-all group-hover:scale-105 border ${
              app.streakInfo.status === 'active'
                ? 'bg-white/95 border-orange-200 shadow-orange-500/10'
                : app.streakInfo.status === 'warning'
                ? 'bg-amber-50/95 border-amber-300 shadow-amber-500/20 animate-pulse'
                : 'bg-white/90 border-slate-200 shadow-slate-900/5'
            }`}>
              <div className={`w-8 h-8 md:w-11 md:h-11 rounded-xl md:rounded-2xl flex items-center justify-center text-white shadow-md overflow-hidden relative shrink-0 ${
                app.streakInfo.status === 'active'
                  ? 'bg-gradient-to-tr from-orange-600 to-amber-500 shadow-orange-500/30'
                  : app.streakInfo.status === 'warning'
                  ? 'bg-gradient-to-tr from-slate-700 via-amber-700 to-amber-600 shadow-amber-600/30'
                  : 'bg-slate-100 text-slate-400 border border-slate-200 shadow-none'
              }`}>
                <Flame className={`w-4 h-4 md:w-5 md:h-5 fill-current relative z-10 ${
                  app.streakInfo.status === 'active'
                    ? 'text-white'
                    : app.streakInfo.status === 'warning'
                    ? 'text-amber-200'
                    : 'text-slate-400 stroke-1'
                }`} />
                <div className="absolute inset-0 bg-gradient-to-t from-white/20 to-transparent" />
              </div>
              <div className="text-right">
                <div className="flex items-center gap-1">
                  <span className={`text-base md:text-xl font-black tabular-nums block leading-none ${
                    app.streakInfo.status === 'active'
                      ? 'text-orange-600'
                      : app.streakInfo.status === 'warning'
                      ? 'text-amber-800'
                      : 'text-slate-600'
                  }`}>
                    {app.streakInfo.streak}
                  </span>
                  {app.streakInfo.status === 'warning' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                  )}
                </div>
                <span className="text-[7px] md:text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none block mt-0.5">
                  {app.streakInfo.status === 'active' ? 'أيام متتالية' : app.streakInfo.status === 'warning' ? 'أكمل تحدي اليوم' : 'ابدأ اليوم'}
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {/* 3. About Modal (Completely Redesigned with Two Distinct Interactive Content Views) */}
      <AnimatePresence>
        {app.showAboutModal && (
          <div
            className="fixed inset-0 z-[1000] flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-xs overflow-y-auto"
            onClick={() => app.setShowAboutModal(false)}
            dir="rtl"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 12 }}
              className="bg-[#fdfbf7] dark:bg-obsidian-950 rounded-[20px] max-w-lg w-full max-h-[90dvh] overflow-hidden shadow-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/25 flex flex-col text-right text-[#1c1917] dark:text-regalGold-100"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Flat Top Bar & Two-View Tab Switcher */}
              <div className="bg-white dark:bg-obsidian-900 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 px-4 pt-3.5 pb-0 shrink-0">
                <div className="flex items-center justify-between gap-2 pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-[12px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-1.5 flex items-center justify-center shrink-0">
                      <img src="/logo.webp" className="w-full h-full object-contain" alt="شعار متين" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 leading-tight truncate">
                        عن تطبيق متين
                      </h3>
                      <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">
                        لعلوم ومتشابهات القرآن الكريم
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => app.setShowAboutModal(false)}
                    aria-label="إغلاق"
                    className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#78716c] dark:text-regalGold-200 hover:text-[#b91c1c] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Two Distinct Content Modes */}
                <div className="flex items-center gap-1" role="tablist" aria-label="أقسام التعريف بالتطبيق">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={aboutTab === 'overview'}
                    onClick={() => setAboutTab('overview')}
                    className={`flex-1 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                      aboutTab === 'overview'
                        ? 'border-[#064e3b] dark:border-holyEmerald-400 text-[#064e3b] dark:text-holyEmerald-400'
                        : 'border-transparent text-[#78716c] dark:text-regalGold-300/70 hover:text-[#1c1917] dark:hover:text-regalGold-100'
                    }`}
                  >
                    التطبيق والمزايا
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={aboutTab === 'team'}
                    onClick={() => setAboutTab('team')}
                    className={`flex-1 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
                      aboutTab === 'team'
                        ? 'border-[#064e3b] dark:border-holyEmerald-400 text-[#064e3b] dark:text-holyEmerald-400'
                        : 'border-transparent text-[#78716c] dark:text-regalGold-300/70 hover:text-[#1c1917] dark:hover:text-regalGold-100'
                    }`}
                  >
                    الفريق والصدقة الجارية
                  </button>
                </div>
              </div>

              {/* Scrollable Content */}
              <div className="p-3.5 sm:p-4 overflow-y-auto space-y-3 flex-1">
                {aboutTab === 'overview' ? (
                  <>
                    {/* Identity Hero Card */}
                    <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 flex items-center gap-3.5">
                      <div className="w-14 h-14 rounded-[16px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-2 flex items-center justify-center shrink-0">
                        <img src="/logo.webp" className="w-full h-full object-contain" alt="شعار متين" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <img
                            src={app.librarySettings?.darkMode ? '/matin-title-light.webp' : '/matin-title.webp'}
                            className="h-6 sm:h-7 w-auto object-contain"
                            alt="متين"
                          />
                          <span className="px-2 py-0.5 rounded-md bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 text-[10px] font-bold">
                            منصة قرآنية متكاملة
                          </span>
                        </div>
                        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-1 leading-relaxed">
                          رحلة يومية تجمع بين تلاوة كتاب الله، إتقان المتشابهات، والتنافس الشريف في العلوم الشرعية.
                        </p>
                      </div>
                    </div>

                    {/* Grouped Features Card (Settings Style) */}
                    <div>
                      <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1">
                        أبرز ركائز التطبيق
                      </div>
                      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                        <div className="px-3.5 py-3 flex items-start gap-3">
                          <span className="w-9 h-9 rounded-[11px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center shrink-0 mt-0.5">
                            <BookOpen className="w-[18px] h-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                              المصحف الشريف والمكتبة الإسلامية
                            </div>
                            <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5 leading-relaxed">
                              تلاوة ميسرة، تفسير، أذكار المسلم اليومية، الأربعون النووية، وكتاب متشابهات الألفاظ.
                            </p>
                          </div>
                        </div>

                        <div className="px-3.5 py-3 flex items-start gap-3">
                          <span className="w-9 h-9 rounded-[11px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                            <Trophy className="w-[18px] h-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                              تحديات المتشابهات والمنافسات
                            </div>
                            <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5 leading-relaxed">
                              تحديات فردية وجماعية مع الأصدقاء، مسابقات السيرة والفقه، وشهادات إنجاز موثقة.
                            </p>
                          </div>
                        </div>

                        <div className="px-3.5 py-3 flex items-start gap-3">
                          <span className="w-9 h-9 rounded-[11px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                            <Lightbulb className="w-[18px] h-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                              ختمة التلاوة والورد اليومي
                            </div>
                            <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mt-0.5 leading-relaxed">
                              متابعة تلقائية للصفحات المقروءة والورد القرآني وسلسلة التحدي اليومي.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Method 2: Waqf Dedication, Team & Distribution */}
                    <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-4 text-center space-y-2">
                      <div className="w-9 h-9 rounded-[11px] bg-[#fee2e2] dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300 flex items-center justify-center mx-auto">
                        <Heart className="w-4 h-4 fill-current" aria-hidden="true" />
                      </div>
                      <div className="text-xs font-bold text-[#064e3b] dark:text-holyEmerald-300">
                        صدقة جارية لوجه الله تعالى
                      </div>
                      <p className="text-xs sm:text-[13px] text-[#1c1917] dark:text-regalGold-100 leading-relaxed">
                        لا تنسونا من صالح دعائكم، هذا التطبيق صدقة جارية عني وعن أخي عمر وعن والدينا وأحبائنا.
                      </p>
                    </div>

                    {/* Team Grouped Card */}
                    <div>
                      <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1">
                        فريق العمل والإعداد
                      </div>
                      <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                        <div className="px-3.5 py-3 flex items-center gap-3">
                          <span className="w-9 h-9 rounded-[11px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 flex items-center justify-center shrink-0">
                            <Code2 className="w-[18px] h-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 block">
                              إعداد وبرمجة التطبيق
                            </span>
                            <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                              د. علاء الدين الحجي
                            </p>
                          </div>
                        </div>

                        <div className="px-3.5 py-3 flex items-center gap-3">
                          <span className="w-9 h-9 rounded-[11px] bg-[#fef3c7] dark:bg-amber-500/15 text-[#92400e] dark:text-amber-300 flex items-center justify-center shrink-0">
                            <Lightbulb className="w-[18px] h-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 block">
                              صاحب فكرة التطبيق
                            </span>
                            <p className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                              د. عمر سمير طبش
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Google Play & Share Card */}
                    {!app.isNativeApp && (
                      <div>
                        <div className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1">
                          تحميل ومشاركة
                        </div>
                        <div className="bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                          <button
                            type="button"
                            onClick={() => {
                              app.setShowAboutModal(false);
                              app.setShowGooglePlayModal(true);
                            }}
                            className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-right hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-[11px] bg-[#1c1917] text-white flex items-center justify-center shrink-0">
                                <GooglePlayLogo className="w-4 h-4" />
                              </span>
                              <div className="min-w-0">
                                <span className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100 block truncate">
                                  تطبيق متين على Google Play
                                </span>
                                <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 block">
                                  الانضمام لنسخة الأندرويد التجريبية
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {app.testerStatus === 'approved' && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#d1fae5] text-[#065f46] px-2 py-0.5 rounded-md">
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                  <span>تم القبول</span>
                                </span>
                              )}
                              {app.testerStatus === 'pending' && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-[#fef3c7] text-[#92400e] px-2 py-0.5 rounded-md">
                                  <Clock className="w-3 h-3" aria-hidden="true" />
                                  <span>قيد المراجعة</span>
                                </span>
                              )}
                              <ChevronLeft className="w-4 h-4 text-[#a8a29e]" aria-hidden="true" />
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={app.handleShareApp}
                            className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-right hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors cursor-pointer"
                            title="مشاركة رابط التطبيق"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-9 h-9 rounded-[11px] bg-[#f5f5f4] dark:bg-obsidian-800 text-[#57534e] dark:text-regalGold-200 flex items-center justify-center shrink-0">
                                {app.shareCopied ? (
                                  <Check className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
                                ) : (
                                  <Share2 className="w-4 h-4" aria-hidden="true" />
                                )}
                              </span>
                              <span className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100">
                                {app.shareCopied ? 'تم نسخ الرابط بنجاح' : 'مشاركة رابط تطبيق متين'}
                              </span>
                            </div>
                            <ChevronLeft className="w-4 h-4 text-[#a8a29e] shrink-0" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Footer Actions (Always displays GuideButton with text="دليل متين" + Close) */}
              <div className="px-4 py-3 bg-white dark:bg-obsidian-900 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center gap-2 shrink-0">
                <GuideButton
                  text="دليل متين"
                  className="flex-1 justify-center py-2.5 px-4 !rounded-[12px] text-xs sm:text-sm border-[0.5px] border-[#065f46]/25"
                />
                <button
                  type="button"
                  onClick={() => app.setShowAboutModal(false)}
                  className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-[12px] font-bold text-xs sm:text-sm transition-colors cursor-pointer active:scale-[0.98]"
                >
                  إغلاق
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 4. Selected Hadith Modal */}
      <AnimatePresence>
        {app.selectedHadith && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto"
            onClick={() => app.setSelectedHadith(null)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 12 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 12 }}
              className={`relative w-full max-w-3xl max-h-[90vh] overflow-y-auto overflow-x-hidden p-5 md:p-8 rounded-[22px] transition-colors duration-300 theme-transition border-[0.5px] ${
                app.librarySettings.darkMode
                  ? 'lib-dark bg-obsidian-950 border-regalGold-500/20'
                  : 'bg-[#fdfbf7] border-[#e7e0cc]'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => app.setSelectedHadith(null)}
                className="sticky top-0 mr-auto mb-2 w-9 h-9 rounded-full bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:text-[#b91c1c] hover:bg-[#fee2e2]/60 flex items-center justify-center transition-colors z-20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="relative z-10 space-y-5 pb-4" dir="rtl">
                <div className="text-center space-y-2.5">
                  <div className="w-14 h-14 bg-[#d1fae5] dark:bg-holyEmerald-500/15 border-[0.5px] border-[#065f46]/15 dark:border-holyEmerald-400/25 rounded-[16px] flex items-center justify-center mx-auto">
                    <Quote className="w-7 h-7 text-[#064e3b] dark:text-holyEmerald-400" />
                  </div>
                  <h2 className="text-xl md:text-2xl font-bold text-[#1c1917] dark:text-regalGold-100 font-quran px-4">
                    {app.selectedHadith.title}
                  </h2>
                  <div className="h-0.5 w-16 bg-[#e7e0cc] dark:bg-regalGold-500/30 rounded-full mx-auto" />
                </div>

                <div className="space-y-4">
                  <div
                    className={`p-4 md:p-6 rounded-[18px] border-[0.5px] transition-colors ${
                      app.librarySettings.darkMode
                        ? 'bg-obsidian-900 border-regalGold-500/20 text-regalGold-100'
                        : 'bg-white border-[#e7e0cc] text-[#1c1917]'
                    }`}
                  >
                    <h3 className="text-xs font-bold text-[#065f46] dark:text-holyEmerald-400 mb-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 pb-2">
                      نص الحديث الشريف
                    </h3>
                    <div className="w-full space-y-3" dir="rtl">
                      {app.selectedHadith.hadith
                        .split('\n')
                        .filter((l: string) => l.trim())
                        .slice(1)
                        .map((line: string, i: number) => (
                          <p
                            key={i}
                            className={`text-base sm:text-lg md:text-xl font-bold leading-relaxed md:leading-loose text-justify w-full ${
                              app.librarySettings.darkMode ? 'text-regalGold-100' : 'text-[#1c1917]'
                            }`}
                            style={{ textAlign: 'justify', textJustify: 'inter-word', textAlignLast: 'right' }}
                          >
                            {line}
                          </p>
                        ))}
                    </div>
                  </div>

                  <div
                    className={`p-4 md:p-6 rounded-[18px] border-[0.5px] transition-colors ${
                      app.librarySettings.darkMode
                        ? 'bg-obsidian-900/70 border-regalGold-500/20 text-regalGold-100'
                        : 'bg-[#faf8f2] border-[#e7e0cc] text-[#1c1917]'
                    }`}
                  >
                    <h3 className="text-xs font-bold text-[#92400e] dark:text-regalGold-400 mb-3 border-b-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/15 pb-2">
                      الشرح والفوائد
                    </h3>
                    <div className="w-full space-y-3" dir="rtl">
                      {app.selectedHadith.description
                        .split(/\n\s*\n/)
                        .filter((p: string) => p.trim())
                        .map((paragraph: string, i: number) => (
                          <p
                            key={i}
                            className={`text-sm sm:text-base md:text-lg font-medium leading-relaxed md:leading-loose text-justify w-full ${
                              app.librarySettings.darkMode ? 'text-regalGold-200' : 'text-[#1c1917]'
                            }`}
                            style={{ textAlign: 'justify', textJustify: 'inter-word', textAlignLast: 'right' }}
                          >
                            {paragraph.split('\n').join(' ')}
                          </p>
                        ))}
                    </div>
                  </div>
                </div>

                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => app.setSelectedHadith(null)}
                    className="px-8 py-3 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white rounded-xl font-bold text-sm transition-colors active:scale-95 cursor-pointer"
                  >
                    تمت القراءة
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 5. Confirm Modals */}
      <ConfirmModal
        isOpen={app.isExitModalOpen}
        onClose={() => app.setIsExitModalOpen(false)}
        onConfirm={app.confirmExitToHome}
        title="تأكيد الخروج"
        message="هل تريد العودة للرئيسية؟ سيتم فقدان تقدمك الحالي في هذه الآية."
      />

      <ConfirmModal
        isOpen={app.isResignModalOpen}
        onClose={() => app.setIsResignModalOpen(false)}
        onConfirm={app.handleWithdraw || app.handleResignGroupChallenge}
        isLoading={app.isRoomActionLoading}
        title="تأكيد الانسحاب"
        message="هل أنت متأكد من الانسحاب من التحدي؟ ستستمر اللعبة لباقي المتسابقين دون توقف."
        confirmText="تأكيد الانسحاب"
        cancelText="تراجع"
        isDanger={false}
      />

      <ConfirmModal
        isOpen={app.isCancelRoomModalOpen || app.showDeleteModal}
        onClose={() => {
          app.setIsCancelRoomModalOpen(false);
          app.setShowDeleteModal?.(false);
        }}
        onConfirm={app.confirmCancelRoomByHost}
        isLoading={app.isRoomActionLoading}
        title="تأكيد إلغاء الغرفة"
        message="هل أنت متأكد من إلغاء الغرفة؟ سيتم إنهاء التحدي وطرد جميع المتسابقين"
        confirmText="نعم، ألغِ الغرفة"
        cancelText="تراجع"
        isDanger={true}
      />

      <ConfirmModal
        isOpen={app.isNextChallengeModalOpen}
        onClose={() => app.setIsNextChallengeModalOpen(false)}
        onConfirm={app.confirmNextChallenge}
        title="التحدي التالي"
        message="هل أنت مستعد للتحدي التالي؟"
      />

      {/* 6. Settings & Feature Modals */}
      <LibrarySettingsModal
        isOpen={app.isSettingsOpen}
        onClose={() => app.setIsSettingsOpen(false)}
        settings={app.librarySettings}
        setSettings={app.setLibrarySettings}
        showReadingMode={app.view === 'mushaf'}
      />

      <StreakModal
        isOpen={app.isStreakModalOpen}
        onClose={() => app.setIsStreakModalOpen(false)}
        streakInfo={app.streakInfo}
        totalPoints={app.totalPoints}
        onRestore={app.handleRestoreStreak}
        onStartChallenge={() => {
          app.setIsStreakModalOpen(false);
          if (typeof app.handleStartDaily === 'function') {
            app.handleStartDaily();
          } else if (typeof app.handleStartDailyChallenge === 'function') {
            app.handleStartDailyChallenge();
          }
        }}
      />

      <IslamicOccasionsModal
        isOpen={Boolean(app.isOccasionsModalOpen || app.showIslamicOccasionsModal)}
        onClose={() => {
          if (app.setIsOccasionsModalOpen) app.setIsOccasionsModalOpen(false);
          if (app.setShowIslamicOccasionsModal) app.setShowIslamicOccasionsModal(false);
          if (app.setSelectedOccasionId) app.setSelectedOccasionId(null);
        }}
        occasions={app.upcomingOccasions || app.occasionsInfo}
        hijriDate={app.hijriDate}
        initialSelectedId={app.selectedOccasionId || app.nearestOccasion?.id}
        onOpenMushafPage={(page) => {
          app.setCurrentPage?.(page);
          app.setIsPageModeActive?.(true);
          app.setView?.('mushaf');
        }}
        onOpenAdhkar={() => {
          app.setView?.('adhkar');
        }}
      />

      <GooglePlayTesterModal
        isOpen={app.showGooglePlayModal}
        onClose={() => app.setShowGooglePlayModal(false)}
        testerEmail={app.testerEmail}
        setTesterEmail={app.setTesterEmail}
        testerStatus={app.testerStatus}
        testerMessage={app.testerMessage}
        internalTestLink={app.internalTestLink}
        onRegister={app.handleRegisterTester}
        onReset={app.handleResetTesterForm}
        onShareApp={app.handleShareApp}
        shareCopied={app.shareCopied}
        isCheckingSavedStatus={app.isCheckingSavedStatus}
      />

      {app.selectedAyah && (
        <AyahActionSheet
          selectedAyah={app.selectedAyah}
          onClose={() => app.setSelectedAyah(null)}
          onNavigateToPage={(p) => {
            app.setCurrentPage(p);
            app.setSelectedAyah(null);
          }}
          onOpenEncyclopedia={(_s, _a) => {
            app.setSelectedAyah(null);
            app.setView('encyclopedia');
          }}
          darkMode={app.librarySettings.darkMode}
        />
      )}

      <PrivacyModal
        isOpen={app.showPrivacyModal}
        onClose={() => app.setShowPrivacyModal(false)}
        initialTab={app.privacyModalInitialTab}
      />

      <IslamicRoomConfigModal
        isOpen={app.showIslamicConfigModal}
        onClose={() => app.setShowIslamicConfigModal(false)}
        selectedCategories={app.islamicRoomCategories}
        onSelectCategories={app.setIslamicRoomCategories}
        selectedLevels={app.islamicRoomLevels}
        onSelectLevels={app.setIslamicRoomLevels}
        selectedTopics={app.islamicRoomTopics}
        onSelectTopics={app.setIslamicRoomTopics}
        topicQuestionCounts={app.islamicTopicQuestionCounts}
        onUpdateTopicCount={(topic, count) => app.setIslamicTopicQuestionCounts((prev: any) => ({ ...prev, [topic]: count }))}
      />

      {/* Private Room Password Dialog */}
      <AnimatePresence>
        {!app.systemSettings?.hideGroupChallenge && app.privateRoomModal.isOpen && app.privateRoomModal.room && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
            dir="rtl"
            onClick={() => app.setPrivateRoomModal({ isOpen: false, room: null, password: '', error: undefined })}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-right space-y-4"
            >
              <button
                type="button"
                onClick={() => app.setPrivateRoomModal({ isOpen: false, room: null, password: '', error: undefined })}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer absolute top-4 left-4"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 pl-10">
                <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/40 border border-[#fde68a] dark:border-amber-700/40 text-[#92400e] dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-[#1c1917] dark:text-zinc-100 text-base sm:text-lg leading-snug">غرفة خاصة محمية</h3>
                  <p className="text-xs text-[#78716c] dark:text-zinc-400">{app.privateRoomModal.room.name || 'غرفة التحدي'}</p>
                </div>
              </div>

              <div className="bg-[#faf8f2] dark:bg-zinc-900/60 p-3.5 rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-xs flex items-center justify-between">
                <span className="text-[#78716c] dark:text-zinc-400 font-medium">المنشئ</span>
                <span className="text-[#1c1917] dark:text-zinc-100 font-bold">{app.privateRoomModal.room.hostName}</span>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#1c1917] dark:text-zinc-200">
                  أدخل كلمة المرور للانضمام
                </label>
                <input
                  type="password"
                  autoFocus
                  value={app.privateRoomModal.password}
                  onChange={(e) => app.setPrivateRoomModal((prev: any) => ({ ...prev, password: e.target.value, error: undefined }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && app.privateRoomModal.password.trim() && !app.isJoiningRoom) {
                      app.handleJoinV1(app.privateRoomModal.room.id, app.privateRoomModal.password);
                    }
                  }}
                  placeholder="كلمة مرور الغرفة"
                  className="w-full px-4 py-3 rounded-xl border border-[#e7e0cc] dark:border-zinc-700 bg-[#faf8f2] dark:bg-zinc-900 focus:bg-white dark:focus:bg-zinc-900 focus:border-[#064e3b] dark:focus:border-emerald-500 focus:outline-none text-[#1c1917] dark:text-zinc-100 font-bold text-sm text-center transition-colors"
                />
                {app.privateRoomModal.error && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-1.5 text-xs font-bold text-[#b91c1c] dark:text-red-400"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{app.privateRoomModal.error}</span>
                  </motion.div>
                )}
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => app.handleJoinV1(app.privateRoomModal.room.id, app.privateRoomModal.password)}
                  disabled={app.isJoiningRoom || !app.privateRoomModal.password.trim()}
                  className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded-xl font-bold text-sm transition-all active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {app.isJoiningRoom ? <Loader2 className="w-4 h-4 animate-spin" /> : 'تأكيد الانضمام'}
                </button>
                <button
                  type="button"
                  onClick={() => app.setPrivateRoomModal({ isOpen: false, room: null, password: '', error: undefined })}
                  className="px-5 py-2.5 bg-[#f5f5f4] hover:bg-[#e7e5e4] text-[#1c1917] border-[0.5px] border-[#e7e0cc] dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-200 dark:border-zinc-700 rounded-xl font-bold text-sm transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Certificate Generator */}
      <AnimatePresence>
        {app.showCertificate && (
          <CertificateGenerator
            category={app.selectedCategory}
            onClose={() => app.setShowCertificate(false)}
            isClaimed={app.userCertificates.some((c: any) => c.category === app.selectedCategory)}
            claimedName={app.userCertificates.find((c: any) => c.category === app.selectedCategory)?.name}
            onSave={(certData) => {
              if (app.userCertificates.some((c: any) => c.category === certData.category)) return;

              const newCerts = [...app.userCertificates, certData];
              app.setUserCertificates(newCerts);
              localStorage.setItem('quran_user_certificates', JSON.stringify(newCerts));

              const category = certData.category === 'seerah' ? 'seerah' : 'general';
              app.setActiveFrame(category);
              if (typeof app.setIsNameDecorated === 'function') app.setIsNameDecorated(true);
              localStorage.setItem('quran_active_frame', category);
              localStorage.setItem('quran_name_decorated', 'true');

              // Direct Supabase Update
              const pUnique = app.uniquePlayerId || localStorage.getItem('quran_unique_player_id');
              const pUser = app.playerUsername || localStorage.getItem('quran_player_username');
              const pName = app.playerName || localStorage.getItem('quran_player_name');
              const pId = app.playerId || localStorage.getItem('quran_player_id');

              if (pUnique || pUser || pName || pId) {
                const upFields: any = {
                  activeFrame: category,
                  updatedAt: new Date().toISOString()
                };
                if (category === 'seerah') upFields.seerahCompleted = true;
                if (category === 'general') upFields.generalCompleted = true;

                let q = supabase.from('players').update(upFields);
                if (pUnique) q = q.eq('uniquePlayerId', pUnique);
                else if (pUser) q = q.eq('username', pUser);
                else if (pName) q = q.eq('name', pName);
                else if (pId && /^\d+$/.test(String(pId))) q = q.eq('id', Number(pId));

                q.then(() => {
                  window.dispatchEvent(new CustomEvent('milestones_updated'));
                  window.dispatchEvent(new CustomEvent('quran_certificates_updated'));
                }, err => console.error('Failed to update Supabase in GlobalOverlays:', err));
              }

              if (app.playerUsername || app.playerName) {
                fetch('/api/player-score', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    name: app.playerName,
                    username: app.playerUsername,
                    seerahCompleted: category === 'seerah' || app.userCertificates.some((c: any) => c.category === 'seerah'),
                    generalCompleted: category === 'general' || app.userCertificates.some((c: any) => c.category === 'general'),
                    activeFrame: category
                  })
                }).then(() => app.syncLeaderboard()).catch(err => console.error('Certificate save sync failed:', err));
              }
            }}
          />
        )}
      </AnimatePresence>

      {/* Tafsir Modal */}
      <AnimatePresence>
        {app.showTafsirModal && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto"
            dir="rtl"
            onClick={() => app.setShowTafsirModal(false)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 12 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-7 shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-right"
            >
              <button
                type="button"
                onClick={() => app.setShowTafsirModal(false)}
                aria-label="إغلاق التفسير"
                className="w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer absolute top-4 left-4"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3.5 pb-4 border-b-[0.5px] border-[#efeae0] dark:border-zinc-800 pl-10">
                <div className="w-12 h-12 bg-[#ecfdf5] dark:bg-emerald-950/40 border border-[#a7f3d0] dark:border-emerald-700/40 text-[#065f46] dark:text-emerald-300 rounded-2xl flex items-center justify-center shrink-0">
                  <BookOpen className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-[#1c1917] dark:text-zinc-100 leading-snug">تفسير الآية الكريمة</h3>
                  <p className="text-xs font-medium text-[#065f46] dark:text-emerald-400">تفسير السعدي (تيسير الكريم الرحمن)</p>
                </div>
              </div>

              <p
                className="!text-xl sm:!text-2xl text-[#1c1917] dark:text-zinc-100 leading-loose !font-quran font-normal text-center my-5 !tracking-normal"
                dir="rtl"
                style={{ letterSpacing: '0', wordSpacing: 'normal', fontFeatureSettings: '"rlig" 1, "calt" 1' }}
              >
                {app.tafsirAyahText}
              </p>

              <div className="p-4 sm:p-5 bg-[#faf8f2] dark:bg-zinc-900/60 rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 border-r-4 border-r-[#064e3b] dark:border-r-emerald-500 w-full text-right" dir="rtl">
                <p className="text-xs font-bold text-[#78716c] dark:text-zinc-400 mb-2">التفسير (الميسر):</p>
                <p
                  className="text-base sm:text-lg text-[#1c1917] dark:text-zinc-200 leading-relaxed !font-quran font-normal text-justify !tracking-normal"
                  style={{ letterSpacing: '0', wordSpacing: 'normal', fontFeatureSettings: '"rlig" 1, "calt" 1' }}
                >
                  {app.tafsirData}
                </p>
              </div>

              <button
                type="button"
                onClick={() => app.setShowTafsirModal(false)}
                className="mt-5 w-full py-3 bg-[#064e3b] hover:bg-[#065f46] dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded-xl font-bold text-sm transition-all active:scale-[0.98] cursor-pointer"
              >
                حسناً، فهمت
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 7. Reconnection Overlay */}
      <AnimatePresence>
        {app.isReconnecting && (app.room || app.view === 'group_waiting' || app.view === 'group_game' || app.view === 'challenge') && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs text-right"
            dir="rtl"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-white dark:bg-[#181D21] rounded-3xl p-6 sm:p-7 max-w-sm w-full text-center shadow-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 space-y-3.5"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/40 border border-[#fde68a] dark:border-amber-700/40 text-[#92400e] dark:text-amber-300 flex items-center justify-center mx-auto">
                <RefreshCw className="w-6 h-6 animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#1c1917] dark:text-zinc-100 mb-1">
                  جاري إعادة الاتصال...
                </h3>
                <p className="text-xs text-[#78716c] dark:text-zinc-400 leading-relaxed">
                  ضعف أو انقطاع في الاتصال بالإنترنت، جاري استعادة المزامنة اللحظية للغرفة دون فقدان تقدمك...
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Toast Notification Banner */}
      <AnimatePresence>
        {app.toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -32, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.96 }}
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[100010] max-w-md w-[92%] pointer-events-none"
            style={{ zIndex: 100010 }}
            dir="rtl"
          >
            <div className={`p-3.5 rounded-2xl shadow-xl backdrop-blur-md flex items-center gap-3 border-[0.5px] pointer-events-auto ${
              app.toastMessage.type === 'success'
                ? 'bg-white/95 dark:bg-[#181D21]/95 border-[#a7f3d0] dark:border-emerald-700/50 text-[#1c1917] dark:text-zinc-100'
                : app.toastMessage.type === 'error'
                ? 'bg-white/95 dark:bg-[#181D21]/95 border-[#fecaca] dark:border-red-800/60 text-[#1c1917] dark:text-zinc-100'
                : 'bg-white/95 dark:bg-[#181D21]/95 border-[#e7e0cc] dark:border-zinc-700 text-[#1c1917] dark:text-zinc-100'
            }`}>
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                app.toastMessage.type === 'success'
                  ? 'bg-[#ecfdf5] dark:bg-emerald-950/60 border-[#a7f3d0] dark:border-emerald-700/40 text-[#065f46] dark:text-emerald-300'
                  : app.toastMessage.type === 'error'
                  ? 'bg-[#fef2f2] dark:bg-red-950/60 border-[#fecaca] dark:border-red-800/40 text-[#b91c1c] dark:text-red-300'
                  : 'bg-[#faf8f2] dark:bg-zinc-800 border-[#e7e0cc] dark:border-zinc-700 text-[#064e3b] dark:text-emerald-300'
              }`}>
                {app.toastMessage.type === 'success' ? (
                  <Check className="w-4 h-4 stroke-[2.5]" />
                ) : (
                  <AlertCircle className="w-4 h-4 stroke-[2.4]" />
                )}
              </div>
              <p className="font-bold text-xs sm:text-sm leading-snug flex-1 text-right">
                {app.toastMessage.message}
              </p>
              <button
                type="button"
                onClick={() => app.setToastMessage?.(null)}
                aria-label="إغلاق التنبيه"
                className="w-7 h-7 rounded-full bg-[#faf8f2] dark:bg-zinc-800 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 text-[#57534e] dark:text-zinc-300 hover:bg-[#f1ece0] dark:hover:bg-zinc-700 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 8. Friends System Modal */}
      <FriendsModal
        isOpen={app.isFriendsModalOpen}
        onClose={() => app.setIsFriendsModalOpen(false)}
        currentPlayer={{
          id: app.playerId,
          name: app.playerName,
          username: app.playerUsername,
          uniquePlayerId: app.uniquePlayerId
        }}
        onOpenPlayerProfile={app.handleOpenPlayerProfile}
        isInRoomLobby={app.view === 'group_waiting' && !app.systemSettings?.hideGroupChallenge}
      />

      {/* 9. Public Profile Modal */}
      <PublicProfileModal
        isOpen={!!app.selectedProfilePlayer}
        onClose={app.handleClosePlayerProfile}
        targetPlayer={app.selectedProfilePlayer}
        currentViewer={{
          id: app.playerId,
          name: app.playerName,
          username: app.playerUsername,
          uniquePlayerId: app.uniquePlayerId
        }}
      />

      {/* 10. Real-time Central Room Invite Modal */}
      {!app.systemSettings?.hideGroupChallenge && (
        <RoomInviteModal
          invite={app.incomingRoomInvite}
          onAccept={app.handleAcceptRoomInvite}
          onDecline={app.handleDeclineRoomInvite}
          currentPlayer={{
            id: app.playerId,
            name: app.playerName,
            username: app.playerUsername,
            uniquePlayerId: app.uniquePlayerId
          }}
        />
      )}

      {/* 11. What's New Updates Modal (auto once per update, replayable from Settings) */}
      <WhatsNewModal
        isOpen={Boolean(app.isWhatsNewOpen)}
        album={app.activeWhatsNewAlbum ?? null}
        darkMode={Boolean(app.librarySettings?.darkMode)}
        onClose={() => app.closeWhatsNewModal?.()}
        onNavigateRoute={(route) => {
          app.closeWhatsNewModal?.();
          app.navigateToRoute?.(route);
        }}
      />
    </>
  );
};

