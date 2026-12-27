import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, memo, useRef } from 'react';
import {
  Sparkles, Trophy, RotateCcw, X, Mic, MicOff, Search, BookOpen, CheckCircle, CheckCircle2,
  ChevronRight, ChevronLeft, LayoutGrid, Heart, History, Compass, Home, Plane, Award, Star,
  ListFilter, Sun, Moon, Calendar, Settings, Copy, Check, Lightbulb, ChevronDown, User, Users, Quote,
  ArrowRight, ArrowLeft, Zap, Lock, AlertCircle, Hash, XCircle, Eye, EyeOff, List, Loader2, Flame, ZoomIn, ZoomOut, Maximize2, LogOut,
  Info, HelpCircle, AtSign, Key, LogIn, UserPlus, Smartphone, Download, Share2, Mail, ExternalLink, Send,
  Clock, RefreshCw, Globe, Plus, Gamepad2, Trash2, Play, ShoppingBag
} from 'lucide-react';
import { presenceWithGrace } from '../lib/leaveGuard';
import { NO_WHO_AM_I_QUESTIONS_MESSAGE, capWhoAmICounts, fetchWhoAmICategoryCounts, resolveWhoAmIConfig } from '../lib/whoAmI';
import { createSerialQueue, isQuestionTimeUp, postWithRetry, startRoomResync, ROOM_SAFETY_POLL_MS } from '../lib/roomSync';
import { PLAYER_IDENTITY_EVENT, type PlayerIdentity, clearPlayerSession, hasPlayerToken, logoutPlayerSession, replacePlayerSession, setSessionEndedStateReset, takeSessionEndedMessage } from '../lib/playerSession';
import { NOT_ADMIN, clearStoredAdminSession, fetchPlayerAdminStatus, isPlayerAdminToken, readTokenClaims, type PlayerAdminStatus } from '../lib/adminAccess';
import { ADMIN_SESSION_ENDED_MESSAGE, installAdminSessionGuard } from '../lib/adminSessionGuard';
import { NO_SHOWN_QUESTIONS, recordShown, shownSession, type ShownQuestions } from '../lib/questionReports';
import { fetchBlockedPlayers, isInviteFromBlocked, type BlockedPlayer } from '../lib/playerBlocks';
import { refuseInviteDuringDnd } from '../lib/inviteDnd';
import { clearLocalStorageKeepingLoginDevice, loginDeviceField } from '../lib/loginDevice';
import { loginRetryUntil as retryUntilFromAnswer } from '../lib/loginCountdown';
import { whatsNewViewKey, type WhatsNewAlbum } from '../components/WhatsNewModal';
import {
  applyDocumentPreferences,
  normalizeUserPreferences,
  shouldAcceptIncomingInvite,
  shouldBroadcastPresence,
  shouldSendAdhkarNotifications,
  shouldSendFriendNotifications,
  shouldSendOccasionsNotifications,
  shouldSendStreakNotifications,
  type UserPreferences,
} from '../lib/userPreferences';
import {
  cancelStreakReminderNotification,
  scheduleStreakReminderNotification,
  syncScheduledIslamicNotifications,
} from '../services/adhkarNotificationService';
import { quranData } from '../services/QuranRepository';
import { HADITHS, Hadith } from '../services/HadithRepository';
import {
  juzBoundaries,
  JUZ_NAMES_AR,
  ALL_QURAN_SURAHS,
  getJuzsForSurah,
  getSelectedJuzRange,
  getActiveScope,
  splitSurahAnswersByScope,
  splitSurahAnswersByJuzRange,
  SurahAnswerWithDetails,
  getAvailableSurahChallenges,
  getChallengeSurahsList,
  getTrueJuzForPosition,
  formatScopeSummary,
  validateSurahChallengeScope
} from '../services/JuzRepository';

export interface AyahCompletionSettings {
  isSelected: boolean;
  questionsCount: number;
  scopeMode: 'juz' | 'surah';
  selectedJuzRange: number[];
  selectedSurahs: string[];
}

export interface SurahNameSettings {
  isSelected: boolean;
  questionsCount: number;
  scopeMode: 'juz' | 'surah';
  selectedJuzRange: number[];
  selectedSurahs: string[];
}

export interface IslamicQuestionsSettings {
  isSelected: boolean;
  questionsCount: number;
  categories: string[];
  topics: string[];
  topicCounts: Record<string, number>;
  levels: any[];
}

export interface AudioSettings {
  isSelected: boolean;
  questionsCount: number;
}

export interface WhoAmISettings {
  isSelected: boolean;
  questionsCount: number;
  categories: string[];
  categoryCounts: Record<string, number>;
}

export interface ModularRoomSettings {
  ayahCompletion: AyahCompletionSettings;
  surahName: SurahNameSettings;
  islamicQuestions: IslamicQuestionsSettings;
  audio?: AudioSettings;
  whoAmI?: WhoAmISettings;
}
import { getPageNumber, juzStartPages, surahStartPages } from '../services/PageRepository';
import { adhkarData, Dhikr, resolveAdhkarCategoryId } from '../services/AdhkarRepository';
import { router } from '../services/router';
import { normalizeArabicText, normalizeSurahName, convertArabicNumbersToEnglish } from '../utils/arabic';
import { useSpeechRecognition } from '../hooks/useSpeechRecognition';
import { VoiceRound, type VoiceWordStates } from '../lib/voiceMatcher';
import { devVoiceLogger } from '../lib/voiceDevLog';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../services/supabase';
import { joinRoomChannel, sendRoomBroadcast } from '../lib/roomChannel';
import { createAwayTracker, AWAY_NO_SCORE_MS, ABSENT_WAIT_MS, type AwayTracker } from '../lib/roomRules';
import { createRoomSetter, isCurrentRoom } from '../lib/roomState';
import { friendsRealtimeService } from '../services/friendsRealtimeService';
import { getRandomIslamicRoomQuestions, getTargetedIslamicQuestions, getTotalIslamicAvailableCount, getIslamicTopicAvailableCount } from '../utils/islamicChallengeHelper';
import { islamicCategoriesList } from '../data/islamicCategories';
import {
  calculateStreakInfo,
  StreakInfo,
  dailySent, getTodayStreakDay, hasUnsentDaily, timeToNextStreakDay,
  readLocalStreak,
  saveRestoredDays, saveServerStreak,
  applyLocalDailyActivity,
  clearLocalStreak,
} from '../utils/streakManager';
import { withStreakColumnsFallback } from '../utils/streakDay';
import { syncServerTime } from '../lib/serverClock';
import { LeaderboardUser, compareLeaderboardUsers, calculateHiddenRankingScore } from '../utils/leaderboardRanking';
import { generateCompletionChallenges, generateSurahChallenges } from '../services/challengeGenerator';
import { defaultChallenges } from '../data/defaultChallenges';
import {
  getHijriDate,
  getUpcomingOccasions,
  getNearestOccasion,
  syncAladhanHijri,
  HijriDateInfo,
  IslamicOccasion
} from '../services/IslamicOccasionsService';

import { useWindowSize } from "../hooks/useWindowSize";
import { View, VALID_VIEWS, Difficulty, Verse, VerseCardProps } from "../types/challenges";
import { getBestSubsequenceMatch, getSpeedQuestionDuration } from "../utils/challengeHelpers";
import { correctOptionIndexes, isChosenOptionCorrect, optionText } from '../../api/_lib/optionMatch';
import { deleteTwoOptions, deleteTwoTargets, mergeRoomRow, roomQuestionList, roomQuestionMode, roomResumeIndex, roomResumeState, sendRoomAnswer } from '../lib/roomUi';
import { shuffled as shuffleList } from '../lib/shuffle';
import { choiceAnswer, progressScoreField, serverAnswerVerdict, surahAnswer, verdictCorrection } from '../lib/roomAnswer';
import { pickUnseen, readSeenQuestions, recordSeenQuestions } from '../lib/seenQuestions';
import { chatStore } from '../lib/chatStore';
import { presenceStore, usePresenceMode } from '../lib/presenceStore';
import { backLayers, setAddress, useBackLayer } from '../lib/backLayers';
import { asksBeforeLeaving, askToLeave, LEAVE_GAME_TEXT, LEAVE_ROOM_TEXT, viewDepth, viewParent } from '../lib/viewLayers';
import { openFriends } from '../lib/openFriends';
import { supportStore } from '../lib/supportStore';
import { fetchPlayerAvatarId } from '../lib/playerAvatar';
import { saveRoomPosition } from '../lib/roomPosition';
import { isRoomId, saveRoomCodeFromLocation, takePendingRoomCode } from '../lib/roomLink';
import { isValidAvatarId } from '../../api/_lib/avatars';
import { isRevealPhaseActive } from '../../api/_lib/roundReveal';
import { achievementStyles } from "../constants/appConstants";
import {
  getDailyChallengeConfigForDate,
  calculateDecayingPoints,
  MAX_POINTS,
  MIN_POINTS,
  PENALTY_PER_RETRY
} from "../utils/dailyChestChallenge";

export interface ToastNotification {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export interface DailyMysteryGift {
  id: string;
  date: string;
  isRevealed: boolean;
  type: 'daily_chest_challenge' | 'reading_time' | 'room_challenge';
  category?: string;
  categoryTitle?: string;
  title: string;
  actionButtonText?: string;
  description: string;
  target: number;
  currentProgress: number;
  isCompleted: boolean;
  isClaimed: boolean;
  rewardPoints: number;
  maxLives?: number;
  attemptsCount?: number;
}

type ToastListener = (t: ToastNotification) => void;
const toastListeners = new Set<ToastListener>();

export const toast = {
  success: (msg: string, ..._args: any[]) => {
    console.log(`SUCCESS: ${msg}`);
    const item: ToastNotification = { id: Date.now().toString() + Math.random(), type: 'success', message: msg };
    toastListeners.forEach(listener => listener(item));
  },
  error: (msg: string, ..._args: any[]) => {
    console.log(`ERROR: ${msg}`);
    const item: ToastNotification = { id: Date.now().toString() + Math.random(), type: 'error', message: msg };
    toastListeners.forEach(listener => listener(item));
  },
  info: (msg: string, ..._args: any[]) => {
    console.log(`INFO: ${msg}`);
    const item: ToastNotification = { id: Date.now().toString() + Math.random(), type: 'info', message: msg };
    toastListeners.forEach(listener => listener(item));
  }
};

const AppContext = createContext<any>(null);

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};

export const MOTIVATIONAL_HADITHS = [
  "خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ",
  "الَّذِي يَقْرَأُ الْقُرْآنَ وَهُوَ مَاهِرٌ بِهِ مَعَ السَّفَرَةِ الْكِرَامِ الْبَرَرَةِ",
  "اقْرَؤُوا الْقُرْآنَ فَإِنَّهُ يَأْتِي يَوْمَ الْقِيَامَةِ شَفِيعًا لِأَصْحَابِهِ",
  "مَنْ قَرَأَ حَرْفًا مِنْ كِتَابِ اللَّهِ فَلَهُ بِهِ حَسَنَةٌ وَالْحَسَنَةُ بِعَشْرِ أَمْثَالِهَا",
  "يُقَالُ لِصَاحِبِ الْقُرْآنِ: اقْرَأْ وَارْتَقِ وَرَتِّلْ كَمَا كُنْتَ تُرَتِّلُ فِي الدُّنْيَا"
];

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Keep a room invite code from the address (/room/<code> or ?code=) before the view sync below
  // rewrites the address to "/". It is joined once the player is logged in (joinPendingRoom).
  useState(() => saveRoomCodeFromLocation());
  const [view, setViewState] = useState<View>(() => {
    try {
      if (typeof window !== 'undefined') {
        const seg = (window.location.pathname || '').replace(/^\/+|\/+$/g, '').split('/')[0] || '';
        if (seg !== 'city' && VALID_VIEWS.includes(seg as View)) {
          return seg as View;
        }
      }
      const saved = sessionStorage.getItem('current_app_view');
      if (saved && saved !== 'city' && VALID_VIEWS.includes(saved as View)) {
        return saved as View;
      }
    } catch (e) { }
    return 'home';
  });

  const hideGroupChallengeRef = useRef<boolean>((() => {
    try {
      const saved = localStorage.getItem('cached_system_settings');
      return saved ? Boolean(JSON.parse(saved)?.hideGroupChallenge) : false;
    } catch {
      return false;
    }
  })());
  const GROUP_ONLY_VIEWS: ReadonlySet<View> = new Set(['group_menu', 'group_waiting', 'group_game', 'group_create', 'group_join']);

  const setView = useCallback((next: View | ((prev: View) => View)) => {
    setViewState(prev => {
      const rawNextView = typeof next === 'function' ? next(prev) : next;
      const nextView: View = (hideGroupChallengeRef.current && GROUP_ONLY_VIEWS.has(rawNextView))
        ? 'challenges'
        : rawNextView;
      if (nextView === prev) return prev;

      // The group results screen needs a room. Late realtime events / responses from a room the
      // player already left (or the /challenge/results deep link they trigger) must not pull the
      // player back there: every real path sets the room first.
      if (nextView === 'group_game' && !roomRef.current) {
        let savedRoomId: string | null = null;
        try { savedRoomId = localStorage.getItem('activeRoomId'); } catch (e) { }
        if (!savedRoomId) {
          console.info('[setView] ignored group_game: no active room');
          return prev;
        }
      }

      try {
        sessionStorage.setItem('current_app_view', nextView);
      } catch (e) { }

      // The address only: how many steps back takes is decided by the layers (lib/backLayers.ts).
      setAddress(nextView === 'home' ? '/' : `/${nextView}`, nextView);
      return nextView;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.history) return;
    if (window.history.state?.view !== view) setAddress(view === 'home' ? '/' : `/${view}`, view);
  }, []);
  const [adminToken, setAdminToken] = useState<string | null>(localStorage.getItem('quran_admin_token'));
  const [isSuperAdmin, setIsSuperAdmin] = useState<boolean>(localStorage.getItem('quran_admin_super') === 'true');
  const [adminRole, setAdminRole] = useState<string>(() => localStorage.getItem('quran_admin_role') || '');
  const [adminUsername, setAdminUsername] = useState<string>(() => localStorage.getItem('quran_admin_username') || '');
  const [adminName, setAdminName] = useState<string>(() => localStorage.getItem('quran_admin_name') || '');
  const [canManageUsers, setCanManageUsers] = useState<boolean>(() => localStorage.getItem('quran_admin_can_manage_users') === 'true');
  const [adminId, setAdminId] = useState<number | null>(() => {
    const saved = localStorage.getItem('quran_admin_id');
    return saved ? parseInt(saved) : null;
  });

  const isNativeApp = typeof window !== 'undefined' && (
    !!(window as any).Capacitor?.isNativePlatform?.() ||
    window.location.protocol === 'capacitor:'
  );

  const [shareCopied, setShareCopied] = useState(false);
  const [showDownloadModal, setShowDownloadModal] = useState(false);

  const handleShareApp = useCallback(async () => {
    const playStoreUrl = 'https://play.google.com/store/apps/details?id=com.mateen.game';
    const webUrl = typeof window !== 'undefined' ? window.location.origin : 'https://mateen.me';
    const shareUrl = playStoreUrl;
    const shareData = {
      title: 'تطبيق متين للقرآن الكريم',
      text: 'تطبيق متين لمراجعة وحفظ القرآن الكريم والمتشابهات اللفظية والتحديات القرآنية! متاح على متجر Google Play وعبر الويب:\n' + playStoreUrl + '\n' + webUrl,
      url: shareUrl
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    try {
      if (shareUrl) {
        await navigator.clipboard.writeText(`${shareData.text}`);
        setShareCopied(true);
        setTimeout(() => setShareCopied(false), 2500);
      }
    } catch { }
  }, []);

  // Google Play Testers state & automatic real-time sync
  const [showGooglePlayModal, setShowGooglePlayModal] = useState(false);
  const [testerEmail, setTesterEmail] = useState(() => {
    try {
      return localStorage.getItem('mateen_tester_email') || '';
    } catch {
      return '';
    }
  });
  const [testerStatus, setTesterStatus] = useState<'idle' | 'loading' | 'pending' | 'approved' | 'rejected' | 'error'>('idle');
  const [testerMessage, setTesterMessage] = useState('');
  const [internalTestLink, setInternalTestLink] = useState('https://play.google.com/apps/testing/com.mateen.game');
  const [isCheckingSavedStatus, setIsCheckingSavedStatus] = useState(false);

  const checkTesterStatus = useCallback(async (emailToCheck: string, isSilent = false) => {
    const clean = (emailToCheck || '').trim().toLowerCase();
    if (!clean || !clean.includes('@') || !clean.includes('.') || clean.indexOf('@') >= clean.lastIndexOf('.')) return;
    if (!isSilent) setIsCheckingSavedStatus(true);
    try {
      const res = await fetch(`/api/settings?target=testers&email=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (res.ok && data.success && data.registered) {
        if (data.status === 'APPROVED') {
          setTesterStatus('approved');
          setTesterMessage('تهانينا! تمت الموافقة على طلبك بنجاح. يمكنك الآن فتح الرابط وتثبيت التطبيق.');
          if (data.internalTestUrl) setInternalTestLink(data.internalTestUrl);
        } else if (data.status === 'REJECTED') {
          setTesterStatus('rejected');
          setTesterMessage('طلبك قيد المراجعة أو تم رفضه. يمكنك إرسال طلب جديد.');
        } else {
          setTesterStatus('pending');
          setTesterMessage('طلبك قيد المراجعة حالياً من قبل الإدارة. سيتم تفعيل حسابك وإظهار رابط التثبيت تلقائياً فور الموافقة عليه.');
        }
      } else {
        if (!isSilent) {
          setTesterStatus('idle');
        }
      }
    } catch (err) {
      console.error('Error checking tester status:', err);
    } finally {
      if (!isSilent) setIsCheckingSavedStatus(false);
    }
  }, []);

  // Automatic real-time status polling for saved registered tester email
  useEffect(() => {
    const saved = localStorage.getItem('mateen_tester_email');
    if (!saved || !saved.includes('@') || !saved.includes('.')) return;

    // Immediate check
    checkTesterStatus(saved, true);

    if (testerStatus === 'approved') return;

    const timer = setInterval(() => {
      const currentSaved = localStorage.getItem('mateen_tester_email');
      if (currentSaved && currentSaved.includes('@') && currentSaved.includes('.')) {
        checkTesterStatus(currentSaved, true);
      }
    }, 8000);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const currentSaved = localStorage.getItem('mateen_tester_email');
        if (currentSaved && currentSaved.includes('@') && currentSaved.includes('.')) {
          checkTesterStatus(currentSaved, true);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [testerStatus, checkTesterStatus]);

  const handleRegisterTester = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = testerEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@') || !clean.includes('.')) {
      setTesterStatus('error');
      setTesterMessage('يرجى إدخال بريد إلكتروني صحيح (Gmail)');
      return;
    }
    setTesterStatus('loading');
    setTesterMessage('');
    try {
      const res = await fetch('/api/settings?target=testers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: clean })
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'حدث خطأ أثناء إرسال الطلب');
      }
      try {
        localStorage.setItem('mateen_tester_email', clean);
      } catch { }
      if (data.status === 'APPROVED') {
        setTesterStatus('approved');
        setTesterMessage(data.message || 'تهانينا! تم قبول طلبك بنجاح.');
        if (data.internalTestUrl) setInternalTestLink(data.internalTestUrl);
      } else {
        setTesterStatus('pending');
        setTesterMessage(data.message || 'تم إرسال طلب انضمامك للتجربة بنجاح! بانتظار موافقة الإدارة.');
      }
    } catch (err: any) {
      setTesterStatus('error');
      setTesterMessage(err.message || 'تعذر إرسال الطلب، يرجى المحاولة لاحقاً');
    }
  };

  const handleResetTesterForm = () => {
    try {
      localStorage.removeItem('mateen_tester_email');
    } catch { }
    setTesterEmail('');
    setTesterStatus('idle');
    setTesterMessage('');
  };

  const [systemSettings, setSystemSettings] = useState<{
    hideAudioChallenge: boolean;
    hideCompletionChallenge: boolean;
    hideSurahChallenge: boolean;
    hideIslamicVideos: boolean;
    hideCity: boolean;
    hideGroupChallenge: boolean;
  }>(() => {
    try {
      const saved = localStorage.getItem('cached_system_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          hideAudioChallenge: !!parsed.hideAudioChallenge,
          hideCompletionChallenge: !!parsed.hideCompletionChallenge,
          hideSurahChallenge: !!parsed.hideSurahChallenge,
          hideIslamicVideos: !!parsed.hideIslamicVideos,
          hideCity: !!parsed.hideCity,
          hideGroupChallenge: !!parsed.hideGroupChallenge
        };
      }
    } catch { }
    return {
      hideAudioChallenge: false, // Visible until the founder hides it (admin dashboard)
      hideCompletionChallenge: false,
      hideSurahChallenge: false,
      hideIslamicVideos: false,
      hideCity: false,
      hideGroupChallenge: false
    };
  });
  hideGroupChallengeRef.current = Boolean(systemSettings.hideGroupChallenge);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings');
      if (res.ok) {
        const data = await res.json();
        const newSettings = {
          hideAudioChallenge: !!data.hideAudioChallenge,
          hideCompletionChallenge: !!data.hideCompletionChallenge,
          hideSurahChallenge: !!data.hideSurahChallenge,
          hideIslamicVideos: !!data.hideIslamicVideos,
          hideCity: !!data.hideCity,
          hideGroupChallenge: !!data.hideGroupChallenge
        };
        hideGroupChallengeRef.current = newSettings.hideGroupChallenge;
        setSystemSettings(newSettings);
        // Not in the kept settings: the support stays hidden when they cannot be read, and the chat keeps its own note (chatStore.ts)
        // Not said: a server from before it
        presenceStore.settingsRead(data.chatPrivacy === undefined ? false : data.chatPrivacy);
        chatStore.allow(data.chatVisible === true);
        supportStore.allow(data.supportVisible === true);
        try {
          localStorage.setItem('cached_system_settings', JSON.stringify(newSettings));
        } catch { }
        return newSettings;
      }
    } catch (e) {
      console.warn('Failed to fetch settings (offline fallback active):', e);
    }
    presenceStore.settingsRead(null);
  }, []);

  useEffect(() => {
    fetchSettings();
    // The answer never came: the online state does not wait for it
    const limit = setTimeout(() => presenceStore.settingsRead(null), 10_000);
    return () => clearTimeout(limit);
  }, [fetchSettings]);

  const fetchWhoAmICategories = useCallback(async () => {
    try {
      const res = await fetch('/api/who-am-i?action=categories');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setWhoAmIAvailableCategories(data.categories);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch who-am-i categories:', e);
    }
  }, []);

  useEffect(() => {
    fetchWhoAmICategories();
  }, [fetchWhoAmICategories]);


  const getInitialChallenges = (): any[] => {
    try {
      const saved = localStorage.getItem('cached_challenges');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return defaultChallenges;
  };

  const [challenges, setChallenges] = useState<any[]>(getInitialChallenges);
  const [completedChallengeIds, setCompletedChallengeIds] = useState<Set<number>>(() => {
    try {
      const saved = localStorage.getItem('quran_completed_ids') || localStorage.getItem('quran_completed_challenges');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [activeListTab, setActiveListTab] = useState<'available' | 'completed'>('available');
  const [challengesLoading, setChallengesLoading] = useState(false);
  const [challengesError, setChallengesError] = useState<string | null>(null);

  const [playerName, setPlayerName] = useState<string | null>(localStorage.getItem('quran_player_name'));
  const [playerUsername, setPlayerUsername] = useState<string | null>(localStorage.getItem('quran_player_username'));
  const [uniquePlayerId, setUniquePlayerId] = useState<string | null>(() => localStorage.getItem('quran_unique_player_id'));
  const [playerId, setPlayerId] = useState<number | string | null>(() => localStorage.getItem('quran_player_id'));

  // Players this player blocked (server: api/friends.ts blocked-list). Read at login and after
  // every block or unblock; used to hide them from lists and to drop their room invites.
  const [blockedPlayers, setBlockedPlayers] = useState<BlockedPlayer[]>([]);
  const blockedPlayersRef = useRef<BlockedPlayer[]>([]);
  useEffect(() => { blockedPlayersRef.current = blockedPlayers; }, [blockedPlayers]);
  const refreshBlockedPlayers = useCallback(async () => {
    if (!hasPlayerToken()) { setBlockedPlayers([]); return; }
    const list = await fetchBlockedPlayers();
    if (list) setBlockedPlayers(list);
  }, []);
  useEffect(() => {
    if (playerId) void refreshBlockedPlayers();
    else setBlockedPlayers([]);
  }, [playerId, refreshBlockedPlayers]);
  const [totalPoints, setTotalPoints] = useState<number>(() => Number(localStorage.getItem('quran_total_points')) || 0);
  const [cups, setCups] = useState(() => parseInt(localStorage.getItem('quran_total_cups') || localStorage.getItem('quran_cups') || '0'));

  // Friends & Profile State
  const [isFriendsModalOpen, setIsFriendsModalOpen] = useState(false);
  const [pendingFriendRequestsCount, setPendingFriendRequestsCount] = useState<number>(0);
  const [selectedProfilePlayer, setSelectedProfilePlayer] = useState<any | null>(null);
  const [incomingRoomInvite, setIncomingRoomInvite] = useState<any | null>(null);

  // ==========================================
  // Daily Mystery Gift (صندوق الهدية اليومية والتحقق الذكي)
  // ==========================================
  const getTodayDateKey = (): string => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const [dailyGift, setDailyGift] = useState<DailyMysteryGift>(() => {
    const todayKey = getTodayDateKey();
    const config = getDailyChallengeConfigForDate(todayKey);

    try {
      const saved = localStorage.getItem('quran_daily_mystery_gift');
      if (saved) {
        const parsed: DailyMysteryGift = JSON.parse(saved);
        if (parsed && parsed.date === todayKey) {
          const attempts = parsed.attemptsCount ? Math.max(1, parsed.attemptsCount) : 1;
          const currentReward = parsed.isClaimed
            ? (parsed.rewardPoints || calculateDecayingPoints(attempts))
            : calculateDecayingPoints(attempts);
          return {
            ...parsed,
            type: 'daily_chest_challenge',
            category: parsed.category || config.category,
            categoryTitle: parsed.categoryTitle || config.categoryTitle,
            title: parsed.title || config.title,
            actionButtonText: parsed.actionButtonText || config.actionButtonText,
            description: parsed.description || config.description,
            target: parsed.target || config.target,
            maxLives: parsed.maxLives || config.maxLives,
            rewardPoints: currentReward,
            attemptsCount: attempts
          };
        }
      }
    } catch (e) {
      console.error('Error reading quran_daily_mystery_gift from localStorage:', e);
    }

    return {
      id: `mystery_${todayKey}`,
      date: todayKey,
      isRevealed: false,
      type: 'daily_chest_challenge',
      category: config.category,
      categoryTitle: config.categoryTitle,
      title: config.title,
      actionButtonText: config.actionButtonText,
      description: config.description,
      target: config.target,
      currentProgress: 0,
      isCompleted: false,
      isClaimed: false,
      rewardPoints: 50,
      maxLives: config.maxLives,
      attemptsCount: 1
    };
  });

  const dailyGiftRef = useRef(dailyGift);
  useEffect(() => {
    dailyGiftRef.current = dailyGift;
  }, [dailyGift]);

  // Periodic LocalStorage persistence every 5 seconds (safeguards against unexpected close)
  useEffect(() => {
    const timer = setInterval(() => {
      if (dailyGiftRef.current) {
        try {
          localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(dailyGiftRef.current));
        } catch (e) {
          console.error('Failed to auto-save daily gift:', e);
        }
      }
    }, 5000);

    return () => clearInterval(timer);
  }, []);

  const revealDailyGift = useCallback(() => {
    setDailyGift(prev => {
      if (prev.isRevealed) return prev;
      const updated = { ...prev, isRevealed: true };
      dailyGiftRef.current = updated;
      try {
        localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(updated));
      } catch (e) { }
      return updated;
    });
  }, []);

  const recordDailyChestRetry = useCallback(() => {
    setDailyGift(prev => {
      const nextAttempts = (prev.attemptsCount || 1) + 1;
      const nextRewardPoints = calculateDecayingPoints(nextAttempts);
      const updated: DailyMysteryGift = {
        ...prev,
        attemptsCount: nextAttempts,
        rewardPoints: nextRewardPoints
      };
      dailyGiftRef.current = updated;
      try {
        localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(updated));
      } catch (e) { }
      return updated;
    });
  }, []);

  const completeDailyChestChallenge = useCallback(() => {
    setDailyGift(prev => {
      const attempts = prev.attemptsCount || 1;
      const finalPoints = calculateDecayingPoints(attempts);
      const updated: DailyMysteryGift = {
        ...prev,
        currentProgress: prev.target,
        isCompleted: true,
        rewardPoints: finalPoints
      };
      dailyGiftRef.current = updated;
      try {
        localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(updated));
      } catch (e) { }
      return updated;
    });
  }, []);

  const incrementDailyGiftReadingTime = useCallback((seconds: number = 1) => {
    setDailyGift(prev => {
      if (!prev.isRevealed || prev.type !== 'reading_time' || prev.isCompleted) return prev;
      const nextProgress = Math.min(prev.target, prev.currentProgress + seconds);
      const isCompleted = nextProgress >= prev.target;
      const updated = {
        ...prev,
        currentProgress: nextProgress,
        isCompleted
      };
      if (isCompleted) {
        dailyGiftRef.current = updated;
        try {
          localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(updated));
        } catch (e) { }
      }
      return updated;
    });
  }, []);

  const recordDailyGiftRoomMatch = useCallback(() => {
    setDailyGift(prev => {
      if (!prev.isRevealed || prev.type !== 'room_challenge' || prev.isCompleted) return prev;
      const nextProgress = Math.min(prev.target, prev.currentProgress + 1);
      const isCompleted = nextProgress >= prev.target;
      const updated = {
        ...prev,
        currentProgress: nextProgress,
        isCompleted
      };
      dailyGiftRef.current = updated;
      try {
        localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(updated));
      } catch (e) { }
      return updated;
    });
  }, []);

  const claimDailyGiftReward = useCallback(async () => {
    const gift = dailyGiftRef.current;
    if (!gift || !gift.isCompleted || gift.isClaimed) return;
    const attempts = gift.attemptsCount || 1;
    const points = calculateDecayingPoints(attempts);

    let nextLocalPoints = 0;
    setTotalPoints(current => {
      nextLocalPoints = current + points;
      try {
        localStorage.setItem('quran_total_points', String(nextLocalPoints));
      } catch (e) { }
      return nextLocalPoints;
    });

    toast.success(`🎉 مبارك! تم استلام مكافأة صندوق اليوم (+${points} نقطة)!`);

    const updated: DailyMysteryGift = {
      ...gift,
      isClaimed: true
    };
    setDailyGift(updated);
    dailyGiftRef.current = updated;
    try {
      localStorage.setItem('quran_daily_mystery_gift', JSON.stringify(updated));
    } catch (e) { }

    // Immediate database update with gift reward points
    const ident = playerUsername || playerName || localStorage.getItem('quran_player_username') || localStorage.getItem('quran_player_name');
    if (ident) {
      try {
        const res = await fetch('/api/player-score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: playerUsername || localStorage.getItem('quran_player_username'),
            name: playerName || localStorage.getItem('quran_player_name'),
            points: points,
            rewardPoints: points,
            isReward: true,
            source: 'mystery_gift',
            totalPoints: nextLocalPoints
          })
        });
        if (res.ok) {
          const data = await res.json();
          const p = data?.player || data?.user || data;
          if (p && typeof p.points === 'number') {
            setTotalPoints(p.points);
            try {
              localStorage.setItem('quran_total_points', String(p.points));
            } catch (e) { }
          }
        }
      } catch (err) {
        console.error('Failed to sync daily gift points to backend:', err);
      }
    }
  }, [playerUsername, playerName]);

  // Islamic Occasions & Sunan (مواسم الطاعات وسنن الأيام)
  const [isOccasionsModalOpen, setIsOccasionsModalOpen] = useState(false);
  const [selectedOccasionId, setSelectedOccasionId] = useState<string | null>(null);
  const [hijriDate, setHijriDate] = useState<HijriDateInfo>(() => getHijriDate());
  const [upcomingOccasions, setUpcomingOccasions] = useState<IslamicOccasion[]>(() => getUpcomingOccasions(15));
  const [nearestOccasion, setNearestOccasion] = useState<IslamicOccasion>(() => getNearestOccasion());

  const openOccasionById = useCallback((occasionIdOrKey?: string | null) => {
    setSelectedOccasionId(occasionIdOrKey && occasionIdOrKey.trim() ? occasionIdOrKey.trim() : null);
    setIsOccasionsModalOpen(true);
  }, []);

  useEffect(() => {
    const h = getHijriDate();
    setHijriDate(h);
    setUpcomingOccasions(getUpcomingOccasions(15));
    setNearestOccasion(getNearestOccasion());
    syncAladhanHijri().catch(() => { });
  }, []);
  const [showProfileDecoration, setShowProfileDecoration] = useState(() => localStorage.getItem('quran_show_decoration') !== 'false');
  const [userCertificates, setUserCertificates] = useState<{ category: string, date: string, name: string, score?: string }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('quran_user_certificates') || '[]');
    } catch {
      return [];
    }
  });
  const [showCertificate, setShowCertificate] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<'seerah' | 'general'>('seerah');

  // Game Gamification: Explicit Decoration State
  const [activeFrame, setActiveFrame] = useState<string | null>(() => localStorage.getItem('quran_active_frame'));
  const [isNameDecorated, setIsNameDecorated] = useState(() => localStorage.getItem('quran_name_decorated') === 'true');

  // Preset profile picture (public/avatars, players."avatarId"); null = first letter.
  const [avatarId, setAvatarIdState] = useState<string | null>(() => {
    const v = localStorage.getItem('quran_avatar_id');
    return isValidAvatarId(v) ? v : null;
  });
  const applyAvatarId = useCallback((value: unknown) => {
    const id = isValidAvatarId(value) ? value : null;
    setAvatarIdState(id);
    if (id) localStorage.setItem('quran_avatar_id', id);
    else localStorage.removeItem('quran_avatar_id');
  }, []);

  // Determine user's active achievement
  const getActiveAchievement = () => {
    // 1. Check Seerah (Full Completion: 3 groups / 60 questions)
    const seerahSaved = localStorage.getItem('quran_quiz_progress_seerah');
    if (seerahSaved) {
      try {
        const parsed = JSON.parse(seerahSaved);
        if ((parsed.easy >= 3 && parsed.hard >= 3) || (Number(parsed.score || 0) >= 60)) return 'seerah';
      } catch { }
    }

    // 2. Check General (Full Completion: 5 groups / 100 questions)
    const generalSaved = localStorage.getItem('quran_quiz_progress_general');
    if (generalSaved) {
      try {
        const parsed = JSON.parse(generalSaved);
        if (parsed.easy >= 5 && parsed.hard >= 5) return 'general';
      } catch { }
    }

    return 'none';
  };

  // Requirement 1: If user selects "no frame" (null or 'none'), do NOT fallback to achievements
  const userAchievement = (activeFrame === 'seerah' || activeFrame === 'general')
    ? activeFrame
    : (activeFrame === null || activeFrame === 'none' || activeFrame === '')
      ? 'none'
      : getActiveAchievement();
  const safeAchievement = userAchievement && achievementStyles[userAchievement] ? userAchievement : 'none';
  const currentStyle = achievementStyles[safeAchievement];
  const isElite = safeAchievement !== 'none';

  const [leaderboard, setLeaderboard] = useState<LeaderboardUser[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('quran_leaderboard') || '[]');
      return Array.isArray(saved) ? saved.sort(compareLeaderboardUsers) : [];
    } catch {
      return [];
    }
  });

  const [totalUsersCount, setTotalUsersCount] = useState<number>(() => {
    return Number(localStorage.getItem('quran_total_users_count')) || 0;
  });

  const [userLeaderboardRank, setUserLeaderboardRank] = useState<number | null>(() => {
    const saved = localStorage.getItem('quran_user_leaderboard_rank');
    return saved ? Number(saved) : null;
  });

  const [isSyncing, setIsSyncing] = useState(false);

  // Power-ups Inventory State ({ freeze: number, fiftyFifty: number })
  const [powerups, setPowerups] = useState<{ freeze: number; fiftyFifty: number }>(() => {
    const freeze = Number(localStorage.getItem('quran_freeze_count') ?? 3);
    const fiftyFifty = Number(localStorage.getItem('quran_delete_two_count') ?? 3);
    return {
      freeze: isNaN(freeze) ? 3 : freeze,
      fiftyFifty: isNaN(fiftyFifty) ? 3 : fiftyFifty
    };
  });
  const [freezeTimeCount, setFreezeTimeCount] = useState<number>(() => powerups.freeze);
  const [deleteTwoCount, setDeleteTwoCount] = useState<number>(() => powerups.fiftyFifty);
  const [isFreezeActive, setIsFreezeActive] = useState(false);
  const [freezeSecondsLeft, setFreezeSecondsLeft] = useState(0);
  const [isPowerUpUsedThisQuestion, setIsPowerUpUsedThisQuestion] = useState(false);
  const [eliminatedOptionIndices, setEliminatedOptionIndices] = useState<number[]>([]);
  const [isPurchasingPowerup, setIsPurchasingPowerup] = useState(false);

  useEffect(() => {
    setFreezeTimeCount(powerups.freeze);
    setDeleteTwoCount(powerups.fiftyFifty);
  }, [powerups.freeze, powerups.fiftyFifty]);

  // Cosmetics State
  const [showCosmeticStore, setShowCosmeticStore] = useState(false);
  const [ownedCosmetics, setOwnedCosmetics] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('quran_owned_cosmetics') || '[]');
    } catch {
      return [];
    }
  });
  const [equippedNameColor, setEquippedNameColor] = useState<string | null>(() => {
    return localStorage.getItem('quran_equipped_name_color') || null;
  });
  const [equippedTitle, setEquippedTitle] = useState<string | null>(null);
  const [equippedEffect, setEquippedEffect] = useState<string | null>(null);
  const [selectedSurahId, setSelectedSurahId] = useState<number | null>(null);
  const [selectedAdhkarCategoryId, setSelectedAdhkarCategoryId] = useState<string | null>(null);
  const [adhkarProgress, setAdhkarProgress] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [adhkarSearchQuery, setAdhkarSearchQuery] = useState('');
  const [isSearchSubmitted, setIsSearchSubmitted] = useState(false);
  const [selectedJuz, setSelectedJuz] = useState<number | null>(null);
  const [selectedSkillJuzs, setSelectedSkillJuzs] = useState<number[]>([]);
  const [selectedSkillSurahs, setSelectedSkillSurahs] = useState<string[]>([]);
  const [skillsScopeMode, setSkillsScopeMode] = useState<'juz' | 'surah'>('juz');
  const [skillSurahSearch, setSkillSurahSearch] = useState<string>('');
  const [selectedSkillCount, setSelectedSkillCount] = useState<number>(10);
  const [isJuzMenuOpen, setIsJuzMenuOpen] = useState(false);
  const [isSurahMenuOpen, setIsSurahMenuOpen] = useState(false);
  const [mushafZoomScale, setMushafZoomScale] = useState(1);
  const [pageTurnDirection, setPageTurnDirection] = useState<'next' | 'prev'>('next');
  const [selectedHadith, setSelectedHadith] = useState<Hadith | null>(null);

  const [librarySettings, setLibrarySettings] = useState<UserPreferences>(() => {
    try {
      const saved = localStorage.getItem('quran_mushaf_settings');
      return normalizeUserPreferences(saved ? JSON.parse(saved) : undefined);
    } catch {
      return normalizeUserPreferences(undefined);
    }
  });
  const receiveInvitesRef = useRef<boolean>(shouldAcceptIncomingInvite(librarySettings));
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      Boolean((window.navigator as any)?.standalone)
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    const handleAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsPwaInstalled(true);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallPwa = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredInstallPrompt || typeof deferredInstallPrompt.prompt !== 'function') {
      return 'unavailable';
    }
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      setDeferredInstallPrompt(null);
      if (choice?.outcome === 'accepted') {
        setIsPwaInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, [deferredInstallPrompt]);

  const [isExitModalOpen, setIsExitModalOpen] = useState(false);
  const [isResignModalOpen, setIsResignModalOpen] = useState(false);
  const [isCancelRoomModalOpen, setIsCancelRoomModalOpen] = useState(false);
  const [isNextChallengeModalOpen, setIsNextChallengeModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isRoomActionLoading, setIsRoomActionLoading] = useState(false);

  const [toastMessage, setToastMessage] = useState<ToastNotification | null>(null);
  const toastTimerRef = useRef<any>(null);

  useEffect(() => {
    const handleToast = (item: ToastNotification) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToastMessage(item);
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
      }, 3500);
    };
    toastListeners.add(handleToast);
    const sessionEndedMessage = takeSessionEndedMessage();
    if (sessionEndedMessage) {
      handleToast({ id: `session-ended-${Date.now()}`, type: 'error', message: sessionEndedMessage });
    }
    return () => {
      toastListeners.delete(handleToast);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const [playerAuthMode, setPlayerAuthMode] = useState<'register' | 'login'>('login');
  const [nameInput, setNameInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  // When the server answers 429 (too many wrong logins): the time (ms) the form may try again.
  // Kept in memory only; the server stays the reference.
  const [loginRetryUntil, setLoginRetryUntil] = useState<number | null>(null);
  const [pendingDeletionRestore, setPendingDeletionRestore] = useState<{
    message: string;
    username: string;
    password: string;
    scheduledDeleteAt?: string;
  } | null>(null);
  // The server refused the known default password: the login waits for a new one.
  const [requiredPasswordChange, setRequiredPasswordChange] = useState<{
    username: string;
    password: string;
    error?: string;
  } | null>(null);
  const [hasAgreedToPrivacy, setHasAgreedToPrivacy] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [privacyModalInitialTab, setPrivacyModalInitialTab] = useState<'privacy' | 'terms'>('privacy');
  const [activeWhatsNewAlbum, setActiveWhatsNewAlbum] = useState<WhatsNewAlbum | null>(null);
  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);
  const whatsNewAutoCheckedRef = useRef<string | null>(null);

  const openWhatsNewModal = useCallback(() => {
    setIsWhatsNewOpen(true);
  }, []);

  const closeWhatsNewModal = useCallback(() => {
    setIsWhatsNewOpen(false);
    try {
      const key = whatsNewViewKey(activeWhatsNewAlbum);
      if (key) localStorage.setItem('quran_seen_whats_new_key', key);
    } catch {}
  }, [activeWhatsNewAlbum]);

  useEffect(() => {
    if (!playerName || pendingDeletionRestore) return;
    const sessionCheckKey = String(playerId || playerName);
    if (whatsNewAutoCheckedRef.current === sessionCheckKey) return;
    whatsNewAutoCheckedRef.current = sessionCheckKey;

    let cancelled = false;
    fetch('/api/settings?target=whats-new')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const album = data.activeAlbum as WhatsNewAlbum | null;
        setActiveWhatsNewAlbum(album);
        if (album && Array.isArray(album.slides) && album.slides.length > 0 && view !== 'admin') {
          const seenKey = whatsNewViewKey(album);
          if (seenKey && localStorage.getItem('quran_seen_whats_new_key') !== seenKey) {
            setIsWhatsNewOpen(true);
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [playerId, playerName, pendingDeletionRestore, view]);

  const openPrivacyModal = useCallback((tab: 'privacy' | 'terms' = 'privacy') => {
    setPrivacyModalInitialTab(tab);
    setShowPrivacyModal(true);
  }, []);

  // 1v1 State
  const roomRef = useRef<any>(null);
  /** The ASYNC room whose question is on screen now (null: none). */
  const asyncRoomOnScreenRef = useRef<string | null>(null);
  /**
   * A room response that arrived after a wait belongs to the room still on screen. A late answer
   * for the previous room (play again: results -> new room) must never bring it back or jump to
   * its results.
   */
  const isCurrentRoomResponse = (data: any) => isCurrentRoom(roomRef, data);
  const [room, _setRoom] = useState<any>(null);
  // roomRef always holds the room object, also after setRoom(prev => next) (see lib/roomState).
  const setRoom = createRoomSetter(_setRoom, roomRef);
  // Room sync (see src/lib/roomSync.ts): one serial send queue per player, and the latest resync
  // function (re-assigned every render so it never uses stale state).
  const roomSendQueueRef = useRef(createSerialQueue());
  // Room questions: was the page hidden longer than AWAY_NO_SCORE_MS during the current one?
  const awayTrackerRef = useRef<AwayTracker | null>(null);
  /** This question scores zero (page hidden too long while it was on screen). Rooms only. */
  const isAwayThisQuestion = () => Boolean(roomRef.current?.id && awayTrackerRef.current?.isAway());
  const notifyAwayNoScore = () => toast.info(`لم تُحتسب نقاط هذا السؤال لأنك غادرت الشاشة أكثر من ${Math.round(AWAY_NO_SCORE_MS / 1000)} ثوانٍ`);
  const roomResyncRef = useRef<(reason: string) => void>(() => {});
  // SYNC answers: one request at a time per player (the ASYNC queue), retried on network errors / 5xx.
  // Any refusal (409 STALE_QUESTION / TIME_UP / OUT_OF_ORDER / BAD_QUESTION) or a failure after the
  // retries re-syncs the room quietly (src/lib/roomUi.ts sendRoomAnswer); no error is shown.
  const sendSyncRoomAnswer = (body: Record<string, any>, onAccepted: (data: any) => void) => {
    roomSendQueueRef.current(() => sendRoomAnswer(body, {
      post: (b) => postWithRetry('/api/1v1', b),
      onAccepted,
      resync: () => roomResyncRef.current('stale'),
    }));
  };

  /**
   * The server is the judge: when its reply holds its verdict on this answer, the session tallies
   * (score, right / wrong, the answer's line in the review) follow it. The immediate right / wrong
   * shown on screen stays the local one; without a verdict in the reply nothing changes.
   */
  const applyServerVerdict = (data: any, qIndex: number, question: any, local: { isCorrect: boolean; points: number }) => {
    const verdict = serverAnswerVerdict(data, playerName, playerUsername, qIndex);
    const fix = verdictCorrection(verdict, local);
    if (!fix || !verdict) return;
    if (fix.points) setSessionScore(prev => Math.max(0, prev + fix.points));
    if (fix.correct) {
      setSessionCorrect(prev => Math.max(0, prev + fix.correct));
      setSessionWrong(prev => Math.max(0, prev - fix.correct));
    }
    setSessionMistakes(prev => prev.map(m => (m?.challenge === question
      ? { ...m, isFullyCorrect: verdict.isCorrect, pointsEarned: verdict.pointsEarned }
      : m)));
  };
  const roomResyncInFlightRef = useRef(false);
  const prevParticipantsCount = useRef<number>(0);
  const prevRoomStatus = useRef<string>('WAITING');
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [isJoiningRoom, setIsJoiningRoom] = useState(false);
  const [v1Error, setV1Error] = useState<string | null>(null);
  const [v1Polling, setV1Polling] = useState(false);
  const [v1GameModes, setV1GameModes] = useState<('audio' | 'complete' | 'surah' | 'islamic' | 'who_am_i')[]>(() => {
    try {
      const saved = localStorage.getItem('cached_system_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.hideCompletionChallenge) return ['complete'];
        if (!parsed.hideSurahChallenge) return ['surah'];
        if (!parsed.hideAudioChallenge) return ['audio'];
        return ['islamic'];
      }
    } catch { }
    return ['complete'];
  });
  const [whoAmIQuestionCount, setWhoAmIQuestionCount] = useState<number>(10);
  const [whoAmICategory, setWhoAmICategory] = useState<string>('الصحابة');
  // Categories come from the database (/api/who-am-i?action=categories, with question counts);
  // nothing is chosen until the player chooses (no default category that may not exist).
  const [whoAmIAvailableCategories, setWhoAmIAvailableCategories] = useState<{ id: string; name: string; count: number; icon?: string }[]>([]);
  const [selectedWhoAmICategories, setSelectedWhoAmICategories] = useState<string[]>([]);
  const [whoAmICategoryCounts, setWhoAmICategoryCounts] = useState<Record<string, number>>({});
  const [islamicRoomCategories, setIslamicRoomCategories] = useState<string[]>(['akida']);
  const [islamicRoomLevels, setIslamicRoomLevels] = useState<(1 | 2 | 3)[]>([1]);
  const [islamicRoomTopics, setIslamicRoomTopics] = useState<string[]>(['all']);
  const [showIslamicConfigModal, setShowIslamicConfigModal] = useState<boolean>(false);
  const [v1Timer, setV1Timer] = useState(false);
  const [v1QuestionCount, setV1QuestionCount] = useState(10);
  const [skillQuestionCounts, setSkillQuestionCounts] = useState<Record<'audio' | 'complete' | 'surah', number>>({
    audio: 0,
    complete: 5,
    surah: 0
  });
  const [islamicTopicQuestionCounts, setIslamicTopicQuestionCounts] = useState<Record<string, number>>({
    all: 5
  });
  const [availableSkillCounts, setAvailableSkillCounts] = useState<Record<'audio' | 'complete' | 'surah', number>>({
    audio: 0,
    complete: 0,
    surah: 0
  });
  const [v1TimePerQuestion, setV1TimePerQuestion] = useState(20);
  const [v1TransitionMode, setV1TransitionMode] = useState<'SYNC' | 'ASYNC'>('SYNC');
  const [activeRunningRoom, setActiveRunningRoom] = useState<any | null>(null);
  const [v1RoomName, setV1RoomName] = useState<string>('');
  const [v1IsPrivate, setV1IsPrivate] = useState<boolean>(false);
  const [v1RoomPassword, setV1RoomPassword] = useState<string>('');
  const [availableRooms, setAvailableRooms] = useState<any[]>([]);
  const [isLoadingRooms, setIsLoadingRooms] = useState<boolean>(false);
  const [isPullRefreshing, setIsPullRefreshing] = useState<boolean>(false);
  const [privateRoomModal, setPrivateRoomModal] = useState<{ isOpen: boolean; room: any | null; password: string; error?: string }>({
    isOpen: false,
    room: null,
    password: '',
    error: undefined
  });
  const [v1IsStartingRoom, setV1IsStartingRoom] = useState(false);
  const [isSavingRoomSettings, setIsSavingRoomSettings] = useState(false);
  const [v1Category, setV1Category] = useState<string>('');
  const [skillsType, setSkillsType] = useState<'audio' | 'complete' | 'surah' | null>(null);
  const [isRoomLoading, setIsRoomLoading] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [skillsOptions, setSkillsOptions] = useState<any[]>([]);
  const [skillsCorrectAnswer, setSkillsCorrectAnswer] = useState<string>('');
  const [isSpeedMode, setIsSpeedMode] = useState(false);
  const [skillsFeedback, setSkillsFeedback] = useState(false);
  const [hasAnsweredCurrentQuestion, setHasAnsweredCurrentQuestion] = useState(false);

  // Speed Challenge State
  const [speedTimeLeft, setSpeedTimeLeft] = useState(30);
  const [speedTotalTimeSpent, setSpeedTotalTimeSpent] = useState(0);
  const [isSpeedGameOver, setIsSpeedGameOver] = useState(false);
  const [surahInputs, setSurahInputs] = useState<string[]>([]);
  // What the player typed right now (a delayed submit must never read an older render's inputs).
  const surahInputsRef = useRef<string[]>([]);
  surahInputsRef.current = surahInputs;
  // One evaluation per question: a second call (timer + confirm click) would overwrite the result.
  const surahSubmitLockRef = useRef(false);
  const [surahBonusInput, setSurahBonusInput] = useState<string>('');
  const [roomScopeMode, setRoomScopeMode] = useState<'juz' | 'surah'>('juz');
  const [roomSelectedJuzs, setRoomSelectedJuzs] = useState<number[]>([]);
  const [roomSelectedSurahs, setRoomSelectedSurahs] = useState<string[]>([]);
  const [roomSurahSearch, setRoomSurahSearch] = useState<string>('');
  const [roomSettings, setRoomSettings] = useState<ModularRoomSettings>({
    ayahCompletion: {
      isSelected: true,
      questionsCount: 5,
      scopeMode: 'juz',
      selectedJuzRange: [],
      selectedSurahs: []
    },
    surahName: {
      isSelected: false,
      questionsCount: 5,
      scopeMode: 'juz',
      selectedJuzRange: [],
      selectedSurahs: []
    },
    islamicQuestions: {
      isSelected: false,
      questionsCount: 5,
      categories: ['العقيدة'],
      topics: ['all'],
      topicCounts: { all: 5 },
      levels: [1, 2, 3]
    },
    audio: {
      isSelected: false,
      questionsCount: 5
    },
    whoAmI: {
      isSelected: false,
      questionsCount: 10,
      categories: [],
      categoryCounts: {}
    }
  });
  const [discoveredBonusSurahs, setDiscoveredBonusSurahs] = useState<string[]>([]);
  const [surahFeedbackData, setSurahFeedbackData] = useState<{
    isFullyCorrect: boolean;
    correctSurahs: string[];
    outOfRangeAnswers?: SurahAnswerWithDetails[];
    discoveredBonusSurahs?: string[];
  } | null>(null);
  const [speedStartTime, setSpeedStartTime] = useState<number | null>(null);

  // Quiz Session State
  const [dailyQuote, setDailyQuote] = useState('');

  const quotesArray = [
    "خَيْرُكُمْ مَنْ تَعَلَّمَ القُرْآنَ وَعَلَّمَهُ",
    "اقْرَءُوا الْقُرْآنَ فَإِنَّهُ يَأْتِي يَوْمَ الْقِيَامَةِ شَفِيعًا لِأَصْحَابِهِ",
    "وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا",
    "إِنَّ هَذَا الْقُرْآنَ يَهْدِي لِلَّتِي هِيَ أَقْوَمُ",
    "بَلْ هُوَ آيَاتٌ بَيِّنَاتٌ فِي صُدُورِ الَّذِينَ أُوتُوا الْعِلْمَ"
  ];

  useEffect(() => {
    const randomQuote = quotesArray[Math.floor(Math.random() * quotesArray.length)];
    setDailyQuote(randomQuote);
  }, []);

  const [questionsCount, setQuestionsCount] = useState(5);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [sessionScore, setSessionScore] = useState(0);
  const [sessionWrong, setSessionWrong] = useState(0);
  const [sessionMistakes, setSessionMistakes] = useState<any[]>([]);
  const [sessionCurrentIndex, setSessionCurrentIndex] = useState(0);
  const [showMistakes, setShowMistakes] = useState(false);
  const [allChallenges, setAllChallenges] = useState<any[]>(getInitialChallenges);

  const fetchChallenges = useCallback(async (type?: string, limit?: number, excludeIds?: number[], retryCount = 0): Promise<any[]> => {
    try {
      let url = '/api/challenges';
      const params = new URLSearchParams();
      if (type) params.append('type', type);
      if (limit) params.append('limit', limit.toString());
      if (excludeIds && excludeIds.length > 0) params.append('excludeIds', excludeIds.join(','));

      const queryString = params.toString();
      if (queryString) url += `?${queryString}`;

      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Server returned ${res.status}`);
      }
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        if (!type && !limit && (!excludeIds || excludeIds.length === 0)) {
          setAllChallenges(data);
          try {
            localStorage.setItem('cached_challenges', JSON.stringify(data));
          } catch { }
        }
        setChallenges(data);
        setChallengesError(null);
        return data;
      }
      return challenges;
    } catch (err: any) {
      if (retryCount > 0) {
        await new Promise(r => setTimeout(r, 1000));
        return fetchChallenges(type, limit, excludeIds, retryCount - 1);
      }
      console.warn('Network offline or server unavailable, using local/cached challenges:', err);
      // Offline fallback: load from cached_challenges or defaultChallenges
      const fallback = getInitialChallenges();
      if (!type && !limit && (!excludeIds || excludeIds.length === 0)) {
        setAllChallenges(fallback);
      }
      setChallenges(fallback);
      setChallengesError(null);
      return fallback;
    } finally {
      setChallengesLoading(false);
    }
  }, []);

  const [dbCompletionChallenges, setDbCompletionChallenges] = useState<any[]>([]);

  const fetchCompletionChallenges = useCallback(async () => {
    try {
      const res = await fetch('/api/challenges?type=COMPLETION');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          setDbCompletionChallenges(data);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch completion challenges for daily:', e);
    }
  }, []);

  // Fetch challenges from API
  useEffect(() => {
    fetchChallenges();
    fetchCompletionChallenges();
  }, [fetchChallenges, fetchCompletionChallenges]);

  const handleAdminLogin = (token: string, superAdmin?: boolean, role?: string, username?: string, id?: number, name?: string, canManageUsersFlag?: boolean, canAddAdminsFlag?: boolean) => {
    setAdminToken(token);
    setIsSuperAdmin(!!superAdmin);
    const resolvedRole = role || (superAdmin ? 'CO_FOUNDER' : 'ADMIN');
    setAdminRole(resolvedRole);
    setCanManageUsers(!!canManageUsersFlag);
    if (username) setAdminUsername(username);
    if (id) setAdminId(id);
    if (name) setAdminName(name);
    localStorage.setItem('quran_admin_token', token);
    localStorage.setItem('quran_admin_super', String(!!superAdmin));
    localStorage.setItem('quran_admin_role', resolvedRole);
    localStorage.setItem('quran_admin_can_manage_users', String(!!canManageUsersFlag));
    localStorage.setItem('quran_admin_can_add_admins', String(!!canAddAdminsFlag));
    if (username) localStorage.setItem('quran_admin_username', username);
    if (id) localStorage.setItem('quran_admin_id', id.toString());
    if (name) localStorage.setItem('quran_admin_name', name);
  };

  const handleAdminLogout = () => {
    setAdminToken(null);
    setIsSuperAdmin(false);
    setAdminRole('');
    setAdminUsername('');
    setAdminName('');
    setAdminId(null);
    setCanManageUsers(false);
    localStorage.removeItem('quran_admin_token');
    localStorage.removeItem('quran_admin_super');
    localStorage.removeItem('quran_admin_role');
    localStorage.removeItem('quran_admin_username');
    localStorage.removeItem('quran_admin_name');
    localStorage.removeItem('quran_admin_id');
    localStorage.removeItem('quran_admin_can_manage_users');
    localStorage.removeItem('quran_admin_can_add_admins');
    fetchChallenges(); // Refresh data after admin work
    setView('home');
  };

  // Admin access from the player's own account (stage 4): the server's answer for this player.
  const [playerAdminStatus, setPlayerAdminStatus] = useState<PlayerAdminStatus | null>(null);

  /** Drops the admin token and its data, without leaving the current screen. */
  const clearAdminSession = useCallback(() => {
    setAdminToken(null);
    setIsSuperAdmin(false);
    setAdminRole('');
    setAdminUsername('');
    setAdminName('');
    setAdminId(null);
    setCanManageUsers(false);
    clearStoredAdminSession();
  }, []);

  /** Asks the server whether this player is an admin. Any failure counts as "not an admin". */
  const refreshPlayerAdminStatus = useCallback(async (): Promise<PlayerAdminStatus> => {
    const status = hasPlayerToken() ? await fetchPlayerAdminStatus() : NOT_ADMIN;
    setPlayerAdminStatus(status);
    // A player-issued admin token is dropped once the server says this player is not an admin.
    if (!status.admin && isPlayerAdminToken(localStorage.getItem('quran_admin_token'))) clearAdminSession();
    return status;
  }, [clearAdminSession]);

  // After login or a restored session (and on switching accounts): ask again, and drop an admin
  // token issued to another player.
  useEffect(() => {
    if (!playerId) {
      setPlayerAdminStatus(null);
      return;
    }
    const claims = readTokenClaims(localStorage.getItem('quran_admin_token'));
    if (claims?.playerId != null && String(claims.playerId) !== String(playerId)) clearAdminSession();
    refreshPlayerAdminStatus();
  }, [playerId, clearAdminSession, refreshPlayerAdminStatus]);

  // Stage 5: any admin request answered 401 (revoked, deleted, PIN changed, reactivated) ends
  // the admin session once: cleared, back to the settings, short message. No retry.
  const adminSessionEndedRef = useRef<() => void>(() => {});
  adminSessionEndedRef.current = () => {
    clearAdminSession();
    setView('settings');
    toast.error(ADMIN_SESSION_ENDED_MESSAGE);
  };
  useEffect(
    () => installAdminSessionGuard(() => localStorage.getItem('quran_admin_token'), () => adminSessionEndedRef.current()),
    []
  );

  useEffect(() => {
    if (!adminToken) return;
    const verifyAdmin = async () => {
      try {
        const res = await fetch('/api/admin?action=me', {
          headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        if (res.status === 401) {
          // Handled by the admin-session guard above.
          return;
        } else if (res.ok) {
          const data = await res.json();
          const serverCanManage = Boolean(data.canManageUsers);
          setCanManageUsers(serverCanManage);
          localStorage.setItem('quran_admin_can_manage_users', String(serverCanManage));
          localStorage.setItem('quran_admin_can_add_admins', String(Boolean(data.canAddAdmins)));
          if (data.role) {
            setAdminRole(data.role);
            localStorage.setItem('quran_admin_role', data.role);
          }
          if (data.username) {
            setAdminUsername(data.username);
            localStorage.setItem('quran_admin_username', data.username);
          }
        }
      } catch {
        // ignore
      }
    };
    verifyAdmin();
  }, [adminToken]);

  // The names on this device were old (renamed elsewhere): show and send the ones just saved.
  useEffect(() => {
    const onIdentity = (event: Event) => {
      const player = (event as CustomEvent<PlayerIdentity>).detail;
      if (player.name) setPlayerName(player.name);
      if (player.username) setPlayerUsername(player.username);
    };
    window.addEventListener(PLAYER_IDENTITY_EVENT, onIdentity);
    return () => window.removeEventListener(PLAYER_IDENTITY_EVENT, onIdentity);
  }, []);

  const applyLoginSuccessData = (data: any) => {
    const p = data.player;
    replacePlayerSession(data);
    applyAvatarId(p.avatarId);
    setPlayerName(p.name);
    setPlayerUsername(p.username);
    localStorage.setItem('quran_player_name', p.name);
    if (p.username) localStorage.setItem('quran_player_username', p.username);
    if (p.uniquePlayerId) {
      setUniquePlayerId(p.uniquePlayerId);
      localStorage.setItem('quran_unique_player_id', p.uniquePlayerId);
    }

    // Sync player stats from database
    if (p.points !== undefined) {
      setTotalPoints(p.points);
      localStorage.setItem('quran_total_points', p.points.toString());
    }
    if (p.cups !== undefined) {
      setCups(p.cups);
      localStorage.setItem('quran_total_cups', p.cups.toString());
      localStorage.setItem('quran_cups', p.cups.toString());
    }
    if (Array.isArray(p.completedChallengeIds)) {
      setCompletedChallengeIds(new Set(p.completedChallengeIds));
      localStorage.setItem('quran_completed_ids', JSON.stringify(p.completedChallengeIds));
      localStorage.setItem('quran_completed_challenges', JSON.stringify(p.completedChallengeIds));
    }

    if (p.activeFrame === 'seerah' || p.activeFrame === 'general') {
      setActiveFrame(p.activeFrame);
      setIsNameDecorated(true);
      setShowProfileDecoration(true);
      localStorage.setItem('quran_active_frame', p.activeFrame);
      localStorage.setItem('quran_name_decorated', 'true');
      localStorage.setItem('quran_show_decoration', 'true');
    } else {
      setActiveFrame(null);
      setIsNameDecorated(false);
      setShowProfileDecoration(false);
      localStorage.removeItem('quran_active_frame');
      localStorage.removeItem('quran_name_decorated');
      localStorage.removeItem('quran_show_decoration');
    }

    // Requirement 2: Sync completed challenges to certificates
    const localCertsRawAuth = localStorage.getItem('quran_user_certificates');
    let authHasSeerah = false;
    let authHasGeneral = false;
    try {
      const parsed = JSON.parse(localCertsRawAuth || '[]');
      if (Array.isArray(parsed)) {
        authHasSeerah = parsed.some((c: any) => c.category === 'seerah');
        authHasGeneral = parsed.some((c: any) => c.category === 'general');
      }
    } catch (_) {}

    // Self-heal Supabase if local certs or active frame exist but DB flags are false
    if ((!p.seerahCompleted && (authHasSeerah || p.activeFrame === 'seerah')) || (!p.generalCompleted && (authHasGeneral || p.activeFrame === 'general'))) {
      const authHeal: any = {};
      if (!p.seerahCompleted && (authHasSeerah || p.activeFrame === 'seerah')) {
        authHeal.seerahCompleted = true;
        p.seerahCompleted = true;
      }
      if (!p.generalCompleted && (authHasGeneral || p.activeFrame === 'general')) {
        authHeal.generalCompleted = true;
        p.generalCompleted = true;
      }
      supabase.from('players').update(authHeal).eq('id', p.id).then(() => {}, () => {});
    }

    if (p.seerahCompleted || p.generalCompleted) {
      setUserCertificates(prev => {
        const certs = [...prev];
        if (p.seerahCompleted && !certs.some(c => c.category === 'seerah')) {
          certs.push({ category: 'seerah', date: 'مُعتمدة', name: p.name });
        }
        if (p.generalCompleted && !certs.some(c => c.category === 'general')) {
          certs.push({ category: 'general', date: 'مُعتمدة', name: p.name });
        }
        localStorage.setItem('quran_user_certificates', JSON.stringify(certs));
        return certs;
      });
    }

    if (data.restored) {
      toast.success(data.message || 'تم إلغاء حذف حسابك واستعادته بنجاح');
    }
  };

  const confirmRestoreAccount = async () => {
    if (!pendingDeletionRestore) return;
    setIsRegistering(true);
    setRegistrationError(null);
    try {
      const res = await fetch('/api/player-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          username: pendingDeletionRestore.username,
          password: pendingDeletionRestore.password,
          confirmRestore: true,
          ...loginDeviceField()
        })
      });
      let data: any = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        const retryUntil = retryUntilFromAnswer(res.status, data);
        if (retryUntil) {
          setLoginRetryUntil(retryUntil);
        } else {
          setRegistrationError(data.error || data.message || 'تعذر استعادة الحساب');
        }
        setPendingDeletionRestore(null);
        return;
      }
      setPendingDeletionRestore(null);
      applyLoginSuccessData({ ...data, restored: true });
    } catch (err: any) {
      console.error('Confirm restore account failed:', err);
      setRegistrationError(err?.message || 'تعذر الاتصال بالخادم');
      setPendingDeletionRestore(null);
    } finally {
      setIsRegistering(false);
    }
  };

  const cancelRestoreAccount = () => {
    setPendingDeletionRestore(null);
  };

  /** The same login again, with the new password the server asked for. */
  const submitRequiredPassword = async (newPassword: string) => {
    if (!requiredPasswordChange) return;
    const { username, password } = requiredPasswordChange;
    const fail = (error: string) => setRequiredPasswordChange({ username, password, error });
    setIsRegistering(true);
    try {
      const res = await fetch('/api/player-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', username, password, newPassword, ...loginDeviceField() })
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const retryUntil = retryUntilFromAnswer(res.status, data);
        if (retryUntil) {
          setRequiredPasswordChange(null);
          setLoginRetryUntil(retryUntil);
        } else {
          fail(data.error || data.message || 'تعذر حفظ كلمة المرور الجديدة');
        }
        return;
      }
      setRequiredPasswordChange(null);
      setPasswordInput('');
      if (data.requiresRestoreConfirmation) {
        setPendingDeletionRestore({
          message: data.message || 'طلبت حذف حسابك، وهو مجدول للحذف بعد مهلة 3 أيام من طلبك. يمكنك استعادته الآن، فهل تريد ذلك؟',
          username,
          password: newPassword,
          scheduledDeleteAt: data.scheduledDeleteAt
        });
        return;
      }
      applyLoginSuccessData(data);
    } catch {
      fail('تعذر الاتصال بالخادم');
    } finally {
      setIsRegistering(false);
    }
  };

  const cancelRequiredPassword = () => setRequiredPasswordChange(null);

  const handlePlayerAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAgreedToPrivacy) {
      setRegistrationError('يرجى الموافقة على سياسة الخصوصية وشروط الاستخدام للمتابعة');
      return;
    }
    setIsRegistering(true);
    setRegistrationError(null);
    try {
      if (playerAuthMode === 'register') {
        const cleanName = nameInput.trim();
        const cleanUsername = usernameInput.trim().replace(/^@+/, '');
        const cleanPassword = passwordInput.trim();

        if (!cleanName) {
          setRegistrationError('يرجى إدخال اسمك');
          setIsRegistering(false);
          return;
        }
        if (!cleanUsername) {
          setRegistrationError('يرجى إدخال اسم المستخدم');
          setIsRegistering(false);
          return;
        }
        if (!cleanPassword) {
          setRegistrationError('يرجى إدخال كلمة المرور');
          setIsRegistering(false);
          return;
        }

        const res = await fetch('/api/player-register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'register',
            name: cleanName,
            username: cleanUsername,
            password: cleanPassword
          })
        });

        let data: any = {};
        try {
          data = await res.json();
        } catch {
          data = {};
        }

        if (!res.ok) {
          const retryUntil = retryUntilFromAnswer(res.status, data);
          if (retryUntil) {
            setLoginRetryUntil(retryUntil);
            return;
          }
          setRegistrationError(data.error || data.message || 'فشلت عملية إنشاء الحساب');
          return;
        }

        const p = data.player;
        replacePlayerSession(data);
        applyAvatarId(p.avatarId);
        setPlayerName(p.name);
        setPlayerUsername(p.username);
        localStorage.setItem('quran_player_name', p.name);
        if (p.username) localStorage.setItem('quran_player_username', p.username);
        if (p.uniquePlayerId) {
          setUniquePlayerId(p.uniquePlayerId);
          localStorage.setItem('quran_unique_player_id', p.uniquePlayerId);
        }
      } else {
        // Login mode
        const cleanIdentifier = usernameInput.trim().replace(/^@+/, '');
        const cleanPassword = passwordInput.trim();

        if (!cleanIdentifier) {
          setRegistrationError('يرجى إدخال اسم المستخدم أو الاسم');
          setIsRegistering(false);
          return;
        }
        if (!cleanPassword) {
          setRegistrationError('يرجى إدخال كلمة المرور');
          setIsRegistering(false);
          return;
        }

        const res = await fetch('/api/player-register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'login',
            username: cleanIdentifier,
            password: cleanPassword,
            ...loginDeviceField()
          })
        });

        let data: any = {};
        try {
          data = await res.json();
        } catch {
          data = {};
        }

        if (!res.ok) {
          const retryUntil = retryUntilFromAnswer(res.status, data);
          if (retryUntil) {
            setLoginRetryUntil(retryUntil);
            return;
          }
          if (data.code === 'PASSWORD_CHANGE_REQUIRED') {
            setRequiredPasswordChange({ username: cleanIdentifier, password: cleanPassword });
            return;
          }
          setRegistrationError(data.error || data.message || 'بيانات الدخول غير صحيحة');
          return;
        }

        if (data.requiresRestoreConfirmation) {
          setPendingDeletionRestore({
            message: data.message || 'طلبت حذف حسابك، وهو مجدول للحذف بعد مهلة 3 أيام من طلبك. يمكنك استعادته الآن، فهل تريد ذلك؟',
            username: cleanIdentifier,
            password: cleanPassword,
            scheduledDeleteAt: data.scheduledDeleteAt
          });
          return;
        }

        applyLoginSuccessData(data);
      }
    } catch (err: any) {
      console.error('Player auth failed:', err);
      setRegistrationError(err.message || 'تعذر الاتصال بالخادم');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleStartSkillsSession = async (count: number, chosenJuzs?: number[], chosenSurahs?: string[]) => {
    // The founder may have hidden audio since the app opened: the effect on hideAudioChallenge
    // then shows the message and goes back to the challenges.
    if (skillsType === 'audio' && (await fetchSettings())?.hideAudioChallenge) return;
    setQuestionsCount(count);
    setSessionCorrect(0);
    setSessionScore(0);
    setSessionWrong(0);
    setSessionMistakes([]);
    setShowMistakes(false);
    setCurrentChallengeIndex(0);
    setSessionCurrentIndex(0);
    setMatchedIds(new Set());
    setSpeedTimeLeft(skillsType === 'audio' ? 30 : 15);

    // Save chosen scope into state so activeScope uses them during challenge
    if (chosenJuzs && chosenJuzs.length > 0) {
      setSelectedSkillJuzs(chosenJuzs);
      setSelectedSkillSurahs([]);
    } else if (chosenSurahs && chosenSurahs.length > 0) {
      setSelectedSkillSurahs(chosenSurahs);
      setSelectedSkillJuzs([]);
    } else {
      setSelectedSkillJuzs([]);
      setSelectedSkillSurahs([]);
    }

    const dbType = skillsType === 'audio' ? 'STANDARD' : skillsType === 'complete' ? 'COMPLETION' : 'SURAH';
    const excludeIds = Array.from(completedChallengeIds);
    const isScopeActive = Boolean(
      (chosenJuzs && chosenJuzs.length > 0 && chosenJuzs.length < 30) ||
      (chosenSurahs && chosenSurahs.length > 0)
    );

    let pool: any[] = [];
    try {
      // If scope filter is active, fetch a larger candidate batch to find matching challenges
      const fetchLimit = isScopeActive ? 100 : count;
      let result = await fetchChallenges(dbType, fetchLimit, excludeIds);
      // RECYCLE LOOP: If zero new questions, recycle all original challenges
      if (!result || result.length === 0) {
        console.log('App: Recycling challenges for type:', dbType);
        result = await fetchChallenges(dbType, fetchLimit, []);
        // Reset completed IDs for this mode so the cycle starts fresh
        setCompletedChallengeIds(prev => {
          const next = new Set(prev);
          if (allChallenges.length > 0) {
            allChallenges
              .filter(c => (dbType === 'STANDARD' ? (!c.type || c.type === 'STANDARD' || c.type === 'AUDIO') : c.type === dbType))
              .forEach(c => next.delete(c.id));
          } else {
            next.clear();
          }
          localStorage.setItem('quran_completed_ids', JSON.stringify(Array.from(next)));
          localStorage.setItem('quran_completed_challenges', JSON.stringify(Array.from(next)));
          return next;
        });
      }
      if (result && result.length > 0) {
        pool = result;
      }
    } catch (err) {
      console.warn('Network fetch error for skills session:', err);
    }

    // Merge with in-memory allChallenges
    if (allChallenges.length > 0) {
      const dbTypeMatches = allChallenges.filter(c => (c.type || '').toUpperCase() === dbType);
      const existingIds = new Set(pool.map(c => c.id));
      dbTypeMatches.forEach(c => {
        if (!existingIds.has(c.id)) {
          pool.push(c);
          existingIds.add(c.id);
        }
      });
    }

    // For SURAH challenges: Also convert any STANDARD challenges that have mutashabihat verses across multiple surahs
    if (dbType === 'SURAH' && allChallenges.length > 0) {
      const existingKeywords = new Set(pool.map(c => c.keyword || c.verseText));
      allChallenges.forEach(c => {
        if ((!c.type || c.type === 'STANDARD') && Array.isArray(c.verses) && c.verses.length > 0) {
          const kw = c.keyword || c.verseText;
          if (kw && !existingKeywords.has(kw)) {
            const surahs = Array.from(new Set(c.verses.map((v: any) => v.surah).filter(Boolean)));
            if (surahs.length > 0) {
              pool.push({
                ...c,
                id: c.id >= 10000 ? c.id : 50000 + c.id,
                dbId: c.dbId ?? c.id,
                type: 'SURAH',
                correctText: JSON.stringify(surahs),
                verses: c.verses
              });
              existingKeywords.add(kw);
            }
          }
        }
      });
    }

    // Helper functions for matching
    const isSurahMatch = (c: any) => {
      const surahsInChallenge: string[] = [];
      if (Array.isArray(c.verses)) {
        c.verses.forEach((v: any) => {
          if (v?.surah) surahsInChallenge.push(String(v.surah));
        });
      }
      if (c.correctText) {
        try {
          if (String(c.correctText).startsWith('[')) {
            const parsed = JSON.parse(c.correctText);
            if (Array.isArray(parsed)) surahsInChallenge.push(...parsed);
          } else {
            surahsInChallenge.push(String(c.correctText));
          }
        } catch {}
      }
      if (c.category) surahsInChallenge.push(String(c.category));
      if (c.keyword) surahsInChallenge.push(String(c.keyword));

      return (chosenSurahs || []).some(s => {
        const cleanS = s.replace(/^سورة\s+/, '').trim();
        const cleanSNorm = cleanS.replace(/[أإآ]/g, 'ا');
        return surahsInChallenge.some(item => {
          const cleanItem = String(item).replace(/^سورة\s+/, '').trim();
          const cleanItemNorm = cleanItem.replace(/[أإآ]/g, 'ا');
          return cleanItem === cleanS || cleanItemNorm === cleanSNorm || cleanItem.includes(cleanS) || cleanItemNorm.includes(cleanSNorm);
        });
      });
    };

    const isJuzMatch = (c: any) => {
      const juzsInChallenge: number[] = [];
      if (Array.isArray(c.verses)) {
        c.verses.forEach((v: any) => {
          if (v?.surah) {
            const trueJuzs = getTrueJuzForPosition(v.surah, v.number || v.verse_number, v.juz);
            juzsInChallenge.push(...trueJuzs);
          } else if (v?.juz) {
            juzsInChallenge.push(Number(v.juz));
          }
        });
      }
      if (c.surah) {
        const trueJuzs = getTrueJuzForPosition(c.surah, c.verse_number || c.number, c.juz);
        juzsInChallenge.push(...trueJuzs);
      }
      if (juzsInChallenge.some(j => (chosenJuzs || []).includes(j))) return true;

      if (!c.category) return false;
      return (chosenJuzs || []).some(j => {
        const arOrdinal = JUZ_NAMES_AR[j] || '';
        return (
          (arOrdinal && c.category.includes(arOrdinal)) ||
          c.category.includes(`الجزء ${j}`) ||
          c.category.includes(`جزء ${j}`)
        );
      });
    };

    // Strict Scope Filtering
    if (dbType === 'SURAH') {
      const currentScope = {
        scopeMode: (chosenSurahs && chosenSurahs.length > 0 ? 'surah' : 'juz') as 'surah' | 'juz',
        selectedJuzs: chosenJuzs || [],
        selectedSurahs: chosenSurahs || []
      };
      const candidates = pool.length > 0 ? pool : allChallenges;
      pool = getAvailableSurahChallenges(candidates, currentScope);
    } else if (isScopeActive && pool.length > 0) {
      const currentScope = {
        scopeMode: (chosenSurahs && chosenSurahs.length > 0 ? 'surah' : 'juz') as 'surah' | 'juz',
        selectedJuzs: chosenJuzs || [],
        selectedSurahs: chosenSurahs || []
      };

      if (dbType === 'COMPLETION') {
        if (currentScope.scopeMode === 'surah') {
          let surahFiltered = pool.filter(isSurahMatch);
          if (surahFiltered.length < count) {
            try {
              const gen = generateCompletionChallenges(count, { surahs: chosenSurahs });
              const mappedGen = gen.map((g, idx) => ({
                id: 98000 + idx,
                sourceKey: g.sourceKey,
                type: 'COMPLETION',
                keyword: g.prompt,
                verseText: g.prompt,
                text: g.prompt,
                category: g.verseSource,
                level: 'medium',
                options: g.options.map(opt => ({
                  text: opt,
                  isCorrect: opt === g.options[g.correctIndex]
                })),
                correctText: g.options[g.correctIndex],
                verses: [{
                  id: `gen-comp-surah-${idx}`,
                  number: 1,
                  text: g.prompt,
                  surah: g.surah || '',
                  juz: g.juz || 1
                }]
              }));
              surahFiltered = [...surahFiltered, ...mappedGen];
            } catch (e) {
              console.warn('Failed to generate extra completion challenges for surahs:', e);
            }
          }
          pool = surahFiltered;
        } else {
          let juzFiltered = pool.filter(isJuzMatch);
          if (juzFiltered.length < count) {
            try {
              const gen = generateCompletionChallenges(count, { juzs: chosenJuzs });
              const mappedGen = gen.map((g, idx) => ({
                id: 97000 + idx,
                sourceKey: g.sourceKey,
                type: 'COMPLETION',
                keyword: g.prompt,
                verseText: g.prompt,
                text: g.prompt,
                category: g.verseSource,
                level: 'medium',
                options: g.options.map(opt => ({
                  text: opt,
                  isCorrect: opt === g.options[g.correctIndex]
                })),
                correctText: g.options[g.correctIndex],
                verses: [{
                  id: `gen-comp-juz-${idx}`,
                  number: 1,
                  text: g.prompt,
                  surah: g.surah || '',
                  juz: g.juz || 1
                }]
              }));
              juzFiltered = [...juzFiltered, ...mappedGen];
            } catch (e) {
              console.warn('Failed to generate extra completion challenges for juzs:', e);
            }
          }
          pool = juzFiltered;
        }
      }
    }

    if (pool && pool.length > 0) {
      // Ensure we only take up to `count` questions and shuffle for variety
      const finalSelection = [...pool].sort(() => Math.random() - 0.5).slice(0, count);
      setChallenges(finalSelection);
      if (isSpeedMode) {
        setSpeedTimeLeft(getSpeedQuestionDuration(finalSelection[0]));
      } else {
        setSpeedTimeLeft(skillsType === 'audio' ? 30 : 15);
      }
      setView('challenge');
    } else {
      setChallengesError('قاعدة البيانات فارغة حالياً لهذا النوع من التحديات أو لم يتم العثور على أسئلة للأجزاء أو السور المختارة.');
    }
  };

  const lastSyncedNotifPrefsRef = useRef<string>('');
  const presenceMode = usePresenceMode();
  // Once the server gives the online states, the setting is the server's (presenceStore.ts)
  const ownPresenceShown = shouldBroadcastPresence(librarySettings);
  const ownPresenceRef = useRef(ownPresenceShown);
  useEffect(() => {
    presenceStore.connect({
      shown: () => ownPresenceRef.current,
      apply: (shown) => setLibrarySettings((was) => ({ ...was, showOnlineStatus: shown })),
      failed: (message) => toast.error(message),
    });
  }, []);
  useEffect(() => {
    if (ownPresenceRef.current === ownPresenceShown) return;
    ownPresenceRef.current = ownPresenceShown;
    presenceStore.changed(ownPresenceShown);
  }, [ownPresenceShown]);
  useEffect(() => { presenceStore.setPlayer(playerName || playerUsername ? playerId : null); }, [playerId, playerName, playerUsername]);

  useEffect(() => {
    const normalized = normalizeUserPreferences(librarySettings);
    receiveInvitesRef.current = shouldAcceptIncomingInvite(normalized);
    if (!receiveInvitesRef.current) {
      setIncomingRoomInvite(null);
    }
    localStorage.setItem('quran_mushaf_settings', JSON.stringify(normalized));
    applyDocumentPreferences(normalized);

    const pushDisabled = typeof window !== 'undefined' && localStorage.getItem('quran_notifications_disabled') === 'true';
    const overallEnabled = !pushDisabled && normalized.notificationsEnabled !== false;
    const adhkarEnabled = shouldSendAdhkarNotifications(normalized);
    const occasionsEnabled = shouldSendOccasionsNotifications(normalized);
    const streakEnabled = shouldSendStreakNotifications(normalized);
    const friendsEnabled = shouldSendFriendNotifications(normalized);
    const presenceEnabled = shouldBroadcastPresence(normalized);

    void syncScheduledIslamicNotifications({
      enabled: overallEnabled,
      adhkarEnabled,
      occasionsEnabled,
      occasions: upcomingOccasions,
    });

    // Until the mode is known, nobody can say whose setting it is
    if (playerId && presenceMode !== 'unknown') {
      const ownPresence = presenceMode === 'server' ? {} : { showOnlineStatus: presenceEnabled };
      const syncKey = `${String(playerId)}:${overallEnabled}:${adhkarEnabled}:${occasionsEnabled}:${streakEnabled}:${friendsEnabled}:${presenceMode === 'server' ? 'server' : presenceEnabled}`;
      if (lastSyncedNotifPrefsRef.current !== syncKey) {
        lastSyncedNotifPrefsRef.current = syncKey;
        fetch('/api/notifications?action=sync-preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playerId,
            notificationsEnabled: overallEnabled,
            adhkarNotifications: adhkarEnabled,
            occasionsNotifications: occasionsEnabled,
            streakNotifications: streakEnabled,
            friendNotifications: friendsEnabled,
            ...ownPresence,
          }),
        }).catch(() => {});
      }
    }
  }, [librarySettings, upcomingOccasions, playerId, presenceMode]);
  const [currentPage, setCurrentPage] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('quran_last_read_page');
      return saved ? Math.max(1, Math.min(604, parseInt(saved, 10))) : 1;
    } catch {
      return 1;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('quran_last_read_page', currentPage.toString());
    } catch {
      // ignore
    }
  }, [currentPage]);

  const [selectedAyah, setSelectedAyah] = useState<{ surah: number; ayah: number } | null>(null);

  useEffect(() => {
    setSelectedAyah(null);
  }, [currentPage]);

  const [pageInput, setPageInput] = useState(() => currentPage.toString());

  // Sync selectedSurahId with currentPage
  useEffect(() => {
    if (selectedSurahId) {
      setCurrentPage(surahStartPages[selectedSurahId] || 1);
    }
  }, [selectedSurahId]);

  const filteredSurahsList = useMemo(() => {
    if (!skillSurahSearch.trim()) return ALL_QURAN_SURAHS;
    const cleanSearch = skillSurahSearch.trim().replace(/^سورة\s+/, '');
    const normSearch = cleanSearch.replace(/[أإآ]/g, 'ا');
    return ALL_QURAN_SURAHS.filter(s => {
      const sName = s.name.replace(/^سورة\s+/, '');
      const sNorm = sName.replace(/[أإآ]/g, 'ا');
      return sName.includes(cleanSearch) || sNorm.includes(normSearch) || String(s.id).includes(cleanSearch);
    });
  }, [skillSurahSearch]);

  const [isPageModeActive, setIsPageModeActive] = useState(true);
  const prevViewForMushafRef = useRef<View>(view);
  useEffect(() => {
    if (view === 'mushaf' && prevViewForMushafRef.current !== 'mushaf') {
      setIsPageModeActive(true);
    }
    // The ayah window goes with the Mushaf, and its recitation with it
    if (view !== 'mushaf' && prevViewForMushafRef.current === 'mushaf') {
      setSelectedAyah(null);
    }
    prevViewForMushafRef.current = view;
  }, [view]);
  const [isMushafFeaturesModalOpen, setIsMushafFeaturesModalOpen] = useState(false);
  const [isMushafFullscreen, setIsMushafFullscreen] = useState(false);
  const [areFullscreenControlsVisible, setAreFullscreenControlsVisible] = useState(true);
  const fullscreenControlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const resetFullscreenControlsTimer = useCallback(() => {
    if (fullscreenControlsTimeoutRef.current) {
      clearTimeout(fullscreenControlsTimeoutRef.current);
    }
    setAreFullscreenControlsVisible(true);
    fullscreenControlsTimeoutRef.current = setTimeout(() => {
      setAreFullscreenControlsVisible(false);
    }, 5000);
  }, []);

  const toggleFullscreenControls = useCallback(() => {
    setAreFullscreenControlsVisible(prev => {
      if (!prev) {
        if (fullscreenControlsTimeoutRef.current) clearTimeout(fullscreenControlsTimeoutRef.current);
        fullscreenControlsTimeoutRef.current = setTimeout(() => {
          setAreFullscreenControlsVisible(false);
        }, 5000);
        return true;
      } else {
        if (fullscreenControlsTimeoutRef.current) clearTimeout(fullscreenControlsTimeoutRef.current);
        return false;
      }
    });
  }, []);

  const enterMushafFullscreen = useCallback(() => {
    setIsPageModeActive(true);
    setIsMushafFullscreen(true);
    resetFullscreenControlsTimer();
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => { });
      }
    } catch {
      // ignore
    }
  }, [resetFullscreenControlsTimer]);

  const exitMushafFullscreen = useCallback(() => {
    setIsMushafFullscreen(false);
    if (fullscreenControlsTimeoutRef.current) {
      clearTimeout(fullscreenControlsTimeoutRef.current);
    }
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => { });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsMushafFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!isMushafFullscreen) {
      if (fullscreenControlsTimeoutRef.current) {
        clearTimeout(fullscreenControlsTimeoutRef.current);
      }
      return;
    }
    resetFullscreenControlsTimer();
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        exitMushafFullscreen();
      } else if (e.key === 'ArrowLeft') {
        if (currentPage < 604) {
          setPageTurnDirection('next');
          setCurrentPage(prev => Math.min(604, prev + 1));
          resetFullscreenControlsTimer();
        }
      } else if (e.key === 'ArrowRight') {
        if (currentPage > 1) {
          setPageTurnDirection('prev');
          setCurrentPage(prev => Math.max(1, prev - 1));
          resetFullscreenControlsTimer();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
      if (fullscreenControlsTimeoutRef.current) {
        clearTimeout(fullscreenControlsTimeoutRef.current);
      }
    };
  }, [isMushafFullscreen, currentPage, exitMushafFullscreen, resetFullscreenControlsTimer]);

  const [challengeMode, setChallengeMode] = useState<'daily' | 'normal'>('normal');
  const [currentChallengeIndex, setCurrentChallengeIndex] = useState(0);
  // The question on screen right now, for long-lived listeners (the room channel subscribes once per
  // room, so a closure would keep the index of the moment it subscribed).
  const currentChallengeIndexRef = useRef(0);
  currentChallengeIndexRef.current = currentChallengeIndex;

  /**
   * ASYNC room ("تلقائي فردي"): puts this player back on their own question with the time they had
   * left and the tallies the server holds. Used by every way back into the room.
   */
  const restoreAsyncRoom = (data: any, questions: any[]) => {
    const back = roomResumeState(data, playerName, playerUsername, questions.length);
    setCurrentChallengeIndex(back.index);
    setSkillsType(roomQuestionMode(questions[back.index] || questions[0]));
    setSessionCorrect(back.correct);
    setSessionWrong(back.wrong);
    setSessionScore(back.score);
    setSelectedOption(null);
    setMatchedIds(new Set());
    setSurahFeedbackData(null);
    setDiscoveredBonusSurahs([]);
    setSurahBonusInput('');
    setSkillsFeedback(back.done);
    setHasAnsweredCurrentQuestion(back.done);
    if (back.timeLeft > 0) setSpeedTimeLeft(back.timeLeft);
  };
  const [streakInfo, setStreakInfo] = useState<StreakInfo>(() => {
    const local = readLocalStreak();
    return calculateStreakInfo(local.streak, local.lastStreakDay);
  });
  /** Today's challenge is done: only from the streak's last day, never kept apart. */
  const dailyCompleted = Boolean(streakInfo?.doneToday);
  const dailyExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [timeLeft, setTimeLeft] = useState('');

  const completionChallenges = useMemo(() => {
    // 1. Prioritize completion challenges added by the user/admin in the database
    if (dbCompletionChallenges.length > 0) {
      return dbCompletionChallenges;
    }
    const fromAll = allChallenges.filter((c: any) => c.type === 'COMPLETION');
    if (fromAll.length > 0) {
      return fromAll;
    }
    // 2. Fallback: generated challenges from local Quran dataset if none added yet
    try {
      const generated = generateCompletionChallenges(50);
      return generated.map((c, idx) => ({
        id: 99000 + idx,
        sourceKey: c.sourceKey,
        type: 'COMPLETION',
        keyword: c.prompt,
        verseText: c.prompt,
        text: c.prompt,
        options: c.options.map(opt => ({
          text: opt,
          isCorrect: opt === c.options[c.correctIndex]
        })),
        correctText: c.options[c.correctIndex],
        verses: [{
          id: `gen-comp-${idx}`,
          number: 1,
          text: c.prompt,
          surah: c.verseSource
        }]
      }));
    } catch (e) {
      console.warn('Fallback generator failed:', e);
      return [];
    }
  }, [dbCompletionChallenges, allChallenges]);

  // The question of the day changes with the streak day, but not under a player who is answering it.
  const streakToday = getTodayStreakDay();
  const [dailyDay, setDailyDay] = useState(streakToday);
  const answeringDaily = view === 'challenge' && challengeMode === 'daily';
  useEffect(() => {
    if (!answeringDaily) setDailyDay(streakToday);
  }, [answeringDaily, streakToday]);

  const dailyChallengeIndex = useMemo(() => {
    const pool = completionChallenges.length > 0 ? completionChallenges : challenges;
    if (pool.length === 0) return 0;
    return Math.abs(Date.parse(dailyDay) / 86400000) % pool.length;
  }, [completionChallenges, challenges, dailyDay]);

  const [dailyChallengeOffset, setDailyChallengeOffset] = useState<number>(0);
  const [allTargetVerses, setAllTargetVerses] = useState<Verse[]>([]);
  const [matchedIds, setMatchedIds] = useState<Set<string>>(new Set());
  const [wordStates, setWordStates] = useState<VoiceWordStates>({});
  const [score, setScore] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [bestScores, setBestScores] = useState<Record<string, number>>({});
  const [selectedOption, setSelectedOption] = useState<any>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>((localStorage.getItem('quran_game_difficulty') as Difficulty) || 'medium');

  const { width, height } = useWindowSize();

  const { isListening, speech, speechResets, startListening, stopListening, resetTranscript, hasRecognition } = useSpeechRecognition((reason) => {
    toast.error(reason === 'denied' ? 'لم يُسمح باستخدام المايك' : 'التعرّف على الصوت غير متاح على هذا الجهاز');
  });

  const currentChallenge = useMemo(() => {
    if (view === 'group_game') {
      return challenges[currentChallengeIndex];
    }
    if (challengeMode === 'daily') {
      const pool = completionChallenges.length > 0 ? completionChallenges : challenges;
      if (pool.length === 0) return null;
      return pool[(dailyChallengeIndex + dailyChallengeOffset) % pool.length];
    }
    if (challenges.length === 0) return null;
    return challenges[currentChallengeIndex];
  }, [view, challenges, room?.challenges, challengeMode, dailyChallengeIndex, dailyChallengeOffset, currentChallengeIndex, completionChallenges]);

  // The questions really displayed in this game, for the report list on the results screens.
  const [shownQuestions, setShownQuestions] = useState<ShownQuestions>(NO_SHOWN_QUESTIONS);
  const challengeOpenRef = useRef(false);
  useEffect(() => {
    if (view !== 'challenge') {
      challengeOpenRef.current = false;
      return;
    }
    if (!currentChallenge || (challengeMode === 'daily' && dailyCompleted)) return;
    const opened = !challengeOpenRef.current;
    challengeOpenRef.current = true;
    setShownQuestions(prev => recordShown(prev, shownSession(challengeMode, room?.id), currentChallenge, opened));
  }, [view, currentChallenge, challengeMode, dailyCompleted, room?.id]);

  const KEYWORD = currentChallenge?.verseText || currentChallenge?.text || currentChallenge?.keyword || '';

  // Normalize DB gameMode (STANDARD/COMPLETION/SURAH) to frontend values (audio/complete/surah)
  const roomGameMode = useMemo((): 'audio' | 'complete' | 'surah' => {
    const qType = (currentChallenge?.type || '').toUpperCase();
    if (qType === 'SURAH') return 'surah';
    if (qType === 'COMPLETION') return 'complete';
    if (qType === 'STANDARD' || qType === 'AUDIO') return 'audio';

    const raw = (room?.gameMode || '').toUpperCase();
    if (raw === 'COMPLETION' || raw === 'ISLAMIC') return 'complete';
    if (raw === 'SURAH') return 'surah';
    return 'audio'; // STANDARD, AUDIO, or empty defaults to audio
  }, [room?.gameMode, currentChallenge?.type]);

  const targetVerses = useMemo(() => {
    let limit = allTargetVerses.length;
    if (difficulty === 'easy') limit = Math.min(3, allTargetVerses.length);
    else if (difficulty === 'medium') limit = Math.min(5, allTargetVerses.length);
    return allTargetVerses.slice(0, limit);
  }, [allTargetVerses, difficulty]);

  const isComplete = targetVerses.length > 0 && matchedIds.size === targetVerses.length;
  const progress = targetVerses.length > 0 ? (matchedIds.size / targetVerses.length) * 100 : 0;

  // const [totalPoints, setTotalPoints] = useState(0); // This line is removed as totalPoints is declared above
  const [streak, setStreak] = useState(0);
  const [lastPlayedDate, setLastPlayedDate] = useState('');
  const [isStreakModalOpen, setIsStreakModalOpen] = useState(false);
  const lastStreakSchedKeyRef = useRef<string>('');
  const sendingDailyRef = useRef(false);
  const applyStreakRef = useRef<(p: any) => void>(() => {});
  useEffect(() => {
    const pushDisabled = typeof window !== 'undefined' && localStorage.getItem('quran_notifications_disabled') === 'true';
    const enabled = !pushDisabled && shouldSendStreakNotifications(normalizeUserPreferences(librarySettings));
    const isAtRisk = enabled && streakInfo.status === 'warning' && streakInfo.streak > 0;
    const key = isAtRisk ? `on:${streakInfo.streak}` : 'off';
    if (lastStreakSchedKeyRef.current === key) return;
    lastStreakSchedKeyRef.current = key;
    if (isAtRisk) {
      void scheduleStreakReminderNotification({ hour: 22, minute: 0, streakDays: streakInfo.streak });
    } else {
      void cancelStreakReminderNotification();
    }
  }, [streakInfo.status, streakInfo.streak, librarySettings]);
  const [incompleteChallenge, setIncompleteChallenge] = useState<{ index: number, mode: 'daily' | 'normal', surah: string } | null>(null);
  const [motivationalQuote, setMotivationalQuote] = useState(() => {
    return MOTIVATIONAL_HADITHS[Math.floor(Math.random() * MOTIVATIONAL_HADITHS.length)];
  });

  const currentJuz = useMemo(() => {
    let juz = 1;
    for (let i = 1; i <= 30; i++) {
      if (currentPage >= (juzStartPages[i] || 1)) {
        juz = i;
      } else {
        break;
      }
    }
    return juz;
  }, [currentPage]);

  useEffect(() => {
    setPageInput(currentPage.toString());
  }, [currentPage]);

  const handlePageJump = (e: React.FormEvent) => {
    e.preventDefault();
    const pageNum = parseInt(pageInput);
    if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= 604) {
      setCurrentPage(pageNum);
    } else {
      setPageInput(currentPage.toString());
    }
  };

  useEffect(() => {
    const savedPoints = localStorage.getItem('quran_total_points');
    if (savedPoints) setTotalPoints(parseInt(savedPoints));

    // Recomputed every second from what the server sent (streak + lastStreakDay): a missed day
    // shows 0 at midnight in Makkah, and the countdown moves. Nothing is written here.
    const syncStreak = () => {
      void syncServerTime();
      const local = readLocalStreak();
      const info = calculateStreakInfo(local.streak, local.lastStreakDay);
      setStreak(info.streak);
      setLastPlayedDate(info.lastPlayedDate);
      setStreakInfo(info);
    };

    syncStreak();
    const interval = setInterval(syncStreak, 1000);

    const savedIncomplete = localStorage.getItem('quran_incomplete_challenge');
    if (savedIncomplete) {
      setIncompleteChallenge(JSON.parse(savedIncomplete));
    }

    setMotivationalQuote(MOTIVATIONAL_HADITHS[Math.floor(Math.random() * MOTIVATIONAL_HADITHS.length)]);
    return () => clearInterval(interval);
  }, []);

  /** Tells the server that today's challenge was done; without a connection it is sent again later. */
  const sendDaily = useCallback(async () => {
    if (sendingDailyRef.current || !(playerUsername || playerName)) return;
    sendingDailyRef.current = true;
    try {
      const res = await fetch('/api/player-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: playerUsername,
          name: playerName,
          dailyDone: true
        })
      });
      if (res.ok) {
        const data = await res.json();
        const player = data?.player || data?.user || data;
        dailySent(player);
        applyStreakRef.current(player);
      } else if (res.status < 500 && res.status !== 429) {
        dailySent(null); // refused: the next answer of the server decides
      }
    } catch (err) {
      console.error('Failed to sync streak to backend:', err);
    } finally {
      sendingDailyRef.current = false;
    }
  }, [playerUsername, playerName]);

  /** Keeps the streak the server sent (stored value + lastStreakDay) and shows it. */
  const applyStreakFromServer = useCallback((p: any) => {
    const saved = saveServerStreak(p);
    if (hasUnsentDaily()) void sendDaily();
    if (!saved) return;
    const info = calculateStreakInfo(saved.streak, saved.lastStreakDay);
    setStreak(info.streak);
    setLastPlayedDate(info.lastPlayedDate);
    setStreakInfo(info);
  }, [sendDaily]);
  applyStreakRef.current = applyStreakFromServer;

  /** Buys a broken streak back: the server takes the points and answers with the player. */
  const handleRestoreStreak = useCallback(async () => {
    try {
      const res = await fetch('/api/player-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restore-streak' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(res.status === 401 ? 'سجّل الدخول أولاً لاستعادة السلسلة' : data?.error || 'تعذرت استعادة السلسلة، حاول مرة أخرى');
        return;
      }
      if (typeof data.points === 'number') {
        setTotalPoints(data.points);
        localStorage.setItem('quran_total_points', String(data.points));
      }
      saveRestoredDays();
      applyStreakFromServer(data);
      toast.success('عادت سلسلتك، أكمل تحدي اليوم لتحافظ عليها');
    } catch {
      toast.error('تعذر الاتصال، تحقق من الإنترنت وحاول مرة أخرى');
    }
  }, [applyStreakFromServer]);

  /**
   * The daily challenge was solved: the server adds +1 once per calendar day (Makkah).
   * The same rule is applied here at once, then replaced by the server's answer.
   * No streak number is sent: the server ignores it.
   */
  const incrementStreak = useCallback(() => {
    const next = applyLocalDailyActivity();

    setStreak(next.streak);
    setLastPlayedDate(next.lastStreakDay);
    setIncompleteChallenge(null);
    localStorage.removeItem('quran_incomplete_challenge');
    setStreakInfo(calculateStreakInfo(next.streak, next.lastStreakDay));

    void sendDaily();
    return next.streak;
  }, [sendDaily]);

  /**
   * Centralized point awarding function - strictly +1 point per correct answer across all challenges.
   */
  const addPoint = useCallback((metadata?: { challengeId?: number; roomId?: string; points?: number; mode?: string }) => {
    let nextVal = 0;
    const pts = metadata?.points ?? 1;
    setTotalPoints(prev => {
      nextVal = prev + pts;
      try {
        localStorage.setItem('quran_total_points', String(nextVal));
      } catch (e) {}
      return nextVal;
    });

    if (playerUsername || playerName) {
      fetch('/api/player-score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: playerUsername,
          name: playerName,
          points: pts,
          totalPoints: nextVal,
          // In a room only the points are sent: roomId made the server expect a room score update
          // (playerId + score) and answer 400, and a challengeId would add a cup per question.
          // Room scores and cups are handled by /api/1v1.
          challengeId: metadata?.roomId ? undefined : metadata?.challengeId,
          mode: metadata?.mode
        })
      })
      .then(res => res.json())
      .then(data => {
        if (data?.code === 'AUDIO_CHALLENGE_HIDDEN') {
          // Hidden by the founder during this session: take the point back and re-read the settings
          // (a solo session then closes, see the effect on hideAudioChallenge).
          setTotalPoints(prev => {
            const back = Math.max(0, prev - pts);
            try { localStorage.setItem('quran_total_points', String(back)); } catch { }
            return back;
          });
          fetchSettings();
          return;
        }
        const p = data?.player || data?.user || data;
        if (p && typeof p.points === 'number') {
          setTotalPoints(p.points);
          try {
            localStorage.setItem('quran_total_points', String(p.points));
          } catch (e) {}
        }
      })
      .catch(err => console.error('Failed to sync point to backend:', err));
    }

    return nextVal;
  }, [playerUsername, playerName, fetchSettings]);

  // A solo win never touches the streak: only the daily challenge does (incrementStreak).
  const updateStatsAfterWin = useCallback(() => {
    const hasSeerah = userCertificates.some(c => c.category === 'seerah');
    const hasGeneral = userCertificates.some(c => c.category === 'general');
    // Requirement 1: Keep null if user chose "no frame"
    const effectiveFrame = (activeFrame === 'seerah' || activeFrame === 'general')
      ? activeFrame
      : null;

    // Sync completion status with backend
    fetch('/api/player-score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: playerUsername,
        name: playerName,
        score: totalPoints,
        totalPoints: totalPoints,
        totalCups: cups,
        trophiesCount: cups,
        seerahCompleted: hasSeerah,
        generalCompleted: hasGeneral,
        activeFrame: effectiveFrame
      })
    }).catch(err => console.error('Failed to sync quiz completion:', err));

    // Record completed challenge ID
    if (challengeMode === 'normal' || view === 'group_game') {
      const currentId = currentChallenge?.id;
      if (currentId && !completedChallengeIds.has(currentId)) {
        setCompletedChallengeIds(prev => {
          const newSet = new Set(prev);
          newSet.add(currentId);
          localStorage.setItem('quran_completed_ids', JSON.stringify(Array.from(newSet)));
          return newSet;
        });
      }
    }

    // Clear incomplete challenge
    setIncompleteChallenge(null);
    localStorage.removeItem('quran_incomplete_challenge');
  }, [streak, lastPlayedDate, totalPoints, score]);

  // Done (here or on another device): an unfinished daily challenge is not offered any more.
  // A new day while the "done" screen is open: back to the home page.
  const wasDailyCompleted = useRef(dailyCompleted);
  useEffect(() => {
    if (dailyCompleted) {
      const savedIncomplete = localStorage.getItem('quran_incomplete_challenge');
      if (savedIncomplete) {
        try {
          const parsed = JSON.parse(savedIncomplete);
          if (parsed.mode === 'daily') {
            setIncompleteChallenge(null);
            localStorage.removeItem('quran_incomplete_challenge');
          }
        } catch {}
      }
    } else if (wasDailyCompleted.current && answeringDaily) {
      setChallengeMode('normal');
      setView('home');
    }
    wasDailyCompleted.current = dailyCompleted;
  }, [view, dailyCompleted]);

  // Join the room of an invite link (kept at start, see saveRoomCodeFromLocation) once the player
  // is logged in. The code is taken (removed) first, so it is joined once.
  const joinPendingRoom = () => {
    if (!playerName) return;
    const code = takePendingRoomCode();
    // A join code (6 letters / digits) is looked up by code; a room id (UUID) by id.
    if (code) handleJoinV1(code, undefined, { byCode: !isRoomId(code) });
  };

  useEffect(() => {
    joinPendingRoom();
  }, [playerName]);

  // Deep Linking: Check for /mushaf, /challenges, /library, or other routes on mount and handle Service Worker messages
  useEffect(() => {
    const handleAppDeepLink = (urlOrParams?: string | URLSearchParams) => {
      let params: URLSearchParams;
      let path = window.location.pathname;

      if (typeof urlOrParams === 'string') {
        try {
          const parsed = new URL(urlOrParams, window.location.origin);
          params = parsed.searchParams;
          path = parsed.pathname;
        } catch {
          params = new URLSearchParams(window.location.search);
          path = (urlOrParams || '').split('?')[0];
        }
      } else if (urlOrParams instanceof URLSearchParams) {
        params = urlOrParams;
      } else {
        params = new URLSearchParams(window.location.search);
      }

      // 0. Login / Auth route
      if (path === '/login' || path === '/auth') {
        setIsMushafFullscreen(false);
        setView('home');
        return;
      }

      // 1. Mushaf route (/mushaf, /library/mushaf, /library/quran)
      const isExplicitMushaf =
        path === '/mushaf' ||
        path.startsWith('/mushaf/') ||
        path === '/library/mushaf' ||
        path.startsWith('/library/mushaf/') ||
        path === '/library/quran' ||
        path.startsWith('/library/quran/') ||
        params.get('view') === 'mushaf';

      if (isExplicitMushaf) {
        const pageParam = params.get('page');
        const pageNum = pageParam ? parseInt(pageParam, 10) : NaN;
        if (!isNaN(pageNum) && pageNum >= 1 && pageNum <= 604) {
          setCurrentPage(pageNum);
        }
        setIsMushafFullscreen(false);
        setIsPageModeActive(true);
        setView('mushaf');
        return;
      }

      // 2. Adhkar route (/library/adhkar/morning, /adhkar/morning, /adhkar/[type])
      const isExplicitAdhkar =
        path === '/adhkar' ||
        path.startsWith('/adhkar/') ||
        path === '/library/adhkar' ||
        path.startsWith('/library/adhkar/') ||
        params.get('view') === 'adhkar';

      if (isExplicitAdhkar) {
        let typeOrCategory: string | null = null;
        if (path?.startsWith('/library/adhkar/')) {
          const sub = (path || '').replace('/library/adhkar/', '').split('/')[0]?.split('?')[0]?.trim() || '';
          if (sub) typeOrCategory = sub;
        } else if (path?.startsWith('/adhkar/')) {
          const sub = (path || '').replace('/adhkar/', '').split('/')[0]?.split('?')[0]?.trim() || '';
          if (sub) typeOrCategory = sub;
        }
        if (!typeOrCategory) {
          typeOrCategory = params.get('type') || params.get('category') || params.get('id');
        }

        if (typeOrCategory) {
          const resolvedCategory = resolveAdhkarCategoryId(typeOrCategory);
          setSelectedAdhkarCategoryId(resolvedCategory);
        } else {
          setSelectedAdhkarCategoryId(null);
        }
        setIsMushafFullscreen(false);
        setView('adhkar');
        return;
      }

      // 2b. Friends modal route (/friends, /friends?tab=requests) and streak reminder route
      if (path === '/friends' || path?.startsWith('/friends/')) {
        setIsMushafFullscreen(false);
        const chatWith = Number(params.get('chat'));
        let inChat = chatWith > 0;
        if (chatWith > 0) {
          chatStore.openFromLink(chatWith);
        } else inChat = openFriends({ setIsFriendsModalOpen }, params.get('tab') === 'requests');
        if (inChat) {
          // The address of the page under the chat again: Back closes the chat, and does not open it once more
          let shown = 'home';
          try { shown = sessionStorage.getItem('current_app_view') || 'home'; } catch (e) { }
          setAddress(shown === 'home' ? '/' : `/${shown}`, shown);
        }
        return;
      }

      if (path === '/streak' || params.get('streak') === '1') {
        setIsMushafFullscreen(false);
        setView('home');
        return;
      }

      // 2c. Islamic Occasions & Sunan route (/occasions, /occasions?id=..., /occasions?occasion=...)
      const isExplicitOccasions =
        path === '/occasions' ||
        path.startsWith('/occasions/') ||
        params.get('view') === 'occasions';

      if (isExplicitOccasions) {
        const subId = path?.startsWith('/occasions/')
          ? (path || '').replace('/occasions/', '').split('/')[0]?.split('?')[0]?.trim() || ''
          : '';
        const targetId = params.get('id') || params.get('occasion') || subId || null;
        setIsMushafFullscreen(false);
        setSelectedOccasionId(targetId);
        setIsOccasionsModalOpen(true);
        return;
      }

      // 3. Hadith route (/hadith, /library/hadith)
      if (path === '/hadith' || path.startsWith('/hadith/') || path === '/library/hadith' || path.startsWith('/library/hadith/')) {
        setIsMushafFullscreen(false);
        setSelectedHadith(null);
        setView('hadith');
        return;
      }

      // 4. Book route (/book, /library/book)
      if (path === '/book' || path.startsWith('/book/') || path === '/library/book' || path.startsWith('/library/book/')) {
        setIsMushafFullscreen(false);
        setView('book');
        return;
      }

      // 5. Encyclopedia route (/encyclopedia, /library/encyclopedia)
      if (path === '/encyclopedia' || path.startsWith('/encyclopedia/') || path === '/library/encyclopedia' || path.startsWith('/library/encyclopedia/')) {
        setIsMushafFullscreen(false);
        setView('encyclopedia');
        return;
      }

      // 6. Islamic Videos route (/islamic_videos, /library/islamic_videos, /library/videos)
      if (path === '/islamic_videos' || path.startsWith('/islamic_videos/') || path === '/library/islamic_videos' || path.startsWith('/library/islamic_videos/') || path === '/library/videos') {
        setIsMushafFullscreen(false);
        setView('islamic_videos');
        return;
      }

      // If user is at root '/', stay on home (or restore view strictly on initial page mount)
      if (path === '/' || path === '') {
        // If this is an explicit navigation to root '/', always go to home immediately and clear saved view
        if (typeof urlOrParams === 'string' && (urlOrParams === '/' || urlOrParams === '' || urlOrParams.includes('home'))) {
          sessionStorage.setItem('current_app_view', 'home');
          setSelectedAdhkarCategoryId(null);
          setIsMushafFullscreen(false);
          setView('home');
          return;
        }

        const savedView = sessionStorage.getItem('current_app_view');
        setSelectedAdhkarCategoryId(null);
        setIsMushafFullscreen(false);
        if (savedView && VALID_VIEWS.includes(savedView as View) && savedView !== 'home') {
          setView(savedView as View);
        } else {
          sessionStorage.setItem('current_app_view', 'home');
          setView('home');
        }
        if (window.location.search && !params.get('roomId') && !params.get('code')) {
          setAddress('/', 'home');
        }
        return;
      }

      const cleanPath = (path || '').replace(/^\//, '').split('?')[0]?.split('#')[0] || '';
      const rootSegment = cleanPath.split('/')[0] || '';

      if (cleanPath === 'challenge/results' || cleanPath.startsWith('challenge/results')) {
        setIsMushafFullscreen(false);
        setView('group_game');
        return;
      }

      if (rootSegment === 'leaderboard' || rootSegment === 'scores') {
        setIsMushafFullscreen(false);
        setView('scores');
        return;
      }

      if (rootSegment === 'challenges') {
        setIsMushafFullscreen(false);
        setView('challenges');
        return;
      }

      if (rootSegment === 'library') {
        setIsMushafFullscreen(false);
        setView('library');
        return;
      }

      if (rootSegment === 'settings') {
        setIsMushafFullscreen(false);
        setView('settings');
        return;
      }

      if (rootSegment === 'daily-chest-challenge' || rootSegment === 'chest-challenge') {
        setIsMushafFullscreen(false);
        setView('daily_chest_challenge');
        return;
      }

      if (rootSegment === 'room') {
        if (hideGroupChallengeRef.current) {
          setIsMushafFullscreen(false);
          setView('challenges');
          return;
        }
        if (typeof urlOrParams !== 'string') {
          // Read from the address itself (start / back): keep the code and join it once,
          // after login for a visitor.
          saveRoomCodeFromLocation();
          setIsMushafFullscreen(false);
          joinPendingRoom();
          return;
        }
        const targetRoomId = (cleanPath || '').split('/')[1] || params.get('roomId') || params.get('room') || params.get('code');
        if (targetRoomId) {
          setIsMushafFullscreen(false);
          handleJoinV1(targetRoomId);
        }
        return;
      }

      if (rootSegment === 'admin') {
        setIsMushafFullscreen(false);
        setView('admin');
        return;
      }

      if (VALID_VIEWS.includes(rootSegment as View)) {
        setIsMushafFullscreen(false);
        setView(rootSegment as View);
      }
    };

    // 1. Check URL parameters immediately on mount
    handleAppDeepLink();

    // 2. Listen for deep link events from the Service Worker and the window (a notification was pressed)
    const deepLinkListener = (event: MessageEvent) => {
      if (event.data?.type === 'DEEP_LINK_NAVIGATE') {
        const targetRoute = event.data.data?.route || event.data.route || event.data.url;
        handleAppDeepLink(targetRoute);
      }
    };

    const customNavigateListener = (e: any) => {
      if (e.detail?.route) {
        handleAppDeepLink(e.detail.route);
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', deepLinkListener);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('message', deepLinkListener);
      window.addEventListener('app_navigate', customNavigateListener);
    }

    // Listen for Capacitor local notification taps (Adhkar & Occasions)
    let capHandle: any = null;
    try {
      const cap = typeof window !== 'undefined' ? (window as any).Capacitor : null;
      const localPlugin = cap?.Plugins?.LocalNotifications;
      if (localPlugin && typeof localPlugin.addListener === 'function') {
        capHandle = localPlugin.addListener('localNotificationActionPerformed', (action: any) => {
          const notif = action?.notification || {};
          const route = notif?.extra?.route || notif?.data?.route;
          if (typeof route === 'string' && route.trim()) {
            handleAppDeepLink(route.trim());
          }
        });
      }
    } catch {}

    return () => {
      try {
        if (capHandle && typeof capHandle.remove === 'function') capHandle.remove();
      } catch {}
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', deepLinkListener);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', deepLinkListener);
        window.removeEventListener('app_navigate', customNavigateListener);
      }
    };
  }, [setView]);

  const openWird = useCallback((pageNumber?: number) => {
    const target = pageNumber || currentPage || 1;
    const safePage = Math.max(1, Math.min(604, target));
    setCurrentPage(safePage);
    setIsPageModeActive(true);
    setView('mushaf');
    setAddress(`/mushaf?page=${safePage}`, 'mushaf');
  }, [currentPage, setView]);

  const fetchAvailableRooms = useCallback(async (showLoading = false) => {
    if (showLoading) setIsLoadingRooms(true);
    try {
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

      // 1. Direct query to Supabase (bypasses any intermediate cache layer)
      const sbPromise = supabase
        .from('rooms')
        .select('*')
        .eq('status', 'WAITING')
        .gte('createdAt', tenMinutesAgo)
        .order('createdAt', { ascending: false })
        .limit(40);

      // 2. Fetch from backend API with cache invalidation (_t timestamp and headers)
      const apiPromise = fetch(`/api/1v1?action=list-rooms&_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache'
        }
      }).then(res => res.json()).catch(() => null);

      const [sbRes, apiData] = await Promise.all([sbPromise, apiPromise]);

      if (apiData && Array.isArray(apiData.rooms)) {
        setAvailableRooms(apiData.rooms);
      } else if (sbRes && !sbRes.error && Array.isArray(sbRes.data)) {
        const formatted = sbRes.data.map((r: any) => {
          const progress = (r.playersProgress as any) || {};
          // Players only: playersProgress also holds __lastReaction / __kicked / __rematch.
          const participantCount = Object.keys(progress).filter(k => !k.startsWith('__') && k !== '_firstCorrectUserId').length || 1;
          return {
            id: r.id,
            name: r.name || 'غرفة التحدي',
            isPrivate: Boolean(r.isPrivate),
            status: r.status,
            questionCount: r.questionCount,
            timePerQuestion: r.timePerQuestion,
            gameMode: r.gameMode,
            transitionMode: r.transitionMode || 'SYNC',
            participantCount,
            hostId: r.player1Id,
            hostName: r.hostName || 'مجهول',
            hostUsername: r.hostUsername || null,
            createdAt: r.createdAt
          };
        });
        setAvailableRooms(formatted);
      }
    } catch (e) {
      console.error('Failed to fetch rooms', e);
    } finally {
      if (showLoading) setIsLoadingRooms(false);
    }
  }, []);

  // Requirement 1: Prevent room duplication in room list when socket/realtime updates arrive
  const updateRoomInList = useCallback((newRoom: any) => {
    if (!newRoom || !newRoom.id) return;
    setAvailableRooms(prev => prev.some(r => r.id === newRoom.id) ? prev.map(r => r.id === newRoom.id ? newRoom : r) : [...prev, newRoom]);
  }, []);

  useEffect(() => {
    if (view === 'group_join') {
      fetchAvailableRooms(true);
      const timer = setInterval(() => {
        fetchAvailableRooms(false);
      }, 3500);
      return () => clearInterval(timer);
    }
  }, [view, fetchAvailableRooms]);

  // تحديث البيانات الحقيقي عند السحب للتحديث (Pull to Refresh Handler)
  const handlePullToRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    setIsLoadingRooms(true);
    try {
      const tasks: Promise<any>[] = [
        fetchAvailableRooms(true),
        // Gives nothing back when the server cannot be reached.
        fetchSettings().then(settings => { if (!settings) throw new Error('settings not refreshed'); }),
        fetchChallenges(),
        fetchCompletionChallenges()
      ];

      // Refresh player score and profile
      const pUnique = uniquePlayerId || localStorage.getItem('quran_unique_player_id');
      const pUser = playerUsername || localStorage.getItem('quran_player_username');
      const pName = playerName || localStorage.getItem('quran_player_name');
      const pId = localStorage.getItem('quran_player_id');
      if (pUnique || pUser || pName || pId) {
        const params = new URLSearchParams({ t: Date.now().toString() });
        if (pId) params.append('id', pId);
        if (pUnique) params.append('uniquePlayerId', pUnique);
        if (pUser) params.append('username', pUser);
        if (pName) params.append('name', pName);
        tasks.push(
          fetch(`/api/users/me?${params.toString()}`, {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
          }).then(r => r.json()).then(data => {
            if (data?.user) {
              if (typeof data.user.points === 'number') setTotalPoints(data.user.points);
              if (typeof data.user.cups === 'number') setCups(data.user.cups);
              applyStreakFromServer(data.user);
            }
          })
        );
      }

      await Promise.all(tasks); // the first failure ends it: PullToRefresh tells the player
    } finally {
      setIsPullRefreshing(false);
      setIsLoadingRooms(false);
    }
  }, [fetchAvailableRooms, fetchSettings, fetchChallenges, fetchCompletionChallenges, uniquePlayerId, playerUsername, playerName]);

  const fetchAvailableSkillCounts = useCallback(async () => {
    const audioLocal = allChallenges.filter(c => {
      const t = (c.type || '').toUpperCase();
      return t === 'STANDARD' || t === 'AUDIO' || t === '';
    }).length;
    const completeLocal = allChallenges.filter(c => (c.type || '').toUpperCase() === 'COMPLETION').length;
    const surahAvailable = getAvailableSurahChallenges(allChallenges, {
      scopeMode: roomScopeMode,
      selectedJuzs: roomSelectedJuzs,
      selectedSurahs: roomSelectedSurahs
    }).length;

    setAvailableSkillCounts({
      audio: audioLocal > 0 ? audioLocal : 20,
      complete: Math.max(100, completeLocal),
      surah: Math.max(24, surahAvailable)
    });

    try {
      const res = await fetch('/api/1v1?action=available-counts');
      if (res.ok) {
        const data = await res.json();
        if (data.counts) {
          setAvailableSkillCounts({
            audio: Math.max(audioLocal, Number(data.counts.audio) || 0),
            complete: Math.max(100, completeLocal, Number(data.counts.complete) || 0),
            surah: Math.max(24, surahAvailable, Number(data.counts.surah) || 0)
          });
        }
      }
    } catch {
      // Fallback already set
    }
  }, [allChallenges, roomScopeMode, roomSelectedJuzs, roomSelectedSurahs]);

  useEffect(() => {
    if (view === 'group_create') {
      fetchAvailableSkillCounts();
    }
  }, [view, fetchAvailableSkillCounts]);

  // Synchronize v1GameModes and counts with systemSettings (remove any hidden challenges)
  useEffect(() => {
    setV1GameModes(prev => {
      const filtered = prev.filter(m => {
        if (m === 'audio' && systemSettings.hideAudioChallenge) return false;
        if (m === 'complete' && systemSettings.hideCompletionChallenge) return false;
        if (m === 'surah' && systemSettings.hideSurahChallenge) return false;
        return true;
      });
      if (filtered.length > 0) return filtered;
      if (!systemSettings.hideCompletionChallenge) return ['complete'];
      if (!systemSettings.hideSurahChallenge) return ['surah'];
      if (!systemSettings.hideAudioChallenge) return ['audio'];
      return ['islamic'];
    });

    setSkillQuestionCounts(prev => ({
      audio: systemSettings.hideAudioChallenge ? 0 : prev.audio,
      complete: systemSettings.hideCompletionChallenge ? 0 : prev.complete,
      surah: systemSettings.hideSurahChallenge ? 0 : prev.surah
    }));
  }, [systemSettings.hideAudioChallenge, systemSettings.hideCompletionChallenge, systemSettings.hideSurahChallenge]);

  // "Who am I?": the player's categories, or (none chosen) the first category that has questions.
  const whoAmIRequestedConfig = useMemo(
    () => resolveWhoAmIConfig(selectedWhoAmICategories, whoAmICategoryCounts, whoAmIAvailableCategories, whoAmIQuestionCount),
    [selectedWhoAmICategories, whoAmICategoryCounts, whoAmIAvailableCategories, whoAmIQuestionCount]
  );

  const totalConfiguredQuestions = useMemo(() => {
    let sum = 0;
    if (v1GameModes.includes('who_am_i')) {
      return whoAmIRequestedConfig.reduce((acc, c) => acc + c.count, 0);
    }
    if (v1GameModes.includes('audio') && !systemSettings.hideAudioChallenge) {
      sum += Math.max(0, Number(skillQuestionCounts.audio) || 0);
    }
    if (v1GameModes.includes('complete') && !systemSettings.hideCompletionChallenge) {
      sum += Math.max(0, Number(skillQuestionCounts.complete) || 0);
    }
    if (v1GameModes.includes('surah') && !systemSettings.hideSurahChallenge) {
      sum += Math.max(0, Number(skillQuestionCounts.surah) || 0);
    }
    if (v1GameModes.includes('islamic')) {
      if (islamicRoomTopics.includes('all')) {
        sum += Math.max(0, Number(islamicTopicQuestionCounts['all']) || 0);
      } else {
        islamicRoomTopics.forEach(t => {
          sum += Math.max(0, Number(islamicTopicQuestionCounts[t]) || 0);
        });
      }
    }
    return sum;
  }, [v1GameModes, skillQuestionCounts, islamicRoomTopics, islamicTopicQuestionCounts, systemSettings, whoAmIRequestedConfig]);

  const hasCountValidationErrors = useMemo(() => {
    if (v1GameModes.includes('who_am_i')) {
      return whoAmIRequestedConfig.length === 0;
    }

    // 1. Audio challenge: manual database records
    if (v1GameModes.includes('audio') && !systemSettings.hideAudioChallenge) {
      const audioCount = Math.max(0, Number(roomSettings.audio?.questionsCount || skillQuestionCounts.audio) || 0);
      const maxAudio = availableSkillCounts.audio || 0;
      if (audioCount <= 0 || (maxAudio > 0 && audioCount > maxAudio)) {
        return true;
      }
    }

    // 2. Completion challenge: dynamic generation from Quran
    if (v1GameModes.includes('complete') && !systemSettings.hideCompletionChallenge) {
      const completeCount = Math.max(0, Number(roomSettings.ayahCompletion?.questionsCount || skillQuestionCounts.complete) || 0);
      if (completeCount <= 0 || completeCount > 100) {
        return true;
      }
    }

    // 3. Surah challenge: dynamic validation from Quran scope
    if (v1GameModes.includes('surah') && !systemSettings.hideSurahChallenge) {
      const surahCount = Math.max(0, Number(roomSettings.surahName?.questionsCount || skillQuestionCounts.surah) || 0);
      if (surahCount <= 0) {
        return true;
      }
      const sScope = {
        scopeMode: roomSettings.surahName?.scopeMode || roomScopeMode,
        selectedJuzs: roomSettings.surahName?.selectedJuzRange || roomSelectedJuzs,
        selectedSurahs: roomSettings.surahName?.selectedSurahs || roomSelectedSurahs
      };
      const surahVal = validateSurahChallengeScope(allChallenges, sScope, surahCount);
      if (!surahVal.isValid) {
        return true;
      }
    }

    // 4. Islamic questions
    if (v1GameModes.includes('islamic')) {
      if (islamicRoomTopics.includes('all')) {
        const count = Math.max(0, Number(islamicTopicQuestionCounts['all'] ?? roomSettings.islamicQuestions?.questionsCount) || 0);
        const max = getTotalIslamicAvailableCount(islamicRoomCategories, islamicRoomLevels, ['all']);
        if (count <= 0 || (max > 0 && count > max)) {
          return true;
        }
      } else {
        if (islamicRoomTopics.length === 0) return true;
        for (const t of islamicRoomTopics) {
          const count = Number(islamicTopicQuestionCounts[t]) || 0;
          const max = getIslamicTopicAvailableCount(t, undefined, islamicRoomLevels);
          if (count <= 0 || (max > 0 && count > max)) {
            return true;
          }
        }
      }
    }
    return false;
  }, [
    v1GameModes,
    skillQuestionCounts,
    roomSettings,
    availableSkillCounts,
    allChallenges,
    roomScopeMode,
    roomSelectedJuzs,
    roomSelectedSurahs,
    selectedWhoAmICategories,
    whoAmICategoryCounts,
    islamicRoomTopics,
    islamicTopicQuestionCounts,
    islamicRoomCategories,
    islamicRoomLevels,
    systemSettings
  ]);

  // byCode: roomId is a join code (from an invite link), not a room id. The server looks a room
  // up by id whenever roomId is sent, so a code is sent alone.
  const handleJoinV1 = async (roomId: string, password?: string, opts?: { byCode?: boolean; viaInvite?: boolean }) => {
    if (hideGroupChallengeRef.current || systemSettings.hideGroupChallenge) {
      toast.error('التحدي الجماعي غير متاح حالياً');
      return;
    }
    // Entering a group room: leave daily mode first (a daily challenge left open must not turn
    // room answers into the daily completion, nor make the daily guards clear this room).
    setChallengeMode('normal');
    if (!playerName) {
      toast.error('يرجى تسجيل اسمك أولاً للانضمام');
      return;
    }
    setIsJoiningRoom(true);
    setV1Error(null);
    if (privateRoomModal.isOpen) {
      setPrivateRoomModal(prev => ({ ...prev, error: undefined }));
    }
    try {
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          ...(opts?.byCode ? { code: roomId } : { roomId, code: roomId }),
          player2Id: playerUsername || playerName,
          password: password ? password.trim() : undefined,
          ...(opts?.viaInvite ? { viaInvite: true } : {})
        })
      });
      const data = await res.json();
      if (res.ok) {
        const sameRoom = String(roomRef.current?.id ?? '') === String(data.id);
        setRoom(data);
        setPrivateRoomModal({ isOpen: false, room: null, password: '', error: undefined });
        // Already on their question (the resume button opens the room, then its address joins it
        // again): the room is refreshed and the question on screen stays.
        if (data.status === 'PLAYING' && data.transitionMode === 'ASYNC' && asyncRoomOnScreenRef.current === String(data.id)) return;
        if (data.status === 'PLAYING') {
          // The current question's own type decides the screen (a mixed room has no single mode).
          const curQType = String(((data.challenges || [])[data.currentQuestionIndex || 0] || {}).type || '').toUpperCase();
          const roomMode = curQType === 'SURAH' ? 'surah'
            : (curQType === 'STANDARD' || curQType === 'AUDIO') ? 'audio'
            : curQType ? 'complete'
            : data.gameMode === 'STANDARD' ? 'audio' : (data.gameMode === 'COMPLETION' || data.gameMode === 'ISLAMIC') ? 'complete' : 'surah';
          if (
            (roomMode === 'audio' && systemSettings.hideAudioChallenge) ||
            (roomMode === 'complete' && systemSettings.hideCompletionChallenge) ||
            (roomMode === 'surah' && systemSettings.hideSurahChallenge)
          ) {
            toast.error('تم تعطيل هذا التحدي من لوحة الإدارة');
            return;
          }
          setSkillsType(roomMode);
          const mapped = (data.challenges || []).map((q: any) => ({ ...q, verseText: q.verseText || q.keyword || q.text }));
          setChallenges(mapped);
          setCurrentChallengeIndex(0);
          setSessionCorrect(0);
          setSessionScore(0);
          setSessionWrong(0);
          if (!(sameRoom && data.transitionMode === 'ASYNC')) setSessionMistakes([]);
          setSkillsFeedback(false);
          setSelectedOption(null);
          setMatchedIds(new Set());
          setChallengesLoading(false);
          // A player who was in this ASYNC room continues from their own question, not the first.
          if (data.transitionMode === 'ASYNC') restoreAsyncRoom(data, mapped);
          setView('challenge');
        } else {
          setView('group_waiting');
        }
        toast.success('تم دخول الغرفة بنجاح');
        setAddress(window.location.pathname);
      } else {
        const errMsg = data.message || 'فشل الانضمام للتحدي';
        if (privateRoomModal.isOpen) {
          setPrivateRoomModal(prev => ({ ...prev, error: errMsg }));
        } else {
          setV1Error(errMsg);
          toast.error(errMsg);
        }
      }
    } catch (err) {
      const errMsg = 'حدث خطأ في الاتصال';
      if (privateRoomModal.isOpen) {
        setPrivateRoomModal(prev => ({ ...prev, error: errMsg }));
      } else {
        setV1Error(errMsg);
        toast.error(errMsg);
      }
    } finally {
      setIsJoiningRoom(false);
    }
  };

  const handleCreateV1 = async () => {
    if (hideGroupChallengeRef.current || systemSettings.hideGroupChallenge) {
      toast.error('التحدي الجماعي غير متاح حالياً');
      return;
    }
    // Entering a group room: leave daily mode first (a daily challenge left open must not turn
    // room answers into the daily completion, nor make the daily guards clear this room).
    setChallengeMode('normal');
    if (!playerName) return;
    if (v1IsPrivate && !v1RoomPassword.trim()) {
      toast.error('يرجى كتابة كلمة المرور للغرفة الخاصة');
      return;
    }
    if (v1GameModes.includes('who_am_i') && whoAmIRequestedConfig.length === 0) {
      toast.error(NO_WHO_AM_I_QUESTIONS_MESSAGE);
      return;
    }
    if (totalConfiguredQuestions <= 0) {
      toast.error('يرجى تحديد عدد الأسئلة لمهارة واحدة على الأقل');
      return;
    }
    if (hasCountValidationErrors) {
      toast.error('يرجى تصحيح الأعداد التي تتجاوز الحد المتاح');
      return;
    }
    setIsCreatingRoom(true);
    setV1Error(null);
    try {
      if (v1GameModes.includes('who_am_i')) {
        // Never more questions than each chosen category really has (the game cannot invent them).
        const categories_config = capWhoAmICounts(
          whoAmIRequestedConfig,
          await fetchWhoAmICategoryCounts(supabase, whoAmIRequestedConfig.map(c => c.category))
        );
        if (categories_config.length === 0) {
          toast.error('لا توجد أسئلة متوفرة في الفئات المختارة');
          return;
        }
        const totalCount = Math.max(1, categories_config.reduce((sum, c) => sum + c.count, 0));
        const categorySummary = categories_config.map(c => `${c.category} (${c.count})`).join(' + ');

        const requestBody = {
          action: 'create',
          player1Id: playerUsername || playerName,
          player1Name: playerName,
          name: v1RoomName.trim() || 'تحدي من أنا؟',
          isPrivate: v1IsPrivate,
          password: v1IsPrivate ? v1RoomPassword.trim() : null,
          gameMode: 'WHO_AM_I',
          gameModes: ['WHO_AM_I'],
          challenge_type: 'who_am_i',
          categories_config: categories_config,
          categories: categories_config.map(c => c.category),
          category: categorySummary,
          questionCount: totalCount,
          timePerQuestion: 40,
          transitionMode: 'SYNC',
          room_config: {
            challenge_type: 'who_am_i',
            categories_config: categories_config
          },
          customChallenges: Array.from({ length: totalCount }, (_, i) => ({
            id: i + 1,
            type: 'WHO_AM_I',
            keyword: 'من أنا؟',
            text: 'من أنا؟'
          }))
        };

        const res = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody)
        });
        const data = await res.json();
        if (res.ok) {
          try {
            sessionStorage.setItem(`is_creator_${data.id}`, 'true');
          } catch (_) {}
          setRoom(data);
          setView('group_waiting');
        } else {
          const errorMsg = data.message || 'فشل إنشاء الغرفة';
          setV1Error(errorMsg);
          toast.error(errorMsg);
        }
        return;
      }

      const effectiveGameModes = v1GameModes.filter(m => {
        if (m === 'audio' && systemSettings.hideAudioChallenge) return false;
        if (m === 'complete' && systemSettings.hideCompletionChallenge) return false;
        if (m === 'surah' && systemSettings.hideSurahChallenge) return false;
        return true;
      });

      const isIslamicIncluded = effectiveGameModes.includes('islamic');
      const count = totalConfiguredQuestions;

      let customChallenges: any[] = [];
      // The creator's own "last seen" history: questions not seen lately come first.
      const seenStore = readSeenQuestions();
      // A type that does not have enough questions is reported, never filled with another type.
      const shortages: string[] = [];

      // 1. Audio challenges
      if (effectiveGameModes.includes('audio') && !systemSettings.hideAudioChallenge) {
        const audioCount = Math.max(0, Number(skillQuestionCounts.audio) || 0);
        if (audioCount > 0) {
          const pool = allChallenges.filter(c => {
            const t = (c.type || '').toUpperCase();
            return t === 'STANDARD' || t === 'AUDIO' || t === '';
          });
          const picked = pickUnseen(pool, audioCount, seenStore.audio);
          if (picked.length < audioCount) shortages.push(`التحدي الصوتي: المتاح ${picked.length} من ${audioCount}`);
          customChallenges.push(...picked);
        }
      }

      // 2. Completion challenges
      if ((roomSettings.ayahCompletion.isSelected || effectiveGameModes.includes('complete')) && !systemSettings.hideCompletionChallenge) {
        const completeCount = Math.max(0, Number(roomSettings.ayahCompletion.questionsCount || skillQuestionCounts.complete) || 0);
        if (completeCount > 0) {
          let pool = allChallenges.filter(c => (c.type || '').toUpperCase() === 'COMPLETION');
          const cScopeMode = roomSettings.ayahCompletion.scopeMode || roomScopeMode;
          const cSurahs = roomSettings.ayahCompletion.selectedSurahs?.length ? roomSettings.ayahCompletion.selectedSurahs : roomSelectedSurahs;
          const cJuzs = roomSettings.ayahCompletion.selectedJuzRange?.length ? roomSettings.ayahCompletion.selectedJuzRange : roomSelectedJuzs;

          if (cScopeMode === 'surah' && cSurahs.length > 0) {
            const filtered = pool.filter(c => {
              const s = c.verses?.[0]?.surah || c.category || c.keyword || '';
              return cSurahs.some(rs => normalizeSurahName(rs) === normalizeSurahName(s) || s.includes(rs));
            });
            if (filtered.length >= Math.min(3, completeCount)) pool = filtered;
          } else if (cScopeMode === 'juz' && cJuzs.length > 0 && cJuzs.length < 30) {
            const filtered = pool.filter(c => {
              const j = c.verses?.[0]?.juz || (c.verses?.[0]?.surah ? getJuzsForSurah(c.verses[0].surah)[0] : null);
              return j ? cJuzs.includes(Number(j)) : true;
            });
            if (filtered.length >= Math.min(3, completeCount)) pool = filtered;
          }
          const picked = pickUnseen(pool, completeCount, seenStore.complete);
          if (picked.length < completeCount) {
            const needed = completeCount - picked.length;
            const gen = generateCompletionChallenges(needed, {
              surahs: cScopeMode === 'surah' ? cSurahs : undefined,
              juzs: cScopeMode === 'juz' ? cJuzs : undefined
            });
            const mappedGen = gen.map((g, idx) => ({
              id: 98000 + picked.length + idx,
              sourceKey: g.sourceKey,
              type: 'COMPLETION',
              keyword: g.prompt,
              verseText: g.prompt,
              text: g.prompt,
              category: g.verseSource,
              level: 'medium',
              options: g.options.map(opt => ({
                text: opt,
                isCorrect: opt === g.options[g.correctIndex]
              })),
              correctText: g.options[g.correctIndex],
              verses: [{
                id: `gen-comp-${idx}`,
                number: 1,
                text: g.prompt,
                surah: g.surah || '',
                juz: g.juz || 1
              }]
            }));
            picked.push(...mappedGen);
          }
          customChallenges.push(...picked);
        }
      }

      // 3. Surah challenges
      if ((roomSettings.surahName.isSelected || effectiveGameModes.includes('surah')) && !systemSettings.hideSurahChallenge) {
        const surahCount = Math.max(0, Number(roomSettings.surahName.questionsCount || skillQuestionCounts.surah) || 0);
        if (surahCount > 0) {
          const sScopeMode = roomSettings.surahName.scopeMode || roomScopeMode;
          const sSurahs = roomSettings.surahName.selectedSurahs?.length ? roomSettings.surahName.selectedSurahs : roomSelectedSurahs;
          const sJuzs = roomSettings.surahName.selectedJuzRange?.length ? roomSettings.surahName.selectedJuzRange : roomSelectedJuzs;

          const available = getAvailableSurahChallenges(allChallenges, {
            scopeMode: sScopeMode,
            selectedJuzs: sJuzs,
            selectedSurahs: sSurahs
          });
          const picked = pickUnseen(available, surahCount, seenStore.surah);
          if (picked.length < surahCount) {
            const needed = surahCount - picked.length;
            const extra = generateSurahChallenges(needed, {
              surahs: sScopeMode === 'surah' ? sSurahs : undefined,
              juzs: sScopeMode === 'juz' ? sJuzs : undefined
            });
            picked.push(...extra);
          }
          customChallenges.push(...picked);
        }
      }

      // 4. Targeted Islamic questions
      const effectiveIslamicCategories = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.categories?.length)
        ? roomSettings.islamicQuestions.categories
        : islamicRoomCategories;

      const effectiveIslamicLevels = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.levels?.length)
        ? roomSettings.islamicQuestions.levels
        : islamicRoomLevels;

      const effectiveIslamicTopics = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.topics?.length)
        ? roomSettings.islamicQuestions.topics
        : islamicRoomTopics;

      const effectiveIslamicTopicCounts = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.topicCounts && Object.keys(roomSettings.islamicQuestions.topicCounts).length)
        ? roomSettings.islamicQuestions.topicCounts
        : islamicTopicQuestionCounts;

      if (isIslamicIncluded) {
        const allocations: Record<string, number> = {};
        if (effectiveIslamicTopics.includes('all')) {
          allocations['all'] = Math.max(0, Number(effectiveIslamicTopicCounts['all'] ?? roomSettings.islamicQuestions?.questionsCount) || 5);
        } else {
          effectiveIslamicTopics.forEach(t => {
            allocations[t] = Math.max(0, Number(effectiveIslamicTopicCounts[t]) || 0);
          });
        }
        const islamicQs = getTargetedIslamicQuestions(allocations, effectiveIslamicLevels, effectiveIslamicCategories, (pool, n) => pickUnseen(pool, n, seenStore.islamic));
        const islamicWanted = Object.values(allocations).reduce((a, b) => a + b, 0);
        if (islamicQs.length < islamicWanted) shortages.push(`الأسئلة الإسلامية: المتاح ${islamicQs.length} من ${islamicWanted}`);
        customChallenges.push(...islamicQs);
      }

      if (shortages.length > 0) {
        const msg = `لا توجد أسئلة كافية: ${shortages.join('، ')}. يرجى تقليل العدد.`;
        setV1Error(msg);
        toast.error(msg);
        return;
      }

      // 5. Shuffle all questions randomly
      const finalCustomChallenges = shuffleList(customChallenges);

      const requestBody = {
        action: 'create',
        player1Id: playerUsername || playerName,
        player1Name: playerName,
        name: v1RoomName.trim() || 'غرفة التحدي',
        isPrivate: v1IsPrivate,
        password: v1IsPrivate ? v1RoomPassword.trim() : null,
        gameMode: effectiveGameModes.length === 1
          ? (effectiveGameModes[0] === 'islamic' ? 'ISLAMIC' : effectiveGameModes[0] === 'audio' ? 'STANDARD' : effectiveGameModes[0] === 'complete' ? 'COMPLETION' : 'SURAH')
          : 'MIXED',
        gameModes: effectiveGameModes.map(m => m === 'islamic' ? 'ISLAMIC' : m === 'audio' ? 'STANDARD' : m === 'complete' ? 'COMPLETION' : 'SURAH'),
        categories: isIslamicIncluded ? effectiveIslamicCategories : (v1Category ? [v1Category] : []),
        category: isIslamicIncluded ? effectiveIslamicCategories[0] : v1Category,
        levels: isIslamicIncluded ? effectiveIslamicLevels : undefined,
        topics: isIslamicIncluded ? effectiveIslamicTopics : undefined,
        questionCount: count,
        timePerQuestion: v1Timer ? v1TimePerQuestion : 0,
        transitionMode: v1TransitionMode,
        customChallenges: finalCustomChallenges,
        roomSettings: roomSettings,
        room_settings: roomSettings,
        selected_juz: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedJuzRange : roomSettings.ayahCompletion.selectedJuzRange) || (roomScopeMode === 'juz' ? roomSelectedJuzs : []),
        selected_surahs: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedSurahs : roomSettings.ayahCompletion.selectedSurahs) || (roomScopeMode === 'surah' ? roomSelectedSurahs : []),
        scopeMode: (roomSettings.surahName.isSelected ? roomSettings.surahName.scopeMode : roomSettings.ayahCompletion.scopeMode) || roomScopeMode,
        surahFilters: {
          roomSettings: roomSettings,
          ayahCompletion: roomSettings.ayahCompletion,
          surahName: roomSettings.surahName,
          islamicQuestions: roomSettings.islamicQuestions,
          scopeMode: (roomSettings.surahName.isSelected ? roomSettings.surahName.scopeMode : roomSettings.ayahCompletion.scopeMode) || roomScopeMode,
          selected_juz: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedJuzRange : roomSettings.ayahCompletion.selectedJuzRange) || (roomScopeMode === 'juz' ? roomSelectedJuzs : []),
          selected_surahs: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedSurahs : roomSettings.ayahCompletion.selectedSurahs) || (roomScopeMode === 'surah' ? roomSelectedSurahs : [])
        }
      };

      console.log('Request Body being sent:', requestBody);

      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });
      const data = await res.json();
      if (res.ok) {
        try {
          sessionStorage.setItem(`is_creator_${data.id}`, 'true');
        } catch (_) {}
        setRoom(data);
        setView('group_waiting');
      } else {
        const errorMsg = data.message || 'فشل إنشاء الغرفة';
        setV1Error(errorMsg);
        toast.error(errorMsg);
      }
    } catch (err: any) {
      const errorMsg = err?.message || 'حدث خطأ في الاتصال';
      setV1Error(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const prefillRoomSettingsForEdit = useCallback((targetRoom: any) => {
    if (!targetRoom) return;

    // Refresh available counts in background
    fetchAvailableSkillCounts();

    // 1. Basic settings
    setV1RoomName(targetRoom.name || 'غرفة التحدي');
    setV1IsPrivate(Boolean(targetRoom.isPrivate));
    setV1RoomPassword(targetRoom.password || '');

    const timeVal = Number(targetRoom.timePerQuestion) || 0;
    setV1Timer(timeVal > 0);
    setV1TimePerQuestion(timeVal > 0 ? timeVal : 20);
    setV1TransitionMode(targetRoom.transitionMode === 'ASYNC' ? 'ASYNC' : 'SYNC');

    // 2. Identify game modes
    const rawMode = String(targetRoom.gameMode || '').toUpperCase();
    const rawModes: string[] = Array.isArray(targetRoom.gameModes)
      ? targetRoom.gameModes.map((m: any) => String(m).toUpperCase())
      : [];

    const isWhoAmI = rawMode === 'WHO_AM_I' || rawModes.includes('WHO_AM_I') || targetRoom.challenge_type === 'who_am_i';
    const isIslamic = rawMode === 'ISLAMIC' || rawModes.includes('ISLAMIC');

    if (isWhoAmI) {
      setV1GameModes(['who_am_i']);

      let configs: { category: string; count: number }[] = [];
      if (Array.isArray(targetRoom.categories_config) && targetRoom.categories_config.length > 0) {
        configs = targetRoom.categories_config;
      } else if (Array.isArray(targetRoom.surahFilters) && targetRoom.surahFilters.length > 0) {
        if (typeof targetRoom.surahFilters[0] === 'object' && targetRoom.surahFilters[0]?.category) {
          configs = targetRoom.surahFilters;
        } else if (typeof targetRoom.surahFilters[0] === 'string') {
          const perCat = Math.max(1, Math.floor((Number(targetRoom.questionCount) || 10) / targetRoom.surahFilters.length));
          configs = targetRoom.surahFilters.map((s: string) => ({ category: s, count: perCat }));
        }
      } else if (targetRoom.category || targetRoom.categoryFilter) {
        const catStr = String(targetRoom.categoryFilter || targetRoom.category || '');
        const parts = (catStr || '').split('+');
        for (const p of parts) {
          const m = p.match(/(.*?)\s*\((\d+)\)/);
          if (m) {
            configs.push({ category: m[1].trim(), count: parseInt(m[2], 10) || 1 });
          } else if (p.trim()) {
            configs.push({ category: p.trim(), count: 5 });
          }
        }
      }

      if (configs.length > 0) {
        setSelectedWhoAmICategories(configs.map(c => c.category));
        const countsMap: Record<string, number> = {};
        configs.forEach(c => {
          countsMap[c.category] = c.count;
        });
        setWhoAmICategoryCounts(prev => ({ ...prev, ...countsMap }));
      } else {
        setSelectedWhoAmICategories([]); // none saved: the first category that has questions
      }
      return;
    }

    // If not WHO_AM_I
    const activeModes: ('audio' | 'complete' | 'surah' | 'islamic')[] = [];

    if (isIslamic) {
      activeModes.push('islamic');
    }

    if (rawModes.length > 0) {
      if (rawModes.some(m => m === 'AUDIO' || m === 'STANDARD')) activeModes.push('audio');
      if (rawModes.some(m => m === 'COMPLETION' || m === 'COMPLETE')) activeModes.push('complete');
      if (rawModes.some(m => m === 'SURAH')) activeModes.push('surah');
      if (rawModes.some(m => m === 'ISLAMIC') && !activeModes.includes('islamic')) activeModes.push('islamic');
    } else if (rawMode === 'COMPLETION' || rawMode === 'COMPLETE') {
      activeModes.push('complete');
    } else if (rawMode === 'SURAH') {
      activeModes.push('surah');
    } else if (rawMode === 'AUDIO' || rawMode === 'STANDARD') {
      activeModes.push('audio');
    } else if (rawMode === 'MIXED') {
      const challengesList = Array.isArray(targetRoom.challenges)
        ? targetRoom.challenges
        : (Array.isArray(targetRoom.challengeIds) && typeof targetRoom.challengeIds[0] === 'object' ? targetRoom.challengeIds : []);

      if (challengesList.length > 0) {
        if (challengesList.some((c: any) => (c.type || '').toUpperCase() === 'COMPLETION')) activeModes.push('complete');
        if (challengesList.some((c: any) => (c.type || '').toUpperCase() === 'SURAH')) activeModes.push('surah');
        if (challengesList.some((c: any) => {
          const t = (c.type || '').toUpperCase();
          return t === 'STANDARD' || t === 'AUDIO' || t === '';
        })) activeModes.push('audio');
        if (challengesList.some((c: any) => (c.type || '').toUpperCase() === 'ISLAMIC') && !activeModes.includes('islamic')) {
          activeModes.push('islamic');
        }
      } else {
        activeModes.push('complete', 'surah');
      }
    }

    if (activeModes.length === 0) {
      activeModes.push('complete');
    }

    setV1GameModes(activeModes);

    // Parse counts per skill
    const challengesList = Array.isArray(targetRoom.challenges)
      ? targetRoom.challenges
      : (Array.isArray(targetRoom.challengeIds) && typeof targetRoom.challengeIds[0] === 'object' ? targetRoom.challengeIds : []);

    if (challengesList.length > 0) {
      const audioCount = challengesList.filter((c: any) => {
        const t = (c.type || '').toUpperCase();
        return t === 'STANDARD' || t === 'AUDIO' || t === '';
      }).length;
      const completeCount = challengesList.filter((c: any) => (c.type || '').toUpperCase() === 'COMPLETION').length;
      const surahCount = challengesList.filter((c: any) => (c.type || '').toUpperCase() === 'SURAH').length;

      setSkillQuestionCounts({
        audio: activeModes.includes('audio') ? (audioCount || 5) : 0,
        complete: activeModes.includes('complete') ? (completeCount || 5) : 0,
        surah: activeModes.includes('surah') ? (surahCount || 5) : 0
      });
    } else {
      const totalQ = Number(targetRoom.questionCount) || 5;
      const perMode = Math.max(1, Math.floor(totalQ / Math.max(1, activeModes.length)));
      setSkillQuestionCounts({
        audio: activeModes.includes('audio') ? perMode : 0,
        complete: activeModes.includes('complete') ? perMode : 0,
        surah: activeModes.includes('surah') ? perMode : 0
      });
    }

    // Islamic config
    if (activeModes.includes('islamic')) {
      if (Array.isArray(targetRoom.surahFilters) && targetRoom.surahFilters.length > 0) {
        setIslamicRoomTopics(targetRoom.surahFilters);
      }
      if (Array.isArray(targetRoom.categories) && targetRoom.categories.length > 0) {
        setIslamicRoomCategories(targetRoom.categories);
      } else if (targetRoom.categoryFilter) {
        setIslamicRoomCategories([targetRoom.categoryFilter]);
      }
      if (Array.isArray(targetRoom.levels) && targetRoom.levels.length > 0) {
        setIslamicRoomLevels(targetRoom.levels);
      }
    }

    // Quran Scope config (Juzs & Surahs)
    const scope = getActiveScope(targetRoom);
    setRoomScopeMode(scope.scopeMode);
    setRoomSelectedJuzs(scope.selectedJuzs);
    setRoomSelectedSurahs(scope.selectedSurahs);
  }, [fetchAvailableSkillCounts]);

  const handleUpdateRoomSettings = async (roomId: string): Promise<boolean> => {
    if (!roomId) return false;
    if (v1IsPrivate && !v1RoomPassword.trim()) {
      toast.error('يرجى كتابة كلمة المرور للغرفة الخاصة');
      return false;
    }
    if (v1GameModes.includes('who_am_i') && whoAmIRequestedConfig.length === 0) {
      toast.error(NO_WHO_AM_I_QUESTIONS_MESSAGE);
      return false;
    }
    if (totalConfiguredQuestions <= 0) {
      toast.error('يرجى تحديد عدد الأسئلة لمهارة واحدة على الأقل');
      return false;
    }
    if (hasCountValidationErrors) {
      toast.error('يرجى تصحيح الأعداد التي تتجاوز الحد المتاح');
      return false;
    }

    setIsSavingRoomSettings(true);
    try {
      let updatePayload: any = {};

      if (v1GameModes.includes('who_am_i')) {
        // Never more questions than each chosen category really has (the game cannot invent them).
        const categories_config = capWhoAmICounts(
          whoAmIRequestedConfig,
          await fetchWhoAmICategoryCounts(supabase, whoAmIRequestedConfig.map(c => c.category))
        );
        if (categories_config.length === 0) {
          toast.error('لا توجد أسئلة متوفرة في الفئات المختارة');
          return false;
        }
        const totalCount = Math.max(1, categories_config.reduce((sum, c) => sum + c.count, 0));
        const categorySummary = categories_config.map(c => `${c.category} (${c.count})`).join(' + ');

        const customChallenges = Array.from({ length: totalCount }, (_, i) => ({
          id: i + 1,
          type: 'WHO_AM_I',
          keyword: 'من أنا؟',
          text: 'من أنا؟'
        }));

        updatePayload = {
          name: v1RoomName.trim() || 'تحدي من أنا؟',
          isPrivate: v1IsPrivate,
          password: v1IsPrivate ? v1RoomPassword.trim() : null,
          gameMode: 'WHO_AM_I',
          surahFilters: categories_config,
          categoryFilter: categorySummary,
          questionCount: totalCount,
          timePerQuestion: 40,
          transitionMode: 'SYNC',
          challengeIds: customChallenges
        };
      } else {
        const effectiveGameModes = v1GameModes.filter(m => {
          if (m === 'audio' && systemSettings.hideAudioChallenge) return false;
          if (m === 'complete' && systemSettings.hideCompletionChallenge) return false;
          if (m === 'surah' && systemSettings.hideSurahChallenge) return false;
          return true;
        });

        const isIslamicIncluded = effectiveGameModes.includes('islamic');
        let customChallenges: any[] = [];
        // The creator's own "last seen" history: questions not seen lately come first.
        const seenStore = readSeenQuestions();
        // A type that does not have enough questions is reported, never filled with another type.
        const shortages: string[] = [];

        // 1. Audio
        if (effectiveGameModes.includes('audio') && !systemSettings.hideAudioChallenge) {
          const audioCount = Math.max(0, Number(skillQuestionCounts.audio) || 0);
          if (audioCount > 0) {
            const pool = allChallenges.filter(c => {
              const t = (c.type || '').toUpperCase();
              return t === 'STANDARD' || t === 'AUDIO' || t === '';
            });
            const picked = pickUnseen(pool, audioCount, seenStore.audio);
          if (picked.length < audioCount) shortages.push(`التحدي الصوتي: المتاح ${picked.length} من ${audioCount}`);
            customChallenges.push(...picked);
          }
        }

        // 2. Completion
        if ((roomSettings.ayahCompletion.isSelected || effectiveGameModes.includes('complete')) && !systemSettings.hideCompletionChallenge) {
          const completeCount = Math.max(0, Number(roomSettings.ayahCompletion.questionsCount || skillQuestionCounts.complete) || 0);
          if (completeCount > 0) {
            let pool = allChallenges.filter(c => (c.type || '').toUpperCase() === 'COMPLETION');
            const cScopeMode = roomSettings.ayahCompletion.scopeMode || roomScopeMode;
            const cSurahs = roomSettings.ayahCompletion.selectedSurahs?.length ? roomSettings.ayahCompletion.selectedSurahs : roomSelectedSurahs;
            const cJuzs = roomSettings.ayahCompletion.selectedJuzRange?.length ? roomSettings.ayahCompletion.selectedJuzRange : roomSelectedJuzs;

            if (cScopeMode === 'surah' && cSurahs.length > 0) {
              const filtered = pool.filter(c => {
                const s = c.verses?.[0]?.surah || c.category || c.keyword || '';
                return cSurahs.some(rs => normalizeSurahName(rs) === normalizeSurahName(s) || s.includes(rs));
              });
              if (filtered.length >= Math.min(3, completeCount)) pool = filtered;
            } else if (cScopeMode === 'juz' && cJuzs.length > 0 && cJuzs.length < 30) {
              const filtered = pool.filter(c => {
                const j = c.verses?.[0]?.juz || (c.verses?.[0]?.surah ? getJuzsForSurah(c.verses[0].surah)[0] : null);
                return j ? cJuzs.includes(Number(j)) : true;
              });
              if (filtered.length >= Math.min(3, completeCount)) pool = filtered;
            }
            const picked = pickUnseen(pool, completeCount, seenStore.complete);
            if (picked.length < completeCount) {
              const needed = completeCount - picked.length;
              const gen = generateCompletionChallenges(needed, {
                surahs: cScopeMode === 'surah' ? cSurahs : undefined,
                juzs: cScopeMode === 'juz' ? cJuzs : undefined
              });
              const mappedGen = gen.map((g, idx) => ({
                id: 98000 + picked.length + idx,
                sourceKey: g.sourceKey,
                type: 'COMPLETION',
                keyword: g.prompt,
                verseText: g.prompt,
                text: g.prompt,
                category: g.verseSource,
                level: 'medium',
                options: g.options.map(opt => ({
                  text: opt,
                  isCorrect: opt === g.options[g.correctIndex]
                })),
                correctText: g.options[g.correctIndex],
                verses: [{
                  id: `gen-comp-upd-${idx}`,
                  number: 1,
                  text: g.prompt,
                  surah: g.surah || '',
                  juz: g.juz || 1
                }]
              }));
              picked.push(...mappedGen);
            }
            customChallenges.push(...picked);
          }
        }

        // 3. Surah
        if ((roomSettings.surahName.isSelected || effectiveGameModes.includes('surah')) && !systemSettings.hideSurahChallenge) {
          const surahCount = Math.max(0, Number(roomSettings.surahName.questionsCount || skillQuestionCounts.surah) || 0);
          if (surahCount > 0) {
            const sScopeMode = roomSettings.surahName.scopeMode || roomScopeMode;
            const sSurahs = roomSettings.surahName.selectedSurahs?.length ? roomSettings.surahName.selectedSurahs : roomSelectedSurahs;
            const sJuzs = roomSettings.surahName.selectedJuzRange?.length ? roomSettings.surahName.selectedJuzRange : roomSelectedJuzs;

            const available = getAvailableSurahChallenges(allChallenges, {
              scopeMode: sScopeMode,
              selectedJuzs: sJuzs,
              selectedSurahs: sSurahs
            });
            const picked = pickUnseen(available, surahCount, seenStore.surah);
            if (picked.length < surahCount) {
              const needed = surahCount - picked.length;
              const extra = generateSurahChallenges(needed, {
                surahs: sScopeMode === 'surah' ? sSurahs : undefined,
                juzs: sScopeMode === 'juz' ? sJuzs : undefined
              });
              picked.push(...extra);
            }
            customChallenges.push(...picked);
          }
        }

        // 4. Targeted Islamic
        const effectiveIslamicCategories = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.categories?.length)
          ? roomSettings.islamicQuestions.categories
          : islamicRoomCategories;

        const effectiveIslamicLevels = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.levels?.length)
          ? roomSettings.islamicQuestions.levels
          : islamicRoomLevels;

        const effectiveIslamicTopics = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.topics?.length)
          ? roomSettings.islamicQuestions.topics
          : islamicRoomTopics;

        const effectiveIslamicTopicCounts = (roomSettings.islamicQuestions?.isSelected && roomSettings.islamicQuestions.topicCounts && Object.keys(roomSettings.islamicQuestions.topicCounts).length)
          ? roomSettings.islamicQuestions.topicCounts
          : islamicTopicQuestionCounts;

        if (isIslamicIncluded) {
          const allocations: Record<string, number> = {};
          if (effectiveIslamicTopics.includes('all')) {
            allocations['all'] = Math.max(0, Number(effectiveIslamicTopicCounts['all'] ?? roomSettings.islamicQuestions?.questionsCount) || 5);
          } else {
            effectiveIslamicTopics.forEach(t => {
              allocations[t] = Math.max(0, Number(effectiveIslamicTopicCounts[t]) || 0);
            });
          }
          const islamicQs = getTargetedIslamicQuestions(allocations, effectiveIslamicLevels, effectiveIslamicCategories, (pool, n) => pickUnseen(pool, n, seenStore.islamic));
          const islamicWanted = Object.values(allocations).reduce((a, b) => a + b, 0);
          if (islamicQs.length < islamicWanted) shortages.push(`الأسئلة الإسلامية: المتاح ${islamicQs.length} من ${islamicWanted}`);
          customChallenges.push(...islamicQs);
        }

        if (shortages.length > 0) {
          toast.error(`لا توجد أسئلة كافية: ${shortages.join('، ')}. يرجى تقليل العدد.`);
          return false;
        }

        // Shuffle
        const finalCustomChallenges = shuffleList(customChallenges);

        updatePayload = {
          name: v1RoomName.trim() || 'غرفة التحدي',
          isPrivate: v1IsPrivate,
          password: v1IsPrivate ? v1RoomPassword.trim() : null,
          gameMode: effectiveGameModes.length === 1
            ? (effectiveGameModes[0] === 'islamic' ? 'ISLAMIC' : effectiveGameModes[0] === 'audio' ? 'STANDARD' : effectiveGameModes[0] === 'complete' ? 'COMPLETION' : 'SURAH')
            : 'MIXED',
          roomSettings: roomSettings,
          room_settings: roomSettings,
          surahFilters: {
            roomSettings: roomSettings,
            ayahCompletion: roomSettings.ayahCompletion,
            surahName: roomSettings.surahName,
            islamicQuestions: roomSettings.islamicQuestions,
            scopeMode: (roomSettings.surahName.isSelected ? roomSettings.surahName.scopeMode : roomSettings.ayahCompletion.scopeMode) || roomScopeMode,
            selected_juz: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedJuzRange : roomSettings.ayahCompletion.selectedJuzRange) || (roomScopeMode === 'juz' ? roomSelectedJuzs : []),
            selected_surahs: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedSurahs : roomSettings.ayahCompletion.selectedSurahs) || (roomScopeMode === 'surah' ? roomSelectedSurahs : [])
          },
          categoryFilter: isIslamicIncluded ? (effectiveIslamicCategories[0] || 'إسلامي') : (v1Category || ''),
          questionCount: finalCustomChallenges.length,
          timePerQuestion: v1Timer ? v1TimePerQuestion : 0,
          transitionMode: v1TransitionMode,
          challengeIds: finalCustomChallenges,
          selected_juz: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedJuzRange : roomSettings.ayahCompletion.selectedJuzRange) || (roomScopeMode === 'juz' ? roomSelectedJuzs : []),
          selected_surahs: (roomSettings.surahName.isSelected ? roomSettings.surahName.selectedSurahs : roomSettings.ayahCompletion.selectedSurahs) || (roomScopeMode === 'surah' ? roomSelectedSurahs : []),
          scopeMode: (roomSettings.surahName.isSelected ? roomSettings.surahName.scopeMode : roomSettings.ayahCompletion.scopeMode) || roomScopeMode
        };
      }

      // Execute update directly in Supabase as required
      let { error: updateError } = await supabase
        .from('rooms')
        .update(updatePayload)
        .eq('id', roomId);

      if (updateError && (updateError.message.includes('selected_') || updateError.message.includes('room_settings'))) {
        const safePayload = { ...updatePayload };
        delete (safePayload as any).selected_juz;
        delete (safePayload as any).selected_surahs;
        delete (safePayload as any).scopeMode;
        delete (safePayload as any).room_settings;
        delete (safePayload as any).roomSettings;
        const retryRes = await supabase.from('rooms').update(safePayload).eq('id', roomId);
        updateError = retryRes.error;
      }

      if (updateError) {
        console.warn('Direct supabase update encountered error, falling back to api/1v1:', updateError);
        const res = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update-settings',
            roomId,
            updatePayload
          })
        });
        const resData = await res.json();
        if (!res.ok) {
          throw new Error(resData.error || resData.message || 'فشل تحديث الإعدادات');
        }
      }

      // Optimistic local update
      setRoom((prev: any) => prev ? {
        ...prev,
        ...updatePayload,
        challenges: updatePayload.challengeIds
      } : prev);

      // Broadcast update on room channel so all participants receive it immediately
      sendRoomBroadcast(supabase, roomId, 'room_settings_updated', updatePayload);

      toast.success('تم حفظ إعدادات الغرفة بنجاح');
      return true;
    } catch (err: any) {
      console.error('Error saving room settings:', err);
      toast.error(err?.message || 'حدث خطأ أثناء حفظ الإعدادات');
      return false;
    } finally {
      setIsSavingRoomSettings(false);
    }
  };

  const handleStartRoomV1 = async () => {
    // Entering a group room: leave daily mode first (a daily challenge left open must not turn
    // room answers into the daily completion, nor make the daily guards clear this room).
    setChallengeMode('normal');
    if (!room?.id || v1IsStartingRoom) return;
    if ((room?.participants?.length || 0) < 2) {
      toast.error('يجب وجود لاعبين على الأقل لبدء التحدي');
      return;
    }
    setV1IsStartingRoom(true);
    try {
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', roomId: room.id })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.gameMode === 'WHO_AM_I' || room.gameMode === 'WHO_AM_I') {
          setRoom(data);
          setView('group_game');
          return;
        }

        // Initialize Game State
        const mapped = (data.challenges || []).map((q: any) => ({ ...q, verseText: q.verseText || q.keyword || q.text }));
        setChallenges(mapped);
        recordSeenQuestions(mapped);
        setCurrentChallengeIndex(0);
        setSessionCorrect(0);
        setSessionScore(0);
        setSessionWrong(0);
        setSessionMistakes([]);
        setSkillsFeedback(false);
        setSelectedOption(null);
        setMatchedIds(new Set());

        const firstQ = mapped[0];
        const mode = firstQ?.type === 'SURAH' ? 'surah' : (firstQ?.type === 'STANDARD' || firstQ?.type === 'AUDIO') ? 'audio' : 'complete';
        if (
          (mode === 'audio' && systemSettings.hideAudioChallenge) ||
          (mode === 'complete' && systemSettings.hideCompletionChallenge) ||
          (mode === 'surah' && systemSettings.hideSurahChallenge)
        ) {
          toast.error('تم تعطيل هذا التحدي من لوحة الإدارة');
          setV1IsStartingRoom(false);
          return;
        }
        setSkillsType(mode);
        setRoom(data);
        const roomTime = (data.timePerQuestion && data.timePerQuestion > 0) ? data.timePerQuestion : 0;
        if (roomTime > 0) {
          setSpeedTimeLeft(roomTime);
        }
        setView('challenge');
      } else {
        toast.error(data.message || 'فشل بدء التحدي');
      }
    } catch (err) {
      console.error('Start room error:', err);
      toast.error('خطأ في الاتصال بالسيرفر');
    } finally {
      setV1IsStartingRoom(false);
    }
  };

  const isAdvancingRef = useRef(false);
  // A new question (feedback cleared) may be answered again.
  useEffect(() => {
    if (!skillsFeedback) surahSubmitLockRef.current = false;
  }, [skillsFeedback]);
  const notifiedWithdrawnPlayersRef = useRef<Set<string>>(new Set());
  // Set of player IDs currently tracked as online via Supabase Presence in the active room.
  // Populated by the roomPresence useEffect below and exposed to advance-question logic.
  const [roomPresenceOnlineIds, setRoomPresenceOnlineIds] = useState<Set<string | number>>(new Set());

  // Requirement 4: Reset UI State immediately on question transition
  const resetQuestionUIState = useCallback((newIndex: number, currentRoomData?: any) => {
    setCurrentChallengeIndex(newIndex);
    setHasAnsweredCurrentQuestion(false);
    setSkillsFeedback(false);
    setSelectedOption(null);
    setMatchedIds(new Set());
    setSurahFeedbackData(null);
    setDiscoveredBonusSurahs([]);
    setSurahBonusInput('');

    const roomTime = (currentRoomData?.timePerQuestion && currentRoomData.timePerQuestion > 0)
      ? currentRoomData.timePerQuestion
      : (room?.timePerQuestion && room.timePerQuestion > 0)
        ? room.timePerQuestion
        : 0;
    if (roomTime > 0) {
      setSpeedTimeLeft(roomTime);
    }

    // The room's own questions only (its challenges, else the raw row's challengeIds, else the room on
    // screen): never the general challenges list an old closure may still hold.
    const nextQ = roomQuestionList(currentRoomData || roomRef.current, roomRef.current)[newIndex];
    if (nextQ) setSkillsType(roomQuestionMode(nextQ));
  }, [challenges, room?.timePerQuestion]);
  // The realtime subscription is created once per room: it calls the latest resetQuestionUIState.
  const resetQuestionUIStateRef = useRef(resetQuestionUIState);
  resetQuestionUIStateRef.current = resetQuestionUIState;

  // Read the room's real state from the server and catch up (missed realtime events, late answer,
  // tab back, network back, app resumed, periodic check). Only while playing in a room.
  roomResyncRef.current = (_reason: string) => {
    const current = roomRef.current;
    if (!current?.id || roomResyncInFlightRef.current) return;
    if (view !== 'challenge' || challengeMode === 'daily') return;
    roomResyncInFlightRef.current = true;
    const playerIdParam = encodeURIComponent(playerUsername || playerName || '');
    fetch(`/api/1v1?action=poll&roomId=${current.id}&playerId=${playerIdParam}`)
      .then(res => (res.ok ? res.json() : null))
      .then((data: any) => {
        if (!data || !data.id || String(roomRef.current?.id) !== String(data.id)) return;
        if (data.status === 'FINISHED' || data.status === 'completed') {
          setRoom(data);
          recordDailyGiftRoomMatch();
          router.push('/challenge/results');
          setView('group_game');
          return;
        }
        if (data.status !== 'PLAYING') return; // cancelled / expired: handled by the existing room logic
        if (data.transitionMode !== 'ASYNC' && typeof data.currentQuestionIndex === 'number' && data.currentQuestionIndex > currentChallengeIndex) {
          setRoom(data);
          resetQuestionUIState(data.currentQuestionIndex, data);
          return;
        }
        const prev = roomRef.current;
        const roundChanged =
          JSON.stringify(prev?.playersProgress?.__roundState || null) !==
          JSON.stringify(data?.playersProgress?.__roundState || null);
        if (roundChanged || JSON.stringify(prev?.currentAnswers || {}) !== JSON.stringify(data.currentAnswers || {})) {
          setRoom(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        roomResyncInFlightRef.current = false;
      });
  };

  useEffect(() => {
    if (!room?.id || view !== 'challenge' || challengeMode === 'daily' || room.status !== 'PLAYING') return;
    return startRoomResync({ onResync: (reason) => roomResyncRef.current(reason) });
  }, [room?.id, view, room?.status, challengeMode]);

  // Away tracking for the "hidden > AWAY_NO_SCORE_MS = this question scores zero" rule.
  useEffect(() => {
    if (!room?.id || view !== 'challenge' || challengeMode === 'daily') return;
    const tracker = createAwayTracker();
    awayTrackerRef.current = tracker;
    return () => {
      tracker.stop();
      if (awayTrackerRef.current === tracker) awayTrackerRef.current = null;
    };
  }, [room?.id, view, challengeMode]);
  useEffect(() => {
    awayTrackerRef.current?.newQuestion();
  }, [currentChallengeIndex, room?.id]);

  // SYNC: I answered and the only players left are away -> ask the server again once the
  // absent-player wait (ABSENT_WAIT_MS) is over; the server decides with its own clock.
  const absentNudgeKey = (() => {
    if (!room?.id || room.transitionMode === 'ASYNC' || room.status !== 'PLAYING' || !hasAnsweredCurrentQuestion || isRevealPhaseActive(room)) return '';
    const answers: any = room.currentAnswers || {};
    const missingAway = Object.entries((room.playersProgress as any) || {})
      .filter(([k, p]: [string, any]) => !k.startsWith('__') && k !== '_firstCorrectUserId' && p && typeof p === 'object' &&
        !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned' && !answers[k])
    if (missingAway.length === 0 || !missingAway.every(([, p]: [string, any]) => p.isOnline === false)) return '';
    return `${room.id}:${room.currentQuestionIndex}:${missingAway.map(([k]) => k).join(',')}`;
  })();
  useEffect(() => {
    if (!absentNudgeKey) return;
    const t = setTimeout(() => roomResyncRef.current('interval'), ABSENT_WAIT_MS + 500);
    return () => clearTimeout(t);
  }, [absentNudgeKey]);

  const handleRoomTimeout = async () => {
    if (!room?.id) return;
    if (isRevealPhaseActive(room)) return;
    if (room.transitionMode === 'ASYNC') {
      // In ASYNC mode: player timed out on their individual question
      const totalQ = room.questionCount || challenges.length || 5;
      const isLastQuestion = currentChallengeIndex >= totalQ - 1;
      try {
        // One request at a time per player, retried on failure (overlapping requests overwrote each other).
        roomSendQueueRef.current(() => postWithRetry('/api/1v1', {
          action: 'submit-answer',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: currentChallengeIndex,
          answer: null, // skipped / time over: the server gives 0
          timestamp: Date.now()
        }));
        if (!isLastQuestion) {
          moveToNextQuestion();
        } else {
          setSkillsFeedback(true);
          setHasAnsweredCurrentQuestion(true);
        }
      } catch (err) {
        console.error('Error in ASYNC timeout:', err);
      }
      return;
    }

    // In SYNC mode: Submit answer as incorrect if not answered yet
    if (!hasAnsweredCurrentQuestion) {
      setHasAnsweredCurrentQuestion(true);
      setSkillsFeedback(true);
      sendSyncRoomAnswer({
          action: 'submit-answer',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: room.currentQuestionIndex ?? currentChallengeIndex,
          answer: null, // skipped / time over: the server gives 0
          timestamp: Date.now()
      }, () => {}); // refusals / failures: quiet re-sync
    }

    // Requirement 1 & 2: Only Host triggers advance-question on timeout, and NEVER auto-advance on the last question!
    const totalQ = room.questionCount || challenges.length || 5;
    const curQ = room.currentQuestionIndex ?? currentChallengeIndex;
    const isLastQuestion = curQ >= totalQ - 1;

    const currentUserId = playerUsername || playerName;
    const isHost = Boolean(
      (room?.host_id && String(currentUserId) === String(room.host_id)) ||
      (room?.player1Id && (String(currentUserId) === String(room.player1Id) || String(currentUserId) === String(room.player1?.id))) ||
      (room?.player1?.name && playerName && room.player1.name === playerName) ||
      (room?.player1?.username && playerUsername && room.player1.username.toLowerCase() === playerUsername.toLowerCase()) ||
      (room?.hostName && playerName && room.hostName === playerName) ||
      (room?.hostUsername && playerUsername && room.hostUsername.toLowerCase() === playerUsername.toLowerCase())
    );

    // Any player (not only the host) asks the server to move on once the time is over; the server
    // checks the time itself. Non-hosts wait a little so the host's request usually comes first.
    if (!isHost && !isLastQuestion && !isAdvancingRef.current) {
      const roomIdAtTimeout = room.id;
      setTimeout(() => {
        if (roomRef.current?.id !== roomIdAtTimeout) return;
        postWithRetry('/api/1v1', {
          action: 'advance-question',
          roomId: roomIdAtTimeout,
          playerId: playerUsername || playerName,
          questionIndex: curQ
        }, { retries: 1 }).then(() => roomResyncRef.current('interval'));
      }, 1600 + Math.floor(Math.random() * 1200));
    }

    if (isHost && !isAdvancingRef.current) {
      isAdvancingRef.current = true;
      try {
        const res = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: isLastQuestion ? 'end-room' : 'advance-question',
            roomId: room.id,
            playerId: playerUsername || playerName,
            questionIndex: room.currentQuestionIndex ?? currentChallengeIndex
          })
        });
        const data = await res.json();
        isAdvancingRef.current = false;
        if (res.ok && data && isCurrentRoomResponse(data)) {
          setRoom(data);
          if (data.status === 'FINISHED' || data.status === 'completed') {
            recordDailyGiftRoomMatch();
            router.push('/challenge/results');
            setView('group_game');
          } else if (data.currentQuestionIndex > currentChallengeIndex) {
            resetQuestionUIState(data.currentQuestionIndex, data);
          }
        }
      } catch (err) {
        isAdvancingRef.current = false;
        console.error('Error in handleRoomTimeout:', err);
      }
    }
  };

  // Safety net: while waiting for the host to start, or on the results page while the others are
  // still playing, re-run the room poll below every ROOM_SAFETY_POLL_MS (a missed realtime event
  // would otherwise need a refresh). Stops anywhere else and while the page is hidden.
  const [roomPollTick, setRoomPollTick] = useState(0);
  useEffect(() => {
    if (!room?.id || challengeMode === 'daily') return;
    const waitingToStart = view === 'group_waiting' && room.status === 'WAITING';
    const waitingForResults = view === 'group_game' && room.status === 'PLAYING';
    if (!waitingToStart && !waitingForResults) return;
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') setRoomPollTick(n => n + 1);
    }, ROOM_SAFETY_POLL_MS);
    return () => clearInterval(timer);
  }, [room?.id, room?.status, view, challengeMode]);

  // Sync room status via Supabase Realtime — legacy HTTP polling replaced with one-time fetch on mount
  // The setInterval was removed: real-time updates now come from postgres_changes / broadcast channels
  useEffect(() => {
    if (!room?.id || (view !== 'group_waiting' && view !== 'group_game' && view !== 'challenge')) return;
    if (view === 'challenge' && challengeMode === 'daily') return; // the daily challenge is not a room
    if (room.status === 'FINISHED' && view === 'group_game') return;

    // One-time fetch on dependency change (e.g. view transition) — not a polling loop
    const poll = async () => {
      try {
        const playerIdParam = encodeURIComponent(playerUsername || playerName || '');
        const res = await fetch(`/api/1v1?action=poll&roomId=${room.id}&playerId=${playerIdParam}`);
        const data = await res.json();
        // Late answer for a room that is no longer on screen (e.g. the finished room after "play
        // again"): ignore it. It used to set that room back and jump to its results.
        if (!isCurrentRoomResponse(data)) return;
        if (res.ok) {
          prevParticipantsCount.current = data.participants?.length || 0;

          // If room was cancelled by host or server
          if (data.status === 'CANCELLED') {
            setRoom(null);
            toast.error('تم إلغاء الغرفة من قبل المضيف');
            setView('group_join');
            return;
          }

          // If room expired due to 10-minute TTL
          if (data.status === 'EXPIRED') {
            setRoom(null);
            toast.error('انتهت صلاحية الغرفة (مرور أكثر من 10 دقائق دون بدء التحدي)');
            setView('group_join');
            return;
          }

          // If room finished or completed, switch to group_game results
          if (data.status === 'FINISHED' || data.status === 'completed') {
            recordDailyGiftRoomMatch();
            setRoom(data);
            if (view !== 'group_game') {
              router.push('/challenge/results');
              setView('group_game');
            }
            return;
          }

          // Initial start from waiting room
          if (view === 'group_waiting' && data.status === 'PLAYING') {
            notifiedWithdrawnPlayersRef.current.clear();
            if (data.gameMode === 'WHO_AM_I' || room?.gameMode === 'WHO_AM_I') {
              setRoom(data);
              setView('group_game');
              return;
            }
            const mapped = (data.challenges || []).map((q: any) => ({ ...q, verseText: q.verseText || q.keyword || q.text }));
            const firstQ = mapped[0];
            const roomMode = firstQ?.type === 'SURAH' ? 'surah' : (firstQ?.type === 'STANDARD' || firstQ?.type === 'AUDIO') ? 'audio' : 'complete';
            if (
              (roomMode === 'audio' && systemSettings.hideAudioChallenge) ||
              (roomMode === 'complete' && systemSettings.hideCompletionChallenge) ||
              (roomMode === 'surah' && systemSettings.hideSurahChallenge)
            ) {
              setRoom(null);
              setSkillsType(null);
              toast.error('تم تعطيل هذا التحدي من لوحة الإدارة');
              setView('group_join');
              return;
            }
            setSkillsType(roomMode);
            setChallenges(mapped);
            setChallengesLoading(false);
            setCurrentChallengeIndex(data.currentQuestionIndex || 0);
            setSessionCorrect(0);
            setSessionScore(0);
            setSessionWrong(0);
            setSessionMistakes([]);
            setSkillsFeedback(false);
            setHasAnsweredCurrentQuestion(false);
            setSelectedOption(null);
            setMatchedIds(new Set());

            const roomTime = (data.timePerQuestion && data.timePerQuestion > 0) ? data.timePerQuestion : 0;
            if (roomTime > 0) {
              setSpeedTimeLeft(roomTime);
            }
            // Back on the waiting screen (Back button) in the middle of an ASYNC room: their own question.
            if (data.transitionMode === 'ASYNC') restoreAsyncRoom(data, mapped);

            setView('challenge');
          } else if (view === 'challenge' && data.status === 'PLAYING') {
            // Withdrawal Notification: Check if any participant has explicitly left/resigned and notify remaining players
            // Notice: Temporary window blur, tab switches, and mobile app pause are NOT treated as withdrawals.
            const participantsList = data.participants || [];
            participantsList.forEach((p: any) => {
              const pIdStr = String(p.id);
              const pProgress = data.playersProgress ? data.playersProgress[pIdStr] : null;
              const isWithdrawn = Boolean(
                p.hasLeft || (pProgress && pProgress.hasLeft) ||
                p.isResigned || (pProgress && pProgress.isResigned) ||
                p.isAbandoned || (pProgress && pProgress.isAbandoned) ||
                p.status === 'abandoned' || (pProgress && pProgress.status === 'abandoned')
              );

              if (isWithdrawn && !notifiedWithdrawnPlayersRef.current.has(pIdStr)) {
                notifiedWithdrawnPlayersRef.current.add(pIdStr);
                if (p.name !== playerName && p.username !== playerUsername) {
                  toast.error(`🚪 انسحب ${p.name || 'أحد المتسابقين'} من التحدي`);
                }
              }
            });

            if (data.transitionMode === 'ASYNC') {
              // In ASYNC mode, keep room data updated without overriding player's local question position
              setRoom(data);
            } else {
              // In SYNC mode:
              // 1. Requirement 4: Check if server advanced to next question and reset UI state immediately
              if (data.currentQuestionIndex !== undefined && data.currentQuestionIndex > currentChallengeIndex) {
                resetQuestionUIState(data.currentQuestionIndex, data);
                setRoom(data);
                return;
              }

              // 2. Check if current user's answer is recorded
              const myPId = String(data.participants?.find((p: any) => p.name === playerName || p.username === playerUsername)?.id);
              if (data.currentAnswers && myPId && data.currentAnswers[myPId] && !hasAnsweredCurrentQuestion) {
                setHasAnsweredCurrentQuestion(true);
                setSkillsFeedback(true);
              }

              // 3. Requirement 1 & 3: Host-Only Transition Validation + Host Migration
              const isHost = Boolean(
                (room?.player1?.name && playerName && room.player1.name === playerName) ||
                (room?.player1?.username && playerUsername && room.player1.username.toLowerCase() === playerUsername.toLowerCase()) ||
                (room?.hostName && playerName && room.hostName === playerName) ||
                (room?.hostUsername && playerUsername && room.hostUsername.toLowerCase() === playerUsername.toLowerCase()) ||
                (data?.player1?.name && playerName && data.player1.name === playerName) ||
                (data?.player1?.username && playerUsername && data.player1.username.toLowerCase() === playerUsername.toLowerCase()) ||
                (data?.hostName && playerName && data.hostName === playerName) ||
                (data?.hostUsername && playerUsername && data.hostUsername.toLowerCase() === playerUsername.toLowerCase())
              );

              // ── Host Migration Logic ──────────────────────────────────────
              // If the room creator is offline (not in Supabase Presence), the first
              // online non-host player inherits the ability to advance questions.
              const participants = data.participants || [];

              // Helper: is a participant currently online in Supabase Presence?
              const isParticipantOnline = (p: any): boolean => {
                if (roomPresenceOnlineIds.size === 0) {
                  // Presence not yet populated — fall back to isOnline flag from API
                  return p.isOnline !== false;
                }
                return (
                  (p.id != null && roomPresenceOnlineIds.has(String(p.id))) ||
                  (p.name  && roomPresenceOnlineIds.has(String(p.name).trim().toLowerCase())) ||
                  (p.username && roomPresenceOnlineIds.has(String(p.username).trim().toLowerCase().replace(/^@+/, '')))
                );
              };

              // Determine if the original host is offline
              const hostParticipant = participants.find((p: any) =>
                String(p.id) === String(data?.player1Id || room?.player1Id) ||
                (p.name && data?.player1?.name && p.name === data.player1.name) ||
                (p.username && data?.player1?.username && p.username === data.player1.username)
              );
              const hostIsOffline = hostParticipant ? !isParticipantOnline(hostParticipant) : false;

              // Find the first online non-host participant
              const onlineNonHostParticipants = participants.filter((p: any) =>
                String(p.id) !== String(data?.player1Id || room?.player1Id) &&
                isParticipantOnline(p) &&
                !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned'
              );
              const firstOnlinePlayer = onlineNonHostParticipants[0] || null;

              // Am I the first online non-host player (potential host migration target)?
              const amIFirstOnline = Boolean(
                firstOnlinePlayer && (
                  (firstOnlinePlayer.name && playerName && firstOnlinePlayer.name === playerName) ||
                  (firstOnlinePlayer.username && playerUsername && firstOnlinePlayer.username.toLowerCase() === playerUsername.toLowerCase()) ||
                  (firstOnlinePlayer.id && playerId && String(firstOnlinePlayer.id) === String(playerId))
                )
              );

              // Effective host: original host OR (host is offline AND I am the first online player)
              const isEffectiveHost = isHost || (hostIsOffline && amIFirstOnline);

              if (isEffectiveHost && !isAdvancingRef.current && !isRevealPhaseActive(data)) {
                // Active players: online (by presence) + not abandoned/left
                const activeParticipants = participants.filter((p: any) => {
                  const pProg = data.playersProgress ? data.playersProgress[String(p.id)] : null;
                  // Before the question's time is over (server questionStartTime + timePerQuestion), an
                  // offline-looking player is still waited for. Rooms without a timer keep the presence rule.
                  const hasQuestionTimer = Number(data.timePerQuestion) > 0;
                  const mayBeSkippedIfOffline = !hasQuestionTimer || isQuestionTimeUp(data);
                  return (isParticipantOnline(p) || !mayBeSkippedIfOffline) && !p.hasLeft && !p.isResigned && !p.isAbandoned && p.status !== 'abandoned' &&
                    (!pProg || (!pProg.hasLeft && !pProg.isResigned && !pProg.isAbandoned && pProg.status !== 'abandoned'));
                });
                const activeCount = activeParticipants.length;
                const currentAnswers = data.currentAnswers || {};

                // Condition: every active participant has an answer for THIS question. Checked per
                // player, never by counting entries: currentAnswers also holds '_firstCorrectUserId'.
                const allActiveAnswered = activeCount > 0 && activeParticipants.every((p: any) => {
                  const ans = currentAnswers[String(p.id)];
                  return Boolean(ans && (ans.questionIndex === undefined || ans.questionIndex === data.currentQuestionIndex));
                });

                const totalQ = data.questionCount || (challenges && challenges.length) || 5;
                const isLastQuestion = data.currentQuestionIndex !== undefined && data.currentQuestionIndex >= totalQ - 1;

                if (allActiveAnswered) {
                  if (isLastQuestion) {
                    if (!isAdvancingRef.current) {
                      isAdvancingRef.current = true;
                      fetch('/api/1v1', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          action: 'end-room',
                          roomId: room.id,
                          playerId: playerUsername || playerName
                        })
                      })
                        .then(res => res.json().then(body => (res.ok ? body : null)))
                        .then(endedData => {
                          isAdvancingRef.current = false;
                          // Refused (409 TOO_EARLY) or failed: stay on the question.
                          if (endedData && isCurrentRoomResponse(endedData) && (endedData.status === 'FINISHED' || endedData.status === 'completed')) {
                            setRoom(endedData);
                            recordDailyGiftRoomMatch?.();
                            router.push('/challenge/results');
                            setView('group_game');
                          }
                        })
                        .catch(err => {
                          isAdvancingRef.current = false;
                          console.error('Host end room error on last question:', err);
                        });
                    }
                  } else if (!isAdvancingRef.current) {
                    isAdvancingRef.current = true;
                    fetch('/api/1v1', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        action: 'advance-question',
                        roomId: room.id,
                        playerId: playerUsername || playerName,
                        questionIndex: data.currentQuestionIndex
                      })
                    })
                      .then(res => res.json())
                      .then(advData => {
                        isAdvancingRef.current = false;
                        if (advData && isCurrentRoomResponse(advData)) {
                          if (advData.status === 'completed' || advData.status === 'FINISHED' || advData.currentQuestionIndex >= totalQ) {
                            recordDailyGiftRoomMatch?.();
                            router.push('/challenge/results');
                            setView('group_game');
                          } else if (advData.currentQuestionIndex > currentChallengeIndex) {
                            resetQuestionUIState(advData.currentQuestionIndex, advData);
                            setRoom(advData);
                          }
                        }
                      })
                      .catch(err => {
                        isAdvancingRef.current = false;
                        console.error('Host advance question error:', err);
                      });
                  }
                }
              }

              setRoom(data);
            }
          } else {
            setRoom(data);
          }
        } else {
          console.error('Polling API Error:', data.message || 'Unknown error');
        }
      } catch (err) {
        console.error('Polling Network/Runtime Error:', err);
      }
    };

    // Single fetch on effect run — Realtime handles ongoing updates
    poll();
  }, [room?.id, view, room?.status, currentChallengeIndex, playerName, playerUsername, hasAnsweredCurrentQuestion, challenges, resetQuestionUIState, roomPresenceOnlineIds, playerId, uniquePlayerId, challengeMode, roomPollTick]);

  // Presence & Connection Management: Track online/offline status & background lifecycle
  useEffect(() => {
    if (!room?.id || (view !== 'group_waiting' && view !== 'challenge' && view !== 'group_game')) return;

    const sendPresence = (online: boolean) => {
      const payload = JSON.stringify({
        action: 'presence',
        roomId: room.id,
        playerId: playerUsername || playerName,
        isOnline: online
      });

      // fetch + keepalive (also on page close) instead of sendBeacon: it survives unload and goes
      // through the /api fetch wrapper, so the player token is sent (sendBeacon cannot send headers).
      fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true
      }).catch(err => console.error('Presence error:', err));
    };

    // Mark online on entering
    sendPresence(true);

    // Disconnect ONLY on genuine page unload / window close (never on background tab switch)
    const handleBeforeUnload = () => {
      sendPresence(false);
    };

    window.addEventListener('beforeunload', handleBeforeUnload);

    // Page hidden (other app / tab, screen off) = away; visible / app resumed = back. The server
    // keeps awaySince for the absent-player wait (ABSENT_WAIT_MS). Never a withdrawal.
    const handleVisibility = () => sendPresence(document.visibilityState !== 'hidden');
    const handleResume = () => sendPresence(true);
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('resume', handleResume);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('resume', handleResume);
    };
  }, [room?.id, view, playerName, playerUsername]);

  // ── Room Presence via Supabase Presence ──────────────────────────────────
  // Tracks which player IDs are truly online inside the active room using
  // Supabase Realtime Presence (not HTTP API). This powers:
  //  1. Offline indicator on participant list (roomPresenceOnlineIds)
  //  2. Host migration: first online non-host player inherits advance rights
  //  3. Auto-advance: if all online players answered, advance without waiting
  //     for offline players who will never respond
  useEffect(() => {
    if (!room?.id || (view !== 'challenge' && view !== 'group_game' && view !== 'group_waiting')) return;

    const myPresenceId = String(playerId || playerUsername || playerName || '');
    if (!myPresenceId) return;

    const channelName = `room_presence_${room.id}`;
    // Clean up any stale channel from a previous room
    const existing = supabase.getChannels().find(ch => ch.topic === `realtime:${channelName}`);
    if (existing) { try { supabase.removeChannel(existing); } catch (_) {} }

    const presenceChannel = supabase.channel(channelName, {
      config: { presence: { key: myPresenceId } }
    });

    // Pure WebSocket Presence tracking driven directly by Supabase Realtime join, leave, and sync events.
    // Grace period: a player who drops out of presence stays "online" for LEAVE_GRACE_MS, so a brief
    // disconnect (app briefly in background, network blip) never lets the host skip their answer.
    const presenceLastSeen = new Map<string, number>();
    let presenceGraceTimer: ReturnType<typeof setTimeout> | null = null;
    let presenceDisposed = false;
    const syncPresence = () => {
      if (presenceDisposed) return;
      const state = presenceChannel.presenceState();
      const currentIds = new Set<string>();
      Object.entries(state).forEach(([key, presences]) => {
        currentIds.add(key);
        if (Array.isArray(presences)) {
          presences.forEach((p: any) => {
            if (p.playerId != null)   currentIds.add(String(p.playerId));
            if (p.playerName)         currentIds.add(String(p.playerName).trim().toLowerCase());
            if (p.playerUsername)     currentIds.add(String(p.playerUsername).trim().toLowerCase().replace(/^@+/, ''));
            if (p.uniquePlayerId)     currentIds.add(String(p.uniquePlayerId).trim().toUpperCase());
          });
        }
      });
      const { online, nextCheckInMs } = presenceWithGrace(currentIds, presenceLastSeen, Date.now());
      setRoomPresenceOnlineIds(online as Set<string | number>);
      if (presenceGraceTimer) clearTimeout(presenceGraceTimer);
      presenceGraceTimer = nextCheckInMs !== null ? setTimeout(syncPresence, nextCheckInMs + 50) : null;
    };

    presenceChannel
      .on('presence', { event: 'sync' },  syncPresence)
      .on('presence', { event: 'join' },  syncPresence)
      .on('presence', { event: 'leave' }, syncPresence)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            playerId:       playerId        || null,
            playerName:     playerName      || null,
            playerUsername: playerUsername  || null,
            uniquePlayerId: uniquePlayerId  || null,
            joinedAt: new Date().toISOString()
          });
        }
      });

    return () => {
      presenceDisposed = true;
      if (presenceGraceTimer) clearTimeout(presenceGraceTimer);
      try { supabase.removeChannel(presenceChannel); } catch (_) {}
      setRoomPresenceOnlineIds(new Set());
    };
  }, [room?.id, view, playerId, playerName, playerUsername, uniquePlayerId]);

  // During the daily challenge a room must not exist: a late event from a room the player left
  // could otherwise bring it back. Local only.
  useEffect(() => {
    if (view === 'challenge' && challengeMode === 'daily' && room) {
      setRoom(null);
      try {
        localStorage.removeItem('activeRoomId');
        localStorage.removeItem('currentRoomId');
      } catch (_) { }
    }
  }, [view, challengeMode, room]);

  // Back on Home after a group game: drop a room that is over, so nothing reopens its results.
  useEffect(() => {
    if (view !== 'home' || !room) return;
    if (['FINISHED', 'completed', 'CANCELLED', 'EXPIRED'].includes(String(room.status))) {
      setRoom(null);
      try {
        localStorage.removeItem('activeRoomId');
        localStorage.removeItem('currentRoomId');
      } catch (_) { }
    }
  }, [view, room?.status]);

  // Check for active unfinished challenges on Home and Challenges screens
  useEffect(() => {
    if (systemSettings.hideGroupChallenge) {
      setActiveRunningRoom(null);
      setIncomingRoomInvite(null);
      if (view === 'group_join' || view === 'group_create' || view === 'group_waiting' || view === 'group_game' || view === 'group_menu') {
        setView('challenges');
      }
      return;
    }
    if ((view !== 'home' && view !== 'challenges') || !playerName) return;

    const checkActive = async () => {
      try {
        const pIdParam = encodeURIComponent(playerUsername || playerName || '');
        const res = await fetch(`/api/1v1?action=check-active&playerId=${pIdParam}`);
        const data = await res.json();
        if (res.ok && data && data.id && (data.status === 'PLAYING' || data.status === 'WAITING')) {
          // التحقق الدقيق من مسار هذا اللاعب تحديداً داخل الغرفة
          const pId = String(data.participants?.find((p: any) => p.name === playerName || p.username === playerUsername)?.id);
          const pProgress = data.playersProgress ? data.playersProgress[pId] : null;

          // إذا كان اللاعب قد انسحب (hasLeft = true أو isResigned = true أو isAbandoned) أو أنهى، يتم إخفاء الشريط تماماً وتنظيف المرجع
          if (pProgress && (pProgress.hasLeft || pProgress.isResigned || pProgress.isAbandoned || pProgress.status === 'abandoned' || pProgress.finishTime)) {
            setActiveRunningRoom(null);
            localStorage.removeItem('activeRoomId');
            localStorage.removeItem('currentRoomId');
            return;
          }

          setActiveRunningRoom(data);
        } else {
          setActiveRunningRoom(null);
          localStorage.removeItem('activeRoomId');
          localStorage.removeItem('currentRoomId');
        }
      } catch (err) {
        console.error('Error checking active room:', err);
      }
    };

    checkActive();
    const interval = setInterval(checkActive, 8000);
    return () => clearInterval(interval);
  }, [view, playerName, playerUsername]);

  // 1. معالجة حالة التحميل (Loading State) واستعادة الغرفة عند تحديث الصفحة (Reload)
  useEffect(() => {
    const isMultiplayerView = view === 'group_waiting' || view === 'group_game' || (view === 'challenge' && challengeMode !== 'daily');

    // إذا قام اللاعب بتحديث الصفحة (Reload) وكان في شاشة غرفة بدون تحميل بيانات الـ room
    if (isMultiplayerView && !room) {
      const savedRoomId = localStorage.getItem('activeRoomId');
      if (!savedRoomId) {
        // لا توجد غرفة محفوظة: لا تعرض أي تحدي عشوائي ووجه اللاعب للـ Lobby
        if (view === 'group_waiting' || view === 'group_game' || (view === 'challenge' && skillsType === null)) {
          toast.error('حدث خطأ في مزامنة الغرفة');
          setView('group_join');
        }
        return;
      }

      setIsRoomLoading(true);
      const playerIdParam = encodeURIComponent(playerUsername || playerName || '');

      fetch(`/api/1v1?action=poll&roomId=${savedRoomId}&playerId=${playerIdParam}`)
        .then(r => r.json())
        .then(data => {
          if (!data || data.error || data.message || data.status === 'CANCELLED' || data.status === 'EXPIRED') {
            localStorage.removeItem('activeRoomId');
            setRoom(null);
            setSkillsType(null);
            setIsRoomLoading(false);
            toast.error('حدث خطأ في مزامنة الغرفة');
            setView('group_join');
            return;
          }

          setRoom(data);

          // التحقق من نوع التحدي الحقيقي
          if (data.gameMode === 'WHO_AM_I' || data.challenge_type === 'who_am_i') {
            setIsRoomLoading(false);
            setView('group_game');
            return;
          }

          if (data.status === 'WAITING') {
            setIsRoomLoading(false);
            setView('group_waiting');
            return;
          }

          if (data.status === 'FINISHED') {
            setIsRoomLoading(false);
            setView('group_game');
            return;
          }

          // غرفة نشطة PLAYING
          const mapped = (data.challenges || []).map((q: any) => ({
            ...q,
            verseText: q.verseText || q.keyword || q.text
          }));
          setChallenges(mapped);
          // ASYNC: the player's own question (the room's currentQuestionIndex stays 0 there), as on resume.
          const reloadIndex = roomResumeIndex(data, playerName, playerUsername, mapped.length);
          setCurrentChallengeIndex(reloadIndex);
          if (data.transitionMode === 'ASYNC') {
            fetch('/api/1v1', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'presence', roomId: data.id, playerId: playerUsername || playerName, isOnline: true })
            }).catch(err => console.error('Error sending presence on reload:', err));
          }

          const curQ = mapped[reloadIndex] || mapped[0];
          let detectedMode: 'audio' | 'complete' | 'surah' | null = null;
          if (curQ?.type === 'SURAH') detectedMode = 'surah';
          else if (curQ?.type === 'STANDARD' || curQ?.type === 'AUDIO') detectedMode = 'audio';
          else if (curQ?.type === 'COMPLETION' || curQ?.type === 'ISLAMIC') detectedMode = 'complete';
          else if (data.gameMode === 'SURAH') detectedMode = 'surah';
          else if (data.gameMode === 'STANDARD') detectedMode = 'audio';
          else if (data.gameMode === 'COMPLETION' || data.gameMode === 'ISLAMIC') detectedMode = 'complete';

          // فرض قيود لوحة الإدارة (Strict Admin Rules)
          if (!detectedMode) {
            localStorage.removeItem('activeRoomId');
            setRoom(null);
            setSkillsType(null);
            setIsRoomLoading(false);
            toast.error('حدث خطأ في مزامنة الغرفة');
            setView('group_join');
            return;
          }

          if (
            (detectedMode === 'audio' && systemSettings.hideAudioChallenge) ||
            (detectedMode === 'complete' && systemSettings.hideCompletionChallenge) ||
            (detectedMode === 'surah' && systemSettings.hideSurahChallenge)
          ) {
            localStorage.removeItem('activeRoomId');
            setRoom(null);
            setSkillsType(null);
            setIsRoomLoading(false);
            toast.error('تم تعطيل هذا التحدي من لوحة الإدارة');
            setView('group_join');
            return;
          }

          setSkillsType(detectedMode);
          if (data.transitionMode === 'ASYNC') restoreAsyncRoom(data, mapped);
          setIsRoomLoading(false);
          setView('challenge');
        })
        .catch(err => {
          console.error('Room recovery failed:', err);
          localStorage.removeItem('activeRoomId');
          setRoom(null);
          setSkillsType(null);
          setIsRoomLoading(false);
          toast.error('حدث خطأ في مزامنة الغرفة');
          setView('group_join');
        });
    }
  }, [view, room, challengeMode, playerUsername, playerName, systemSettings]);

  // 4. معالجة انقطاع الاتصال والمزامنة اللحظية (Reconnection UI & Supabase Channel Events)
  useEffect(() => {
    if (!room?.id) {
      setIsReconnecting(false);
      return;
    }

    // Own topic (the server also sends "player_kicked" here), through the shared channel manager:
    // it never hands back a channel that is being removed, and a removed channel's CLOSED is not
    // reported (that CLOSED, arriving after the next room's SUBSCRIBED, raised the "connection
    // lost" overlay for no reason on play again / room change).
    let isCurrent = true;
    const stopRoomChannel = joinRoomChannel(supabase, room.id, {
      onRoomChange: (change: any) => {
        if (change?.eventType && change.eventType !== 'UPDATE') return;
        const payload = change;

        if (payload?.new?.status === 'completed' || payload?.new?.status === 'FINISHED') {
          recordDailyGiftRoomMatch?.();
          router.push('/challenge/results');
          setView('group_game');
        } else if (payload?.new?.currentQuestionIndex !== undefined && payload.new.currentQuestionIndex > currentChallengeIndexRef.current) {
          // Only a real new question resets the question UI. (With the subscribe-time index, every
          // room update, such as another player's answer, cleared this player's choice.)
          resetQuestionUIStateRef.current(payload.new.currentQuestionIndex, payload.new);
          setRoom((prev: any) => mergeRoomRow(prev, payload.new)); // raw row: keep the room's challenges
        } else if (
          payload?.new?.playersProgress?.__roundState &&
          JSON.stringify(payload.new.playersProgress.__roundState) !== JSON.stringify(roomRef.current?.playersProgress?.__roundState || null)
        ) {
          setRoom((prev: any) => mergeRoomRow(prev, payload.new));
        }
      },
      onBroadcast: (event: string, message: any) => {
        const payload = message?.payload;
        if (event === 'round_reveal' || event === 'reveal_ready') {
          if (payload?.roundState) {
            setRoom((prev: any) => {
              if (!prev || (payload.roomId && String(prev.id) !== String(payload.roomId))) return prev;
              return {
                ...prev,
                ...(payload.currentAnswers ? { currentAnswers: payload.currentAnswers } : {}),
                playersProgress: {
                  ...(payload.playersProgress || prev.playersProgress || {}),
                  __roundState: payload.roundState,
                },
                roundState: payload.roundState,
              };
            });
          }
        } else if (event === 'room_completed') {
          recordDailyGiftRoomMatch?.();
          router.push('/challenge/results');
          setView('group_game');
        } else if (event === 'question_advanced') {
          ((payload: any) => {
            if (!payload) return;
            if (payload.isFinished || payload.status === 'FINISHED' || payload.room?.status === 'FINISHED') {
              recordDailyGiftRoomMatch?.();
              router.push('/challenge/results');
              setView('group_game');
              return;
            }
            if (payload.currentQuestionIndex !== undefined && payload.currentQuestionIndex > currentChallengeIndexRef.current) {
              resetQuestionUIStateRef.current(payload.currentQuestionIndex, payload.room);
              if (payload.room) setRoom((prev: any) => mergeRoomRow(prev, payload.room)); // raw row: keep the room's challenges
            }
          })(payload);
        } else if (event === 'player_kicked') {
          ((payload: any) => {
            if (!payload) return;
            const myIds = [
              String(playerId || ''),
              String(playerUsername || '').toLowerCase().replace(/^@+/, ''),
              String(playerName || '').trim().toLowerCase(),
              String(uniquePlayerId || '').toUpperCase()
            ].filter(Boolean);

            const kickedTargets = [
              String(payload.playerId || ''),
              String(payload.targetPlayerId || ''),
              String(payload.playerUsername || '').toLowerCase().replace(/^@+/, ''),
              String(payload.playerName || '').trim().toLowerCase()
            ].filter(Boolean);

            if (myIds.some(id => kickedTargets.includes(id))) {
              toast.error('تم إخراجك من الغرفة من قِبل المنشئ');

              // Full room state reset — ensures no stale state blocks incoming invite for same room
              setRoom(null);
              setSkillsType(null);
              setSkillsFeedback(false);
              setHasAnsweredCurrentQuestion(false);
              setSelectedOption(null);
              setMatchedIds(new Set());
              setIsRoomLoading(false);
              setIncomingRoomInvite(null);  // clear any stale invite modal
              setChallenges([]);
              setCurrentChallengeIndex(0);

              localStorage.removeItem('activeRoomId');
              localStorage.removeItem('currentRoomId');
              sessionStorage.removeItem(`is_creator_${payload.roomId || ''}`);

              // Re-subscribe invite channels in case the kick handler caused a re-render that
              // dropped the callback. Channels themselves stay alive (singleton pattern).
              const identifiers = [
                playerId ? `user_${playerId}` : null,
                uniquePlayerId,
                playerUsername
              ].filter(Boolean) as string[];
              friendsRealtimeService.subscribeToInvites(identifiers, (invite) => {
                if (!shouldAcceptIncomingInvite({ receiveInvites: receiveInvitesRef.current })) return;
                const myName = (playerName || '').trim().toLowerCase();
                const myUser = (playerUsername || '').trim().toLowerCase().replace(/^@+/, '');
                const hostN = (invite.hostName || '').trim().toLowerCase();
                const hostU = (invite.hostUsername || '').trim().toLowerCase().replace(/^@+/, '');
                if ((hostN && hostN === myName) || (hostU && hostU === myUser)) return;
                if (isInviteFromBlocked(invite, blockedPlayersRef.current)) return;
                if (refuseInviteDuringDnd(invite, playerId || uniquePlayerId || playerUsername || playerName, (...a) => friendsRealtimeService.sendInviteResponse(...a))) return;
                setIncomingRoomInvite(invite);
              });

              setView('home');
            }
          })(payload);
        }
      },
      onStatus: (status: string) => {
        if (!isCurrent) return;
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setIsReconnecting(true);
        } else if (status === 'SUBSCRIBED') {
          setIsReconnecting(false);
          // (Re)subscribed: events sent while disconnected are lost, so read the real state.
          roomResyncRef.current('subscribed');
        }
      },
    }, { topic: `room_sync_app_${room.id}` });

    const handleOffline = () => setIsReconnecting(true);
    const handleOnline = () => {
      setIsReconnecting(false);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    return () => {
      isCurrent = false;
      setIsReconnecting(false);
      stopRoomChannel();
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [room?.id]);

  // Realtime Presence Setup
  const showOnlineStatus = shouldBroadcastPresence(librarySettings);
  useEffect(() => {
    if ((!playerName && !playerUsername) || !showOnlineStatus) {
      friendsRealtimeService.stopPresence();
      if (presenceMode !== 'server') return;
    }

    // Auto-fetch uniquePlayerId & id if not stored locally
    if (!uniquePlayerId || !playerId) {
      const ident = playerUsername || playerName;
      fetch(`/api/player-score?username=${encodeURIComponent(ident || '')}&name=${encodeURIComponent(playerName || '')}`)
        .then(res => res.json())
        .then(p => {
          if (p?.uniquePlayerId) {
            setUniquePlayerId(p.uniquePlayerId);
            localStorage.setItem('quran_unique_player_id', p.uniquePlayerId);
          }
          if (p?.id) {
            setPlayerId(p.id);
            localStorage.setItem('quran_player_id', String(p.id));
          }
        })
        .catch(() => {});
    }

    // The server gives the states: nothing is announced from here
    if (presenceMode === 'server') friendsRealtimeService.stopPresence();
    if (presenceMode !== 'old') return;

    // Start Presence tracking
    friendsRealtimeService.startPresence({
      uniquePlayerId,
      username: playerUsername,
      name: playerName,
      activeFrame: userAchievement
    });
  }, [playerName, playerUsername, uniquePlayerId, playerId, userAchievement, showOnlineStatus, presenceMode]);

  // Consolidated Root Global Room Invites Listener (Depends ONLY on user identifier)
  useEffect(() => {
    const activeUserId = playerId ? `user_${playerId}` : (playerUsername || uniquePlayerId || playerName);
    if (!activeUserId) return;

    const identifiers = [
      playerId ? `user_${playerId}` : null,
      uniquePlayerId || null,
      playerUsername || null
    ].filter(Boolean) as string[];

    const unsubscribeInvites = friendsRealtimeService.subscribeToInvites(
      identifiers,
      (invite) => {
        if (!shouldAcceptIncomingInvite({ receiveInvites: receiveInvitesRef.current })) return;
        // Ignore invites sent by self
        const myName = (playerName || '').trim().toLowerCase();
        const myUser = (playerUsername || '').trim().toLowerCase().replace(/^@+/, '');
        const hostN = (invite.hostName || '').trim().toLowerCase();
        const hostU = (invite.hostUsername || '').trim().toLowerCase().replace(/^@+/, '');
        if ((hostN && hostN === myName) || (hostU && hostU === myUser)) {
          return;
        }
        // Invites from a blocked player are dropped quietly.
        if (isInviteFromBlocked(invite, blockedPlayersRef.current)) return;
        if (refuseInviteDuringDnd(invite, playerId || uniquePlayerId || playerUsername || playerName, (...a) => friendsRealtimeService.sendInviteResponse(...a))) return;
        setIncomingRoomInvite(invite);
      }
    );

    return () => {
      unsubscribeInvites();
    };
  }, [playerId || playerUsername || playerName]);

  const handleAcceptRoomInvite = useCallback(async (roomOrInvite: any) => {
    setIncomingRoomInvite(null);
    if (!roomOrInvite) return;
    // Entering a group room: leave daily mode first (a daily challenge left open must not turn
    // room answers into the daily completion, nor make the daily guards clear this room).
    setChallengeMode('normal');
    if (hideGroupChallengeRef.current) {
      setToastMessage({
        id: String(Date.now()),
        type: 'error',
        message: 'التحدي الجماعي غير متاح حالياً'
      });
      return;
    }

    // If RoomInviteModal already completed the join and passed the room object:
    if (roomOrInvite.status && (roomOrInvite.id || roomOrInvite.room)) {
      setRoom(roomOrInvite.room || roomOrInvite);
      setView('group_waiting');
      return;
    }

    const roomId = roomOrInvite.roomId || roomOrInvite.id;
    if (!roomId) return;

    try {
      const pId = uniquePlayerId || playerUsername || playerName || '';
      const pName = playerName || 'متسابق جديد';

      const res = await fetch('/api/1v1', {
        method: 'POST',
        credentials: 'include',
        // No Authorization here, not even an admin's: installApiFetch adds the player's own token.
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          roomId: roomId,
          id: roomId,
          player2Id: pId,
          playerName: pName,
          password: roomOrInvite.password,
          isInvite: true,
          invitedUserId: pId
        })
      });

      const data = await res.json();
      if (res.ok && (data.room || data.id)) {
        setRoom(data.room || data);
        setView('group_waiting');
      } else {
        let errorMsg = 'تعذر الانضمام للغرفة';
        if (res.status === 403) {
          errorMsg = 'غير مصرح لك بالدخول أو الدعوة غير صالحة';
        } else if (res.status === 404) {
          errorMsg = 'الغرفة غير موجودة';
        } else if (data.message || data.error) {
          errorMsg = data.message || data.error;
        }

        setToastMessage({
          id: String(Date.now()),
          type: 'error',
          message: errorMsg
        });
      }
    } catch (e: any) {
      console.error('Error accepting room invite:', e);
      setToastMessage({
        id: String(Date.now()),
        type: 'error',
        message: e?.status === 403
          ? 'غير مصرح لك بالدخول أو الدعوة غير صالحة'
          : e?.status === 404
          ? 'الغرفة غير موجودة'
          : (e?.message || 'غير مصرح لك بالدخول أو الدعوة غير صالحة')
      });
    }
  }, [playerUsername, playerName, uniquePlayerId]);

  const handleDeclineRoomInvite = useCallback(() => {
    setIncomingRoomInvite(null);
  }, []);

  const handleOpenPlayerProfile = useCallback((player: any) => {
    setSelectedProfilePlayer(player);
  }, []);

  const handleClosePlayerProfile = useCallback(() => {
    setSelectedProfilePlayer(null);
  }, []);

  const handleResumeActiveRoom = (targetRoom: any) => {
    if (!targetRoom) return;
    if (hideGroupChallengeRef.current || systemSettings.hideGroupChallenge) {
      toast.error('التحدي الجماعي غير متاح حالياً');
      setActiveRunningRoom(null);
      return;
    }
    // Entering a group room: leave daily mode first (a daily challenge left open must not turn
    // room answers into the daily completion, nor make the daily guards clear this room).
    setChallengeMode('normal');
    setRoom(targetRoom);
    localStorage.setItem('activeRoomId', targetRoom.id);

    // If room is WAITING, return to waiting room
    if (targetRoom.status === 'WAITING') {
      setView('group_waiting');
      setActiveRunningRoom(null);
      toast.success('تمت العودة لقاعة انتظار الغرفة 👑');
      return;
    }

    if (targetRoom.gameMode === 'WHO_AM_I' || targetRoom.challenge_type === 'who_am_i') {
      setActiveRunningRoom(null);
      setView('group_game');
      return;
    }

    const mapped = (targetRoom.challenges || []).map((q: any) => ({
      ...q,
      verseText: q.verseText || q.keyword || q.text
    }));
    setChallenges(mapped);
    setChallengesLoading(false);

    // Notify server of rejoining presence
    fetch('/api/1v1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'presence',
        roomId: targetRoom.id,
        playerId: playerUsername || playerName,
        isOnline: true
      })
    }).catch(err => console.error('Error sending presence on resume:', err));

    // ASYNC: this player's own question. SYNC: the room's current question; missed questions are not
    // presented and score 0.
    const isAsyncRoom = targetRoom.transitionMode === 'ASYNC';
    const resumeIndex = roomResumeIndex(targetRoom, playerName, playerUsername, mapped.length);
    setCurrentChallengeIndex(resumeIndex);

    setHasAnsweredCurrentQuestion(false);
    setSkillsFeedback(false);
    setSelectedOption(null);
    setMatchedIds(new Set());
    setSurahFeedbackData(null);
    setDiscoveredBonusSurahs([]);
    setSurahBonusInput('');

    const roomTime = (targetRoom.timePerQuestion && targetRoom.timePerQuestion > 0) ? targetRoom.timePerQuestion : 0;
    if (roomTime > 0) {
      if (targetRoom.questionStartTime) {
        const elapsed = Math.floor((Date.now() - Number(targetRoom.questionStartTime)) / 1000);
        const remaining = Math.max(1, roomTime - elapsed);
        setSpeedTimeLeft(remaining);
      } else {
        setSpeedTimeLeft(roomTime);
      }
    }

    const curQ = mapped[resumeIndex];
    if (curQ) {
      const mode = curQ.type === 'SURAH' ? 'surah' : (curQ.type === 'STANDARD' || curQ.type === 'AUDIO') ? 'audio' : 'complete';
      if (
        (mode === 'audio' && systemSettings.hideAudioChallenge) ||
        (mode === 'complete' && systemSettings.hideCompletionChallenge) ||
        (mode === 'surah' && systemSettings.hideSurahChallenge)
      ) {
        toast.error('تم تعطيل هذا التحدي في إعدادات التطبيق');
        setActiveRunningRoom(null);
        setView('group_join');
        return;
      }
      setSkillsType(mode);
    }
    // After the clock above: it counts from the room's start, which an ASYNC player's question does not.
    if (isAsyncRoom) restoreAsyncRoom(targetRoom, mapped);

    setActiveRunningRoom(null);
    setView('challenge');
  };

  const isRoomLeader = Boolean(
    room && (
      (room.player1Id && (room.player1Id === playerUsername || room.player1Id === playerName)) ||
      (room.player1 && (room.player1.username === playerUsername || room.player1.name === playerName || room.player1.id === playerUsername || room.player1.id === playerName)) ||
      (room.hostName && playerName && room.hostName === playerName) ||
      (room.hostUsername && playerUsername && room.hostUsername.toLowerCase() === playerUsername.toLowerCase()) ||
      (room.created_by && (room.created_by === playerUsername || room.created_by === playerName))
    )
  );

  const handleCancelRoomByHost = () => {
    if (!room?.id) return;
    setIsCancelRoomModalOpen(true);
  };

  const confirmCancelRoomByHost = async () => {
    if (!room?.id) {
      setIsCancelRoomModalOpen(false);
      return;
    }

    setIsRoomActionLoading(true);
    const roomId = String(room.id);

    try {
      // Cancel through the server only (it checks the host, marks the room CANCELLED and cleans
      // up its "Who am I" data). A room that no longer exists counts as cancelled.
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cancel-room',
          roomId: roomId,
          playerId: playerUsername || playerName
        })
      });
      if (!res.ok) {
        let data: any = {};
        try { data = await res.json(); } catch { data = {}; }
        toast.error(data.message || data.error || 'تعذر إلغاء الغرفة');
        return;
      }

      // 3. Reset local storage & state
      try {
        localStorage.removeItem('activeRoomId');
        localStorage.removeItem('currentRoomId');
      } catch (e) { }

      setActiveRunningRoom(null);
      setRoom(null);
      setIsCancelRoomModalOpen(false);
      setView('group_join');
      toast.success('تم إلغاء الغرفة بنجاح');
    } catch (err: any) {
      console.error('Error cancelling room:', err);
      toast.error('حدث خطأ أثناء إلغاء الغرفة');
    } finally {
      setIsRoomActionLoading(false);
    }
  };

  const syncGroupProgress = async (isFinished = false, forcedScore?: number) => {
    if (!room?.id) return;
    const progress = ((currentChallengeIndex + (isFinished ? 1 : 0)) / (challenges.length || 5)) * 100;
    // Same queue as the answers: never overlaps (and so never overwrites) this player's answer.
    const { ok, data } = await roomSendQueueRef.current(() => postWithRetry('/api/1v1', {
      action: 'submit-progress',
      roomId: room.id,
      playerId: playerUsername || playerName,
      progress,
      // No points: the server judged every answer. Only audio points (not sent per answer) still ride here.
      ...progressScoreField(challenges, room, forcedScore !== undefined ? forcedScore : sessionScore),
      isFinished
    }));
    if (ok && data) setRoom(data);
  };

  const handleWithdraw = async () => {
    if (!room?.id) {
      setIsResignModalOpen(false);
      return;
    }

    setIsRoomActionLoading(true);
    const roomId = String(room.id);
    const currentUserId = playerUsername || playerName;

    try {
      // 1. Delete player from Supabase room_participants and submissions & broadcast leave event
      try {
        if (currentUserId) {
          const leavePayload = {
            type: 'LEAVE',
            action: 'player_left',
            roomId: roomId,
            playerId: playerId || currentUserId,
            userId: playerId || currentUserId,
            playerName: playerName || currentUserId,
            timestamp: Date.now()
          };

          // Broadcast to room channel so host and participants immediately remove player and reset invite status
          // (never subscribe / remove the shared room channel just to send).
          sendRoomBroadcast(supabase, roomId, 'player_left', leavePayload);
          sendRoomBroadcast(supabase, roomId, 'participant_removed', leavePayload);

          // If this player joined via an invite with senderTarget, notify the sender directly
          const senderTarget = (room as any)?.senderTarget || (room as any)?.hostUsername || (room as any)?.hostName;
          if (senderTarget) {
            friendsRealtimeService.sendInviteResponse(senderTarget, 'player_left', {
              roomId: roomId,
              friendId: playerId || uniquePlayerId || currentUserId,
              friendName: playerName || undefined
            }).catch(() => {});
          }

          await Promise.allSettled([
            supabase.from('room_participants').delete().match({ room_id: roomId, user_id: currentUserId }),
            supabase.from('room_participants').delete().match({ room_id: roomId, name: currentUserId }),
            supabase.from('who_am_i_submissions').delete().match({ room_id: roomId, user_id: currentUserId }),
            supabase.from('who_am_i_answers').delete().match({ room_id: roomId, user_id: currentUserId })
          ]);
        }
      } catch (sbErr) {
        console.warn('[Supabase withdraw cleanup warn]:', sbErr);
      }

      // 2. Call /api/1v1 with resign action
      try {
        const res = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'resign',
            roomId: roomId,
            playerId: currentUserId
          })
        });
        const data = await res.json();
        if (!res.ok && res.status !== 404) {
          console.warn('[API resign non-200]:', data);
        }
      } catch (apiErr) {
        console.warn('[API resign fetch warn]:', apiErr);
      }

      // 3. Reset local storage & state (Cleanup on Withdraw)
      try {
        localStorage.removeItem('activeRoomId');
        localStorage.removeItem('currentRoomId');
      } catch (e) { }

      setActiveRunningRoom(null);
      setSessionCorrect(0);
      setSessionScore(0);
      setRoom(null);
      setIsResignModalOpen(false);

      // Requirement 2: Reset all invite states and modals upon withdrawal
      setIncomingRoomInvite(null);
      setPrivateRoomModal({
        isOpen: false,
        room: null,
        password: '',
        error: undefined
      });
      setIsFriendsModalOpen(false);

      setView('group_join');
      toast.success('تم الانسحاب من الغرفة بنجاح');
    } catch (err: any) {
      console.error('Error withdrawing from room:', err);
      toast.error('حدث خطأ أثناء الانسحاب من الغرفة');
    } finally {
      setIsRoomActionLoading(false);
    }
  };

  const handleResignGroupChallenge = handleWithdraw;
  // Speed & Multiplayer Timer
  const isRoomRevealActive = isRevealPhaseActive(room);
  useEffect(() => {
    let interval: any;
    const hasRoomTimer = !!(room && (room.timePerQuestion || 0) > 0);
    const isActive = room
      ? (view === 'challenge' && hasRoomTimer && !isComplete && !isRoomRevealActive && room.status === 'PLAYING')
      : ((view === 'speed_challenge' || (view === 'challenge' && isSpeedMode)) && !isSpeedGameOver && !isComplete && !skillsFeedback);

    if (isActive && !isFreezeActive) {
      interval = setInterval(() => {
        setSpeedTimeLeft((prev) => {
          if (prev <= 1) {
            if (room) {
              handleRoomTimeout();
            } else if (view === 'speed_challenge') {
              setIsSpeedGameOver(true);
              stopListening();
            } else {
              handleSpeedTimeout();
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [view, isSpeedGameOver, isComplete, isSpeedMode, stopListening, skillsFeedback, isFreezeActive, isRoomRevealActive, room?.timePerQuestion, room?.id, room?.status, currentChallengeIndex]);

  // ASYNC room: the question on screen and its remaining time, for a player who leaves and comes back.
  const asyncRoomOnScreen = room?.id && room.transitionMode === 'ASYNC' && room.status === 'PLAYING' &&
    view === 'challenge' && challengeMode !== 'daily' ? String(room.id) : null;
  asyncRoomOnScreenRef.current = asyncRoomOnScreen;
  useEffect(() => {
    if (asyncRoomOnScreen) saveRoomPosition({ roomId: asyncRoomOnScreen, index: currentChallengeIndex, timeLeft: speedTimeLeft });
  }, [asyncRoomOnScreen, currentChallengeIndex, speedTimeLeft]);

  // Freeze Time local 10-second countdown
  useEffect(() => {
    if (!isFreezeActive || freezeSecondsLeft <= 0) return;
    const timer = setInterval(() => {
      setFreezeSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsFreezeActive(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isFreezeActive, freezeSecondsLeft]);

  // Reset power-ups usage and freeze when advancing to a new question
  useEffect(() => {
    setIsFreezeActive(false);
    setFreezeSecondsLeft(0);
    setIsPowerUpUsedThisQuestion(false);
    setEliminatedOptionIndices([]);
  }, [currentChallengeIndex, currentChallenge?.id]);

  const buyPowerup = async (type: 'freeze' | 'fiftyFifty'): Promise<boolean> => {
    const cost = type === 'freeze' ? 30 : 50;
    if (totalPoints < cost) {
      toast.error(`نقاطك لا تكفي! تكلفة الأداة ${cost} نقطة (رصيدك الحالي: ${totalPoints})`);
      return false;
    }

    if (isPurchasingPowerup) return false;
    setIsPurchasingPowerup(true);

    try {
      // 1. Authoritative DB deduction first via /api/1v1
      const res = await fetch('/api/1v1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'purchase-powerup',
          playerId: playerId || playerUsername || playerName,
          playerName: playerName || playerUsername,
          playerUsername: playerUsername || null,
          powerupType: type,
          cost,
          roomId: room?.id || null
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.message || 'فشلت عملية الشراء من قاعدة البيانات');
        setIsPurchasingPowerup(false);
        return false;
      }

      // 2. Only on successful DB update, update local state and inventory
      const remainingPoints = typeof data.remainingPoints === 'number'
        ? data.remainingPoints
        : Math.max(0, totalPoints - cost);

      setTotalPoints(remainingPoints);
      localStorage.setItem('quran_total_points', remainingPoints.toString());
      localStorage.setItem('quran_points', remainingPoints.toString());

      // Add +1 to inventory in State and localStorage
      setPowerups(prev => {
        const nextCount = (prev[type] || 0) + 1;
        const key = type === 'freeze' ? 'quran_freeze_count' : 'quran_delete_two_count';
        localStorage.setItem(key, nextCount.toString());
        return { ...prev, [type]: nextCount };
      });

      if (type === 'freeze') {
        toast.success('تم خصم 30 نقطة وإضافة تجميد الوقت لمخزونك (+1) 🧊');
      } else {
        toast.success('تم خصم 50 نقطة وإضافة حذف إجابتين لمخزونك (+1) ✂️');
      }

      setIsPurchasingPowerup(false);
      return true;
    } catch (err: any) {
      console.error('[PowerUps] DB points sync error:', err);
      toast.error('تعذر إتمام عملية الشراء، يرجى التحقق من اتصالك بالإنترنت');
      setIsPurchasingPowerup(false);
      return false;
    }
  };

  const freezeRequestRef = useRef(false);
  const handleExecuteFreezeTime = async () => {
    if (isPowerUpUsedThisQuestion) {
      toast.error('يمكنك استخدام مساعدة واحدة فقط في هذا السؤال');
      return;
    }
    if (isFreezeActive) {
      return;
    }

    if ((powerups.freeze || 0) <= 0) {
      toast.error('رصيدك من تجميد الوقت صفر! قم بالشراء من المتجر أولاً 🛒');
      return;
    }

    // SYNC room with a timer: the server records the freeze first (it gives this player 10 s more on
    // this question). Refused or no answer: nothing is deducted and the timer keeps running.
    if (room?.id && room.transitionMode !== 'ASYNC' && room.status === 'PLAYING' && Number(room.timePerQuestion) > 0) {
      if (freezeRequestRef.current) return;
      freezeRequestRef.current = true;
      let data: any = null;
      let ok = false;
      try {
        const res = await fetch('/api/1v1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'use-powerup',
            type: 'freeze',
            roomId: room.id,
            playerId: playerUsername || playerName,
            questionIndex: room.currentQuestionIndex ?? currentChallengeIndex
          })
        });
        data = await res.json().catch(() => null);
        ok = res.ok && data?.accepted === true;
      } catch (err) {
        console.error('[PowerUps] use-powerup error:', err);
      } finally {
        freezeRequestRef.current = false;
      }
      if (!ok) {
        const code = data?.code;
        toast.error(
          code === 'LIMIT_REACHED' ? 'استعملت الحد الأقصى من تجميد الوقت في هذه الغرفة'
            : code === 'TIME_UP' || code === 'STALE_QUESTION' ? 'انتهى وقت هذا السؤال'
              : code === 'ALREADY_USED' ? 'يمكنك استخدام مساعدة واحدة فقط في هذا السؤال'
                : 'تعذر تفعيل تجميد الوقت، حاول مرة أخرى'
        );
        return;
      }
    }

    // Deduct -1 from inventory
    setPowerups(prev => {
      const nextCount = Math.max(0, (prev.freeze || 0) - 1);
      localStorage.setItem('quran_freeze_count', nextCount.toString());
      return { ...prev, freeze: nextCount };
    });

    setIsFreezeActive(true);
    setFreezeSecondsLeft(10);
    setIsPowerUpUsedThisQuestion(true);
    toast.success('تم تفعيل تجميد الوقت لمدة 10 ثوانٍ! 🧊');
  };

  const handleExecuteDeleteTwo = () => {
    if (isPowerUpUsedThisQuestion) {
      toast.error('يمكنك استخدام مساعدة واحدة فقط في هذا السؤال');
      return;
    }
    if (eliminatedOptionIndices.length > 0) {
      return;
    }
    const currentOpts = deleteTwoOptions(skillsOptions, currentChallenge?.options);
    const rawCorrect = currentChallenge?.correctText || skillsCorrectAnswer || "";
    // 4 options or more: 2 wrong ones go; 3 options: 1 (two stay); 2 or fewer: refused, nothing deducted.
    // A right option is never removed (same rule as the answer check).
    const toEliminate = deleteTwoTargets(currentOpts, rawCorrect);
    if (!toEliminate) {
      toast.error('لا يمكن حذف إجابات لهذا السؤال');
      return;
    }

    if ((powerups.fiftyFifty || 0) <= 0) {
      toast.error('رصيدك من حذف الإجابات صفر! قم بالشراء من المتجر أولاً 🛒');
      return;
    }

    // Deduct -1 from inventory
    setPowerups(prev => {
      const nextCount = Math.max(0, (prev.fiftyFifty || 0) - 1);
      localStorage.setItem('quran_delete_two_count', nextCount.toString());
      return { ...prev, fiftyFifty: nextCount };
    });

    setEliminatedOptionIndices(toEliminate);
    setIsPowerUpUsedThisQuestion(true);
    toast.success(toEliminate.length >= 2 ? 'تم حذف إجابتين خاطئتين! ✂️' : 'تم حذف إجابة خاطئة! ✂️');
  };

  // Reset Speed timer on each match
  useEffect(() => {
    if (view === 'speed_challenge' && !isSpeedGameOver && matchedIds.size > 0 && !isComplete) {
      const qDuration = getSpeedQuestionDuration(currentChallenge);
      const timeTaken = Math.max(0, qDuration - speedTimeLeft);
      setSpeedTotalTimeSpent(prev => prev + timeTaken);
      setSpeedTimeLeft(qDuration);
    }
  }, [matchedIds.size, view, isSpeedGameOver, isComplete, currentChallenge]);

  const hasBonusField = useMemo(() => {
    const isMultiplayer = Boolean(room?.id || view === 'group_game');
    if (!isMultiplayer || !currentChallenge) return false;
    const allSurahs = getChallengeSurahsList(currentChallenge);
    const activeScope = getActiveScope(room, selectedSkillJuzs, selectedSkillSurahs, selectedJuz, currentChallenge?.type || 'SURAH');
    const { bonusAnswers, outOfRangeAnswers } = splitSurahAnswersByScope(allSurahs, activeScope, currentChallenge?.verses || []);
    return (bonusAnswers && bonusAnswers.length > 0) || (outOfRangeAnswers && outOfRangeAnswers.length > 0);
  }, [room?.id, view, currentChallenge, selectedSkillJuzs, selectedSkillSurahs, selectedJuz]);

  const handleSurahBonusInputChange = (val: string) => {
    // Typing only. The bonus (+2) is checked and counted once, when the answer is confirmed
    // (on submit); awarding it while typing revealed a right answer before confirm.
    setSurahBonusInput(val);
  };

  // Effect to handle Surah Name Challenge inputs initialization
  useEffect(() => {
    const isSurahMode = skillsType === 'surah' || (view === 'group_game' && roomGameMode === 'surah');
    if (currentChallenge && isSurahMode) {
      surahSubmitLockRef.current = false;
      setDiscoveredBonusSurahs([]);
      setSurahBonusInput('');
      const allSurahs = getChallengeSurahsList(currentChallenge);
      const activeScope = getActiveScope(room, selectedSkillJuzs, selectedSkillSurahs, selectedJuz, currentChallenge?.type || 'SURAH');
      const { inRangeAnswers } = splitSurahAnswersByScope(
        allSurahs,
        activeScope,
        currentChallenge?.verses || []
      );

      // Initialize with correct number of empty strings strictly for inRangeAnswers
      const inputCount = inRangeAnswers.length > 0 ? inRangeAnswers.length : 1;
      setSurahInputs(new Array(inputCount).fill(''));
    }
    // Keyed on the question, not on `room` / the challenge object: every room update (realtime,
    // resync, presence) used to empty what the player was typing.
  }, [currentChallenge?.id, currentChallengeIndex, skillsType, room?.gameMode, view, selectedSkillJuzs, selectedSkillSurahs, selectedJuz, room?.id]);

  // دالة البونص للعب الجماعي (الغرف) - نظام المكافأة المخفية
  const handleSurahInputChangeBonus = (idx: number, val: string) => {
    // Typing only: no right / wrong, no bonus and no auto-submit before the player presses the
    // confirm button (the submit evaluates required and bonus answers once).
    setSurahInputs(prev => {
      const newInputs = [...prev];
      newInputs[idx] = val;
      return newInputs;
    });
  };

  // دالة التجاهل للعب الفردي (تحدي المهارات) - إلغاء البونص تماماً والتنبيه البعدي فقط
  const handleSurahInputChangeSingle = (idx: number, val: string) => {
    setSurahInputs(prev => {
      const newInputs = [...prev];
      newInputs[idx] = val;
      return newInputs;
    });

    // الإنهاء التلقائي الفوري للسؤال عند اكتمال الإجابات المطلوبة ضمن النطاق
    if (val && val.trim() && currentChallenge && !skillsFeedback && !isComplete) {
      const allCorrect = getChallengeSurahsList(currentChallenge);
      const activeScope = getActiveScope(room, selectedSkillJuzs, selectedSkillSurahs, selectedJuz, currentChallenge?.type || 'SURAH');
      const { inRangeAnswers } = splitSurahAnswersByScope(allCorrect, activeScope, currentChallenge?.verses || []);
      const normalizedRequired = inRangeAnswers.map(a => normalizeSurahName(a.surah));

      const candidateInputs = [...surahInputs];
      candidateInputs[idx] = val;
      const normalizedCurrent = candidateInputs.map(s => normalizeSurahName(s)).filter(Boolean);

      const matchedRequiredIndices = new Set<number>();
      normalizedCurrent.forEach(inp => {
        const matchIdx = normalizedRequired.findIndex((req, rIdx) => req === inp && !matchedRequiredIndices.has(rIdx));
        if (matchIdx !== -1) {
          matchedRequiredIndices.add(matchIdx);
        }
      });

      if (matchedRequiredIndices.size === normalizedRequired.length && normalizedRequired.length > 0) {
        setTimeout(() => {
          handleSubmitSurah();
        }, 350);
      }
    }
  };

  // الدالة العامة الموجهة حسب نمط اللعب
  const handleSurahInputChange = (idx: number, val: string) => {
    const isMultiplayer = Boolean(room?.id || view === 'group_game');
    if (isMultiplayer) {
      handleSurahInputChangeBonus(idx, val);
    } else {
      handleSurahInputChangeSingle(idx, val);
    }
  };

  // Handle Speed Challenge progression
  useEffect(() => {
    if (view === 'speed_challenge' && isComplete && !isSpeedGameOver) {
      const qDuration = getSpeedQuestionDuration(currentChallenge);
      const timeTaken = Math.max(0, qDuration - speedTimeLeft);
      setSpeedTotalTimeSpent(prev => prev + timeTaken);

      const timer = setTimeout(() => {
        const nextIdx = Math.floor(Math.random() * challenges.length);
        setCurrentChallengeIndex(nextIdx);
        setSpeedTimeLeft(getSpeedQuestionDuration(challenges[nextIdx]));
        setMatchedIds(new Set());
        setWordStates({});
        resetTranscript();
        setSpeedStartTime(Date.now());
      }, 1500);
      return () => clearTimeout(timer);
    }
  }, [isComplete, view, isSpeedGameOver, challenges.length, speedTimeLeft, resetTranscript, currentChallenge]);

  // Effect to lock body scroll when modal is open
  useEffect(() => {
    if (selectedHadith || isSettingsOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [selectedHadith, isSettingsOpen]);

  const [showTafsirModal, setShowTafsirModal] = useState(false);
  const [tafsirData, setTafsirData] = useState('جاري تحميل التفسير من الخادم...');
  const [tafsirAyahText, setTafsirAyahText] = useState('');
  const [currentSurahNumber, setCurrentSurahNumber] = useState<number | null>(null);
  const [currentAyahNumber, setCurrentAyahNumber] = useState<number | null>(null);

  useEffect(() => {
    if (showTafsirModal && currentSurahNumber && currentAyahNumber) {
      const fetchTafsir = async () => {
        try {
          // جلب التفسير الميسر ( Muyassar) لضمان الدقة وعدم تكرار الآية
          const res = await fetch(`https://api.alquran.cloud/v1/ayah/${currentSurahNumber}:${currentAyahNumber}/ar.muyassar`);
          const json = await res.json();
          if (json.code === 200) {
            setTafsirData(json.data.text);
          }
        } catch (err) {
          setTafsirData('حدث خطأ في جلب التفسير. يرجى المحاولة لاحقاً.');
        }
      };
      fetchTafsir();
    }
  }, [showTafsirModal, currentSurahNumber, currentAyahNumber]);

  const handleOpenTafsir = (surah: number, ayah: number, ayahText: string) => {
    setCurrentSurahNumber(surah);
    setCurrentAyahNumber(ayah);
    setTafsirAyahText(ayahText);
    setTafsirData('جاري تحميل التفسير من الخادم...');
    setShowTafsirModal(true);
  };

  // Local only: forget a group room this device is no longer playing. The room on the server and
  // the other players are not affected (an unfinished room can still be resumed from the home banner).
  const clearLocalRoomState = () => {
    setRoom(null);
    try {
      localStorage.removeItem('activeRoomId');
      localStorage.removeItem('currentRoomId');
    } catch (_) { }
  };

  const handleStartDaily = () => {
    if (dailyCompleted) return;
    // The daily challenge is single-player: a leftover group room would make the challenge screen
    // show that room (or jump to its results) instead of the daily challenge.
    clearLocalRoomState();
    setDailyChallengeOffset(0);
    setChallengeMode('daily');
    setSkillsType('complete');
    setSelectedOption(null);
    setSkillsFeedback(false);
    setView('challenge');

    // Save as incomplete if not finished
    const activeDaily = completionChallenges.length > 0
      ? completionChallenges[dailyChallengeIndex % completionChallenges.length]
      : challenges[dailyChallengeIndex];
    const firstVerse = activeDaily?.verses?.[0];
    const info = { index: dailyChallengeIndex, mode: 'daily' as const, surah: firstVerse?.surah || activeDaily?.keyword || '' };
    setIncompleteChallenge(info);
    localStorage.setItem('quran_incomplete_challenge', JSON.stringify(info));
  };

  // Audio hidden while a solo audio session (or its setup) is open: close it calmly. A room in play
  // goes on, the server just gives its audio questions no points.
  useEffect(() => {
    if (!systemSettings.hideAudioChallenge || skillsType !== 'audio' || room?.id) return;
    if (challengeMode === 'daily' || !['challenge', 'speed_challenge', 'skills_count_selection'].includes(view)) return;
    stopListening();
    resetTranscript();
    setSkillsType(null);
    toast.info('هذا التحدي غير متاح حالياً');
    setView('challenges');
  }, [systemSettings.hideAudioChallenge, skillsType, room?.id, challengeMode, view, stopListening, resetTranscript, setView]);

  const handleStartNormal = () => {
    setChallengeMode('normal');
    setView('list'); // Show all challenges to pick from
  };

  const handleStartSpeedChallenge = () => {
    setChallengeMode('normal');
    const randomIdx = Math.floor(Math.random() * Math.min(challenges.length, 50));
    setCurrentChallengeIndex(randomIdx);
    setView('speed_challenge');
    setSpeedTimeLeft(getSpeedQuestionDuration(challenges[randomIdx]));
    setSpeedTotalTimeSpent(0);
    setIsSpeedGameOver(false);
    setSpeedStartTime(Date.now());
    resetTranscript();
    startListening();
  };

  const handleSelectDifficulty = (diff: Difficulty) => {
    setDifficulty(diff);
    localStorage.setItem('quran_game_difficulty', diff);
    setView('challenge');

    // Save as incomplete
    const firstVerse = challenges[currentChallengeIndex]?.verses?.[0];
    const info = { index: currentChallengeIndex, mode: 'normal' as const, surah: firstVerse?.surah || '' };
    setIncompleteChallenge(info);
    localStorage.setItem('quran_incomplete_challenge', JSON.stringify(info));
  };

  const generateOptions = useCallback((type: 'complete' | 'surah', correctValue: string) => {
    if (type === 'surah') return;
    if (!currentChallenge) return;
    let rawOptions: string[] = [];

    if (currentChallenge?.options && Array.isArray(currentChallenge.options)) {
      rawOptions = [...currentChallenge.options];
    } else {
      // Fallback
      rawOptions = [correctValue];
      const words = ["يؤمنون", "يتقون", "يعلمون", "يفلحون", "يبصرون", "يسمعون", "يشعرون", "ينصرون", "تعلمون", "تعملون"];
      for (let i = 0; i < 3; i++) {
        const rand = words[Math.floor(Math.random() * words.length)];
        if (rand && !rawOptions.includes(rand)) rawOptions.push(rand);
        else i--;
      }
    }

    // Flag the right option with the shared rule (api/_lib/optionMatch.ts): the option flagged
    // isCorrect, else the exact answer, else the only option equal to it after normalization.
    const presentOptions = rawOptions.filter((opt): opt is NonNullable<typeof opt> => opt !== null && opt !== undefined);
    const rightIndexes = correctOptionIndexes(presentOptions, correctValue);
    const mappedOptions = presentOptions.map((opt, idx) => ({
      text: optionText(opt),
      isCorrect: rightIndexes.includes(idx)
    }));

    const shuffled = [...mappedOptions].sort(() => Math.random() - 0.5);
    setSkillsOptions(shuffled);
    setSkillsCorrectAnswer(correctValue);
  }, [currentChallenge?.id || currentChallenge?.keyword]);

  /** The daily "done" screen stays open while the player reports a question: no automatic exit. */
  const stayOnDailyDone = () => {
    if (!dailyExitTimerRef.current) return;
    clearTimeout(dailyExitTimerRef.current);
    dailyExitTimerRef.current = null;
    setSkillsFeedback(false);
  };

  const handleSpeedTimeout = () => {
    if (room?.id) {
      handleRoomTimeout();
      return;
    }
    if (skillsFeedback || isComplete) return;

    const isSurah = skillsType === 'surah' || (room && roomGameMode === 'surah');
    const isAudio = skillsType === 'audio' || (room && roomGameMode === 'audio');

    if (isSurah) {
      handleSubmitSurah();
    } else if (isAudio) {
      const currentQuestion = currentChallenge;
      if (!currentQuestion) return;
      setSkillsFeedback(true);
      setSessionWrong(prev => prev + 1);
      setSessionMistakes(prev => [...prev, audioReview()]);
      setTimeout(() => {
        moveToNextQuestion();
      }, 1000);
    } else {
      handleConfirmAnswer();
    }
  };

  const moveToNextQuestion = () => {
    setSkillsFeedback(false);
    setSelectedOption(null);
    setSurahFeedbackData(null);
    setDiscoveredBonusSurahs([]);
    setSurahBonusInput('');

    const challengesLength = challenges.length || room?.challenges?.length || 0;

    if (currentChallengeIndex >= challengesLength - 1) {
      if (room) {
        syncGroupProgress(true);
        // Do NOT auto-navigate to group_game here when in a room!
        // The host must click "إنهاء الغرفة" or wait for leader completion!
        return;
      }
      if (view === 'challenge') {
        // Requirement 4: Cups are earned strictly in group rooms, not solo sessions
        setView('skills_results');
      }
      return;
    }

    if (room) {
      syncGroupProgress(false);
    }

    setCurrentChallengeIndex(prev => prev + 1);
    setSessionCurrentIndex(prev => prev + 1);
    setMatchedIds(new Set());
    setWordStates({});
    const isAudio = skillsType === 'audio' || roomGameMode === 'audio';
    const roomTime = (room && (room.timePerQuestion || 0) > 0) ? room.timePerQuestion : 0;
    const nextQ = challenges[currentChallengeIndex + 1];
    if (room && nextQ?.type) {
      const nextMode = nextQ.type === 'SURAH' ? 'surah' : (nextQ.type === 'STANDARD' || nextQ.type === 'AUDIO') ? 'audio' : 'complete';
      setSkillsType(nextMode);
    }
    const nextTime = isSpeedMode ? getSpeedQuestionDuration(nextQ) : (isAudio ? 30 : 15);
    setSpeedTimeLeft(roomTime > 0 ? roomTime : nextTime);
    resetTranscript();
  };

  const handleOptionSelect = (option: any) => {
    if (skillsFeedback) return;
    setSelectedOption(option);
  };

  const handleConfirmAnswerWithOption = (option: any) => {
    setSelectedOption(option);
    handleConfirmAnswer();
  };

  const handleConfirmAnswer = () => {
    try {
      if (skillsFeedback) return;
      setSkillsFeedback(true);

      const currentQuestion = currentChallenge;
      if (!currentQuestion) {
        setSkillsFeedback(false);
        return;
      }

      const rawSelected = selectedOption ? (typeof selectedOption === 'object' ? selectedOption.text : selectedOption) : null;
      let rawCorrect = currentQuestion.correctText || "";
      if (!rawCorrect && skillsOptions && Array.isArray(skillsOptions)) {
        const correctOpt = skillsOptions.find(o => o.isCorrect);
        if (correctOpt) rawCorrect = correctOpt.text;
      }
      if (!rawCorrect && currentQuestion.options && Array.isArray(currentQuestion.options)) {
        const correctOpt = currentQuestion.options.find((o: any) => o.isCorrect);
        if (correctOpt) rawCorrect = typeof correctOpt === 'object' ? correctOpt.text : correctOpt;
      }

      // Shared rule (api/_lib/optionMatch.ts): the chosen option itself must be the right one.
      // An option that only contains the answer ("لا يجوز ..." for "يجوز ...") is wrong.
      const isCorrect = isChosenOptionCorrect(
        Array.isArray(skillsOptions) && skillsOptions.length > 0 ? skillsOptions : (Array.isArray(currentQuestion.options) ? currentQuestion.options : []),
        selectedOption,
        rawCorrect
      );
      const answer = rawSelected || "لم يتم اختيار إجابة (انتهى الوقت)";
      // Room: page hidden too long during this question -> it scores zero (only this one).
      const away = isAwayThisQuestion();
      if (away && isCorrect) notifyAwayNoScore();

      if (isCorrect) {
        setSessionCorrect(prev => prev + 1);
        if (!away) {
          setSessionScore(prev => prev + 1);
          setScore(prev => prev + 1);

          // توحيد منح النقاط: نقطة واحدة فقط (+1) عبر الدالة المركزية
          addPoint({ challengeId: currentQuestion?.id, roomId: room?.id, mode: 'complete' });
        }

        setSessionMistakes(prev => [...prev, {
          challenge: currentQuestion,
          keyword: currentQuestion.keyword || currentQuestion.verseText || currentQuestion.text || "",
          userAnswer: answer || rawSelected || rawCorrect,
          correctAnswer: rawCorrect,
          correctText: rawCorrect,
          type: currentQuestion.type || 'COMPLETION',
          isFullyCorrect: true,
          pointsEarned: away ? 0 : 1,
          totalPossible: 1
        }]);

        if (view === 'group_game') {
          syncGroupProgress(false, sessionScore + (away ? 0 : 1));
        }
        if (window.navigator.vibrate) window.navigator.vibrate(50);

        if ((view === 'group_game' || challengeMode === 'daily') && (targetVerses.length > 0 || currentQuestion.verses)) {
          const allVerseIds = targetVerses.length > 0
            ? targetVerses.map((v: any) => v.id)
            : currentQuestion.verses.map((v: any) => v.id);
          setMatchedIds(new Set(allVerseIds));
        }

        if (currentQuestion?.id) {
          setCompletedChallengeIds(prev => {
            const next = new Set(prev);
            next.add(currentQuestion.id);
            localStorage.setItem('quran_completed_ids', JSON.stringify(Array.from(next)));
            localStorage.setItem('quran_completed_challenges', JSON.stringify(Array.from(next)));
            return next;
          });
        }

        // Only a solved DAILY question counts: an answer inside a group room never does.
        if (challengeMode === 'daily' && !room?.id && view !== 'group_game') {
          // Requirement 2: Trigger central streak increment immediately upon solving daily question
          incrementStreak();
          setSkillsFeedback(true);
          dailyExitTimerRef.current = setTimeout(() => {
            dailyExitTimerRef.current = null;
            setSkillsFeedback(false);
            setChallengeMode('normal');
            setView('home');
          }, 2000);
          return;
        }
      } else {
        setSessionWrong(prev => prev + 1);
        if (window.navigator.vibrate) window.navigator.vibrate(200);
        setSessionMistakes(prev => [...prev, {
          challenge: currentQuestion,
          keyword: currentQuestion.keyword || currentQuestion.verseText || currentQuestion.text || "",
          userAnswer: answer || "لا يوجد إجابة",
          correctAnswer: rawCorrect,
          correctText: rawCorrect,
          type: currentQuestion.type || 'COMPLETION',
          isFullyCorrect: false,
          pointsEarned: 0,
          totalPossible: 1
        }]);

        if (challengeMode === 'daily') {
          setTimeout(() => {
            setSkillsFeedback(false);
            setSelectedOption(null);
            setDailyChallengeOffset(prev => prev + 1);
            toast.error('إجابة غير صحيحة! تم استبدال السؤال بتحدٍ جديد، حاول مجدداً', { duration: 3000 });
          }, 1200);
          return;
        }
      }

      if (room?.id) {
        const totalQ = room.questionCount || (challenges && challenges.length) || 5;
        const isLastQ = currentChallengeIndex >= totalQ - 1;

        if (room.transitionMode === 'ASYNC') {
          // One request at a time per player, retried on failure (overlapping requests overwrote each other).
          roomSendQueueRef.current(() => postWithRetry('/api/1v1', {
            action: 'submit-answer',
            roomId: room.id,
            playerId: playerUsername || playerName,
            questionIndex: currentChallengeIndex,
            answer: choiceAnswer(selectedOption), // the server judges; no verdict or points sent
            awayFlag: away,
            timestamp: Date.now()
          })).then(({ data }) => {
            if (data && data.status && isCurrentRoomResponse(data)) {
              setRoom(data);
              applyServerVerdict(data, currentChallengeIndex, currentQuestion, { isCorrect, points: isCorrect && !away ? 1 : 0 });
            }
          });

          if (!isLastQ) {
            const advanceDelay = isCorrect ? 900 : 1500;
            setTimeout(() => {
              moveToNextQuestion();
            }, advanceDelay);
          }
          return;
        }

        setHasAnsweredCurrentQuestion(true);
        sendSyncRoomAnswer({
            action: 'submit-answer',
            roomId: room.id,
            playerId: playerUsername || playerName,
            questionIndex: room.currentQuestionIndex ?? currentChallengeIndex,
            answer: choiceAnswer(selectedOption), // the server judges; no verdict or points sent
            awayFlag: away,
            timestamp: Date.now()
        }, (data) => {
          if (data && data.status && isCurrentRoomResponse(data)) {
            setRoom(data);
            applyServerVerdict(data, room.currentQuestionIndex ?? currentChallengeIndex, currentQuestion, { isCorrect, points: isCorrect && !away ? 1 : 0 });
            if (!isLastQ && data.currentQuestionIndex !== undefined && data.currentQuestionIndex > currentChallengeIndex) {
              resetQuestionUIState(data.currentQuestionIndex, data);
            }
            if (data.status === 'completed' || data.status === 'FINISHED') {
              recordDailyGiftRoomMatch();
              router.push('/challenge/results');
              setView('group_game');
            }
          }
        });
        return;
      }

      const advanceDelay = isCorrect ? 1000 : 2500;
      setTimeout(() => {
        moveToNextQuestion();
      }, advanceDelay);
    } catch (error) {
      console.error('handleConfirmAnswer Error:', error);
      setSkillsFeedback(false);
    }
  };

  const handleSubmitSurah = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const currentQuestion = currentChallenge;
    if (!currentQuestion || skillsFeedback || surahSubmitLockRef.current) return;
    surahSubmitLockRef.current = true;
    const surahInputs = surahInputsRef.current;

    setSkillsFeedback(true);

    // 1. Determine all correct surahs across all positions
    const correctSurahs = getChallengeSurahsList(currentQuestion);

    // 2. Partition into inRange and outOfRange answers based on active scope
    const activeScope = getActiveScope(room, selectedSkillJuzs, selectedSkillSurahs, selectedJuz, currentQuestion?.type || 'SURAH');
    const { inRangeAnswers, outOfRangeAnswers } = splitSurahAnswersByScope(
      correctSurahs,
      activeScope,
      currentQuestion?.verses || []
    );

    const requiredSurahNames = inRangeAnswers.map(a => a.surah);

    // 3. Normalize and check matches
    const normalizedRequired = requiredSurahNames.map(s => normalizeSurahName(s));
    const normalizedInputs = surahInputs.map(s => normalizeSurahName(s)).filter(Boolean);

    const isMultiplayer = Boolean(room?.id || view === 'group_game');

    // Track newly discovered bonus surahs submitted by the player (Multiplayer only)
    let currentDiscoveredBonus: string[] = [];
    let newlyDiscoveredBonusCount = 0;
    if (isMultiplayer) {
      currentDiscoveredBonus = [...discoveredBonusSurahs];
      // Check required input boxes
      normalizedInputs.forEach(input => {
        const matchedBonus = outOfRangeAnswers.find(b => normalizeSurahName(b.surah) === input);
        if (matchedBonus && !currentDiscoveredBonus.includes(matchedBonus.surah)) {
          currentDiscoveredBonus.push(matchedBonus.surah);
          newlyDiscoveredBonusCount++;
        }
      });
      // Check explicit optional bonus box
      if (surahBonusInput && surahBonusInput.trim()) {
        const normBonus = normalizeSurahName(surahBonusInput);
        const matchedBonus = outOfRangeAnswers.find(b => normalizeSurahName(b.surah) === normBonus);
        if (matchedBonus && !currentDiscoveredBonus.includes(matchedBonus.surah)) {
          currentDiscoveredBonus.push(matchedBonus.surah);
          newlyDiscoveredBonusCount++;
        }
      }
      setDiscoveredBonusSurahs(currentDiscoveredBonus);
    } else {
      // تعطيل البونص تماماً في اللعب الفردي
      setDiscoveredBonusSurahs([]);
    }

    // Count matched required answers
    let matchedRequiredCount = 0;
    const matchedRequiredIndices = new Set<number>();

    normalizedInputs.forEach(input => {
      const matchIndex = normalizedRequired.findIndex((req, idx) => req === input && !matchedRequiredIndices.has(idx));
      if (matchIndex !== -1) {
        matchedRequiredCount++;
        matchedRequiredIndices.add(matchIndex);
      }
    });

    // Room: page hidden too long during this question -> it scores zero (only this one).
    const away = isAwayThisQuestion();
    // 1. Unified Base Points: 1 point per correct in-range surah answer
    const basePoints = away ? 0 : matchedRequiredCount * 1;
    // 2. Bonus Points: 2 points per correct out-of-range surah (multiplayer ONLY, 0 in solo)
    const bonusPoints = away ? 0 : (isMultiplayer ? newlyDiscoveredBonusCount * 2 : 0);
    // 3. Question Total Score = (correctRequiredCount * 1) + (correctBonusCount * 2)
    const questionScore = basePoints + bonusPoints;

    // Completion condition: all required answers answered (Bonus is strictly decoupled & optional)
    const isFullyCorrect = normalizedRequired.length > 0 && matchedRequiredCount === normalizedRequired.length;
    if (away && (isFullyCorrect || matchedRequiredCount > 0 || newlyDiscoveredBonusCount > 0)) notifyAwayNoScore();

    if (isFullyCorrect) {
      setSessionCorrect(prev => prev + 1);
    } else {
      setSessionWrong(prev => prev + 1);
    }

    // Update player's active score state immediately
    if (questionScore > 0) {
      addPoint({ challengeId: currentQuestion?.id, roomId: room?.id, points: questionScore, mode: 'surah' });
    }
    setSessionScore(prev => prev + questionScore);
    setScore(prev => prev + questionScore);

    const newCumulativeScore = sessionScore + questionScore;

    if (view === 'group_game') {
      syncGroupProgress(false, newCumulativeScore);
      if (currentQuestion.verses) {
        const allVerseIds = currentQuestion.verses.map((v: any) => v.id);
        setMatchedIds(new Set(allVerseIds));
      }
    }

    const outOfRangeFinal = isMultiplayer
      ? outOfRangeAnswers.filter(b => !currentDiscoveredBonus.includes(b.surah))
      : outOfRangeAnswers;

    setSurahFeedbackData({
      isFullyCorrect,
      correctSurahs: requiredSurahNames,
      outOfRangeAnswers: outOfRangeFinal,
      discoveredBonusSurahs: isMultiplayer ? currentDiscoveredBonus : []
    });

    setSessionMistakes(prev => [...prev, {
      challenge: currentQuestion,
      text: currentQuestion.keyword || "",
      keyword: currentQuestion.keyword || "",
      type: 'SURAH',
      userInputs: [...surahInputs],
      correctSurahsList: requiredSurahNames,
      pointsEarned: questionScore,
      basePoints,
      bonusPoints,
      totalPossible: requiredSurahNames.length,
      isFullyCorrect
    }]);

    if (challengeMode === 'daily') {
      if (isFullyCorrect) {
        setSkillsFeedback(false);
      } else {
        setTimeout(() => {
          setSkillsFeedback(false);
          setSurahFeedbackData(null);
          setDailyChallengeOffset(prev => prev + 1);
          toast.error('إجابة غير صحيحة! تم استبدال السؤال بتحدٍ جديد، حاول مجدداً', { duration: 3000 });
        }, 1200);
      }
      return;
    }

    // 4. Auto-advance in single-player, or submit in multiplayer
    if (room?.id) {
      const totalQ = room.questionCount || (challenges && challenges.length) || 5;
      const isLastQ = currentChallengeIndex >= totalQ - 1;

      if (room.transitionMode === 'ASYNC') {
        // ASYNC: one request at a time per player, retried on failure.
        roomSendQueueRef.current(() => postWithRetry('/api/1v1', {
          action: 'submit-answer',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: currentChallengeIndex,
          answer: surahAnswer(surahInputs, surahBonusInput), // the server judges; no verdict or points sent
          awayFlag: away,
          timestamp: Date.now()
        })).then(({ data }) => {
          if (data && data.status && isCurrentRoomResponse(data)) {
            setRoom(data);
            applyServerVerdict(data, currentChallengeIndex, currentQuestion, { isCorrect: isFullyCorrect, points: questionScore });
          }
        });

        if (!isLastQ) {
          const hasOutOfRange = outOfRangeFinal && outOfRangeFinal.length > 0;
          const advanceDelay = hasOutOfRange ? (isFullyCorrect ? 2500 : 2800) : (isFullyCorrect ? 900 : 1800);
          setTimeout(() => {
            moveToNextQuestion();
          }, advanceDelay);
        }
        return;
      }

      setHasAnsweredCurrentQuestion(true);
      sendSyncRoomAnswer({
          action: 'submit-answer',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: room.currentQuestionIndex ?? currentChallengeIndex,
          answer: surahAnswer(surahInputs, surahBonusInput), // the server judges; no verdict or points sent
          awayFlag: away,
          timestamp: Date.now()
      }, (data) => {
        if (data && data.status && isCurrentRoomResponse(data)) {
          setRoom(data);
          applyServerVerdict(data, room.currentQuestionIndex ?? currentChallengeIndex, currentQuestion, { isCorrect: isFullyCorrect, points: questionScore });
          if (!isLastQ && data.currentQuestionIndex !== undefined && data.currentQuestionIndex > currentChallengeIndex) {
            resetQuestionUIState(data.currentQuestionIndex, data);
          }
          if (data.status === 'completed' || data.status === 'FINISHED') {
            recordDailyGiftRoomMatch();
            router.push('/challenge/results');
            setView('group_game');
          }
        }
      });
      return;
    }

    const hasOutOfRange = outOfRangeFinal && outOfRangeFinal.length > 0;
    const advanceDelay = hasOutOfRange ? (isFullyCorrect ? 3000 : 3500) : (isFullyCorrect ? 1000 : 2500);
    setTimeout(() => {
      moveToNextQuestion();
    }, advanceDelay);
  };

  // ── The back button (lib/backLayers.ts): from a screen to the one it was opened from ──
  const viewContext = { isDaily: challengeMode === 'daily', isDailyDone: Boolean(dailyCompleted), room };
  const viewNowRef = useRef(view);
  viewNowRef.current = view;
  const leaveViewRef = useRef<() => void | false>(() => {});
  leaveViewRef.current = () => {
    const parent = viewParent(view, viewContext);
    const leave = () => {
      if (view === 'challenge' || view === 'speed_challenge') {
        resetTranscript();
        stopListening();
      }
      if (view === 'challenge' && viewContext.isDaily && viewContext.isDailyDone) {
        setChallengeMode('normal');
        setCurrentChallengeIndex(0);
      }
      setView(parent);
    };
    if (!asksBeforeLeaving(view, viewContext)) { leave(); return; }
    const inRoom = view !== 'speed_challenge' && !viewContext.isDaily && Boolean(room?.id);
    void askToLeave(inRoom ? LEAVE_ROOM_TEXT : LEAVE_GAME_TEXT).then((sure) => {
      // The room may have ended, or the game moved to its results, while the question was open
      if (sure && viewNowRef.current === view) leave();
    });
    return false;
  };
  const backDepth = viewDepth(view, viewContext);
  useEffect(() => { backLayers()?.setView(backDepth, () => leaveViewRef.current()); }, [backDepth]);
  // One group of adhkar is a level inside the list of groups.
  useBackLayer(view === 'adhkar' && Boolean(selectedAdhkarCategoryId), () => {
    setSelectedAdhkarCategoryId(null);
    setAddress('/adhkar', 'adhkar');
  });
  useBackLayer(view === 'mushaf' && isMushafFullscreen, exitMushafFullscreen);

  const handleBackToHome = () => {
    if (view === 'challenge' && !isComplete) {
      setIsExitModalOpen(true);
      return;
    }
    setView('home');
    resetTranscript();
    stopListening();
    if (allChallenges.length > 0) {
      setChallenges(allChallenges);
    }
  };

  const confirmExitToHome = () => {
    setView('home');
    resetTranscript();
    stopListening();
    setIncompleteChallenge(null);
    localStorage.removeItem('quran_incomplete_challenge');
    if (allChallenges.length > 0) {
      setChallenges(allChallenges);
    }
  };

  const handleSkip = () => {
    if (challengeMode === 'daily' || hasAnsweredCurrentQuestion) return;

    // Count as mistake as requested
    const currentQuestion = currentChallenge;
    if (currentQuestion) {
      setSessionWrong(prev => prev + 1);
      let rawCorrect = currentQuestion.correctText || "";
      if (!rawCorrect && skillsOptions && Array.isArray(skillsOptions)) {
        const correctOpt = skillsOptions.find(o => o.isCorrect);
        if (correctOpt) rawCorrect = correctOpt.text;
      }
      setSessionMistakes(prev => [...prev, !room && isAudioQuestion ? audioReview() : {
        challenge: currentQuestion,
        keyword: currentQuestion.keyword || currentQuestion.verseText || currentQuestion.text || "",
        userAnswer: "تخطي السؤال",
        correctAnswer: rawCorrect,
        correctText: rawCorrect,
        type: currentQuestion.type || (skillsType === 'complete' ? 'COMPLETION' : skillsType === 'surah' ? 'SURAH' : 'STANDARD'),
        isFullyCorrect: false,
        pointsEarned: 0,
        totalPossible: 1
      }]);
    }

    // 1. Room Multiplayer Handling
    if (room?.id) {
      const totalQ = room.questionCount || (challenges && challenges.length) || 5;
      const isLastQ = currentChallengeIndex >= totalQ - 1;

      if (room.transitionMode === 'ASYNC') {
        // ASYNC MODE: submit answer as incorrect and advance locally immediately
        // ASYNC: one request at a time per player, retried on failure.
        roomSendQueueRef.current(() => postWithRetry('/api/1v1', {
          action: 'submit-answer',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: currentChallengeIndex,
          answer: null, // skipped / time over: the server gives 0
          timestamp: Date.now()
        })).then(({ data }) => {
          if (data && data.status && isCurrentRoomResponse(data)) {
            setRoom(data);
          }
        });

        if (!isLastQ) {
          moveToNextQuestion();
        }
        return;
      }

      // SYNC MODE (SYNCHRONOUS):
      // A. Submit answer as incorrect (0 points) to server
      setHasAnsweredCurrentQuestion(true);
      setSkillsFeedback(true);
      sendSyncRoomAnswer({
          action: 'submit-answer',
          roomId: room.id,
          playerId: playerUsername || playerName,
          questionIndex: room.currentQuestionIndex ?? currentChallengeIndex,
          answer: null, // skipped / time over: the server gives 0
          timestamp: Date.now()
      }, (data) => {
        if (data && data.status && isCurrentRoomResponse(data)) {
          setRoom(data);
          if (!isLastQ && data.currentQuestionIndex !== undefined && data.currentQuestionIndex > currentChallengeIndex) {
            resetQuestionUIState(data.currentQuestionIndex, data);
          }
          if (data.status === 'completed' || data.status === 'FINISHED') {
            recordDailyGiftRoomMatch();
            router.push('/challenge/results');
            setView('group_game');
          }
        }
      });

      // B. Do NOT call moveToNextQuestion() locally; wait for room sync / listener
      return;
    }

    // Normal Single-player mode:
    moveToNextQuestion();
  };

  const syncLeaderboard = useCallback(async () => {
    setIsSyncing(true);
    try {
      // 1. Proactive sync of achievement flags before fetching rankings
      if (playerUsername || playerName) {
        const hasSeerah = Boolean(localStorage.getItem('quran_quiz_progress_seerah')) && (() => {
            try {
              const p = JSON.parse(localStorage.getItem('quran_quiz_progress_seerah') || '{}');
              return (p.easy >= 3 && p.hard >= 3) || (Number(p.score || 0) >= 60);
            } catch { return false; }
          })();
        const hasGeneral = Boolean(localStorage.getItem('quran_quiz_progress_general')) && (() => {
            try {
              const p = JSON.parse(localStorage.getItem('quran_quiz_progress_general') || '{}');
              return (p.easy >= 5 && p.hard >= 5);
            } catch { return false; }
          })();
        const storedFrame = localStorage.getItem('quran_active_frame') || activeFrame;
        // Requirement 1: If user chose "no frame" (null or 'none'), preserve null and do NOT force seerah/general
        const effectiveFrame = (storedFrame === 'seerah' || storedFrame === 'general')
          ? storedFrame
          : null;

        try {
          const pUnique = uniquePlayerId || localStorage.getItem('quran_unique_player_id');
          const pUser = playerUsername || localStorage.getItem('quran_player_username');
          const pName = playerName || localStorage.getItem('quran_player_name');
          const pId = localStorage.getItem('quran_player_id');
          if (pUnique || pUser || pName || pId) {
            const upData: any = {
              seerahCompleted: hasSeerah,
              generalCompleted: hasGeneral,
              activeFrame: effectiveFrame,
              updatedAt: new Date().toISOString()
            };
            let q = supabase.from('players').update(upData);
            if (pUnique) q = q.eq('uniquePlayerId', pUnique);
            else if (pUser) q = q.eq('username', pUser);
            else if (pName) q = q.eq('name', pName);
            else if (pId && /^\d+$/.test(pId)) q = q.eq('id', Number(pId));
            q.then(() => {}, () => {});
          }
        } catch (_) {}

        try {
          const scoreRes = await fetch('/api/player-score', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: playerName,
              username: playerUsername,
              seerahCompleted: hasSeerah,
              generalCompleted: hasGeneral,
              activeFrame: effectiveFrame
            })
          });
          if (scoreRes.ok) {
            const pData = await scoreRes.json();
            if (pData) {
              if (typeof pData.cups === 'number') {
                setCups(pData.cups);
                localStorage.setItem('quran_total_cups', pData.cups.toString());
                localStorage.setItem('quran_cups', pData.cups.toString());
              }
              if (typeof pData.points === 'number') {
                setTotalPoints(pData.points);
                localStorage.setItem('quran_total_points', pData.points.toString());
              }
              applyStreakFromServer(pData);
            }
          }
        } catch (err) {
          console.warn('Pre-fetch sync failed:', err);
        }
      }

      const params = new URLSearchParams({ t: Date.now().toString() });
      if (playerName) params.append('name', playerName);
      if (playerUsername) params.append('username', playerUsername);

      // Fetch public leaderboard: Accessible to all visitors without requiring active session or login
      let response: Response;
      try {
        response = await fetch(`/api/player-score?action=leaderboard&${params.toString()}`, {
          cache: 'no-store',
          headers: {
            'Pragma': 'no-cache',
            'Cache-Control': 'no-cache'
          }
        });
        if (!response.ok) {
          response = await fetch(`/api/leaderboard?${params.toString()}`, {
            cache: 'no-store',
            headers: {
              'Pragma': 'no-cache',
              'Cache-Control': 'no-cache'
            }
          });
        }
      } catch {
        response = await fetch(`/api/leaderboard?${params.toString()}`, {
          cache: 'no-store',
          headers: {
            'Pragma': 'no-cache',
            'Cache-Control': 'no-cache'
          }
        });
      }

      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Leaderboard sync failed: ${text.substring(0, 100)}`);
      }
      const data = await response.json();
      if (data.leaderboard && Array.isArray(data.leaderboard)) {
        const seenNames = new Set<string>();
        const unique: LeaderboardUser[] = data.leaderboard
          .filter((p: any) => {
            const norm = (p.name || '').trim().toLowerCase();
            if (!norm || seenNames.has(norm)) return false;
            seenNames.add(norm);
            return true;
          })
          .map((p: any) => ({
            ...p,
            totalPoints: p.totalPoints ?? p.points ?? 0,
            trophiesCount: p.trophiesCount ?? p.cups ?? 0,
            streakCount: p.streakCount ?? p.streak ?? 0,
            points: p.totalPoints ?? p.points ?? 0,
            cups: p.trophiesCount ?? p.cups ?? 0,
            streak: p.streakCount ?? p.streak ?? 0
          }))
          .sort(compareLeaderboardUsers);

        setLeaderboard(unique);
        localStorage.setItem('quran_leaderboard', JSON.stringify(unique));

        if (typeof data.totalUsers === 'number') {
          setTotalUsersCount(data.totalUsers);
          localStorage.setItem('quran_total_users_count', data.totalUsers.toString());
        }

        if (typeof data.userRank === 'number') {
          setUserLeaderboardRank(data.userRank);
          localStorage.setItem('quran_user_leaderboard_rank', data.userRank.toString());
        } else if (data.userRank === null) {
          const localIdx = unique.findIndex((p: any) => {
            if (playerUsername && p.username && p.username.replace(/^@+/, '').toLowerCase() === playerUsername.replace(/^@+/, '').toLowerCase()) return true;
            if (playerName && p.name && p.name.trim().toLowerCase() === playerName.trim().toLowerCase()) return true;
            return false;
          });
          if (localIdx !== -1) {
            setUserLeaderboardRank(localIdx + 1);
            localStorage.setItem('quran_user_leaderboard_rank', (localIdx + 1).toString());
          }
        }

        // Synchronize cups, points, and streak from leaderboard for current player
        const myEntry = unique.find((p: any) => {
          if (playerUsername && p.username && p.username.replace(/^@+/, '').toLowerCase() === playerUsername.replace(/^@+/, '').toLowerCase()) return true;
          if (playerName && p.name && p.name.trim().toLowerCase() === playerName.trim().toLowerCase()) return true;
          return false;
        });

        if (myEntry) {
          const myCups = myEntry.trophiesCount ?? myEntry.cups;
          if (typeof myCups === 'number') {
            setCups(myCups);
            localStorage.setItem('quran_total_cups', myCups.toString());
            localStorage.setItem('quran_cups', myCups.toString());
          }
          const myPts = myEntry.totalPoints ?? myEntry.points;
          if (typeof myPts === 'number') {
            setTotalPoints(myPts);
            localStorage.setItem('quran_total_points', myPts.toString());
          }
          applyStreakFromServer(myEntry);
        }
      }
    } catch (error) {
      console.error('Leaderboard sync failed:', error);
    } finally {
      setIsSyncing(false);
    }
  }, [playerName, playerUsername, cups, totalPoints, streak, completedChallengeIds, activeFrame, userCertificates]);

  // Requirement 1 & 2: Refresh User Profile / Session directly from Supabase & server
  const refreshUserProfile = useCallback(async () => {
    const pUnique = uniquePlayerId || localStorage.getItem('quran_unique_player_id');
    const pUser = playerUsername || localStorage.getItem('quran_player_username');
    const pName = playerName || localStorage.getItem('quran_player_name');
    const pId = localStorage.getItem('quran_player_id');

    if (!pUnique && !pUser && !pName && !pId) return null;

    let user: any = null;

    // 1. Direct Supabase Query (Reliable for Web & Capacitor Native Android / iOS WebView)
    try {
      const orParts: string[] = [];
      if (pUnique) orParts.push(`uniquePlayerId.eq.${pUnique}`);
      if (pUser) orParts.push(`username.eq.${pUser}`);
      if (pName) orParts.push(`name.eq.${pName}`);
      if (pId && /^\d+$/.test(pId)) orParts.push(`id.eq.${pId}`);

      if (orParts.length > 0) {
        // "lastStreakDay" / "bestStreak" (08 SQL) when the database has them; else the old select.
        const { data, error } = await withStreakColumnsFallback(
          () => supabase
            .from('players')
            .select('id, name, username, uniquePlayerId, points, cups, streak, lastStreakDay, bestStreak, seerahCompleted, generalCompleted, quranCompleted, completedChallengeIds, activeFrame, equippedNameColor')
            .or(orParts.join(','))
            .limit(1)
            .maybeSingle(),
          () => supabase
            .from('players')
            .select('id, name, username, uniquePlayerId, points, cups, streak, seerahCompleted, generalCompleted, quranCompleted, completedChallengeIds, activeFrame, equippedNameColor')
            .or(orParts.join(','))
            .limit(1)
            .maybeSingle()
        );

        if (!error && data) {
          user = data;
        }
      }
    } catch (e) {
      console.warn('Direct Supabase fetch in refreshUserProfile failed, falling back to API:', e);
    }

    // 2. Fallback to API if Supabase didn't return data
    if (!user) {
      try {
        const params = new URLSearchParams({ t: Date.now().toString() });
        if (pId) params.append('id', pId);
        if (pUnique) params.append('uniquePlayerId', pUnique);
        if (pUser) params.append('username', pUser);
        if (pName) params.append('name', pName);

        const res = await fetch(`/api/users/me?${params.toString()}`, {
          cache: 'no-store',
          headers: {
            'Pragma': 'no-cache',
            'Cache-Control': 'no-cache'
          }
        });

        if (res.ok) {
          const data = await res.json();
          user = data.user || data.player;
        }
      } catch (e) {
        console.warn('Failed to refresh user profile from server:', e);
      }
    }

    if (user) {
      if (user.name) {
        setPlayerName(user.name);
        localStorage.setItem('quran_player_name', user.name);
      }
      if (user.username) {
        setPlayerUsername(user.username);
        localStorage.setItem('quran_player_username', user.username);
      }
      if (user.uniquePlayerId) {
        setUniquePlayerId(user.uniquePlayerId);
        localStorage.setItem('quran_unique_player_id', user.uniquePlayerId);
      }
      if (user.id) {
        setPlayerId(user.id);
        localStorage.setItem('quran_player_id', String(user.id));
      }
      if (typeof user.points === 'number') {
        setTotalPoints(user.points);
        localStorage.setItem('quran_total_points', String(user.points));
      }
      if (typeof user.cups === 'number') {
        setCups(user.cups);
        localStorage.setItem('quran_total_cups', String(user.cups));
        localStorage.setItem('quran_cups', String(user.cups));
      }
      applyStreakFromServer(user);
      if (user.avatarId !== undefined) applyAvatarId(user.avatarId);
      else if (user.id) fetchPlayerAvatarId(user.id).then(applyAvatarId);
      if (user.activeFrame !== undefined) {
        const frame = (user.activeFrame === 'seerah' || user.activeFrame === 'general') ? user.activeFrame : null;
        setActiveFrame(frame);
        if (frame) {
          localStorage.setItem('quran_active_frame', frame);
        } else {
          localStorage.removeItem('quran_active_frame');
        }
      }

      // CRITICAL: Synchronize completed challenges into state and localStorage
      if (Array.isArray(user.completedChallengeIds)) {
        setCompletedChallengeIds(new Set(user.completedChallengeIds));
        localStorage.setItem('quran_completed_ids', JSON.stringify(user.completedChallengeIds));
        localStorage.setItem('quran_completed_challenges', JSON.stringify(user.completedChallengeIds));
      }

      // CRITICAL: Self-healing synchronization for certificates
      const localCertsRaw = localStorage.getItem('quran_user_certificates');
      let localHasSeerah = false;
      let localHasGeneral = false;
      try {
        const parsed = JSON.parse(localCertsRaw || '[]');
        if (Array.isArray(parsed)) {
          localHasSeerah = parsed.some((c: any) => c.category === 'seerah');
          localHasGeneral = parsed.some((c: any) => c.category === 'general');
        }
      } catch (_) {}

      const shouldHealSeerah = !user.seerahCompleted && (localHasSeerah || user.activeFrame === 'seerah' || localStorage.getItem('quran_active_frame') === 'seerah');
      const shouldHealGeneral = !user.generalCompleted && (localHasGeneral || user.activeFrame === 'general' || localStorage.getItem('quran_active_frame') === 'general');

      if (shouldHealSeerah || shouldHealGeneral) {
        const healUpdates: any = {};
        if (shouldHealSeerah) {
          healUpdates.seerahCompleted = true;
          user.seerahCompleted = true;
        }
        if (shouldHealGeneral) {
          healUpdates.generalCompleted = true;
          user.generalCompleted = true;
        }
        if (user.id) {
          supabase.from('players').update(healUpdates).eq('id', user.id).then(() => {}, () => {});
        }
      }

      // CRITICAL: Synchronize certificates from Supabase into userCertificates
      if (user.seerahCompleted || user.generalCompleted) {
        setUserCertificates(prev => {
          const certs = [...prev];
          let updated = false;
          if (user.seerahCompleted && !certs.some(c => c.category === 'seerah')) {
            certs.push({ category: 'seerah', date: 'مُعتمدة', name: user.name || 'البطل القرآني' });
            updated = true;
          }
          if (user.generalCompleted && !certs.some(c => c.category === 'general')) {
            certs.push({ category: 'general', date: 'مُعتمدة', name: user.name || 'البطل القرآني' });
            updated = true;
          }
          if (updated) {
            localStorage.setItem('quran_user_certificates', JSON.stringify(certs));
          }
          return certs;
        });
      }

      return user;
    }
    return null;
  }, [uniquePlayerId, playerUsername, playerName]);

  // Live session refresh on mount, window focus, and milestone invalidation events
  useEffect(() => {
    refreshUserProfile();
    const onFocus = () => refreshUserProfile();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshUserProfile();
    };
    const onMilestonesUpdated = () => refreshUserProfile();

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('milestones_updated', onMilestonesUpdated);
    window.addEventListener('quran_certificates_updated', onMilestonesUpdated);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('milestones_updated', onMilestonesUpdated);
      window.removeEventListener('quran_certificates_updated', onMilestonesUpdated);
    };
  }, [refreshUserProfile]);

  // Realtime user updates listener (Supabase Realtime Broadcast)
  useEffect(() => {
    try {
      const channel = supabase.channel('realtime_user_updates')
        .on('broadcast', { event: 'user_profile_updated' }, () => {
          refreshUserProfile();
        })
        .subscribe();

      return () => {
        try {
          supabase.removeChannel(channel);
        } catch { }
      };
    } catch (e) {
      console.warn('Realtime user profile subscription warning:', e);
    }
  }, [refreshUserProfile]);

  // In-memory part of logout, shared with the forced logout (session replaced / invalid).
  const resetPlayerState = useCallback(() => {
    // 4. تنظيف حالة الواجهة (State Reset) فوراً
    try {
      setPlayerName(null);
      setPlayerUsername(null);
      setUniquePlayerId(null);
      setActiveFrame(null);
      applyAvatarId(null);
      setIsNameDecorated(false);
      setShowProfileDecoration(false);
      setUserCertificates([]);
      setPendingFriendRequestsCount(0);
      friendsRealtimeService.stopPresence();
      // Logout, deleted account or ended session: no admin access is kept.
      setPlayerAdminStatus(null);
      clearAdminSession();
    } catch (stateErr) {
      console.warn('[Hard Reset] State cleanup warning:', stateErr);
    }
  }, [clearAdminSession]);

  useEffect(() => setSessionEndedStateReset(resetPlayerState), [resetPlayerState]);

  const handlePlayerLogout = useCallback(async () => {
    // Revoke this device's session on the server; the local token is cleared even if this fails.
    await logoutPlayerSession();

    resetPlayerState();

    // 1. عزل عملية الخروج تماماً داخل try...catch مخصص (Safe Execution)
    try {
      await supabase.auth.signOut();
    } catch (signOutError) {
      console.error('[Hard Reset] Supabase auth signOut error:', signOutError);
    }

    // 2. التنظيف اليدوي العنيف (Manual Storage Clearing)
    try {
      // Keeps this device's login id (matin_login_device).
      clearLocalStorageKeepingLoginDevice();
      sessionStorage.clear();
    } catch (storageError) {
      console.error('[Hard Reset] Storage clearing error:', storageError);
    }

    // 3. إعادة توجيه قوية لتفريغ الكاش بالكامل (Hard Redirect & Full Page Reload)
    try {
      if (typeof window !== 'undefined') {
        window.location.href = '/login';
      }
    } catch (navErr) {
      console.error('[Hard Reset] Navigation error:', navErr);
      if (typeof window !== 'undefined') {
        window.location.replace('/login');
      }
    }
  }, [resetPlayerState]);

  const handleDeletePlayerAccount = useCallback(async (password: string) => {
    const identifier = (playerUsername || playerName || '').trim();
    if (!identifier) {
      throw new Error('تعذر تحديد الحساب الحالي.');
    }

    const deviceToken = localStorage.getItem('fcm_device_token');
    const res = await fetch('/api/player-register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'delete-account',
        username: identifier,
        password: password.trim(),
        ...loginDeviceField(),
        // This device's push token, so the server removes it by exact match.
        ...(deviceToken ? { deviceToken } : {})
      })
    });

    let data: any = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (!res.ok) {
      throw new Error(data.error || data.message || 'فشل حذف الحساب. يرجى التحقق من كلمة المرور.');
    }

    // Complete cleanup from state and storage
    clearPlayerSession();
    localStorage.removeItem('fcm_device_token');
    setPlayerName(null);
    setPlayerUsername(null);
    setActiveFrame(null);
    applyAvatarId(null);
    setIsNameDecorated(false);
    setShowProfileDecoration(false);
    setUserCertificates([]);
    setTotalPoints(0);
    setCups(0);
    setStreak(0);
    // Never null: the app reads its fields while drawing, and null crashed the whole page here.
    setStreakInfo(calculateStreakInfo(0, ''));

    localStorage.removeItem('quran_player_name');
    localStorage.removeItem('quran_player_username');
    localStorage.removeItem('quran_device_id');
    localStorage.removeItem('quran_username_changed_at');
    localStorage.removeItem('quran_active_frame');
    localStorage.removeItem('quran_name_decorated');
    localStorage.removeItem('quran_show_decoration');
    localStorage.removeItem('quran_user_certificates');
    localStorage.removeItem('quran_total_points');
    localStorage.removeItem('quran_cups');
    clearLocalStreak();
    localStorage.removeItem('quran_daily_mystery_gift');
    localStorage.removeItem('quran_quiz_progress_seerah');
    localStorage.removeItem('quran_quiz_progress_general');

    setView('home');
    syncLeaderboard();
    return data;
  }, [playerName, playerUsername, syncLeaderboard]);

  useEffect(() => {
    localStorage.setItem('quran_total_points', totalPoints.toString());
    localStorage.setItem('quran_cups', cups.toString());
    localStorage.setItem('quran_total_cups', cups.toString());
    localStorage.setItem('quran_leaderboard', JSON.stringify(leaderboard));
    if (playerName) localStorage.setItem('quran_player_name', playerName);
    localStorage.setItem('quran_settings', JSON.stringify(librarySettings));
  }, [totalPoints, cups, leaderboard, playerName, librarySettings]);

  useEffect(() => {
    syncLeaderboard();
  }, [activeFrame, userCertificates.length]);

  // Sync leaderboard immediately when opened or when window gains focus (Zero periodic polling on server)
  useEffect(() => {
    if (view === 'scores') {
      syncLeaderboard();
      const onFocus = () => syncLeaderboard();
      const onVisibility = () => {
        if (document.visibilityState === 'visible') syncLeaderboard();
      };
      window.addEventListener('focus', onFocus);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }
  }, [view, syncLeaderboard]);

  // Realtime Leaderboard updates: listen for admin score adjustments and update leaderboard instantly without full page refresh
  useEffect(() => {
    try {
      const channel = supabase.channel('realtime_leaderboard_updates')
        .on('broadcast', { event: 'leaderboard_updated' }, () => {
          syncLeaderboard();
        })
        .subscribe();

      return () => {
        try {
          supabase.removeChannel(channel);
        } catch { }
      };
    } catch (e) {
      console.warn('Realtime leaderboard subscription warning:', e);
    }
  }, [syncLeaderboard]);



  const saveScore = (challenge: string, score: number) => {
    const challengeKey = challengeMode === 'daily' ? `[يومي] ${challenge}` : challenge;

    setBestScores(prev => {
      const currentBest = prev[challengeKey] || 0;
      const updated = { ...prev };
      if (score > currentBest) {
        // Requirement 4: Cups are earned strictly in group rooms, not solo threshold
        updated[challengeKey] = score;
        localStorage.setItem('quran_game_scores', JSON.stringify(updated));
        return updated;
      }
      return prev;
    });

    const isNewCompletion = currentChallenge?.id && !completedChallengeIds.has(currentChallenge.id);

    if (isNewCompletion) {
      setCompletedChallengeIds(prev => {
        const newSet = new Set(prev);
        newSet.add(currentChallenge!.id);
        localStorage.setItem('quran_completed_ids', JSON.stringify(Array.from(newSet)));
        return newSet;
      });
    }

    // Requirement 4: Cups are strictly earned from group rooms only
    const newCupsCount = cups;

    // Sync with backend using player username / name without duplicate point increments
    fetch('/api/player-score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: playerUsername,
        name: playerName,
        totalPoints: totalPoints,
        cups: 0,
        totalCups: newCupsCount,
        challengeId: currentChallenge?.id,
        mode: challengeMode === 'daily' ? 'complete' : (skillsType || undefined),
        roomId: room?.id,
        score: totalPoints,
        seerahCompleted: (getActiveAchievement() === 'seerah'),
        generalCompleted: (getActiveAchievement() === 'general'),
        quranCompleted: (completedChallengeIds.size >= 100)
      })
    })
      .then(async (res) => {
        if (!res.ok) {
          const text = await res.text();
          console.error('Score sync failed:', text);
        }
      })
      .catch(err => console.error('Failed to sync score:', err));

    // Update leaderboard entry & sync
    syncLeaderboard();
  };
  useEffect(() => {
    if (!dailyCompleted) return;

    const updateTimer = () => setTimeLeft(timeToNextStreakDay());

    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [dailyCompleted]);

  useEffect(() => {
    const savedScores = localStorage.getItem('quran_game_scores');
    if (savedScores) {
      setBestScores(JSON.parse(savedScores));
    }
    const savedDifficulty = localStorage.getItem('quran_game_difficulty');
    if (savedDifficulty) {
      setDifficulty(savedDifficulty as Difficulty);
    }
  }, []);

  // Requirement 4: Cups are earned strictly in group rooms. Solo retroactive cup sync disabled.


  const handleDifficultyChange = (newDiff: Difficulty) => {
    setDifficulty(newDiff);
    localStorage.setItem('quran_game_difficulty', newDiff);
    setShowSettings(false);
  };

  useEffect(() => {
    // تحميل الآيات عند بدء التطبيق أو تغيير التحدي
    if (!KEYWORD) return;

    let verses: Verse[] = [];
    if (currentChallenge && Array.isArray(currentChallenge.verses) && currentChallenge.verses.length > 0) {
      // Use verses stored in the database if available
      verses = currentChallenge.verses as Verse[];
      console.log('App: Loaded verses from DB challenge:', currentChallenge.keyword, verses);
    } else if (currentChallenge && (skillsType === 'complete' || skillsType === 'surah' || roomGameMode === 'complete' || roomGameMode === 'surah' || challengeMode === 'daily')) {
      // Create a virtual verse from the keyword for Completion/Surah challenges that lack explicit verses
      verses = [{
        id: `comp-${currentChallenge.id || 'daily'}`,
        number: 1,
        text: currentChallenge.keyword || currentChallenge.verseText || currentChallenge.prompt || '',
        surah: currentChallenge.correctText || (currentChallenge.verses?.[0]?.surah) || 'إكمال الآية',
      }] as Verse[];
      console.log('App: Using virtual verse from keyword:', currentChallenge.keyword);
    } else {
      // Fallback to automatic search disabled as per strict requirement
      verses = [];
      console.log('App: Search fallback disabled for:', KEYWORD);
    }

    if (verses.length === 0 && (view === 'challenge' || view === 'group_game')) {
      console.warn('App: No verses found for keyword:', KEYWORD);
    }

    setAllTargetVerses(verses);
    setMatchedIds(new Set());
    setWordStates({});
    setScore(0);
    resetTranscript();
    console.log('App: currentChallenge updated:', currentChallenge);
  }, [KEYWORD, resetTranscript, view, challengeMode, currentChallenge, challenges.length, roomGameMode]);

  useEffect(() => {
    const isSkillsMode = view === 'challenge' || view === 'group_game';
    const effectiveType = view === 'group_game' ? roomGameMode : skillsType;

    if ((isSkillsMode || challengeMode === 'daily') && (effectiveType === 'complete' || effectiveType === 'surah' || challengeMode === 'daily') && targetVerses.length > 0) {
      if (effectiveType === 'surah' && challengeMode !== 'daily') {
        generateOptions('surah', targetVerses[0]?.surah || '');
      } else {
        const firstUnmatched = targetVerses.find(v => !matchedIds.has(v.id));
        const lastWord = firstUnmatched ? (firstUnmatched.text || '').split(' ').filter(Boolean).slice(-1)[0] || '' : '';
        const correctVal = currentChallenge?.correctText || lastWord;
        generateOptions('complete', correctVal);
      }
    }
  }, [view, skillsType, targetVerses, matchedIds.size, generateOptions, roomGameMode, currentChallenge?.id || currentChallenge?.keyword, challengeMode]);

  const keywordWordCount = useMemo(() => {
    if (!KEYWORD) return 0;
    return (KEYWORD || '').split(' ').filter(Boolean).length;
  }, [KEYWORD]);

  // Audio challenge: the words heard are matched with the cards (src/lib/voiceMatcher.ts).
  const isAudioQuestion = (view === 'challenge' || view === 'speed_challenge') && skillsType === 'audio' && challengeMode !== 'daily';
  const voiceRoundRef = useRef<VoiceRound | null>(null);

  // A new set of cards. The microphone stays on; what was heard before belongs to the last question.
  useEffect(() => {
    if (!isAudioQuestion || targetVerses.length === 0) {
      voiceRoundRef.current = null;
      return;
    }
    const round = new VoiceRound(KEYWORD, targetVerses, { onRejected: devVoiceLogger(import.meta.env.DEV) });
    if (speech) round.skipHeard(speech.session, speech.segments);
    voiceRoundRef.current = round;
    // `speech` is only read here: a new word must not start the cards again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAudioQuestion, targetVerses, KEYWORD, speechResets]);

  useEffect(() => {
    const round = voiceRoundRef.current;
    if (!speech || !round || hasAnsweredCurrentQuestion || skillsFeedback || isSpeedGameOver) return;
    const opened = round.hear(speech.session, speech.segments);
    setWordStates(round.wordStates());
    if (opened.length === 0) return;
    setMatchedIds(prev => new Set([...prev, ...opened]));
    // Room: no points for a question during which the page stayed hidden too long.
    if (!isAwayThisQuestion()) {
      opened.forEach(() => addPoint({ challengeId: currentChallenge?.id, roomId: room?.id, mode: 'audio' }));
      setScore(prev => prev + opened.length);
    }
    // Runs once per result of the recognizer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech]);

  // The microphone restarts by itself, so it is turned off on leaving the audio challenge.
  useEffect(() => {
    if (isListening && !isAudioQuestion) stopListening();
  }, [isListening, isAudioQuestion, stopListening]);

  const handlePromptNextChallenge = () => {
    setIsNextChallengeModalOpen(true);
  };

  /** Audio question of the solo challenge, for the review in the results: each verse with its red words. */
  const audioReview = () => ({
    type: 'AUDIO',
    challenge: currentChallenge,
    keyword: KEYWORD,
    verses: targetVerses.map((v: any) => ({
      text: v.text,
      surah: v.surah,
      number: v.number,
      opened: matchedIds.has(v.id),
      missed: Object.entries(wordStates[v.id] || {}).filter(([, state]) => state === 'missed').map(([i]) => Number(i)),
    })),
    isFullyCorrect: matchedIds.size >= targetVerses.length,
    pointsEarned: matchedIds.size,
    totalPossible: targetVerses.length,
  });

  const confirmNextChallenge = () => {
    saveScore(KEYWORD, score);
    setSessionCorrect(prev => prev + 1);
    if (!room && isAudioQuestion) setSessionMistakes(prev => [...prev, audioReview()]);
    setIsNextChallengeModalOpen(false);

    if (currentChallengeIndex >= challenges.length - 1) {
      if (room) setView('group_game');
      else setView('skills_results');
      return;
    }

    setCurrentChallengeIndex(prev => prev + 1);
    setSessionCurrentIndex(prev => prev + 1);
    setMatchedIds(new Set());
    setWordStates({});
    if (isSpeedMode) {
      setSpeedTimeLeft(getSpeedQuestionDuration(challenges[currentChallengeIndex + 1]));
    }
    resetTranscript();
  };


  const matchedKeywords = useMemo(() => {
    return Array.from(matchedIds).map(id => {
      const verse = targetVerses.find(v => v.id === id);
      return verse ? verse.text : '';
    });
  }, [matchedIds, targetVerses]);

  const searchResults = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return [];

    const normalizedQuery = normalizeArabicText(trimmed);
    if (!normalizedQuery) return [];

    const results: any[] = [];
    quranData.forEach(surah => {
      surah.verses.forEach((verse: any) => {
        const normalizedVerse = normalizeArabicText(verse.text);
        // Exact phrase matching
        if (normalizedVerse.includes(normalizedQuery)) {
          results.push({ ...verse, surahName: surah.name, surahId: surah.id });
        }
      });
    });
    // Sort by verse length to show more specific matches first, limit to 100
    return results.sort((a, b) => a.text.length - b.text.length).slice(0, 100);
  }, [searchQuery]);

  const juzVerses = useMemo(() => {
    if (selectedJuz === null) return [];
    const boundary = juzBoundaries.find(b => b.juz === selectedJuz);
    if (!boundary) return [];

    const results: any[] = [];
    quranData.forEach(surah => {
      if (surah.id >= boundary.startSurah && surah.id <= boundary.endSurah) {
        surah.verses.forEach((verse: any) => {
          const isStart = surah.id === boundary.startSurah ? verse.id >= boundary.startVerse : true;
          const isEnd = surah.id === boundary.endSurah ? verse.id <= boundary.endVerse : true;
          if (isStart && isEnd) {
            results.push({ ...verse, surahName: surah.name, surahId: surah.id });
          }
        });
      }
    });
    return results;
  }, [selectedJuz]);

  const pageVerses = useMemo(() => {
    const results: any[] = [];
    quranData.forEach(surah => {
      surah.verses.forEach((verse: any) => {
        const versePage = getPageNumber(surah.id, verse.id);
        if (versePage === currentPage) {
          results.push({ ...verse, surahName: surah.name, surahId: surah.id, page: versePage });
        }
      });
    });
    return results;
  }, [currentPage]);

  const currentSurahName = useMemo(() => {
    return pageVerses[0]?.surahName || '...';
  }, [pageVerses]);

  // Helpers for modals and sub-components
  const [selectedActionAyah, setSelectedActionAyah] = useState<any>(null);
  const [actionSheetPosition, setActionSheetPosition] = useState<{ x: number; y: number } | null>(null);
  const [isAyahCopied, setIsAyahCopied] = useState(false);
  const [copiedAyahId, setCopiedAyahId] = useState<string | null>(null);
  const [selectedTafsirAyah, setSelectedTafsirAyah] = useState<any>(null);
  const [isTafsirModalOpen, setIsTafsirModalOpen] = useState(false);
  const [tafsirText, setTafsirText] = useState('');
  const [isTafsirLoading, setIsTafsirLoading] = useState(false);

  const handleCopyAyah = (text: string, id: string) => {
    try {
      navigator.clipboard.writeText(text);
      setIsAyahCopied(true);
      setCopiedAyahId(id);
      setTimeout(() => {
        setIsAyahCopied(false);
        setCopiedAyahId(null);
      }, 2000);
    } catch { }
  };

  const handleShareAyah = (text: string, surahName?: string, ayahNum?: number) => {
    const msg = `﴿${text}﴾ [سورة ${surahName || ''} : ${ayahNum || ''}]`;
    if (navigator.share) {
      navigator.share({ text: msg }).catch(() => { });
    } else {
      navigator.clipboard.writeText(msg).catch(() => { });
    }
  };

  const handleAyahClick = (ayah: any, e: React.MouseEvent) => {
    setSelectedActionAyah(ayah);
    setActionSheetPosition({ x: e.clientX, y: e.clientY });
  };

  const handleAyahLongPress = (ayah: any, e: any) => {
    setSelectedActionAyah(ayah);
    setActionSheetPosition({ x: e.clientX || 0, y: e.clientY || 0 });
  };

  const currentSurahStartPage = surahStartPages[selectedSurahId || 1] || 1;
  const currentJuzStartPage = juzStartPages[selectedJuz || 1] || 1;

  const handleDirectPageSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const p = parseInt(pageInput);
    if (!isNaN(p) && p >= 1 && p <= 604) {
      setCurrentPage(p);
    }
  };

  const handleBuyCosmetic = (id: string, cost: number) => {
    if (totalPoints >= cost && !ownedCosmetics.includes(id)) {
      setTotalPoints(p => p - cost);
      setOwnedCosmetics(prev => {
        const next = [...prev, id];
        localStorage.setItem('quran_owned_cosmetics', JSON.stringify(next));
        return next;
      });
      localStorage.setItem('quran_total_points', (totalPoints - cost).toString());
      toast.success('تم الشراء بنجاح!');
    }
  };

  const handleEquipNameColor = (color: string | null) => {
    setEquippedNameColor(color);
    if (color) localStorage.setItem('quran_equipped_name_color', color);
    else localStorage.removeItem('quran_equipped_name_color');
  };

  const handleEquipTitle = (title: string | null) => {
    setEquippedTitle(title);
    if (title) localStorage.setItem('quran_equipped_title', title);
    else localStorage.removeItem('quran_equipped_title');
  };

  const handleEquipEffect = (effect: string | null) => {
    setEquippedEffect(effect);
    if (effect) localStorage.setItem('quran_equipped_effect', effect);
    else localStorage.removeItem('quran_equipped_effect');
  };

  const handleSelectChallenge = (c: any, idx: number) => {
    setCurrentChallengeIndex(idx);
    setSessionCorrect(0);
    setSessionScore(0);
    setSessionWrong(0);
    setSessionMistakes([]);
    setView('challenge');
  };

  const handleSelectCategory = (cat: 'seerah' | 'general') => {
    setSelectedCategory(cat);
    setView('islamic_quiz');
  };

  const handleStartSpeedModeSelection = () => {
    handleStartSpeedChallenge();
  };

  const handleOpenLibrary = () => setView('library');
  const handleOpenSettings = () => setView('settings');
  const handleStartDailyChallenge = () => handleStartDaily();

  const handleResumeIncompleteChallenge = () => {
    if (incompleteChallenge) {
      setCurrentChallengeIndex(incompleteChallenge.index);
      setChallengeMode(incompleteChallenge.mode);
      setView('challenge');
    }
  };

  const handleDismissIncompleteChallenge = () => {
    setIncompleteChallenge(null);
    localStorage.removeItem('quran_incomplete_challenge');
  };

  const isOccasionToday = nearestOccasion?.daysRemaining === 0;
  const occasionsInfo = upcomingOccasions;
  const reconnectSecondsLeft = 3;
  const handleForceReconnect = () => window.location.reload();

  /**
   * Saves the player's preset picture (null removes it). saved:false = the server does not keep
   * pictures yet (09 SQL not run): nothing changes.
   */
  const savePlayerAvatar = useCallback(async (next: string | null): Promise<{ ok: boolean; saved?: boolean; error?: string }> => {
    if (next !== null && !isValidAvatarId(next)) return { ok: false, error: 'هذه الصورة غير متاحة' };
    try {
      const res = await fetch('/api/player-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set-avatar',
          avatarId: next,
          currentUsername: playerUsername || undefined,
          name: playerUsername ? undefined : playerName || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      // Only the server's own 400 message is shown; anything else gets a fixed text.
      if (!res.ok) return { ok: false, error: res.status === 400 && typeof data?.error === 'string' ? data.error : 'تعذّر حفظ الصورة، حاول لاحقاً.' };
      const saved = data?.saved !== false;
      if (saved) applyAvatarId(next);
      return { ok: true, saved };
    } catch {
      return { ok: false, error: 'حدث خطأ في الاتصال بالخادم، يرجى المحاولة لاحقاً.' };
    }
  }, [playerUsername, playerName, applyAvatarId]);

  const value = {
    avatarId, savePlayerAvatar,
    // Navigation & Views
    view, setView,
    showSettings, setShowSettings,

    // Challenges & Quiz
    challenges, setChallenges,
    allChallenges, setAllChallenges,
    completionChallenges, setCompletionChallenges: setDbCompletionChallenges, setDbCompletionChallenges,
    currentChallengeIndex, setCurrentChallengeIndex,
    currentChallenge,
    matchedIds, setMatchedIds,
    wordStates, setWordStates,
    score, setScore,
    bestScores, setBestScores,
    difficulty, setDifficulty,
    handleDifficultyChange,
    isSpeedMode, setIsSpeedMode,
    speedTimeLeft, setSpeedTimeLeft,
    speedQuestionTime: speedTimeLeft, setSpeedQuestionTime: setSpeedTimeLeft,
    speedTargetVersesCount: targetVerses.length, setSpeedTargetVersesCount: () => { },
    speedTotalTimeSpent, setSpeedTotalTimeSpent,
    isSpeedGameOver, setIsSpeedGameOver,
    handleStartSpeedChallenge,
    dailyCompleted,
    dailyStreak: streak, setDailyStreak: setStreak,
    timeLeft, setTimeLeft,
    challengeMode, setChallengeMode,
    dailyChallengeOffset, setDailyChallengeOffset, shownQuestions, stayOnDailyDone,
    handleStartDaily,
    handleStartDailyChallenge,
    incrementStreak,
    incompleteChallenge, setIncompleteChallenge,
    completedChallengeIds, setCompletedChallengeIds,
    allTargetVerses, setAllTargetVerses,
    KEYWORD,
    targetVerses,
    isComplete,
    width, height,
    listening: isListening, isListening, speechError: '',
    startListening, stopListening, resetTranscript,
    matchedKeywords,
    keywordWordCount,
    handlePromptNextChallenge, confirmNextChallenge,
    handleSkip, handleBackToHome, confirmExitToHome,
    saveScore,

    // Skills Mode
    skillsType, setSkillsType,
    skillsQuestionCount: selectedSkillCount, setSkillsQuestionCount: setSelectedSkillCount,
    selectedSkillCount, setSelectedSkillCount,
    selectedSkillJuzs, setSelectedSkillJuzs,
    selectedSkillSurahs, setSelectedSkillSurahs,
    skillsScopeMode, setSkillsScopeMode,
    skillSurahSearch, setSkillSurahSearch,
    isJuzMenuOpen, setIsJuzMenuOpen,
    isSurahMenuOpen, setIsSurahMenuOpen,
    sessionCorrect, setSessionCorrect,
    sessionScore, setSessionScore,
    sessionWrong, setSessionWrong,
    sessionMistakes, setSessionMistakes,
    showMistakes, setShowMistakes,
    sessionCurrentIndex, setSessionCurrentIndex,
    skillsOptions, setSkillsOptions,
    selectedOption, setSelectedOption,
    skillsFeedback, setSkillsFeedback,
    hasAnsweredCurrentQuestion, setHasAnsweredCurrentQuestion,
    surahInputs, setSurahInputs,
    surahBonusInput, setSurahBonusInput,
    hasBonusField,
    handleSurahBonusInputChange,
    handleSurahInputChange,
    handleSurahInputChangeBonus,
    handleSurahInputChangeSingle,
    discoveredBonusSurahs, setDiscoveredBonusSurahs,
    surahFeedbackData, setSurahFeedbackData,
    handleOptionSelect,
    skillsCorrectAnswer,
    handleAnswerOption: handleOptionSelect,
    handleConfirmAnswer, handleConfirmAnswerWithOption,
    handleSubmitSurah, generateOptions,
    handleStartSkillsSession,
    handleSelectChallenge,
    handleResumeIncompleteChallenge,
    handleDismissIncompleteChallenge,
    handleSelectCategory,
    handleStartSpeedModeSelection,
    handleOpenLibrary,
    handleOpenSettings,
    handlePlayAgainSameRoom: () => {
      if (room?.id) {
        handleJoinV1(room.id);
      } else {
        setView('home');
      }
    },

    // Power-ups
    powerups, setPowerups,
    buyPowerup,
    isPurchasingPowerup,
    freezeTimeCount, setFreezeTimeCount,
    deleteTwoCount, setDeleteTwoCount,
    isFreezeActive, setIsFreezeActive,
    isPowerUpUsedThisQuestion, setIsPowerUpUsedThisQuestion,
    eliminatedOptionIndices, setEliminatedOptionIndices,
    handleExecuteFreezeTime,
    handleExecuteDeleteTwo,

    // Rooms & Multiplayer (v1)
    room, setRoom,
    roomRef,
    roomError: v1Error, setRoomError: setV1Error,
    roomLoading: isRoomLoading, setRoomLoading: setIsRoomLoading,
    isCreatingRoom, setIsCreatingRoom,
    isJoiningRoom, setIsJoiningRoom,
    v1RoomName, setV1RoomName,
    v1IsPrivate, setV1IsPrivate,
    v1RoomPassword, setV1RoomPassword,
    v1GameModes, setV1GameModes,
    roomScopeMode, setRoomScopeMode,
    roomSelectedJuzs, setRoomSelectedJuzs,
    roomSelectedSurahs, setRoomSelectedSurahs,
    roomSurahSearch, setRoomSurahSearch,
    roomSettings, setRoomSettings,
    availableSkillCounts, setAvailableSkillCounts,
    skillQuestionCounts, setSkillQuestionCounts,
    whoAmIQuestionCount, setWhoAmIQuestionCount,
    whoAmICategory, setWhoAmICategory,
    whoAmIAvailableCategories, setWhoAmIAvailableCategories,
    selectedWhoAmICategories, setSelectedWhoAmICategories,
    whoAmICategoryCounts, setWhoAmICategoryCounts,
    totalConfiguredQuestions,
    islamicRoomCategories, setIslamicRoomCategories,
    islamicRoomLevels, setIslamicRoomLevels,
    islamicRoomTopics, setIslamicRoomTopics,
    islamicTopicQuestionCounts, setIslamicTopicQuestionCounts,
    setShowIslamicConfigModal: setShowIslamicConfigModal,
    showIslamicConfigModal,
    showIslamicRoomConfigModal: showIslamicConfigModal, setShowIslamicRoomConfigModal: setShowIslamicConfigModal,
    hasCountValidationErrors,
    v1Timer, setV1Timer,
    v1TimePerQuestion, setV1TimePerQuestion,
    v1TransitionMode, setV1TransitionMode,
    handleCreateV1,
    prefillRoomSettingsForEdit,
    handleUpdateRoomSettings,
    isSavingRoomSettings,
    fetchAvailableSkillCounts,
    handleStartRoomV1,
    handleStartRoom: handleStartRoomV1,
    v1IsStartingRoom,
    handleCancelRoomByHost,
    confirmCancelRoomByHost,
    isCancelRoomModalOpen,
    setIsCancelRoomModalOpen,
    showDeleteModal: isCancelRoomModalOpen,
    setShowDeleteModal: setIsCancelRoomModalOpen,
    isRoomLeader,
    isRoomActionLoading,
    availableRooms, setAvailableRooms,
    rooms: availableRooms, setRooms: setAvailableRooms,
    updateRoomInList,
    isLoadingRooms, setIsLoadingRooms,
    isPullRefreshing, setIsPullRefreshing,
    fetchAvailableRooms,
    // Used by App.tsx (admin "back to home") and AppRouter (retry button).
    fetchChallenges,
    fetchCompletionChallenges,
    handleJoinV1,
    privateRoomModal, setPrivateRoomModal,
    // Room Presence: Set of IDs (player id/name/username) currently online in the active game room
    roomPresenceOnlineIds,
    handleRoomTimeout,
    resetQuestionUIState,
    moveToNextQuestion,
    syncGroupProgress,
    handleLeaveRoom: () => {
      setRoom(null);
      setActiveRunningRoom(null);
      setIncomingRoomInvite(null);
      setIsResignModalOpen(false);
      setPrivateRoomModal({
        isOpen: false,
        room: null,
        password: '',
        error: undefined
      });
      setIsFriendsModalOpen(false);
      setView('home');
    },
    handleWithdraw,
    handleResignGroupChallenge: handleWithdraw,
    handleResignMultiplayer: handleWithdraw,
    handleResign: handleWithdraw,
    isResignModalOpen, setIsResignModalOpen,
    isReconnecting, reconnectSecondsLeft, handleForceReconnect,
    toastMessage,
    setToastMessage,
    toast,

    // Leaderboard & Player Profile
    leaderboard, setLeaderboard,
    isSyncing, setIsSyncing,
    totalUsersCount, setTotalUsersCount,
    userLeaderboardRank, setUserLeaderboardRank,
    playerId, setPlayerId,
    playerName, setPlayerName,
    playerUsername, setPlayerUsername,
    cups, setCups,
    totalPoints, setTotalPoints,
    addPoint,
    streak, setStreak,
    streakInfo,
    lastPlayedDate,
    motivationalQuote, setMotivationalQuote,
    isStreakModalOpen, setIsStreakModalOpen, handleRestoreStreak,
    userAchievement,
    achievementStyles,
    isElite,
    safeAchievement,
    currentStyle,
    equippedNameColor, setEquippedNameColor,
    equippedTitle, setEquippedTitle,
    equippedEffect, setEquippedEffect,
    userCosmetics: ownedCosmetics, setUserCosmetics: setOwnedCosmetics,
    ownedCosmetics, setOwnedCosmetics,
    activeFrame, setActiveFrame,
    isNameDecorated, setIsNameDecorated,
    showProfileDecoration, setShowProfileDecoration,
    userCertificates, setUserCertificates,
    equippedBadge: activeFrame, setEquippedBadge: setActiveFrame,
    syncLeaderboard,
    getActiveAchievement,
    showCosmeticStore, setShowCosmeticStore,
    handleBuyCosmetic, handleEquipNameColor, handleEquipTitle, handleEquipEffect,

    // Auth
    playerAuthMode, setPlayerAuthMode,
    nameInput, setNameInput,
    usernameInput, setUsernameInput,
    passwordInput, setPasswordInput,
    authNameInput: nameInput, setAuthNameInput: setNameInput,
    authUsernameInput: usernameInput, setAuthUsernameInput: setUsernameInput,
    authPasswordInput: passwordInput, setAuthPasswordInput: setPasswordInput,
    isRegistering, setIsRegistering,
    isAuthSubmitting: isRegistering, setIsAuthSubmitting: setIsRegistering,
    registrationError, setRegistrationError,
    loginRetryUntil, setLoginRetryUntil,
    requiredPasswordChange, submitRequiredPassword, cancelRequiredPassword,
    pendingDeletionRestore,
    confirmRestoreAccount,
    cancelRestoreAccount,
    hasAgreedToPrivacy, setHasAgreedToPrivacy,
    handlePlayerAuth,
    handlePlayerAuthSubmit: handlePlayerAuth,
    handlePlayerLogout,
    signOut: handlePlayerLogout,
    handleDeletePlayerAccount,

    // Library & Mushaf
    selectedAyah, setSelectedAyah,
    activeListTab, setActiveListTab,
    activeLibraryTab: activeListTab, setActiveLibraryTab: setActiveListTab,
    searchQuery, setSearchQuery,
    adhkarSearchQuery, setAdhkarSearchQuery,
    isSearchSubmitted, setIsSearchSubmitted,
    selectedSurahId, setSelectedSurahId,
    selectedSurah: selectedSurahId, setSelectedSurah: setSelectedSurahId,
    selectedJuz, setSelectedJuz,
    currentPage, setCurrentPage,
    pageInput, setPageInput,
    isMushafFullscreen, setIsMushafFullscreen, enterMushafFullscreen, exitMushafFullscreen,
    isPageModeActive, setIsPageModeActive,
    isMushafFeaturesModalOpen, setIsMushafFeaturesModalOpen,
    openWird,
    mushafZoomScale, setMushafZoomScale,
    pageTurnDirection, setPageTurnDirection,
    filteredSurahsList,
    currentSurahStartPage,
    currentJuzStartPage,
    handleDirectPageSubmit,
    handleAyahClick,
    handleAyahLongPress,
    handlePullToRefresh,
    searchResults,
    juzVerses,
    pageVerses,
    currentSurahName,
    selectedHadith, setSelectedHadith,
    selectedDhikrCategory: selectedAdhkarCategoryId, setSelectedDhikrCategory: setSelectedAdhkarCategoryId,
    selectedAdhkarCategoryId, setSelectedAdhkarCategoryId,
    adhkarProgress, setAdhkarProgress,
    librarySettings, setLibrarySettings,
    canInstallPwa: Boolean(deferredInstallPrompt),
    isPwaInstalled,
    handleInstallPwa,
    isLibrarySettingsOpen: isSettingsOpen, setIsLibrarySettingsOpen: setIsSettingsOpen,
    isSettingsOpen, setIsSettingsOpen,
    router,
    navigateToRoute: router.push,

    // Modals & Overlays
    showAboutModal, setShowAboutModal,
    activeWhatsNewAlbum, setActiveWhatsNewAlbum,
    isWhatsNewOpen, setIsWhatsNewOpen,
    openWhatsNewModal, closeWhatsNewModal,
    showPrivacyModal, setShowPrivacyModal,
    privacyModalInitialTab, setPrivacyModalInitialTab,
    openPrivacyModal,
    showDownloadModal, setShowDownloadModal,
    showTesterModal: showGooglePlayModal, setShowTesterModal: setShowGooglePlayModal,
    showGooglePlayModal, setShowGooglePlayModal,
    showStreakModal: isStreakModalOpen, setShowStreakModal: setIsStreakModalOpen,
    isOccasionsModalOpen, setIsOccasionsModalOpen,
    showIslamicOccasionsModal: isOccasionsModalOpen, setShowIslamicOccasionsModal: setIsOccasionsModalOpen,
    selectedOccasionId, setSelectedOccasionId, openOccasionById,
    upcomingOccasions, occasionsInfo: upcomingOccasions,
    nearestOccasion, isOccasionToday,
    hijriDate, setHijriDate,
    selectedActionAyah, setSelectedActionAyah,
    actionSheetPosition, setActionSheetPosition,
    isAyahCopied, setIsAyahCopied,
    copiedAyahId, setCopiedAyahId,
    handleCopyAyah, handleShareAyah, handleOpenTafsir,
    selectedTafsirAyah, setSelectedTafsirAyah,
    isTafsirModalOpen, setIsTafsirModalOpen,
    showTafsirModal: isTafsirModalOpen, setShowTafsirModal: setIsTafsirModalOpen,
    tafsirText, setTafsirText,
    isTafsirLoading, setIsTafsirLoading,
    isExitModalOpen, setIsExitModalOpen,
    isNextChallengeModalOpen, setIsNextChallengeModalOpen,
    isIncompleteModalOpen: !!incompleteChallenge,
    setIsIncompleteModalOpen: (open: boolean) => { if (!open) setIncompleteChallenge(null); },
    showCertificate,
    setShowCertificate,
    showCertificateModal: showCertificate,
    setShowCertificateModal: setShowCertificate,
    selectedCategory,
    setSelectedCategory,
    certificateCategory: selectedCategory,
    certificateLevel: 'ممتاز',
    showPrivateRoomModal: privateRoomModal.isOpen,
    setShowPrivateRoomModal: (open: boolean) => setPrivateRoomModal(prev => ({ ...prev, isOpen: open })),
    privateRoomPinInput: privateRoomModal.password,
    setPrivateRoomPinInput: (pwd: string) => setPrivateRoomModal(prev => ({ ...prev, password: pwd })),
    handlePrivateRoomSubmit: () => { if (privateRoomModal.room) handleJoinV1(privateRoomModal.room.id, privateRoomModal.password); },
    privateRoomError: privateRoomModal.error,
    isPrivateSubmitting: isJoiningRoom,

    // Daily Mystery Gift
    dailyGift,
    revealDailyGift,
    completeDailyChestChallenge,
    recordDailyChestRetry,
    incrementDailyGiftReadingTime,
    recordDailyGiftRoomMatch,
    claimDailyGiftReward,

    // Google Play Tester state
    testerEmail, setTesterEmail,
    testerStatus, setTesterStatus,
    testerMessage, setTesterMessage,
    internalTestLink, setInternalTestLink,
    isCheckingSavedStatus,
    handleRegisterTester,
    handleResetTesterForm,
    isNativeApp,
    handleShareApp,
    shareCopied,
    availableCategories: islamicCategoriesList,

    // Admin & System
    systemSettings, setSystemSettings,
    fetchSettings,
    challengesLoading, setChallengesLoading,
    challengesError, setChallengesError,
    adminToken, setAdminToken,
    blockedPlayers, setBlockedPlayers, refreshBlockedPlayers,
    adminRole, setAdminRole,
    isSuperAdmin, setIsSuperAdmin,
    adminUsername, setAdminUsername,
    adminName, setAdminName,
    adminId, setAdminId,
    canManageUsers, setCanManageUsers,
    handleAdminLogin, handleAdminLogout,
    playerAdminStatus, refreshPlayerAdminStatus, clearAdminSession,

    // Friends, Profile & Live Invites
    uniquePlayerId, setUniquePlayerId,
    isFriendsModalOpen, setIsFriendsModalOpen,
    pendingFriendRequestsCount, setPendingFriendRequestsCount,
    selectedProfilePlayer, setSelectedProfilePlayer,
    incomingRoomInvite, setIncomingRoomInvite,
    inviteData: incomingRoomInvite, setInviteData: setIncomingRoomInvite,
    isInviteModalOpen: Boolean(incomingRoomInvite), setIsInviteModalOpen: (open: boolean) => {
      if (!open) setIncomingRoomInvite(null);
    },
    handleAcceptRoomInvite,
    handleDeclineRoomInvite,
    handleOpenPlayerProfile,
    handleClosePlayerProfile,
    refreshUserProfile,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
    </AppContext.Provider>
  );
};
