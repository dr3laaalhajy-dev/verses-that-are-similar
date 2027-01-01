import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell, Send, CheckCircle2, AlertCircle, Loader2, Users, Smartphone,
  Radio, Clock, ShieldCheck, RefreshCw, FileText, MessageSquare,
  Pencil, Trash2, X, Save, Link2, ExternalLink, ChevronDown, Search,
  UserCheck, User, Globe, CheckSquare, Square
} from 'lucide-react';
import { supabase } from '../../services/supabase';
import { isAdminGrantNotificationText, maskAdminGrantCodeInBody } from '../../lib/adminInviteMessage';
import { appAlert, appConfirm } from '../../lib/appDialog';
import { useBackLayer } from '../../lib/backLayers';
import { useChatOn } from '../../lib/chatStore';
import { routeProblem, routeTitle, routeTreeWith } from '../../lib/routeTree';
import { useApp } from '../../contexts/AppContext';
import { RoutePicker, cleanRoute } from './RoutePicker';

export interface RegisteredUser {
  id: string | number;
  name?: string | null;
  username?: string | null;
  points?: number | null;
  cups?: number | null;
  uniquePlayerId?: string | null;
}

export interface NotificationAdminProps {
  token: string;
  isFounder: boolean;
  isCoFounder: boolean;
  highlightNotificationId?: string | null;
}

interface NotificationHistoryItem {
  id: string;
  title: string;
  body: string;
  target_url?: string | null;
  sender_role?: string;
  sender_name?: string;
  receiver_id?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface NotificationTemplate {
  title: string;
  body: string;
  targetUrl?: string;
}

/** The server said that the database has no place for it: never a success that hides it. */
export const ROUTE_NOT_SAVED = 'تنبيه: لم يُحفظ رابط التوجيه، لأن قاعدة البيانات تحتاج تشغيل الملف 61-notification-route.sql.';

/** Never word for word an automatic reminder (api/_lib/dailyReminders.ts): those expire. */
export const NOTIFICATION_TEMPLATES: NotificationTemplate[] = [
  {
    title: 'أذكار الصباح | ابدأ يومك بحفظ الله',
    body: '«أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ» • أذكار الصباح حصنك الحصين وسبب لانشراح صدرك وتيسير يومك. تذكير من إدارة متين.',
    targetUrl: '/library/adhkar/morning'
  },
  {
    title: 'أذكار المساء | حصنك ليلتك',
    body: '«أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ» • أقبل الليل فحصّن نفسك وأهلك بأذكار المساء لتنعم بالسكينة والأمان. تذكير من إدارة متين.',
    targetUrl: '/library/adhkar/evening'
  },
  {
    title: 'غداً: صيام يوم الخميس',
    body: 'يوم مبارك تُرفع فيه صحائف الأعمال الأسبوعية إلى رب العالمين، والصيام خير ما تُختم به الأعمال وتُعرض به. تذكير من إدارة متين.',
    targetUrl: '/occasions/thursday'
  },
  {
    title: 'غداً: صيام يوم الإثنين',
    body: 'كان النبي ﷺ يتحرى صيام الإثنين ويقول: «تُعرَضُ الأعمالُ يومَ الإثنين والخميسِ، فأُحِبُّ أن يُعرَضَ عملي وأنا صائمٌ». تذكير من إدارة متين.',
    targetUrl: '/occasions/monday'
  },
  {
    title: 'يوم الجمعة المبارك',
    body: 'لا تنسَ قراءة سورة الكهف، والإكثار من الصلاة على النبي ﷺ، والدعاء في ساعة الاستجابة. تذكير من إدارة متين.',
    targetUrl: '/occasions/friday'
  },
  {
    title: 'مواسم الطاعات وسنن الأيام',
    body: 'تعرّف على أقرب مواسم الطاعات القادمة وفضائلها وسننها المستحبة.',
    targetUrl: '/occasions'
  },
  {
    title: 'وردك اليومي',
    body: 'لا تنسَ قراءة وردك اليومي من القرآن الكريم وأذكار المسلم المتاحة داخل التطبيق.',
    targetUrl: '/mushaf'
  },
  {
    title: 'تحدي جديد بانتظارك',
    body: 'تمت إضافة أسئلة جديدة في تحدي "من أنا؟". ادخل الآن واختبر معلوماتك الإسلامية!',
    targetUrl: '/challenges/quiz'
  },
  {
    title: 'جدد نيتك',
    body: 'دقائق قليلة من وقتك في رحاب التطبيق قد تكون سبباً في رفع درجاتك. بادر الآن!',
    targetUrl: '/challenges'
  }
];

export const NotificationAdmin: React.FC<NotificationAdminProps> = ({
  token,
  isFounder,
  isCoFounder,
  highlightNotificationId,
}) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [selectedTemplateIndex, setSelectedTemplateIndex] = useState<string>('');
  const [isSending, setIsSending] = useState(false);
  const [resultMessage, setResultMessage] = useState<{
    type: 'success' | 'error';
    text: string;
    stats?: any;
  } | null>(null);

  const [history, setHistory] = useState<NotificationHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [tokensCount, setTokensCount] = useState<number | null>(null);

  // Recipient targeting state (supports multiple targeted users)
  const [sendTarget, setSendTarget] = useState<'all' | 'targeted'>('all');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUser[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState<boolean>(false);
  const [userSearchQuery, setUserSearchQuery] = useState<string>('');

  const handleToggleUser = (userId: string | number) => {
    const idStr = String(userId);
    setSelectedUserIds(prev =>
      prev.includes(idStr) ? prev.filter(id => id !== idStr) : [...prev, idStr]
    );
  };

  const handleSelectAllUsers = () => {
    const idsToSelect = filteredUsers.map(u => String(u.id));
    setSelectedUserIds(prev => {
      const set = new Set([...prev, ...idsToSelect]);
      return Array.from(set);
    });
  };

  const handleDeselectAllUsers = () => {
    setSelectedUserIds([]);
  };

  // Fetch registered users (players table with fallbacks)
  const fetchRegisteredUsers = async () => {
    setIsLoadingUsers(true);
    try {
      // 1. Fetch directly from Supabase 'players'
      const { data: playersData, error: playersErr } = await supabase
        .from('players')
        .select('id, name, username, points, cups, uniquePlayerId')
        .order('name', { ascending: true })
        .limit(300);

      if (!playersErr && playersData && playersData.length > 0) {
        setRegisteredUsers(playersData);
        setIsLoadingUsers(false);
        return;
      }

      // 2. Fallback via Admin API
      if (token) {
        try {
          const res = await fetch('/api/admin?action=users', {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (res.ok) {
            const apiUsers = await res.json();
            if (Array.isArray(apiUsers) && apiUsers.length > 0) {
              setRegisteredUsers(apiUsers);
              setIsLoadingUsers(false);
              return;
            }
          }
        } catch (apiErr) {
          console.warn('[NotificationAdmin] Users API fallback warning:', apiErr);
        }
      }

      // 3. Fallback: try profiles or users table
      try {
        const { data: profData } = await supabase
          .from('profiles')
          .select('id, name, username')
          .limit(100);
        if (profData && profData.length > 0) {
          setRegisteredUsers(profData);
          setIsLoadingUsers(false);
          return;
        }
      } catch {}

      try {
        const { data: uData } = await supabase
          .from('users')
          .select('id, name, username')
          .limit(100);
        if (uData && uData.length > 0) {
          setRegisteredUsers(uData);
          setIsLoadingUsers(false);
          return;
        }
      } catch {}
    } catch (err) {
      console.warn('[NotificationAdmin] fetchRegisteredUsers warning:', err);
    } finally {
      setIsLoadingUsers(false);
    }
  };

  useEffect(() => {
    fetchRegisteredUsers();
  }, [token]);

  const filteredUsers = useMemo(() => {
    if (!userSearchQuery.trim()) return registeredUsers;
    const q = userSearchQuery.trim().toLowerCase();
    return registeredUsers.filter((u) => {
      const name = (u.name || '').toLowerCase();
      const username = (u.username || '').toLowerCase();
      const idStr = String(u.id).toLowerCase();
      const uniqueId = (u.uniquePlayerId || '').toLowerCase();
      return name.includes(q) || username.includes(q) || idStr.includes(q) || uniqueId.includes(q);
    });
  }, [registeredUsers, userSearchQuery]);

  const userMap = useMemo(() => {
    const map: Record<string, string> = {};
    registeredUsers.forEach((u) => {
      const display = u.name || u.username || String(u.id);
      map[String(u.id)] = display;
      if (u.uniquePlayerId) {
        map[String(u.uniquePlayerId)] = display;
      }
    });
    return map;
  }, [registeredUsers]);

  // The places a notification can open, with the players for a conversation (lib/routeTree.ts)
  const { systemSettings } = useApp();
  const isChatOn = useChatOn();
  const routeTree = useMemo(() => routeTreeWith(registeredUsers), [registeredUsers]);
  const hiddenPlaces = useMemo(() => ({ ...systemSettings, hideChat: !isChatOn }), [systemSettings, isChatOn]);

  // Edit Modal State
  const [editingItem, setEditingItem] = useState<NotificationHistoryItem | null>(null);
  useBackLayer(editingItem !== null, () => setEditingItem(null));
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editTargetUrl, setEditTargetUrl] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Body scroll lock when editing modal is open
  useEffect(() => {
    if (editingItem) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [editingItem]);

  const handleOpenEdit = (item: NotificationHistoryItem) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditBody(item.body);
    setEditTargetUrl(item.target_url || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editTitle.trim() || !editBody.trim()) return;
    // An address that was not changed is left as it was
    const problem = editTargetUrl === (editingItem.target_url || '') ? null : routeProblem(cleanRoute(editTargetUrl), routeTree);
    if (problem) { await appAlert(problem, { title: 'تعذّر حفظ التعديلات', tone: 'danger' }); return; }

    setIsUpdating(true);
    try {
      const nowIso = new Date().toISOString();
      const updatedData = {
        id: editingItem.id,
        title: editTitle.trim(),
        body: editBody.trim(),
        target_url: cleanRoute(editTargetUrl) || null,
        updated_at: nowIso
      };

      const res = await fetch('/api/notifications', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(updatedData)
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || errData?.error || `رمز الخطأ: ${res.status}`);
      }

      const routeLost = (await res.json().catch(() => null))?.routeSaved === false;
      setHistory(prev => prev.map(n => n.id === editingItem.id ? { ...n, ...updatedData, ...(routeLost ? { target_url: null } : {}) } : n));
      setEditingItem(null);
      setResultMessage({
        type: 'success',
        text: `تم تعديل الإشعار وبث التحديث لحظياً لجميع المستخدمين بنجاح.${routeLost ? ` ${ROUTE_NOT_SAVED}` : ''}`
      });
    } catch (err: any) {
      await appAlert('فشل حفظ التعديلات: ' + (err?.message || 'خطأ غير معروف'), {
        title: 'تعذّر حفظ التعديلات',
        tone: 'danger',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDelete = async (item: NotificationHistoryItem) => {
    const confirmed = await appConfirm(
      `هل أنت متأكد من حذف التنبيه: "${item.title}"؟\nسيتم حذفه وبث أمر إزالته فوراً من نوافذ جميع المستخدمين دون تحديث الصفحة.`,
      {
        title: 'تأكيد حذف التنبيه',
        tone: 'danger',
        confirmLabel: 'حذف التنبيه',
        cancelLabel: 'إلغاء',
      }
    );
    if (!confirmed) {
      return;
    }

    setDeletingId(item.id);
    try {
      const res = await fetch(`/api/notifications?action=delete&id=${item.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(errData?.message || errData?.error || `رمز الخطأ: ${res.status}`);
      }

      setHistory(prev => prev.filter(n => n.id !== item.id));
      setResultMessage({
        type: 'success',
        text: 'تم حذف التنبيه وبث أمر إزالته فوراً من نوافذ جميع المستخدمين.'
      });
    } catch (err: any) {
      await appAlert('فشل حذف التنبيه: ' + (err?.message || 'خطأ غير معروف'), {
        title: 'تعذّر حذف التنبيه',
        tone: 'danger',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleTemplateChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setSelectedTemplateIndex(val);
    if (val !== '' && NOTIFICATION_TEMPLATES[Number(val)]) {
      const template = NOTIFICATION_TEMPLATES[Number(val)];
      setTitle(template.title);
      setBody(template.body);
      setTargetUrl(template.targetUrl || '');
    }
  };

  // Fetch sent notifications scoped by role (FOUNDER = full history, other admins = own sent only)
  const fetchHistoryAndStats = async () => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch('/api/notifications?action=admin-history&limit=50', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data && Array.isArray(data.notifications)) {
          setHistory(data.notifications);
        }
        if (data && typeof data.deviceTokensCount === 'number') {
          setTokensCount(data.deviceTokensCount);
        }
      }
    } catch (err) {
      console.warn('[NotificationAdmin] Fetch history warning:', err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchHistoryAndStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, isFounder]);

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;

    if (!title.trim() || !body.trim()) {
      setResultMessage({
        type: 'error',
        text: 'يرجى كتابة عنوان التنبيه ونصه بالكامل قبل الإرسال.'
      });
      return;
    }

    const problem = routeProblem(cleanRoute(targetUrl), routeTree);
    if (problem) {
      setResultMessage({ type: 'error', text: problem });
      return;
    }

    if (sendTarget === 'targeted' && selectedUserIds.length === 0) {
      setResultMessage({
        type: 'error',
        text: 'يرجى تحديد مستخدم واحد على الأقل من القائمة قبل الإرسال.'
      });
      return;
    }

    if (!isFounder && !isCoFounder) {
      setResultMessage({
        type: 'error',
        text: 'عذراً، إرسال التنبيهات متاح حصرياً للمؤسس ومساعد المؤسس.'
      });
      return;
    }

    setIsSending(true);
    setResultMessage(null);

    const isSendToAll = sendTarget === 'all';
    
    const successToastText = isSendToAll
      ? 'تم إرسال الإشعار للجميع بنجاح'
      : selectedUserIds.length === 1
        ? `تم إرسال الإشعار بنجاح إلى (${userMap[selectedUserIds[0]] || selectedUserIds[0]})`
        : `تم إرسال الإشعار بنجاح إلى ${selectedUserIds.length} مستخدمين`;

    try {
      // 1. Send via Vercel Serverless Function
      const res = await fetch('/api/notifications/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          target_url: cleanRoute(targetUrl) || null,
          receiver_ids: isSendToAll ? null : selectedUserIds,
          metadata: {
            sentAt: new Date().toISOString()
          }
        })
      });

      let data: any = null;

      // Safe JSON parse: handle cases where response is not OK or not JSON
      if (res.ok) {
        try {
          data = await res.json();
        } catch (jsonErr) {
          console.warn('[NotificationAdmin] Could not parse successful JSON response:', jsonErr);
        }
      } else {
        // Attempt to parse JSON error payload, or fallback gracefully
        try {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            data = await res.json();
          } else {
            const rawText = await res.text();
            console.warn('[NotificationAdmin] Non-JSON error response from server:', rawText);
            data = { error: 'استجابة غير متوقعة من الخادم', details: rawText };
          }
        } catch (err) {
          data = { error: 'تعذر قراءة استجابة الخادم' };
        }
      }

      if (res.ok && data?.success) {
        setResultMessage({
          type: 'success',
          text: data.routeSaved === false ? `${successToastText}. ${ROUTE_NOT_SAVED}` : successToastText,
          stats: data.stats
        });
        setTitle('');
        setBody('');
        setTargetUrl('');
        setSelectedTemplateIndex('');
        fetchHistoryAndStats();
      } else {
        const failureReason =
          data?.error ||
          data?.message ||
          data?.details ||
          (!res.ok ? `فشل إرسال التنبيه (رمز الخطأ: ${res.status})` : 'فشل إرسال التنبيه، يرجى المحاولة مرة أخرى.');

        setResultMessage({
          type: 'error',
          text: failureReason
        });
      }
    } catch (err: any) {
      console.error('[NotificationAdmin] Send error:', err);
      setResultMessage({
        type: 'error',
        text: err?.message || 'حدث خطأ في الاتصال بالخادم.'
      });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="space-y-3.5 text-right text-[#1c1917] dark:text-regalGold-100" dir="rtl">
      {/* Top Banner */}
      <div className="bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-[18px] p-3.5 sm:p-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[38px] h-[38px] rounded-[11px] bg-[#ffedd5] dark:bg-orange-500/15 text-[#9a3412] dark:text-orange-300 flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100">
                  إرسال التنبيهات الشاملة
                </h2>
                {isFounder && (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300 inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>خاص بالمؤسس</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                بث التنبيهات المباشرة عبر Realtime وإشعارات الهواتف (FCM)
              </p>
            </div>
          </div>

          {/* Quick Stats Pill */}
          <div className="flex items-center gap-2 bg-[#faf8f2] dark:bg-obsidian-850 px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shrink-0">
            <Smartphone className="w-4 h-4 text-[#9a3412] dark:text-orange-300" />
            <div className="text-right">
              <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 block leading-tight">الأجهزة المسجلة:</span>
              <span className="text-xs sm:text-sm font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums">
                {tokensCount !== null ? `${tokensCount} جهاز` : 'جاري الحساب...'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        {/* Left: Compose Form (7 cols) */}
        <div className="lg:col-span-7 bg-white dark:bg-obsidian-900 rounded-[18px] p-4 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
          <div className="flex items-center justify-between pb-3 mb-3.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" />
              <h3 className="font-bold text-[15px] text-[#1c1917] dark:text-regalGold-100">
                إنشاء تنبيه فوري جديد
              </h3>
            </div>
            <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
              يصل للجرس وللهواتف المقفلة
            </span>
          </div>

          {resultMessage && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className={`p-3 rounded-xl mb-3.5 flex items-start gap-2.5 text-xs font-medium border-[0.5px] ${
                resultMessage.type === 'success'
                  ? 'bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 border-[#a7f3d0] dark:border-holyEmerald-500/30'
                  : 'bg-[#fee2e2]/70 dark:bg-rose-500/15 text-[#b91c1c] dark:text-rose-300 border-[#fecaca] dark:border-rose-500/30'
              }`}
            >
              {resultMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="flex-1 space-y-1">
                <p>{resultMessage.text}</p>
                {resultMessage.stats && (
                  <div className="text-[11px] opacity-80 flex flex-wrap gap-3 pt-0.5">
                    <span>إجمالي الأجهزة: {resultMessage.stats.totalTokens}</span>
                    <span>تم تسليم FCM: {resultMessage.stats.pushSuccessCount}</span>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          <form onSubmit={handleSendNotification} className="space-y-3.5">
            {/* اختيار قالب جاهز */}
            <div>
              <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1 flex items-center justify-between">
                <span>اختر قالباً جاهزاً (اختياري)</span>
                <span className="text-[10px] text-[#92400e] dark:text-regalGold-400 font-bold flex items-center gap-1">
                  <FileText className="w-3 h-3" />
                  قوالب إسلامية جاهزة
                </span>
              </label>
              <select
                value={selectedTemplateIndex}
                onChange={handleTemplateChange}
                className="w-full px-3.5 py-2.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white focus:outline-none focus:border-[#065f46] font-bold text-xs sm:text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors cursor-pointer"
              >
                <option value="">-- كتابة إشعار جديد --</option>
                {NOTIFICATION_TEMPLATES.map((tmpl, index) => (
                  <option key={index} value={index}>
                    {tmpl.title}
                  </option>
                ))}
              </select>
            </div>

            {/* تحديد المستلم (للكل أو لعدة مستخدمين محددين) */}
            <div className="bg-[#faf8f2] dark:bg-obsidian-850 p-3 rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-2.5">
              <label className="block text-xs font-bold text-[#1c1917] dark:text-regalGold-100 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" />
                  <span>تحديد وجهة الإرسال (المستلم)</span>
                </span>
                <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75">
                  عام أو موجه لعدة مستخدمين
                </span>
              </label>

              {/* أزرار الاختيار: للجميع أو لمستخدمين محددين */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSendTarget('all');
                    setSelectedUserIds([]);
                  }}
                  className={`p-2.5 rounded-xl border-[0.5px] flex items-center gap-2 transition-colors cursor-pointer text-right ${
                    sendTarget === 'all'
                      ? 'bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 border-[#065f46] dark:border-holyEmerald-400 text-[#064e3b] dark:text-holyEmerald-300'
                      : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#f5f5f4] text-[#57534e] dark:text-regalGold-200'
                  }`}
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    sendTarget === 'all' ? 'bg-[#064e3b] text-white' : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c]'
                  }`}>
                    <Globe className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold truncate">إرسال للجميع</span>
                      {sendTarget === 'all' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#064e3b] dark:bg-holyEmerald-400 shrink-0 mr-1" />
                      )}
                    </div>
                    <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 block truncate">كافة اللاعبين</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSendTarget('targeted')}
                  className={`p-2.5 rounded-xl border-[0.5px] flex items-center gap-2 transition-colors cursor-pointer text-right ${
                    sendTarget === 'targeted'
                      ? 'bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 border-[#065f46] dark:border-holyEmerald-400 text-[#064e3b] dark:text-holyEmerald-300'
                      : 'bg-white dark:bg-obsidian-900 border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#f5f5f4] text-[#57534e] dark:text-regalGold-200'
                  }`}
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    sendTarget === 'targeted' ? 'bg-[#064e3b] text-white' : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#78716c]'
                  }`}>
                    <UserCheck className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold truncate">مستخدمون محددون</span>
                      {sendTarget === 'targeted' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#064e3b] dark:bg-holyEmerald-400 shrink-0 mr-1" />
                      )}
                    </div>
                    <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 block truncate">
                      {selectedUserIds.length > 0 ? `تم تحديد (${selectedUserIds.length})` : 'اختيار عدة لاعبين'}
                    </span>
                  </div>
                </button>
              </div>

              {/* في حال اختيار إرسال لعدة مستخدمين */}
              <AnimatePresence>
                {sendTarget === 'targeted' && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="pt-2 border-t-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/15 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <label className="text-[11px] font-bold text-[#1c1917] dark:text-regalGold-100 flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-[#065f46]" />
                          <span>تحديد المستخدمين المستلمين <span className="text-red-500">*</span></span>
                        </label>
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#fef3c7] dark:bg-regalGold-500/15 text-[#92400e] dark:text-regalGold-300">
                          {selectedUserIds.length} محدد
                        </span>
                      </div>

                      {/* أزرار الإجراءات السريعة */}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleSelectAllUsers}
                          className="px-2 py-1 text-[10px] font-bold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/70 hover:bg-[#d1fae5] dark:bg-holyEmerald-500/15 dark:hover:bg-holyEmerald-500/25 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                          title="تحديد جميع اللاعبين الظاهرين"
                        >
                          <CheckSquare className="w-3 h-3" />
                          <span>تحديد الكل</span>
                        </button>
                        {selectedUserIds.length > 0 && (
                          <button
                            type="button"
                            onClick={handleDeselectAllUsers}
                            className="px-2 py-1 text-[10px] font-bold text-[#b91c1c] bg-[#fee2e2]/70 hover:bg-[#fee2e2] rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                            title="إلغاء التحديد"
                          >
                            <X className="w-3 h-3" />
                            <span>إلغاء التحديد</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={fetchRegisteredUsers}
                          disabled={isLoadingUsers}
                          className="p-1 text-[#78716c] hover:text-[#064e3b] rounded-lg cursor-pointer transition-colors"
                          title="تحديث قائمة اللاعبين"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingUsers ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>

                    {/* رقاقات المستخدمين المحددين */}
                    {selectedUserIds.length > 0 && (
                      <div className="p-2 rounded-xl bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-1.5">
                        <span className="text-[10px] font-bold text-[#78716c] block">
                          المستخدمون المختارون ({selectedUserIds.length}):
                        </span>
                        <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto pr-1">
                          {selectedUserIds.map((id) => (
                            <span
                              key={id}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20"
                            >
                              <span>{userMap[id] || `لاعب #${id}`}</span>
                              <button
                                type="button"
                                onClick={() => handleToggleUser(id)}
                                className="text-[#b91c1c] hover:bg-[#fee2e2] rounded-full p-0.5 cursor-pointer"
                                title="إزالة من القائمة"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* حقل البحث لتصفية القائمة */}
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#78716c] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        placeholder="ابحث بالاسم، اسم المستخدم، أو الـ ID..."
                        className="w-full pr-9 pl-8 py-2 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-white dark:bg-obsidian-900 focus:outline-none focus:border-[#065f46] font-medium text-xs text-[#1c1917] dark:text-regalGold-100 transition-colors"
                      />
                      {userSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setUserSearchQuery('')}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#78716c] hover:text-[#1c1917] p-0.5 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* قائمة اللاعبين */}
                    <div className="bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl max-h-56 overflow-y-auto p-1 space-y-1">
                      {isLoadingUsers ? (
                        <div className="py-5 text-center text-[#78716c] text-xs flex items-center justify-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-[#065f46]" />
                          <span>جاري تحميل قائمة اللاعبين...</span>
                        </div>
                      ) : filteredUsers.length === 0 ? (
                        <div className="py-5 text-center text-[#78716c] text-xs">
                          {userSearchQuery ? 'لا يوجد لاعب مطابق للبحث' : 'لم يتم العثور على لاعبين مسجلين'}
                        </div>
                      ) : (
                        filteredUsers.map((u) => {
                          const idStr = String(u.id);
                          const isSelected = selectedUserIds.includes(idStr);
                          const displayName = u.name || u.username || `لاعب #${u.id}`;

                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => handleToggleUser(u.id)}
                              className={`w-full p-2 rounded-lg text-right flex items-center justify-between gap-2 transition-colors cursor-pointer border-[0.5px] ${
                                isSelected
                                  ? 'bg-[#d1fae5]/60 dark:bg-holyEmerald-500/15 border-[#065f46]/40 text-[#064e3b] dark:text-holyEmerald-300'
                                  : 'bg-transparent border-transparent hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="shrink-0">
                                  {isSelected ? (
                                    <CheckSquare className="w-4 h-4 text-[#065f46] dark:text-holyEmerald-400" />
                                  ) : (
                                    <Square className="w-4 h-4 text-[#a8a29e]" />
                                  )}
                                </div>
                                <div className="w-6 h-6 rounded-full bg-[#faf8f2] dark:bg-obsidian-850 flex items-center justify-center shrink-0">
                                  <User className={`w-3.5 h-3.5 ${isSelected ? 'text-[#065f46]' : 'text-[#78716c]'}`} />
                                </div>
                                <div className="min-w-0">
                                  <span className="text-xs font-bold block truncate">
                                    {displayName}
                                  </span>
                                  {u.username && u.username !== u.name && (
                                    <span className="text-[10px] text-[#78716c] block truncate" dir="ltr">
                                      @{u.username}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {u.cups !== undefined && u.cups !== null && (
                                  <span className="text-[9px] font-bold text-[#92400e] bg-[#fef3c7] dark:bg-regalGold-500/15 dark:text-regalGold-300 px-1.5 py-0.5 rounded-md">
                                    {u.cups} كأس
                                  </span>
                                )}
                                <span className="text-[9px] font-mono text-[#78716c] bg-[#faf8f2] dark:bg-obsidian-850 px-1.5 py-0.5 rounded-md">
                                  #{u.id}
                                </span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div>
              <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                عنوان التنبيه <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                placeholder="مثال: تحدي سورة البقرة متاح الآن!"
                className="w-full px-3.5 py-2.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white focus:outline-none focus:border-[#065f46] font-medium text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors"
                required
              />
              <span className="text-[10px] text-[#78716c] block mt-1">
                {title.length}/100 حرف
              </span>
            </div>

            <div>
              <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                نص التنبيه <span className="text-red-500">*</span>
              </label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={4}
                maxLength={350}
                placeholder="مثال: انضم إلى قاعة الانتظار وتنافس مع زملائك على صدارة المتصدرين..."
                className="w-full px-3.5 py-2.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white focus:outline-none focus:border-[#065f46] font-medium text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors leading-relaxed"
                required
              />
              <span className="text-[10px] text-[#78716c] block mt-1">
                {body.length}/350 حرف
              </span>
            </div>

            {/* رابط التوجيه */}
            <div>
              <label htmlFor="notification-route" className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" />
                  <span>رابط التوجيه (اختياري)</span>
                </span>
                <span className="text-[10px] text-[#78716c]">
                  اكتب / لترى ما بداخل كل قسم
                </span>
              </label>
              <RoutePicker id="notification-route" value={targetUrl} onChange={setTargetUrl} tree={routeTree} hidden={hiddenPlaces} />
            </div>

            {/* Quick Templates */}
            <div className="pt-0.5">
              <span className="text-[11px] text-[#78716c] block mb-1.5">
                نماذج جاهزة سريعة:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {NOTIFICATION_TEMPLATES.map((tmpl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateIndex(String(idx));
                      setTitle(tmpl.title);
                      setBody(tmpl.body);
                      setTargetUrl(tmpl.targetUrl || '');
                    }}
                    className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border-[0.5px] transition-colors cursor-pointer ${
                      selectedTemplateIndex === String(idx)
                        ? 'bg-[#064e3b] text-white border-[#064e3b]'
                        : 'bg-[#faf8f2] dark:bg-obsidian-850 border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#f5f5f4] text-[#57534e] dark:text-regalGold-200'
                    }`}
                  >
                    {tmpl.title}
                  </button>
                ))}
              </div>
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={isSending || !title.trim() || !body.trim() || (sendTarget === 'targeted' && selectedUserIds.length === 0)}
                className="w-full py-3 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white rounded-xl font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري إرسال وبث التنبيه...</span>
                  </>
                ) : sendTarget === 'targeted' ? (
                  <>
                    <Send className="w-4 h-4 rotate-180" />
                    <span>
                      {selectedUserIds.length === 0
                        ? 'يرجى تحديد مستخدمين للإرسال'
                        : selectedUserIds.length === 1
                          ? `إرسال التنبيه إلى (${userMap[selectedUserIds[0]] || selectedUserIds[0]})`
                          : `إرسال التنبيه إلى ${selectedUserIds.length} مستخدمين محددين`}
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 rotate-180" />
                    <span>إرسال التنبيه لجميع المشتركين</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>

        {/* Right: Sent Notifications History (5 cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-obsidian-900 rounded-[18px] p-4 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-[#78716c] shrink-0" />
              <div className="min-w-0">
                <h3 className="font-bold text-[15px] text-[#1c1917] dark:text-regalGold-100">
                  سجل التنبيهات السابقة
                </h3>
                <p data-notification-history-scope className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 truncate">
                  {isFounder
                    ? 'السجل الكامل لجميع تنبيهات الإدارة والنظام'
                    : 'يعرض التنبيهات التي قمت بإرسالها فقط'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchHistoryAndStats}
              disabled={isLoadingHistory}
              className="w-8 h-8 rounded-xl text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 flex items-center justify-center transition-colors cursor-pointer"
              title="تحديث السجل"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {isLoadingHistory ? (
            <div className="py-10 text-center text-[#78716c] text-xs">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#065f46]" />
              <span>جاري تحميل السجل...</span>
            </div>
          ) : history.length === 0 ? (
            <div className="py-10 text-center text-[#78716c] px-4">
              <MessageSquare className="w-7 h-7 mx-auto mb-2 opacity-40" />
              <p className="text-xs font-medium">لم يتم إرسال أي تنبيهات بعد</p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-0.5">
              {history.map((item) => {
                const isAdminGrant = isAdminGrantNotificationText(item);
                const visibleBody = isAdminGrant ? maskAdminGrantCodeInBody(item.body) : item.body;
                return (
                <div
                  key={item.id}
                  data-notification-history-id={item.id}
                  className={`p-3 rounded-[14px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right space-y-1.5 ${
                    highlightNotificationId && String(highlightNotificationId) === String(item.id)
                      ? 'ring-2 ring-[#d4af37]'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-xs sm:text-[13px] font-bold text-[#1c1917] dark:text-regalGold-100 leading-snug">
                      {item.title}
                    </h4>
                    <span className="text-[10px] text-[#78716c] shrink-0">
                      {new Date(item.created_at).toLocaleDateString('ar-SA', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#57534e] dark:text-regalGold-200 leading-relaxed whitespace-pre-line">
                    {visibleBody}
                  </p>
                  {item.target_url && (
                    <div className="flex items-center gap-1 text-[10px] font-bold text-[#92400e] dark:text-regalGold-300 bg-[#fef3c7]/70 dark:bg-regalGold-500/15 px-2 py-0.5 rounded-lg w-fit" dir="ltr">
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate max-w-[200px]" dir="auto">{routeTitle(item.target_url, routeTree) || item.target_url}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-medium text-[#065f46] dark:text-holyEmerald-400">
                        بواسطة: {item.sender_name || (item.sender_role === 'FOUNDER' ? 'المؤسس' : 'مساعد المؤسس')}
                      </span>
                      {item.receiver_id ? (
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-bold bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center gap-1">
                          <User className="w-2.5 h-2.5" />
                          <span>موجه: {userMap[String(item.receiver_id)] || `ID ${item.receiver_id}`}</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-bold bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center gap-1">
                          <Globe className="w-2.5 h-2.5" />
                          <span>للجميع</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {!isAdminGrant && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(item)}
                          className="px-2 py-1 text-[10px] font-bold text-[#92400e] dark:text-regalGold-300 bg-[#fef3c7]/70 hover:bg-[#fef3c7] rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                          title="تعديل هذا التنبيه"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>تعديل</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        disabled={deletingId === item.id}
                        className="px-2 py-1 text-[10px] font-bold text-[#b91c1c] dark:text-rose-300 bg-[#fee2e2]/70 hover:bg-[#fee2e2] rounded-lg flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                        title="حذف هذا التنبيه"
                      >
                        {deletingId === item.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                        <span>حذف</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTemplateIndex('');
                          setTitle(item.title);
                          setBody(item.body);
                          setTargetUrl(item.target_url || '');
                        }}
                        className="text-[10px] font-bold text-[#78716c] hover:text-[#1c1917] hover:underline px-1 cursor-pointer"
                        title="إعادة تعبئة حقول الإرسال"
                      >
                        إعادة استخدام
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Edit Notification Modal */}
      <AnimatePresence>
        {editingItem && (
          <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto">
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 10 }}
              className="bg-white dark:bg-obsidian-900 rounded-[20px] p-5 max-w-lg w-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right space-y-3.5 relative max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                <div className="flex items-center gap-2.5">
                  <div className="w-[34px] h-[34px] rounded-[10px] bg-[#fef3c7] text-[#92400e] flex items-center justify-center">
                    <Pencil className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[15px] text-[#1c1917] dark:text-regalGold-100">
                      تعديل التنبيه وبث التحديث
                    </h3>
                    <p className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">
                      سيتم تحديث النص فوراً لدى المستخدمين دون تحديث الصفحة
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="w-8 h-8 rounded-full text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    عنوان التنبيه <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    maxLength={100}
                    className="w-full px-3.5 py-2.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white focus:outline-none focus:border-[#065f46] font-medium text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    نص التنبيه <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    rows={4}
                    maxLength={350}
                    className="w-full px-3.5 py-2.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white focus:outline-none focus:border-[#065f46] font-medium text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors leading-relaxed"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#065f46]" />
                    <span>رابط التوجيه (اختياري)</span>
                  </label>
                  <RoutePicker id="edit-notification-route" value={editTargetUrl} onChange={setEditTargetUrl} tree={routeTree} hidden={hiddenPlaces} />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                  <button
                    type="button"
                    onClick={() => setEditingItem(null)}
                    disabled={isUpdating}
                    className="px-4 py-2 rounded-xl bg-[#faf8f2] border-[0.5px] border-[#e7e0cc] text-[#57534e] font-bold text-xs hover:bg-[#f5f5f4] transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    disabled={isUpdating || !editTitle.trim() || !editBody.trim()}
                    className="px-4 py-2 bg-[#064e3b] hover:bg-[#053e2f] text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isUpdating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>جاري حفظ التعديل...</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        <span>حفظ التعديلات والبث اللحظي</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default NotificationAdmin;

