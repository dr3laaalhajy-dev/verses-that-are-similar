"use client";

import { DELETION_DELAY_NOTE } from '../../lib/deletionTimeLeft';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useApp, toast } from '../../contexts/AppContext';
import { clearPlayerSession, logoutPlayerSession, savePlayerSession } from '../../lib/playerSession';
import { loginDeviceField } from '../../lib/loginDevice';
import { clearLocalStorageKeepingLoginDevice } from '../../lib/loginDevice';
import {
  User,
  AtSign,
  Lock,
  KeyRound,
  Eye,
  EyeOff,
  Star,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Award,
  Check,
  X,
  Smartphone,
  Download,
  Trash2,
  Gem,
  Share2,
  Loader2,
  LogOut,
  RotateCcw
} from 'lucide-react';
import {
  APP_RATING_NOTE_MAX,
  submitAppRating,
} from '../../lib/appRating';
import {
  applyAppRating,
  copyTextToClipboard,
  DEFAULT_USER_PREFERENCES,
  normalizeUserPreferences,
  RATING_LABELS,
  shouldAcceptIncomingInvite,
  shouldBroadcastPresence,
  shouldShowDailyAyah,
  shouldSendAdhkarNotifications,
  shouldSendFriendNotifications,
  shouldSendOccasionsNotifications,
  shouldSendStreakNotifications,
  type FontSizeOption,
  type UserPreferences,
} from '../../lib/userPreferences';
import { chatOffered, chatStore, useChat } from '../../lib/chatStore';
import { usePresenceMode } from '../../lib/presenceStore';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import { router } from '../../services/router';
import { supabase } from '../../services/supabase';
import { clearLocalStreak } from '../../utils/streakManager';
import { AchievementsMilestoneTracker } from '../AchievementsMilestoneTracker';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { AvatarPicker } from './AvatarPicker';
import { GuideModal } from '../guide/GuideModal';
import { findGuideTopic } from '../../content/guide';
import { AdminAccessScreen, type AdminSignIn } from './AdminAccessScreen';
import BlockedPlayersPage from './BlockedPlayersPage';
import MyReportsPage from './MyReportsPage';
import { fetchMyReports } from '../../lib/playerBlocks';
import { helpStore } from '../../lib/helpStore';
import { supportStore, useSupport } from '../../lib/supportStore';
import { adminPageAsked, adminPageOpened, onAdminPageAsked } from '../../lib/adminSection';
import { FontSettingsPage } from './FontSettingsPage';
import { adminRowSubtitle, canUseSavedAdminToken, readTokenClaims } from '../../lib/adminAccess';
import {
  SettingsMenu,
  SettingsSubPage,
  NotificationsSettingsPage,
  SETTINGS_IPHONE_PUSH_HINT,
  SETTINGS_PUSH_OFF_HINT,
  type SettingsPageId
} from './SettingsMenu';
import { setAddress, useBackLayer } from '../../lib/backLayers';
import { useAskedPart } from '../../lib/askedPart';
import { settingsAddress } from '../../lib/settingsPage';
import { myReportUrl } from '../../../api/_lib/reportReplyRules';

interface SettingsViewProps {
  playerName: string | null;
  playerUsername: string | null;
  totalPoints: number;
  cups: number;
  activeFrame: string | null;
  showProfileDecoration: boolean;
  setShowProfileDecoration: (val: boolean) => void;
  userCertificates: { category: string; date: string; name: string }[];
  onOpenCertificate: (category: 'seerah' | 'general') => void;
  onActivateFrameAndCertificate: (category: 'seerah' | 'general') => void;
  onSelectFrame?: (frame: 'seerah' | 'general' | null) => void;
  onLogout: () => void;
  onBackToHome: () => void;
  onUpdatePlayer: (name: string, username: string) => void;
  onStartQuizCategory?: (category: 'seerah' | 'general') => void;
  onOpenDownloadApp?: () => void;
  onOpenPrivacyPolicy?: (tab?: 'privacy' | 'terms') => void;
  onOpenAdminPanel?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  playerName,
  playerUsername,
  totalPoints,
  cups,
  activeFrame,
  showProfileDecoration,
  setShowProfileDecoration,
  userCertificates,
  onOpenCertificate,
  onActivateFrameAndCertificate,
  onSelectFrame,
  onLogout,
  onBackToHome,
  onUpdatePlayer,
  onStartQuizCategory,
  onOpenDownloadApp,
  onOpenPrivacyPolicy,
  onOpenAdminPanel
}) => {
  const app = useApp();
  const {
    permission: pushPermission,
    notificationsEnabled,
    requestPermissionAndRegister: requestPushPermission,
    disableNotifications: disablePushNotifications,
    isLoading: isPushLoading,
  } = usePushNotifications(
    app?.playerId
      ? String(app.playerId)
      : (typeof window !== 'undefined' ? localStorage.getItem('quran_player_id') : null)
  );

  const handleLogoutClick = () => {
    setShowLogoutConfirmModal(true);
  };

  const executeLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    // 0. Revoke this device's session on the server; the local token is cleared even if this fails.
    await logoutPlayerSession();

    // 1. عزل عملية الخروج تماماً (Safe Execution)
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

    // 3. إعادة توجيه قوية لتفريغ الكاش (Hard Redirect & Full Page Reload)
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  };

  useEffect(() => {
    let cancelled = false;
    fetch('/api/settings?target=whats-new', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && 'activeAlbum' in data) {
          app?.setActiveWhatsNewAlbum?.(data.activeAlbum || null);
        }
      })
      .catch(() => {
        // Silent fallback: keep existing activeWhatsNewAlbum state
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenWhatsNew = async () => {
    if (app?.activeWhatsNewAlbum?.slides?.length) {
      app?.openWhatsNewModal?.();
      return;
    }
    try {
      const res = await fetch('/api/settings?target=whats-new', { cache: 'no-store' });
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (data?.activeAlbum?.slides?.length) {
        app?.setActiveWhatsNewAlbum?.(data.activeAlbum);
        app?.openWhatsNewModal?.();
        return;
      }
    } catch {
      // Fall through to info toast
    }
    toast.info('لا توجد تحديثات جديدة منشورة حالياً');
  };

  // "لوحة الإدارة": straight to the dashboard with this player's own unexpired admin token,
  // otherwise the PIN / activation page.
  const openAdminDashboard = () => {
    router.push('/admin');
    app.setView('admin');
  };

  const handleAdminAccessClick = () => {
    const saved = app.adminToken || localStorage.getItem('quran_admin_token');
    if (canUseSavedAdminToken(saved, app.playerId)) {
      openAdminDashboard();
      return;
    }
    openPage('admin');
  };

  const handleAdminSignedIn = (result: AdminSignIn) => {
    const claims = readTokenClaims(result.token);
    app.handleAdminLogin(
      result.token,
      false,
      result.role,
      undefined,
      claims?.adminId != null ? Number(claims.adminId) : undefined,
      playerName || undefined,
      result.canManageUsers,
      result.canAddAdmins
    );
    setPage('main');
    openAdminDashboard();
  };

  // 1. Profile State
  const [nameInput, setNameInput] = useState(playerName || '');
  const [usernameInput, setUsernameInput] = useState(playerUsername ? playerUsername.replace(/^@+/, '') : '');
  const [isUpdatingProfile, setIsUpdatingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // "دليل متين" window
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  /** One topic of the guide, when an address asked for it. */
  const [guideTopic, setGuideTopic] = useState<string | undefined>(undefined);

  // Owner Account Detection (alaa)
  const isOwner = useMemo(() => {
    const cleanU = (playerUsername || '').toLowerCase().trim().replace(/^@+/, '');
    const cleanN = (playerName || '').toLowerCase().trim();
    const cleanInputU = usernameInput.toLowerCase().trim().replace(/^@+/, '');
    const cleanInputN = nameInput.toLowerCase().trim();
    return (
      cleanU === 'alaa' ||
      cleanN === 'alaa' ||
      cleanN.includes('علاء') ||
      cleanU.includes('alaa') ||
      cleanInputU === 'alaa' ||
      cleanInputN === 'alaa' ||
      cleanInputN.includes('علاء') ||
      localStorage.getItem('quran_is_owner') === 'true'
    );
  }, [playerUsername, playerName, usernameInput, nameInput]);

  // Frame Unlocked Checks
  const isSeerahUnlocked = useMemo(() => {
    if (isOwner) return true;
    if (userCertificates.some(c => c.category === 'seerah')) return true;
    try {
      const p = JSON.parse(localStorage.getItem('quran_quiz_progress_seerah') || '{}');
      return Boolean(p.easy >= 3 || p.hard >= 3);
    } catch {
      return false;
    }
  }, [isOwner, userCertificates]);

  const isGeneralUnlocked = useMemo(() => {
    if (isOwner) return true;
    if (userCertificates.some(c => c.category === 'general')) return true;
    try {
      const p = JSON.parse(localStorage.getItem('quran_quiz_progress_general') || '{}');
      return Boolean(p.easy >= 5 || p.hard >= 5);
    } catch {
      return false;
    }
  }, [isOwner, userCertificates]);

  // 30-Day Username Change Confirmation Modal
  const [showUsernameConfirmModal, setShowUsernameConfirmModal] = useState(false);

  // Check 30-day restriction from local storage or server
  const usernameLastChangedAt = localStorage.getItem('quran_username_changed_at');
  const daysRemainingForUsernameChange = useMemo(() => {
    if (!usernameLastChangedAt) return 0;
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const elapsed = Date.now() - new Date(usernameLastChangedAt).getTime();
    if (elapsed < thirtyDaysMs) {
      return Math.ceil((thirtyDaysMs - elapsed) / (1000 * 60 * 60 * 24));
    }
    return 0;
  }, [usernameLastChangedAt]);

  // 2. Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [isChangingPass, setIsChangingPass] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Delete Account & Logout Confirmation State
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [deletePasswordInput, setDeletePasswordInput] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [showDeletePass, setShowDeletePass] = useState(false);
  const [showLogoutConfirmModal, setShowLogoutConfirmModal] = useState(false);
  const presenceMode = usePresenceMode();
  const chat = useChat();
  const [showOfflineConfirmModal, setShowOfflineConfirmModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Preferences, one-tap copy, install & rate modals
  const [copiedUniqueId, setCopiedUniqueId] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [showRateModal, setShowRateModal] = useState(false);
  const prefs = normalizeUserPreferences(app.librarySettings);
  const [ratingInput, setRatingInput] = useState<number>(0);
  const [ratingNote, setRatingNote] = useState<string>('');
  const [isEditingRating, setIsEditingRating] = useState<boolean>(true);
  const [isSubmittingRating, setIsSubmittingRating] = useState<boolean>(false);
  const [ratingError, setRatingError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Body & root scroll lock + Escape dismissal when confirmation modals are open
  useEffect(() => {
    const anyModalOpen =
      showUsernameConfirmModal ||
      showDeleteAccountModal ||
      showLogoutConfirmModal ||
      showOfflineConfirmModal ||
      showInstallModal ||
      showRateModal;
    if (anyModalOpen) {
      document.documentElement.classList.add('overflow-hidden');
      document.body.classList.add('overflow-hidden');
    } else {
      document.documentElement.classList.remove('overflow-hidden');
      document.body.classList.remove('overflow-hidden');
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showRateModal) setShowRateModal(false);
      else if (showInstallModal) setShowInstallModal(false);
      else if (showOfflineConfirmModal) setShowOfflineConfirmModal(false);
      else if (showLogoutConfirmModal && !isLoggingOut) setShowLogoutConfirmModal(false);
      else if (showDeleteAccountModal && !isDeletingAccount) setShowDeleteAccountModal(false);
      else if (showUsernameConfirmModal && !isUpdatingProfile) setShowUsernameConfirmModal(false);
    };
    if (anyModalOpen) {
      window.addEventListener('keydown', onKeyDown);
    }
    return () => {
      document.documentElement.classList.remove('overflow-hidden');
      document.body.classList.remove('overflow-hidden');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    showUsernameConfirmModal,
    showDeleteAccountModal,
    showLogoutConfirmModal,
    showOfflineConfirmModal,
    showInstallModal,
    showRateModal,
    isLoggingOut,
    isDeletingAccount,
    isUpdatingProfile,
  ]);

  // Handle Profile Update Submission
  const handleSaveProfileClick = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);

    const cleanNew = usernameInput.trim().replace(/^@+/, '');
    const cleanOld = (playerUsername || '').trim().replace(/^@+/, '');

    // If username is changing, check 30 days restriction
    if (cleanNew !== cleanOld) {
      if (daysRemainingForUsernameChange > 0) {
        setProfileMsg({
          type: 'error',
          text: `لا يمكنك تغيير اسم المستخدم إلا بعد مرور 30 يوماً من آخر تغيير (متبقي ${daysRemainingForUsernameChange} يوم).`
        });
        return;
      }
      // Trigger confirmation modal
      setShowUsernameConfirmModal(true);
      return;
    }

    // If only name is changing
    executeProfileUpdate();
  };

  const executeProfileUpdate = async () => {
    setIsUpdatingProfile(true);
    setProfileMsg(null);
    setShowUsernameConfirmModal(false);

    const cleanNew = usernameInput.trim().replace(/^@+/, '');
    const cleanOld = (playerUsername || '').trim().replace(/^@+/, '');
    const isUsernameChanging = cleanNew !== cleanOld;

    try {
      const res = await fetch('/api/player-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update-profile',
          currentUsername: playerUsername,
          currentName: playerName,
          name: nameInput.trim(),
          username: cleanNew
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setProfileMsg({ type: 'error', text: data.error || 'فشل تحديث البيانات' });
        setIsUpdatingProfile(false);
        return;
      }

      // Update parent and localStorage
      onUpdatePlayer(nameInput.trim(), cleanNew);
      if (isUsernameChanging) {
        localStorage.setItem('quran_username_changed_at', new Date().toISOString());
      }

      setProfileMsg({ type: 'success', text: 'تم تحديث بيانات الحساب بنجاح!' });
      setTimeout(() => setProfileMsg(null), 4000);
    } catch {
      setProfileMsg({ type: 'error', text: 'حدث خطأ في الاتصال بالخادم، يرجى المحاولة لاحقاً.' });
    } finally {
      setIsUpdatingProfile(false);
    }
  };

  // Handle Password Change Submission
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);

    if (!currentPassword.trim()) {
      setPasswordMsg({ type: 'error', text: 'يرجى إدخال كلمة المرور الحالية.' });
      return;
    }
    if (!newPassword.trim() || newPassword.trim().length < 4) {
      setPasswordMsg({ type: 'error', text: 'كلمة المرور الجديدة يجب أن تتكون من 4 خانات على الأقل.' });
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      setPasswordMsg({ type: 'error', text: 'كلمة المرور الجديدة وتأكيدها غير متطابقين.' });
      return;
    }

    setIsChangingPass(true);

    try {
      const res = await fetch('/api/player-register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'change-password',
          username: playerUsername,
          name: playerName,
          currentPassword: currentPassword.trim(),
          newPassword: newPassword.trim(),
          ...loginDeviceField()
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setPasswordMsg({ type: 'error', text: data.error || 'فشل تغيير كلمة المرور' });
        setIsChangingPass(false);
        return;
      }

      // The server may issue a fresh session (other devices are signed out).
      savePlayerSession(data);

      setPasswordMsg({ type: 'success', text: 'تم تغيير كلمة المرور بنجاح!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setPasswordMsg(null), 4000);
    } catch {
      setPasswordMsg({ type: 'error', text: 'حدث خطأ أثناء تغيير كلمة المرور، يرجى المحاولة ثانية.' });
    } finally {
      setIsChangingPass(false);
    }
  };

  // Handle Delete Account Submission
  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteAccountError(null);

    const identifier = (playerUsername || playerName || app?.playerUsername || app?.playerName || '').trim();
    if (!identifier) {
      setDeleteAccountError('تعذر تحديد الحساب الحالي.');
      return;
    }

    if (!deletePasswordInput.trim()) {
      setDeleteAccountError('يرجى إدخال كلمة المرور لتأكيد حذف الحساب.');
      return;
    }

    setIsDeletingAccount(true);
    let deleteSuccessMessage = `تم جدولة حذف حسابك نهائياً بعد 3 أيام ما لم تسجل الدخول. ${DELETION_DELAY_NOTE}`;
    try {
      if (app?.handleDeletePlayerAccount) {
        await app.handleDeletePlayerAccount(deletePasswordInput.trim());
      } else {
        const deviceToken = localStorage.getItem('fcm_device_token');
        const res = await fetch('/api/player-register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'delete-account',
            username: identifier,
            password: deletePasswordInput.trim(),
            ...loginDeviceField(),
            // This device's push token, so the server removes it by exact match.
            ...(deviceToken ? { deviceToken } : {})
          })
        });

        const data = await res.json();
        if (!res.ok) {
          setDeleteAccountError(data.error || data.message || 'فشل حذف الحساب. يرجى التحقق من كلمة المرور.');
          setIsDeletingAccount(false);
          return;
        }
        if (data?.message) {
          deleteSuccessMessage = data.message;
        }

        // The server revoked every session of the deleted account.
        clearPlayerSession();
        localStorage.removeItem('fcm_device_token');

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
      }

      setShowDeleteAccountModal(false);
      toast.info(deleteSuccessMessage);

      if (typeof onLogout === 'function') {
        onLogout();
      } else if (app?.signOut) {
        app.signOut();
      } else if (typeof onBackToHome === 'function') {
        onBackToHome();
      } else {
        window.location.href = '/';
      }
    } catch (err: any) {
      console.error('Delete account error:', err);
      setDeleteAccountError(err.message || 'حدث خطأ في الاتصال بالخادم. يرجى التحقق من اتصالك بالإنترنت.');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  // Inner page shown inside the settings screen ('main' = the grouped list).
  const [page, setPage] = useState<SettingsPageId>('main');
  useBackLayer(page !== 'main', () => openPage('main'));
  // The report open inside "بلاغاتي", and how many times an address asked for one: each time the reports are read again
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [reportsAsked, setReportsAsked] = useState(0);
  const openReport = (id: string | null) => {
    setOpenReportId(id);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };
  useBackLayer(page === 'myReports' && openReportId !== null, () => openReport(null));
  useBackLayer(showUsernameConfirmModal, () => { if (isUpdatingProfile) return false; setShowUsernameConfirmModal(false); });
  useBackLayer(showOfflineConfirmModal, () => setShowOfflineConfirmModal(false));
  useBackLayer(showLogoutConfirmModal, () => { if (isLoggingOut) return false; setShowLogoutConfirmModal(false); });
  useBackLayer(showDeleteAccountModal, () => { if (isDeletingAccount) return false; setShowDeleteAccountModal(false); });
  useBackLayer(showInstallModal, () => setShowInstallModal(false));
  useBackLayer(showRateModal, () => setShowRateModal(false));
  const openPage = (next: SettingsPageId) => {
    setPage(next);
    setOpenReportId(null);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  };

  // Notifications switch: turns device notifications on/off cleanly inside the app.
  const [pushHint, setPushHint] = useState<string | null>(null);
  const isPushGranted = pushPermission === 'granted' && notificationsEnabled && prefs.notificationsEnabled !== false;
  const handleNotificationsToggle = async () => {
    if (isPushGranted) {
      await disablePushNotifications();
      updatePreference({ notificationsEnabled: false });
      setPushHint(SETTINGS_PUSH_OFF_HINT);
      toast.info('تم إيقاف الإشعارات وإلغاء تفعيلها على هذا الجهاز');
      return;
    }
    updatePreference({ notificationsEnabled: true });
    setPushHint(null);
    if (typeof window !== 'undefined' && window.AndroidBridge?.requestNotificationPermission) {
      window.AndroidBridge.requestNotificationPermission();
    } else {
      await requestPushPermission();
    }
  };

  const openDeleteAccountModal = () => {
    setDeletePasswordInput('');
    setDeleteAccountError(null);
    setShowDeleteAccountModal(true);
  };

  // Only a player the server reports as an admin sees "لوحة الإدارة" (asked again on opening).
  const adminStatus = app.playerAdminStatus;
  const hasAdminSession = adminStatus?.admin === true;
  const [pendingAdminPage, setPendingAdminPage] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return adminPageAsked() || new URLSearchParams(window.location.search).get('page') === 'admin';
  });
  useEffect(() => {
    app.refreshPlayerAdminStatus?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const support = useSupport();
  useEffect(() => supportStore.look(), [app?.playerId]);
  // The dot on "بلاغاتي": read once when the settings open; opening the page clears it.
  const [unreadReportReply, setUnreadReportReply] = useState(false);
  useEffect(() => {
    if (!app?.playerId) return;
    let alive = true;
    void fetchMyReports().then((items) => {
      if (alive && items) setUnreadReportReply(items.some((r) => r.unread));
    });
    return () => { alive = false; };
  }, [app?.playerId]);
  // The address says which page is open: it can be copied into a notification, and a reload stays on it
  useEffect(() => {
    const write = () => setAddress(page === 'myReports' && openReportId ? myReportUrl(openReportId) : settingsAddress(page), 'settings');
    write();
    // The button of the settings in the bottom bar writes "/settings" and leaves the page open
    const onNavigate = (e: Event) => { if ((e as CustomEvent).detail?.route === '/settings') write(); };
    window.addEventListener('app_navigate', onNavigate);
    return () => window.removeEventListener('app_navigate', onNavigate);
  }, [page, openReportId]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOpenSettingsPage = (e: Event) => {
      const targetPage = (e as CustomEvent<{ page?: SettingsPageId }>)?.detail?.page;
      if (targetPage === 'admin') {
        setPendingAdminPage(true);
        app.refreshPlayerAdminStatus?.();
      } else if (targetPage === 'myReports') {
        openPage('myReports');
      }
    };
    // A notification for the admins pressed while the settings are already open
    const stopListening = onAdminPageAsked(() => setPendingAdminPage(true));
    window.addEventListener('matin:open-settings-page', onOpenSettingsPage);
    return () => {
      window.removeEventListener('matin:open-settings-page', onOpenSettingsPage);
      stopListening();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (pendingAdminPage && hasAdminSession) {
      setPendingAdminPage(false);
      adminPageOpened();
      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('page') === 'admin') {
        router.replace('/settings');
      }
      handleAdminAccessClick();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAdminPage, hasAdminSession]);
  useEffect(() => {
    if (page === 'admin' && !hasAdminSession) setPage('main');
  }, [page, hasAdminSession]);
  // The page an address asked for (lib/settingsPage.ts)
  useAskedPart('settings', (asked) => {
    if (asked === 'guide' || asked.startsWith('guide:')) {
      setGuideTopic(findGuideTopic(asked.slice('guide:'.length))?.id);
      setIsGuideOpen(true);
    } else if (asked === 'whatsNew') void handleOpenWhatsNew();
    else if (asked === 'rate') handleOpenRateModal();
    else if (asked === 'install') setShowInstallModal(true);
    else if (asked === 'privacy' || asked === 'terms') onOpenPrivacyPolicy?.(asked);
    else if (asked.startsWith('myReports')) {
      openPage('myReports');
      setOpenReportId(asked.split(':')[1] ?? null);
      setReportsAsked((n) => n + 1);
    } else openPage(asked as SettingsPageId);
  });
  const uniquePlayerId = app?.uniquePlayerId || localStorage.getItem('quran_unique_player_id');

  const updatePreference = (patch: Partial<UserPreferences>) => {
    app.setLibrarySettings?.((prev: UserPreferences) =>
      normalizeUserPreferences({ ...prev, ...patch }),
    );
  };

  const handleCopyUniqueId = async () => {
    if (!uniquePlayerId) return;
    const ok = await copyTextToClipboard(uniquePlayerId);
    if (!ok) return;
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedUniqueId(true);
    copyTimerRef.current = setTimeout(() => setCopiedUniqueId(false), 2000);
  };

  const handleInstallClick = async () => {
    if (app.canInstallPwa && app.handleInstallPwa) {
      const outcome = await app.handleInstallPwa();
      if (outcome === 'accepted') return;
    }
    setShowInstallModal(true);
  };

  const handleOpenRateModal = () => {
    const hasSavedRating = typeof prefs.appRating === 'number' && prefs.appRating >= 1;
    setRatingInput(hasSavedRating ? prefs.appRating! : 0);
    setRatingNote(hasSavedRating ? (prefs.appRatingNote ?? '') : '');
    setIsEditingRating(!hasSavedRating);
    setRatingError(null);
    setShowRateModal(true);
  };

  const handleStartReRate = () => {
    setIsEditingRating(true);
    setRatingInput(0);
    setRatingNote('');
    setRatingError(null);
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ratingInput < 1) return;
    if (isSubmittingRating) return;
    setIsSubmittingRating(true);
    setRatingError(null);
    const result = await submitAppRating(ratingInput, ratingNote);
    setIsSubmittingRating(false);
    if (!result.ok) {
      setRatingError(result.message);
      toast.error(result.message);
      return;
    }
    app.setLibrarySettings?.((prev: UserPreferences) =>
      applyAppRating(prev, ratingInput, ratingNote),
    );
    setShowRateModal(false);
    toast.success(result.message || `شكراً لك! تم حفظ وإرسال تقييمك (${ratingInput} من 5)`);
  };

  const installRowSub = app.isPwaInstalled
    ? 'التطبيق مثبّت على جهازك'
    : app.canInstallPwa
      ? 'جاهز للتثبيت المباشر على جهازك'
      : 'إضافة متين إلى الشاشة الرئيسية';

  const rateRowSub = prefs.appRating
    ? `تقييمك المحفوظ: ${prefs.appRating} من 5 — شكراً لمشاركتك`
    : 'شاركنا تقييمك وملاحظاتك';

  return (
    <motion.div
      key="settings"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className="w-full max-w-2xl mx-auto pb-4 relative text-right"
      dir="rtl"
    >
      <div data-settings-screen className="text-[#1c1917]">
        {page === 'main' && (
          <SettingsMenu
            avatarId={app.avatarId ?? null}
            name={nameInput || playerName || 'المستخدم'}
            username={(playerUsername || '').replace(/^@+/, '')}
            uniqueId={uniquePlayerId}
            idCopied={copiedUniqueId}
            onCopyUniqueId={handleCopyUniqueId}
            darkMode={Boolean(prefs.darkMode)}
            onToggleDarkMode={() => updatePreference({ darkMode: !prefs.darkMode })}
            fontSize={prefs.fontSize}
            fontFamily={prefs.fontFamily}
            fontWeight={prefs.fontWeight}
            onChangeFontSize={(size: FontSizeOption) => updatePreference({ fontSize: size })}
            showDailyAyah={shouldShowDailyAyah(prefs)}
            onToggleDailyAyah={() => updatePreference({ showDailyAyah: !shouldShowDailyAyah(prefs) })}
            receiveInvites={shouldAcceptIncomingInvite(prefs)}
            onToggleReceiveInvites={() => updatePreference({ receiveInvites: !shouldAcceptIncomingInvite(prefs) })}
            showOnlineStatus={shouldBroadcastPresence(prefs)}
            onToggleShowOnlineStatus={() => {
              if (shouldBroadcastPresence(prefs)) {
                setShowOfflineConfirmModal(true);
              } else {
                updatePreference({ showOnlineStatus: true });
              }
            }}
            chatPrivacy={presenceMode !== 'server' ? undefined : chatOffered(chat) ? 'row' : 'none'}
            onOpenChatPrivacy={() => chatStore.openScreen('settings')}
            pushGranted={isPushGranted}
            pushLoading={isPushLoading}
            pushHint={
              pushHint ||
              (isPushGranted
                ? null
                : (!notificationsEnabled || prefs.notificationsEnabled === false)
                  ? SETTINGS_PUSH_OFF_HINT
                  : SETTINGS_IPHONE_PUSH_HINT)
            }
            unreadReportReply={unreadReportReply}
            showSupportRow={support.visible}
            unreadSupport={support.ticket?.status === 'active' && support.ticket.unread}
            onOpenSupport={() => supportStore.open()}
            showAdminRow={hasAdminSession}
            adminRowSub={adminRowSubtitle(adminStatus)}
            installSub={installRowSub}
            onInstallApp={handleInstallClick}
            rateSub={rateRowSub}
            onOpenRateApp={handleOpenRateModal}
            showWhatsNewRow={true}
            whatsNewSub={
              app?.activeWhatsNewAlbum?.slides?.length
                ? app.activeWhatsNewAlbum.versionLabel
                  ? `تحديث ${app.activeWhatsNewAlbum.versionLabel} — ${app.activeWhatsNewAlbum.title}`
                  : app.activeWhatsNewAlbum.title
                : 'لا توجد تحديثات منشورة حالياً'
            }
            onOpenWhatsNew={() => void handleOpenWhatsNew()}
            onOpenPage={openPage}
            onToggleNotifications={handleNotificationsToggle}
            adhkarNotifications={shouldSendAdhkarNotifications(prefs)}
            occasionsNotifications={shouldSendOccasionsNotifications(prefs)}
            onToggleAdhkarNotifications={() => updatePreference({ adhkarNotifications: prefs.adhkarNotifications === false })}
            onToggleOccasionsNotifications={() => updatePreference({ occasionsNotifications: prefs.occasionsNotifications === false })}
            onOpenGuide={() => helpStore.open()}
            onOpenAdmin={handleAdminAccessClick}
            onOpenPrivacy={() => onOpenPrivacyPolicy?.('privacy')}
            onOpenTerms={() => onOpenPrivacyPolicy?.('terms')}
            onLogout={handleLogoutClick}
            onDeleteAccount={openDeleteAccountModal}
          />
        )}

        {/* Admin access for a linked admin: PIN, or first activation */}
        {page === 'admin' && hasAdminSession && (
          <SettingsSubPage page="admin" onBack={() => openPage('main')} bare>
            <AdminAccessScreen activated={adminStatus?.activated === true} onSignedIn={handleAdminSignedIn} />
          </SettingsSubPage>
        )}

        {/* Players this player blocked */}
        {page === 'blocked' && (
          <SettingsSubPage page="blocked" onBack={() => openPage('main')}>
            <BlockedPlayersPage />
          </SettingsSubPage>
        )}

        {/* Reports submitted by this player and admin replies */}
        {page === 'myReports' && (
          <SettingsSubPage
            page="myReports"
            onBack={() => openPage('main')}
            bare
            inner={openReportId ? { title: 'تفاصيل البلاغ', backLabel: 'رجوع إلى بلاغاتي', onBack: () => openReport(null) } : undefined}
          >
            <MyReportsPage key={reportsAsked} openId={openReportId} onOpen={openReport} onSeen={() => setUnreadReportReply(false)} />
          </SettingsSubPage>
        )}

        {/* Personal data (was the "البيانات الشخصية واسم الحساب" section) */}
        {page === 'profile' && (
          <SettingsSubPage page="profile" onBack={() => openPage('main')}>
                <div className="p-4 sm:p-6 bg-slate-50/30">
                  <form onSubmit={handleSaveProfileClick} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Display Name Input */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          الاسم الظاهر:
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={nameInput}
                            onChange={(e) => setNameInput(e.target.value)}
                            placeholder="أدخل اسمك"
                            className="w-full pl-3 pr-10 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-2xl font-bold text-xs sm:text-sm text-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all"
                          />
                          <User className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                      </div>

                      {/* Username Input */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                          <span>اسم المستخدم:</span>
                          {daysRemainingForUsernameChange > 0 && (
                            <span className="text-[10px] text-amber-600 font-bold bg-amber-50 px-2 py-0.5 rounded-md">
                              متاح التغيير بعد {daysRemainingForUsernameChange} يوم
                            </span>
                          )}
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={usernameInput}
                            onChange={(e) => setUsernameInput(e.target.value)}
                            disabled={daysRemainingForUsernameChange > 0}
                            placeholder="username"
                            className="w-full pl-3 pr-10 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-2xl font-mono font-bold text-xs sm:text-sm text-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                            dir="ltr"
                          />
                          <AtSign className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    {/* Note on 30-day username rule */}
                    <div className="p-3 bg-white border border-slate-200/80 rounded-2xl text-[11px] sm:text-xs text-slate-600 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                      <span>
                        <strong>تنبيه:</strong> اسم المستخدم هو هويتك الفريدة في اللعبة ولوحة المتصدرين. عند تغييره لن تتمكن من تغييره مجدداً إلا بعد مرور <strong>30 يوماً</strong>.
                      </span>
                    </div>

                    {/* Feedback Message */}
                    {profileMsg && (
                      <div
                        className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                          profileMsg.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-red-50 text-red-800 border border-red-200'
                        }`}
                      >
                        {profileMsg.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <span>{profileMsg.text}</span>
                      </div>
                    )}

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={isUpdatingProfile}
                        className="px-6 py-2.5 sm:py-3 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-xl sm:rounded-2xl font-black text-xs sm:text-sm transition-all shadow-md shadow-emerald-700/20 disabled:opacity-50 cursor-pointer"
                      >
                        {isUpdatingProfile ? 'جاري الحفظ...' : 'حفظ البيانات الشخصية'}
                      </button>
                    </div>
                  </form>
                </div>
          </SettingsSubPage>
        )}

        {/* Password (was the "تغيير كلمة المرور والأمان" section) */}
        {page === 'password' && (
          <SettingsSubPage page="password" onBack={() => openPage('main')}>
                <div className="p-4 sm:p-6 bg-slate-50/30">
                  <form onSubmit={handleChangePassword} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {/* Current Password */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          كلمة المرور الحالية:
                        </label>
                        <div className="relative">
                          <input
                            type={showCurrentPass ? 'text' : 'password'}
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full pl-9 pr-3 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-2xl font-bold text-xs sm:text-sm text-slate-800 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCurrentPass(!showCurrentPass)}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                          >
                            {showCurrentPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {/* New Password */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          كلمة المرور الجديدة:
                        </label>
                        <div className="relative">
                          <input
                            type={showNewPass ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full pl-9 pr-3 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-2xl font-bold text-xs sm:text-sm text-slate-800 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPass(!showNewPass)}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                          >
                            {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {/* Confirm New Password */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          تأكيد كلمة المرور الجديدة:
                        </label>
                        <div className="relative">
                          <input
                            type={showConfirmPass ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full pl-9 pr-3 py-2.5 sm:py-3 bg-white border border-slate-200 rounded-2xl font-bold text-xs sm:text-sm text-slate-800 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none transition-all"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPass(!showConfirmPass)}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-0.5"
                          >
                            {showConfirmPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Password Feedback Message */}
                    {passwordMsg && (
                      <div
                        className={`p-3 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                          passwordMsg.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-red-50 text-red-800 border border-red-200'
                        }`}
                      >
                        {passwordMsg.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <span>{passwordMsg.text}</span>
                      </div>
                    )}

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={isChangingPass}
                        className="flex items-center gap-2 px-6 py-2.5 sm:py-3 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white rounded-xl sm:rounded-2xl font-black text-xs sm:text-sm transition-all shadow-md disabled:opacity-50 cursor-pointer"
                      >
                        <KeyRound className="w-4 h-4 text-amber-300" />
                        <span>{isChangingPass ? 'جاري التحديث...' : 'تحديث كلمة المرور'}</span>
                      </button>
                    </div>
                  </form>
                </div>
          </SettingsSubPage>
        )}

        {/* Preset profile picture */}
        {page === 'avatar' && (
          <SettingsSubPage page="avatar" onBack={() => openPage('main')}>
            <AvatarPicker playerName={playerName} embedded />
          </SettingsSubPage>
        )}

        {/* Achievement frames */}
        {page === 'frames' && (
          <SettingsSubPage page="frames" onBack={() => openPage('main')}>
                <div className="p-3 sm:p-4">
                  <p className="text-xs text-slate-500 font-bold mb-3">
                    اختر الإطار الذي يظهر حول صورتك في لوحة المتصدرين. الإطار المغلق يُفتح بإتمام تحديه.
                  </p>
                  {/* Frames list: one compact card per frame */}
                  <div className="space-y-2">
            {/* 1. SEERAH FRAME */}
            <div
              data-frame-card="seerah"
              className={`rounded-2xl p-2.5 border transition-all flex items-center gap-2.5 ${
                activeFrame === 'seerah'
                  ? 'border-2 border-amber-500 bg-amber-500/5 ring-2 ring-amber-300/50'
                  : isSeerahUnlocked
                  ? 'border-slate-200 bg-white hover:border-amber-300'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              {/* Avatar Preview with Frame */}
              <div className="w-16 h-16 relative flex items-center justify-center shrink-0">
                <div className="relative z-10 w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white font-black text-base bg-gradient-to-br from-brand-emerald to-emerald-700 border-2 border-white/40 shadow-md">
                  <PlayerAvatar avatarId={app.avatarId} name={playerName} fallback="ع" />
                </div>
                <div className="absolute -inset-1 rounded-full pointer-events-none z-10 bg-[url('/golden_seerah_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
                <div className="absolute -bottom-0.5 -left-0.5 z-20 w-5 h-5 flex items-center justify-center drop-shadow-md">
                  <img src="/icons/seerah.webp" className="w-full h-full object-contain" alt="Badge" />
                </div>
                {!isSeerahUnlocked && (
                  <div className="absolute inset-0 bg-slate-900/65 backdrop-blur-[2px] rounded-full z-30 flex items-center justify-center" aria-label="مغلق">
                    <Lock className="w-5 h-5 text-amber-400 drop-shadow" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-800 text-[13px] flex items-center gap-1 truncate">
                  <span className="truncate">السيرة النبوية الذهبي</span>
                  {isSeerahUnlocked && <Award className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">لأبطال تحدي السيرة النبوية</p>
              </div>

              {/* Action Button */}
              {activeFrame === 'seerah' ? (
                <button
                  type="button"
                  disabled
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-emerald-600 text-white flex items-center gap-1 cursor-default"
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                  <span>مفعّل</span>
                </button>
              ) : isSeerahUnlocked ? (
                <button
                  type="button"
                  onClick={() => onSelectFrame?.('seerah')}
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-gradient-to-r from-amber-600 to-yellow-600 hover:from-amber-700 hover:to-yellow-700 active:scale-95 text-white flex items-center gap-1 transition-all cursor-pointer"
                >
                  <span>تفعيل</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartQuizCategory ? onStartQuizCategory('seerah') : onBackToHome()}
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-slate-100 hover:bg-amber-50 text-slate-700 hover:text-amber-900 border border-slate-200 hover:border-amber-300 flex items-center gap-1 transition-all cursor-pointer"
                >
                  <span>ابدأ التحدي</span>
                </button>
              )}
            </div>

            {/* 2. GENERAL FRAME */}
            <div
              data-frame-card="general"
              className={`rounded-2xl p-2.5 border transition-all flex items-center gap-2.5 ${
                activeFrame === 'general'
                  ? 'border-2 border-blue-500 bg-blue-500/5 ring-2 ring-sky-300/50'
                  : isGeneralUnlocked
                  ? 'border-slate-200 bg-white hover:border-blue-300'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              {/* Avatar Preview with Frame */}
              <div className="w-16 h-16 relative flex items-center justify-center shrink-0">
                <div className="relative z-10 w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white font-black text-base bg-gradient-to-br from-brand-emerald to-emerald-700 border-2 border-white/40 shadow-md">
                  <PlayerAvatar avatarId={app.avatarId} name={playerName} fallback="ع" />
                </div>
                <div className="absolute -inset-1 rounded-full pointer-events-none z-10 bg-[url('/golden_general_achievement_frame.webp')] bg-center bg-no-repeat bg-contain scale-110" />
                <div className="absolute -bottom-0.5 -left-0.5 z-20 w-5 h-5 flex items-center justify-center drop-shadow-md">
                  <img src="/icons/general.webp" className="w-full h-full object-contain" alt="Badge" />
                </div>
                {!isGeneralUnlocked && (
                  <div className="absolute inset-0 bg-slate-900/65 backdrop-blur-[2px] rounded-full z-30 flex items-center justify-center" aria-label="مغلق">
                    <Lock className="w-5 h-5 text-sky-400 drop-shadow" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-800 text-[13px] flex items-center gap-1 truncate">
                  <span className="truncate">الأسئلة العامة الملكي</span>
                  {isGeneralUnlocked && <Gem className="w-3.5 h-3.5 text-blue-500 shrink-0" />}
                </h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">لأبطال المعلومات العامة</p>
              </div>

              {/* Action Button */}
              {activeFrame === 'general' ? (
                <button
                  type="button"
                  disabled
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-blue-600 text-white flex items-center gap-1 cursor-default"
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                  <span>مفعّل</span>
                </button>
              ) : isGeneralUnlocked ? (
                <button
                  type="button"
                  onClick={() => onSelectFrame?.('general')}
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-gradient-to-r from-blue-600 via-sky-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 active:scale-95 text-white flex items-center gap-1 transition-all cursor-pointer"
                >
                  <span>تفعيل</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartQuizCategory ? onStartQuizCategory('general') : onBackToHome()}
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-900 border border-slate-200 hover:border-blue-300 flex items-center gap-1 transition-all cursor-pointer"
                >
                  <span>ابدأ التحدي</span>
                </button>
              )}
            </div>

            {/* 3. NO FRAME OPTION */}
            <div
              data-frame-card="none"
              className={`rounded-2xl p-2.5 border transition-all flex items-center gap-2.5 ${
                !activeFrame || activeFrame === 'none'
                  ? 'border-2 border-slate-500 bg-slate-50 ring-2 ring-slate-300/50'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              {/* Avatar Preview without Frame */}
              <div className="w-16 h-16 relative flex items-center justify-center shrink-0">
                <div className="relative z-10 w-10 h-10 rounded-full overflow-hidden flex items-center justify-center text-white font-black text-base bg-gradient-to-br from-brand-emerald to-emerald-700 border-2 border-white/40 shadow-md">
                  <PlayerAvatar avatarId={app.avatarId} name={playerName} fallback="ع" />
                </div>
              </div>

              <div className="flex-1 min-w-0">
                <h3 className="font-black text-slate-800 text-[13px] truncate">بدون إطار</h3>
                <p className="text-[11px] text-slate-500 font-medium mt-0.5 truncate">صورتك كما هي بلا إطار</p>
              </div>

              {/* Action Button */}
              {!activeFrame || activeFrame === 'none' ? (
                <button
                  type="button"
                  disabled
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-slate-700 text-white flex items-center gap-1 cursor-default"
                >
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                  <span>مفعّل</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectFrame?.(null)}
                  className="shrink-0 py-1.5 px-3 rounded-lg font-black text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                >
                  <span>اختيار</span>
                </button>
              )}
            </div>
                  </div>
                </div>
          </SettingsSubPage>
        )}

        {/* Certificates and achievements */}
        {page === 'certificates' && (
          <SettingsSubPage page="certificates" onBack={() => openPage('main')} bare>
                  {/* The achievements guide is in «دليل متين» (the help row of the app group). */}
                  <AchievementsMilestoneTracker
                    playerName={playerName}
                    playerUsername={playerUsername}
                    totalPoints={totalPoints}
                    cups={cups}
                    userCertificates={userCertificates}
                  />
          </SettingsSubPage>
        )}

        {/* Font settings inner page */}
        {page === 'fontSettings' && (
          <SettingsSubPage
            page="fontSettings"
            onBack={() => openPage('main')}
            bare
            headerAction={(() => {
              const isDefaultFont =
                prefs.fontFamily === DEFAULT_USER_PREFERENCES.fontFamily &&
                prefs.fontSize === DEFAULT_USER_PREFERENCES.fontSize &&
                prefs.fontWeight === DEFAULT_USER_PREFERENCES.fontWeight;
              return (
                <button
                  type="button"
                  data-font-reset-btn
                  disabled={isDefaultFont}
                  onClick={() => {
                    updatePreference({
                      fontFamily: DEFAULT_USER_PREFERENCES.fontFamily,
                      fontSize: DEFAULT_USER_PREFERENCES.fontSize,
                      fontWeight: DEFAULT_USER_PREFERENCES.fontWeight,
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition shrink-0 ${
                    isDefaultFont
                      ? 'border-[#e7e0cc] dark:border-zinc-700 bg-[#faf8f2] dark:bg-zinc-900 text-[#a8a29e] dark:text-zinc-500 opacity-60 cursor-default'
                      : 'border-[#064e3b]/30 bg-[#ecfdf5] dark:bg-emerald-950/40 text-[#064e3b] dark:text-emerald-300 hover:bg-[#d1fae5] dark:hover:bg-emerald-900/50 cursor-pointer'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>افتراضي</span>
                </button>
              );
            })()}
          >
            <FontSettingsPage
              fontFamily={prefs.fontFamily}
              fontSize={prefs.fontSize}
              fontWeight={prefs.fontWeight}
              onChange={(patch) => updatePreference(patch)}
            />
          </SettingsSubPage>
        )}

        {/* Notifications settings inner page */}
        {page === 'notifications' && (
          <SettingsSubPage page="notifications" onBack={() => openPage('main')}>
            <NotificationsSettingsPage
              granted={isPushGranted}
              loading={isPushLoading}
              hint={
                pushHint ||
                (isPushGranted
                  ? null
                  : (!notificationsEnabled || prefs.notificationsEnabled === false)
                    ? SETTINGS_PUSH_OFF_HINT
                    : SETTINGS_IPHONE_PUSH_HINT)
              }
              onToggle={handleNotificationsToggle}
              adhkarEnabled={shouldSendAdhkarNotifications(prefs)}
              occasionsEnabled={shouldSendOccasionsNotifications(prefs)}
              streakEnabled={shouldSendStreakNotifications(prefs)}
              friendsEnabled={shouldSendFriendNotifications(prefs)}
              onToggleAdhkar={() => updatePreference({ adhkarNotifications: prefs.adhkarNotifications === false })}
              onToggleOccasions={() => updatePreference({ occasionsNotifications: prefs.occasionsNotifications === false })}
              onToggleStreak={() => updatePreference({ streakNotifications: prefs.streakNotifications === false })}
              onToggleFriends={() => updatePreference({ friendNotifications: prefs.friendNotifications === false })}
            />
          </SettingsSubPage>
        )}
      </div>

      {/* "دليل متين": opened by its address (/settings/guide); the row opens "المساعدة" */}
      <GuideModal isOpen={isGuideOpen} topicId={guideTopic} onClose={() => { setIsGuideOpen(false); setGuideTopic(undefined); }} />


      {/* ================================================= */}
      {/* ALL SETTINGS MODALS (Top-level Portal)            */}
      {/* ================================================= */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {showUsernameConfirmModal && (
              <div
                dir="rtl"
                data-settings-username-modal
                onClick={() => { if (!isUpdatingProfile) setShowUsernameConfirmModal(false); }}
                className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="settings-username-modal-title"
                  initial={{ scale: 0.92, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.92, opacity: 0, y: 12 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#e7e0cc] dark:border-zinc-800 text-center relative my-auto max-h-[90dvh] overflow-y-auto overscroll-contain"
                >
                  <div className="w-12 h-12 bg-[#fef3c7] dark:bg-amber-950/40 rounded-2xl flex items-center justify-center mx-auto mb-3.5 text-[#92400e] dark:text-amber-300 border border-[#fde68a] dark:border-amber-900/50">
                    <AlertTriangle className="w-6 h-6" aria-hidden="true" />
                  </div>

                  <h3 id="settings-username-modal-title" className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100 mb-2">
                    تأكيد تغيير اسم المستخدم
                  </h3>

                  <div className="p-3.5 bg-[#faf8f2] dark:bg-zinc-900 border border-[#e7e0cc] dark:border-zinc-800 rounded-2xl mb-4 text-right">
                    <p className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-zinc-100 leading-relaxed">
                      هل أنت متأكد من تغيير اسم المستخدم؟
                    </p>
                    <p className="text-xs font-medium text-[#57534e] dark:text-zinc-300 mt-1.5 leading-relaxed">
                      إذا ضغطت على <strong>نعم</strong>، فلن يمكنك تغيير اسم المستخدم إلا بعد <strong>30 يوماً</strong>.
                    </p>
                    <div className="mt-2.5 pt-2 border-t border-[#efeae0] dark:border-zinc-800 text-xs font-bold text-[#57534e] dark:text-zinc-300">
                      الاسم الجديد سيكون: <span className="text-[#065f46] dark:text-emerald-400 font-mono" dir="ltr">@{usernameInput.trim().replace(/^@+/, '')}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={executeProfileUpdate}
                      disabled={isUpdatingProfile}
                      className="py-2.5 px-4 bg-[#064e3b] hover:bg-[#065f46] active:scale-[0.99] text-white rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer disabled:opacity-50"
                    >
                      {isUpdatingProfile ? 'جاري التغيير...' : 'نعم، متأكد وتغيير'}
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setShowUsernameConfirmModal(false)}
                      disabled={isUpdatingProfile}
                      className="py-2.5 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#1c1917] dark:text-zinc-200 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer"
                    >
                      إلغاء وتراجع
                    </button>
                  </div>
                </motion.div>
              </div>
            )}

            {showOfflineConfirmModal && (
              <div
                dir="rtl"
                data-settings-offline-modal
                onClick={() => setShowOfflineConfirmModal(false)}
                className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="settings-offline-modal-title"
                  initial={{ scale: 0.92, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.92, opacity: 0, y: 12 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#e7e0cc] dark:border-zinc-800 text-center relative my-auto max-h-[90dvh] overflow-y-auto overscroll-contain"
                >
                  <button
                    type="button"
                    onClick={() => setShowOfflineConfirmModal(false)}
                    aria-label="إغلاق"
                    className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#57534e] dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  <div className="w-12 h-12 bg-[#fef3c7] dark:bg-amber-950/40 rounded-2xl flex items-center justify-center mx-auto mb-3.5 text-[#92400e] dark:text-amber-300 border border-[#fde68a] dark:border-amber-700/40">
                    <EyeOff className="w-6 h-6" aria-hidden="true" />
                  </div>

                  <h3 id="settings-offline-modal-title" className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100 mb-2">
                    تفعيل وضع «غير متصل»؟
                  </h3>

                  <p className="text-xs sm:text-sm text-[#78716c] dark:text-zinc-400 leading-relaxed mb-5">
                    إذا قمت بإيقاف إظهار حالة متصل الآن، فستظهر للآخرين كأنك غير متصل دائماً حتى لو كنت متصلاً بالفعل، ولن يستطيع أصدقاؤك دعوتك إلى الغرف، كما لن تتمكن من رؤية حالة اتصالهم.
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        updatePreference({ showOnlineStatus: false });
                        setShowOfflineConfirmModal(false);
                      }}
                      data-settings-offline-confirm
                      className="py-2.5 px-4 bg-[#064e3b] hover:bg-[#053e2f] active:scale-[0.99] text-white rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <span>تأكيد</span>
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setShowOfflineConfirmModal(false)}
                      data-settings-offline-cancel
                      className="py-2.5 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#1c1917] dark:text-zinc-200 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </motion.div>
              </div>
            )}

            {showLogoutConfirmModal && (
              <div
                dir="rtl"
                data-settings-logout-modal
                onClick={() => { if (!isLoggingOut) setShowLogoutConfirmModal(false); }}
                className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="settings-logout-modal-title"
                  initial={{ scale: 0.92, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.92, opacity: 0, y: 12 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#e7e0cc] dark:border-zinc-800 text-center relative my-auto max-h-[90dvh] overflow-y-auto overscroll-contain"
                >
                  <button
                    type="button"
                    onClick={() => { if (!isLoggingOut) setShowLogoutConfirmModal(false); }}
                    aria-label="إغلاق"
                    className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#57534e] dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  <div className="w-12 h-12 bg-[#f5f5f4] dark:bg-zinc-800 rounded-2xl flex items-center justify-center mx-auto mb-3.5 text-[#57534e] dark:text-zinc-200 border border-[#e7e0cc] dark:border-zinc-700">
                    <LogOut className="w-6 h-6" aria-hidden="true" />
                  </div>

                  <h3 id="settings-logout-modal-title" className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100 mb-2">
                    هل أنت متأكد من تسجيل الخروج؟
                  </h3>

                  <p className="text-xs sm:text-sm text-[#78716c] dark:text-zinc-400 leading-relaxed mb-5">
                    سيتم تسجيل خروجك من هذا الجهاز، وسيبقى حسابك ونقاطك وإنجازاتك محفوظة كما هي.
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={executeLogout}
                      disabled={isLoggingOut}
                      data-settings-logout-confirm
                      className="py-2.5 px-4 bg-[#b91c1c] hover:bg-[#991b1b] active:scale-[0.99] text-white rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                    >
                      {isLoggingOut ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>جاري الخروج...</span>
                        </>
                      ) : (
                        <span>نعم، تسجيل الخروج</span>
                      )}
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setShowLogoutConfirmModal(false)}
                      disabled={isLoggingOut}
                      data-settings-logout-cancel
                      className="py-2.5 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#1c1917] dark:text-zinc-200 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </motion.div>
              </div>
            )}

            {showDeleteAccountModal && (
              <div
                dir="rtl"
                data-settings-delete-modal
                onClick={() => { if (!isDeletingAccount) setShowDeleteAccountModal(false); }}
                className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="settings-delete-modal-title"
                  initial={{ scale: 0.92, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.92, opacity: 0, y: 12 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#fecaca] dark:border-red-900/40 text-center relative my-auto max-h-[90dvh] overflow-y-auto overscroll-contain"
                >
                  <button
                    type="button"
                    onClick={() => { if (!isDeletingAccount) setShowDeleteAccountModal(false); }}
                    aria-label="إغلاق"
                    className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#57534e] dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  <div className="w-12 h-12 bg-[#fee2e2] dark:bg-red-950/40 rounded-2xl flex items-center justify-center mx-auto mb-3.5 text-[#b91c1c] dark:text-red-400 border border-[#fecaca] dark:border-red-900/50">
                    <Trash2 className="w-6 h-6" aria-hidden="true" />
                  </div>

                  <h3 id="settings-delete-modal-title" className="text-base sm:text-lg font-bold text-[#b91c1c] dark:text-red-400 mb-2">
                    هل أنت متأكد من حذف حسابك نهائياً؟
                  </h3>

                  <div className="p-3.5 bg-[#fef2f2] dark:bg-red-950/30 border border-[#fecaca] dark:border-red-900/40 rounded-2xl mb-4 text-right">
                    <p className="text-xs sm:text-sm font-medium text-[#7f1d1d] dark:text-red-200 leading-relaxed">
                      تحذير: سيتم جدولة حذف حسابك <span className="font-mono text-[#b91c1c] dark:text-red-400 font-bold" dir="ltr">@{playerUsername || playerName}</span> نهائياً بعد 3 أيام. يمكنك التراجع عن القرار واستعادة حسابك إذا قمت بتسجيل الدخول خلال هذه المدة، أما بعد مرور 3 أيام دون تسجيل الدخول فيُحذف الحساب نهائياً ولا يمكن استرداده إطلاقاً. {DELETION_DELAY_NOTE}
                    </p>
                  </div>

                  {deleteAccountError && (
                    <div role="alert" className="mb-4 p-3 bg-[#fee2e2] dark:bg-red-950/50 text-[#b91c1c] dark:text-red-300 text-xs font-bold rounded-xl border border-[#fecaca] dark:border-red-800/40 text-right">
                      {deleteAccountError}
                    </div>
                  )}

                  <form onSubmit={handleDeleteAccount} className="space-y-4 text-right">
                    <div>
                      <label htmlFor="delete-account-password" className="block text-xs font-bold text-[#57534e] dark:text-zinc-300 mb-1.5">
                        أدخل كلمة المرور لتأكيد الحذف:
                      </label>
                      <div className="relative">
                        <input
                          id="delete-account-password"
                          type={showDeletePass ? 'text' : 'password'}
                          value={deletePasswordInput}
                          onChange={(e) => setDeletePasswordInput(e.target.value)}
                          placeholder="كلمة مرور حسابك"
                          required
                          className="w-full px-4 py-3 pl-11 rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border border-[#e7e0cc] dark:border-zinc-700 text-[#1c1917] dark:text-zinc-100 font-bold text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowDeletePass(!showDeletePass)}
                          aria-label={showDeletePass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-[#78716c] hover:text-[#1c1917] dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {showDeletePass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <button
                        type="submit"
                        disabled={isDeletingAccount}
                        className="py-2.5 px-4 bg-[#b91c1c] hover:bg-[#991b1b] active:scale-[0.99] text-white rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer disabled:opacity-50"
                      >
                        {isDeletingAccount ? 'جاري الحذف...' : 'نعم، حذف نهائي'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteAccountModal(false)}
                        disabled={isDeletingAccount}
                        className="py-2.5 px-4 bg-[#f5f5f4] hover:bg-[#e7e5e4] dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#1c1917] dark:text-zinc-200 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer"
                      >
                        إلغاء وتراجع
                      </button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}

            {showInstallModal && (
              <div
                dir="rtl"
                data-settings-install-modal
                onClick={() => setShowInstallModal(false)}
                className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              >
                <motion.div
                  initial={{ scale: 0.92, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.92, opacity: 0, y: 12 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#e7e0cc] dark:border-zinc-800 text-right relative my-auto max-h-[90dvh] overflow-y-auto"
                >
                  <button
                    type="button"
                    onClick={() => setShowInstallModal(false)}
                    aria-label="إغلاق"
                    className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#57534e] dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-11 h-11 rounded-2xl bg-[#e0f2fe] text-[#0369a1] flex items-center justify-center shrink-0">
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100">تثبيت تطبيق متين</h3>
                      <p className="text-xs text-[#78716c] dark:text-zinc-400">
                        {app.isPwaInstalled ? 'التطبيق مثبّت ويعمل بوضع التطبيق المستقل' : 'وصول أسرع وتجربة تطبيق متكاملة'}
                      </p>
                    </div>
                  </div>

                  {app.isPwaInstalled ? (
                    <div className="p-3.5 rounded-2xl bg-[#d1fae5]/60 dark:bg-emerald-950/40 border border-[#a7f3d0] dark:border-emerald-800/50 text-xs text-[#065f46] dark:text-emerald-300 font-bold mb-4 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>التطبيق مثبّت بالفعل على جهازك.</span>
                    </div>
                  ) : (
                    <div className="space-y-2.5 mb-4 text-xs leading-relaxed text-[#44403c] dark:text-zinc-300">
                      <div className="p-3 rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800">
                        <b className="block text-[#1c1917] dark:text-zinc-100 mb-1">لأجهزة الآيفون والآيباد (Safari)</b>
                        <span>اضغط على زر المشاركة في أسفل المتصفح، ثم اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</span>
                      </div>
                      <div className="p-3 rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800">
                        <b className="block text-[#1c1917] dark:text-zinc-100 mb-1">لأجهزة الأندرويد والكمبيوتر</b>
                        <span>افتح قائمة المتصفح ثم اختر «تثبيت التطبيق» لتشغيل متين كتطبيق مستقل.</span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    {onOpenDownloadApp && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowInstallModal(false);
                          onOpenDownloadApp();
                        }}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Download className="w-4 h-4" />
                        <span>تطبيق الأندرويد والوصول المبكر</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowInstallModal(false)}
                      className="py-2.5 px-4 rounded-xl bg-[#f5f5f4] dark:bg-zinc-800 text-[#1c1917] dark:text-zinc-200 text-xs font-bold cursor-pointer"
                    >
                      حسناً
                    </button>
                  </div>
                </motion.div>
              </div>
            )}

            {showRateModal && (
              <div
                dir="rtl"
                data-settings-rate-modal
                onClick={() => setShowRateModal(false)}
                className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md overscroll-contain overflow-y-auto"
              >
                <motion.div
                  initial={{ scale: 0.92, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.92, opacity: 0, y: 12 }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-[#181D21] rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border border-[#e7e0cc] dark:border-zinc-800 text-right relative my-auto max-h-[90dvh] overflow-y-auto"
                >
                  <button
                    type="button"
                    onClick={() => setShowRateModal(false)}
                    aria-label="إغلاق"
                    className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#faf8f2] dark:bg-zinc-800 text-[#57534e] dark:text-zinc-300 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] text-[#b45309] flex items-center justify-center shrink-0">
                      <Star className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base sm:text-lg font-bold text-[#1c1917] dark:text-zinc-100">تقييم تطبيق متين</h3>
                      <p className="text-xs text-[#78716c] dark:text-zinc-400">رأيك يساعدنا في تحسين التطبيق وتطويره</p>
                    </div>
                  </div>

                  <form onSubmit={handleSubmitRating} className="space-y-4">
                    <div className="p-3.5 rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 text-center">
                      {prefs.appRating && !isEditingRating && (
                        <p className="text-[11px] font-bold text-[#065f46] dark:text-emerald-400 mb-2">
                          تقييمك المحفوظ: {prefs.appRating} من 5
                        </p>
                      )}
                      {prefs.appRating && isEditingRating && (
                        <p className="text-[11px] font-medium text-[#78716c] dark:text-zinc-400 mb-2">
                          تقييمك السابق: {prefs.appRating} من 5 (اختر تقييمك الجديد ثم اضغط تأكيد التقييم)
                        </p>
                      )}
                      <div className="flex items-center justify-center gap-2 mb-2" dir="ltr">
                        {[1, 2, 3, 4, 5].map((starValue) => {
                          const active = starValue <= ratingInput;
                          return (
                            <button
                              key={starValue}
                              type="button"
                              disabled={!isEditingRating}
                              onClick={() => {
                                if (!isEditingRating) return;
                                setRatingInput(starValue);
                                if (ratingError) setRatingError(null);
                              }}
                              aria-label={`تقييم ${starValue} من 5`}
                              aria-pressed={ratingInput === starValue}
                              className={`p-1.5 rounded-xl transition-transform ${
                                isEditingRating
                                  ? 'hover:bg-[#fef3c7]/60 dark:hover:bg-zinc-800 active:scale-90 cursor-pointer'
                                  : 'cursor-default'
                              }`}
                            >
                              <Star
                                className={`w-7 h-7 transition-colors ${
                                  active ? 'text-[#d97706] fill-[#f59e0b]' : 'text-[#d6d3d1] dark:text-zinc-700'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                      <p className={`text-xs font-bold ${ratingInput > 0 ? 'text-[#064e3b] dark:text-emerald-400' : 'text-[#78716c] dark:text-zinc-400'}`}>
                        {ratingInput > 0 ? `${RATING_LABELS[ratingInput] || ''} (${ratingInput} / 5)` : 'اختر عدد النجوم لتقييم التطبيق'}
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label htmlFor="app-rating-note" className="block text-xs font-bold text-[#57534e] dark:text-zinc-300">
                          {isEditingRating ? 'ملاحظات أو اقتراحات (اختياري)' : 'ملاحظتك المسجلة'}
                        </label>
                        {isEditingRating && (
                          <span className="text-[11px] text-[#78716c] dark:text-zinc-400 tabular-nums" dir="ltr">
                            {ratingNote.length}/{APP_RATING_NOTE_MAX}
                          </span>
                        )}
                      </div>
                      <textarea
                        id="app-rating-note"
                        name="note"
                        rows={3}
                        maxLength={APP_RATING_NOTE_MAX}
                        value={ratingNote}
                        readOnly={!isEditingRating}
                        onChange={(e) => {
                          if (!isEditingRating) return;
                          setRatingNote(e.target.value);
                          if (ratingError) setRatingError(null);
                        }}
                        placeholder={isEditingRating ? 'اكتب اقتراحك أو الميزة التي تود إضافتها...' : 'لم تقم بكتابة ملاحظة'}
                        className={`w-full px-3.5 py-2.5 rounded-2xl bg-[#faf8f2] dark:bg-zinc-900 border border-[#e7e0cc] dark:border-zinc-700 text-xs text-[#1c1917] dark:text-zinc-100 focus:outline-none ${
                          isEditingRating ? 'focus:ring-2 focus:ring-[#064e3b]/30' : 'opacity-90 cursor-default'
                        }`}
                      />
                    </div>

                    {ratingError && (
                      <div
                        role="alert"
                        data-settings-rate-error
                        className="p-2.5 rounded-xl bg-[#fee2e2]/80 border border-[#fecaca] text-[#b91c1c] text-xs font-medium flex items-center gap-2"
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{ratingError}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                      {!isEditingRating ? (
                        <button
                          type="button"
                          onClick={handleStartReRate}
                          data-settings-rate-reset
                          className="flex-1 py-2.5 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] text-white text-xs font-bold cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                        >
                          <span>إعادة تقييم</span>
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={ratingInput < 1}
                          aria-busy={isSubmittingRating}
                          data-settings-rate-submit
                          className="flex-1 py-2.5 px-4 rounded-xl bg-[#064e3b] hover:bg-[#065f46] disabled:bg-[#d6d3d1] disabled:text-[#78716c] disabled:cursor-not-allowed dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500 text-white text-xs font-bold cursor-pointer transition-colors flex items-center justify-center gap-1.5"
                        >
                          {isSubmittingRating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>جاري الإرسال...</span>
                            </>
                          ) : (
                            <span>{prefs.appRating ? 'تأكيد التقييم' : 'إرسال التقييم'}</span>
                          )}
                        </button>
                      )}
                      {app.handleShareApp && (
                        <button
                          type="button"
                          onClick={() => app.handleShareApp?.()}
                          className="py-2.5 px-3.5 rounded-xl bg-[#fef3c7] hover:bg-[#fde68a] text-[#92400e] text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>مشاركة متين</span>
                        </button>
                      )}
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </motion.div>
  );
};

export default SettingsView;
