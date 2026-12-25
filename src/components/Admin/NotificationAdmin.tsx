import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell, Send, CheckCircle2, AlertCircle, Loader2, Users, Smartphone,
  Radio, Clock, ShieldCheck, RefreshCw, FileText, MessageSquare,
  Pencil, Trash2, X, Save, Link2, ExternalLink, ChevronDown, Search,
  UserCheck, User, Globe, CheckSquare, Square
} from 'lucide-react';
import { supabase } from '../../services/supabase';
import { defaultChallenges } from '../../data/defaultChallenges';
import { isAdminGrantNotificationText, maskAdminGrantCodeInBody } from '../../lib/adminInviteMessage';
import { appAlert, appConfirm } from '../../lib/appDialog';

export interface RegisteredUser {
  id: string | number;
  name?: string | null;
  username?: string | null;
  points?: number | null;
  cups?: number | null;
  uniquePlayerId?: string | null;
}

export interface RouteOption {
  label: string;
  value: string;
  category?: string;
}

export const STATIC_APP_ROUTES: RouteOption[] = [
  { label: 'المتصدرين - Leaderboard', value: '/leaderboard', category: 'مسار رئيسي' },
  { label: 'المكتبة القرآنية - Library', value: '/library', category: 'مسار رئيسي' },
  { label: 'التحديات - Challenges', value: '/challenges', category: 'مسار رئيسي' },
  { label: 'الرئيسية - Home', value: '/home', category: 'مسار رئيسي' },
  { label: 'المصحف الشريف - Mushaf', value: '/mushaf', category: 'مصحف' },
  { label: 'أذكار المسلم (الرئيسية) - Adhkar', value: '/adhkar', category: 'أذكار' },
  { label: 'أذكار الصباح - Morning Adhkar', value: '/adhkar/morning', category: 'أذكار' },
  { label: 'أذكار المساء - Evening Adhkar', value: '/adhkar/evening', category: 'أذكار' },
  { label: 'مواسم الطاعات وسنن الأيام - Occasions', value: '/occasions', category: 'مواسم الطاعات' },
  { label: 'مواسم الطاعات: صيام الخميس - Thursday Fasting', value: '/occasions?occasion=thursday', category: 'مواسم الطاعات' },
  { label: 'مواسم الطاعات: صيام الإثنين - Monday Fasting', value: '/occasions?occasion=monday', category: 'مواسم الطاعات' },
  { label: 'مواسم الطاعات: الأيام البيض - White Days', value: '/occasions?occasion=white-days', category: 'مواسم الطاعات' },
  { label: 'الأحاديث النبوية - Hadith', value: '/hadith', category: 'مسار رئيسي' },
  { label: 'مسابقة من أنا؟ الإسلامية - Islamic Quiz', value: '/islamic_quiz', category: 'تحدي' },
  { label: 'تحدي السرعة - Speed Challenge', value: '/speed_challenge', category: 'تحدي' },
  { label: 'بنك المهارات والأسئلة - Skills Bank', value: '/skills_menu', category: 'تحدي' },
  { label: 'الغرف والتحدي الجماعي - Group Challenge', value: '/group_menu', category: 'تحدي' },
  { label: 'موسوعة المتشابهات - Encyclopedia', value: '/encyclopedia', category: 'مسار رئيسي' },
  { label: 'كتاب المتشابهات - Quran Book', value: '/book', category: 'مسار رئيسي' },
  { label: 'الإعدادات - Settings', value: '/settings', category: 'مسار رئيسي' },
  // سور المصحف الشريف الشائعة
  { label: 'سورة الكهف (صفحة 293) - Surah Al-Kahf', value: '/mushaf?page=293', category: 'مصحف' },
  { label: 'سورة البقرة (صفحة 2) - Surah Al-Baqarah', value: '/mushaf?page=2', category: 'مصحف' },
  { label: 'سورة آل عمران (صفحة 50) - Surah Ali Imran', value: '/mushaf?page=50', category: 'مصحف' },
  { label: 'سورة يس (صفحة 440) - Surah Ya-Sin', value: '/mushaf?page=440', category: 'مصحف' },
  { label: 'سورة الملك (صفحة 562) - Surah Al-Mulk', value: '/mushaf?page=562', category: 'مصحف' },
  // تصنيفات التحديات الإسلامية
  { label: 'تحدي: السيرة النبوية - Challenge Seerah', value: '/challenges/seerah', category: 'تحدي' },
  { label: 'تحدي: الصحابة - Challenge Sahaba', value: '/challenges/sahaba', category: 'تحدي' },
  { label: 'تحدي: الفقه الإسلامي - Challenge Fiqh', value: '/challenges/fiqh', category: 'تحدي' },
  { label: 'تحدي: العقيدة والتوحيد - Challenge Aqeedah', value: '/challenges/aqeedah', category: 'تحدي' },
  { label: 'تحدي: علوم القرآن والتفسير - Challenge Tafseer', value: '/challenges/tafseer', category: 'تحدي' },
  { label: 'تحدي: الحديث الشريف - Challenge Hadith', value: '/challenges/hadith', category: 'تحدي' },
  { label: 'تحدي: اللغة العربية - Challenge Arabic', value: '/challenges/arabia', category: 'تحدي' }
];

interface SearchableRouteInputProps {
  value: string;
  onChange: (val: string) => void;
  options: RouteOption[];
  placeholder?: string;
  disabled?: boolean;
}

export const SearchableRouteInput: React.FC<SearchableRouteInputProps> = ({
  value,
  onChange,
  options,
  placeholder = "مثال: /challenges أو /library",
  disabled = false
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const normalizeForSearch = (str: string) => {
    return str
      .toLowerCase()
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/[ة]/g, 'ه')
      .replace(/[ى]/g, 'ي')
      .replace(/[ؤئ]/g, 'ء')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .trim();
  };

  const filteredOptions = useMemo(() => {
    if (!value || !value.trim()) {
      return options.slice(0, 10);
    }
    const q = normalizeForSearch(value);
    return options.filter(opt => {
      const normLabel = normalizeForSearch(opt.label);
      const normVal = normalizeForSearch(opt.value);
      return normLabel.includes(q) || normVal.includes(q);
    });
  }, [options, value]);

  const hasExactMatch = useMemo(() => {
    if (!value) return false;
    const clean = value.trim();
    return options.some(opt => opt.value === clean);
  }, [options, value]);

  return (
    <div className="relative" ref={containerRef} dir="rtl">
      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={placeholder}
          disabled={disabled}
          className="w-full px-3.5 py-2.5 pl-14 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 bg-[#faf8f2] dark:bg-obsidian-850 focus:bg-white dark:focus:bg-obsidian-900 focus:outline-none focus:border-[#065f46] dark:focus:border-holyEmerald-400 font-medium text-sm text-[#1c1917] dark:text-regalGold-100 transition-colors text-left placeholder:text-right"
          dir="ltr"
        />
        <div className="absolute left-2 flex items-center gap-1">
          {value ? (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setIsOpen(false);
              }}
              className="p-1 rounded-lg text-[#78716c] hover:text-[#1c1917] dark:hover:text-regalGold-100 hover:bg-[#e7e0cc]/40 transition-colors cursor-pointer"
              title="مسح الحقل"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setIsOpen(prev => !prev)}
            className="p-1 rounded-lg text-[#78716c] hover:text-[#1c1917] dark:hover:text-regalGold-100 hover:bg-[#e7e0cc]/40 transition-colors cursor-pointer"
            title="عرض الاقتراحات"
          >
            <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {/* Floating Dropdown Menu */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            className="absolute top-full left-0 right-0 mt-1.5 z-[1100] max-h-60 overflow-y-auto bg-white dark:bg-obsidian-900 rounded-2xl shadow-lg border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-1.5 space-y-1"
          >
            {/* Custom URL indicator when user typed something custom */}
            {value && value.trim() && !hasExactMatch && (
              <div className="p-2 mb-1 rounded-xl bg-[#fef3c7]/70 dark:bg-regalGold-500/15 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/30 text-right">
                <span className="text-[11px] font-bold text-[#92400e] dark:text-regalGold-300 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#92400e] dark:bg-regalGold-400 shrink-0" />
                  <span>اعتماد الرابط المخصص الحالي:</span>
                  <span className="font-mono text-xs text-[#1c1917] dark:text-regalGold-200 mr-auto" dir="ltr">{value}</span>
                </span>
              </div>
            )}

            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`w-full text-right p-2 rounded-xl hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors flex items-center justify-between gap-2.5 group cursor-pointer ${
                    value === opt.value
                      ? 'bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 font-bold'
                      : 'text-[#1c1917] dark:text-regalGold-100'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#065f46] dark:bg-holyEmerald-400 shrink-0 opacity-60 group-hover:opacity-100" />
                    <span className="text-xs font-bold truncate">{opt.label}</span>
                  </div>
                  <span className="text-[10px] font-mono text-[#78716c] dark:text-regalGold-300/75 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 px-2 py-0.5 rounded-lg shrink-0" dir="ltr">
                    {opt.value}
                  </span>
                </button>
              ))
            ) : (
              <div className="p-3 text-center text-xs text-[#78716c]">
                لا توجد مسارات مطابقة للاقتراحات — سيتم حفظ الرابط المخصص الذي كتبته
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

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

/** Never word for word an automatic reminder (api/_lib/dailyReminders.ts): those expire with their day. */
export const NOTIFICATION_TEMPLATES: NotificationTemplate[] = [
  {
    title: 'أذكار الصباح | ابدأ يومك بحفظ الله',
    body: '«أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ» • أذكار الصباح حصنك الحصين وسبب لانشراح صدرك وتيسير يومك. تذكير من إدارة متين.',
    targetUrl: '/adhkar/morning'
  },
  {
    title: 'أذكار المساء | حصنك ليلتك',
    body: '«أَمْسَيْنَا وَأَمْسَى الْمُلْكُ لِلَّهِ» • أقبل الليل فحصّن نفسك وأهلك بأذكار المساء لتنعم بالسكينة والأمان. تذكير من إدارة متين.',
    targetUrl: '/adhkar/evening'
  },
  {
    title: 'غداً: صيام يوم الخميس',
    body: 'يوم مبارك تُرفع فيه صحائف الأعمال الأسبوعية إلى رب العالمين، والصيام خير ما تُختم به الأعمال وتُعرض به. تذكير من إدارة متين.',
    targetUrl: '/occasions?occasion=thursday'
  },
  {
    title: 'غداً: صيام يوم الإثنين',
    body: 'كان النبي ﷺ يتحرى صيام الإثنين ويقول: «تُعرَضُ الأعمالُ يومَ الإثنين والخميسِ، فأُحِبُّ أن يُعرَضَ عملي وأنا صائمٌ». تذكير من إدارة متين.',
    targetUrl: '/occasions?occasion=monday'
  },
  {
    title: 'يوم الجمعة المبارك',
    body: 'لا تنسَ قراءة سورة الكهف، والإكثار من الصلاة على النبي ﷺ، والدعاء في ساعة الاستجابة. تذكير من إدارة متين.',
    targetUrl: '/occasions?occasion=friday'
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
    targetUrl: '/islamic_quiz'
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
  const [availableRoutes, setAvailableRoutes] = useState<RouteOption[]>(STATIC_APP_ROUTES);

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

  // Load dynamic challenge routes from Supabase and API
  useEffect(() => {
    let isMounted = true;
    const loadDynamicRoutes = async () => {
      try {
        const dynamicList: RouteOption[] = [];

        // 1. Fetch from Supabase who_am_i_questions
        try {
          const { data: questions } = await supabase
            .from('who_am_i_questions')
            .select('id, category, answer')
            .limit(40);

          if (questions && questions.length > 0) {
            questions.forEach((q: any) => {
              const firstAns = (q.answer || '').split('|')[0].trim();
              dynamicList.push({
                label: firstAns
                  ? `تحدي: ${q.category || 'السيرة'} (${firstAns}) - Challenge`
                  : `تحدي: ${q.category || 'السيرة'} - Challenge`,
                value: `/challenges/${q.id}`,
                category: 'تحدي'
              });
            });
          }
        } catch (err) {
          console.warn('[NotificationAdmin] who_am_i_questions fetch warn:', err);
        }

        // 2. Fetch challenges from API (/api/challenges) or defaultChallenges
        try {
          const res = await fetch('/api/challenges?limit=40');
          if (res.ok) {
            const json = await res.json();
            const items = Array.isArray(json) ? json : json.challenges;
            if (Array.isArray(items)) {
              items.forEach((c: any) => {
                const name = c.keyword || c.surah || c.category || `رقم ${c.id}`;
                dynamicList.push({
                  label: `تحدي: ${name} - Challenge`,
                  value: `/challenges/${c.id}`,
                  category: 'تحدي'
                });
              });
            }
          }
        } catch {
          defaultChallenges.slice(0, 15).forEach((c) => {
            dynamicList.push({
              label: `تحدي: ${c.keyword} - Challenge`,
              value: `/challenges/${c.id}`,
              category: 'تحدي'
            });
          });
        }

        if (isMounted && dynamicList.length > 0) {
          setAvailableRoutes(prev => {
            const map = new Map<string, RouteOption>();
            prev.forEach(item => map.set(item.value, item));
            dynamicList.forEach(item => {
              if (!map.has(item.value)) {
                map.set(item.value, item);
              }
            });
            return Array.from(map.values());
          });
        }
      } catch (e) {
        console.warn('[NotificationAdmin] Failed to load dynamic routes:', e);
      }
    };

    loadDynamicRoutes();
    return () => {
      isMounted = false;
    };
  }, []);

  // Edit Modal State
  const [editingItem, setEditingItem] = useState<NotificationHistoryItem | null>(null);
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

    setIsUpdating(true);
    try {
      const nowIso = new Date().toISOString();
      const updatedData = {
        id: editingItem.id,
        title: editTitle.trim(),
        body: editBody.trim(),
        target_url: editTargetUrl.trim() || null,
        updated_at: nowIso
      };

      // 1. Send UPDATE to Supabase with updated_at = now()
      const { error: sbErr } = await supabase
        .from('notifications')
        .update({
          title: updatedData.title,
          body: updatedData.body,
          target_url: updatedData.target_url,
          updated_at: nowIso
        })
        .eq('id', editingItem.id);

      // 2. Fallback to API route if needed
      if (sbErr) {
        try {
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
            console.warn('[NotificationAdmin] Edit API returned error:', errData);
          }
        } catch (apiErr) {
          console.warn('[NotificationAdmin] Edit API fetch error:', apiErr);
        }
      }

      // 3. Broadcast Realtime event across Supabase channel
      const channel = supabase.channel('realtime_public_notifications');
      channel.send({
        type: 'broadcast',
        event: 'NOTIFICATION_UPDATED',
        payload: updatedData
      });

      // 4. Update local state
      setHistory(prev => prev.map(n => n.id === editingItem.id ? { ...n, ...updatedData } : n));
      setEditingItem(null);
      setResultMessage({
        type: 'success',
        text: 'تم تعديل الإشعار وبث التحديث لحظياً لجميع المستخدمين بنجاح.'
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
      // 1. Send DELETE to Supabase
      const { error: sbErr } = await supabase
        .from('notifications')
        .delete()
        .eq('id', item.id);

      // 2. Fallback to API route if needed
      if (sbErr) {
        try {
          const res = await fetch(`/api/notifications?action=delete&id=${item.id}`, {
            method: 'DELETE',
            headers: {
              'Authorization': `Bearer ${token}`
            }
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => null);
            console.warn('[NotificationAdmin] Delete API returned error:', errData);
          }
        } catch (apiErr) {
          console.warn('[NotificationAdmin] Delete API fetch error:', apiErr);
        }
      }

      // 3. Broadcast Realtime event to delete notification instantly across all clients
      const channel = supabase.channel('realtime_public_notifications');
      channel.send({
        type: 'broadcast',
        event: 'NOTIFICATION_DELETED',
        payload: { id: item.id }
      });

      // 4. Update local state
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
      if (template.targetUrl) {
        setTargetUrl(template.targetUrl);
      }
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
    
    // تجهيز كائن الإدخال المتعدد (Bulk Insert Payload)
    let insertPayload: any[] = [];
    if (isSendToAll) {
      insertPayload.push({
        title: title.trim(),
        body: body.trim(),
        target_url: targetUrl.trim() || null,
        sender_role: isFounder ? 'FOUNDER' : 'CO_FOUNDER',
        sender_name: isFounder ? 'المؤسس' : 'مساعد المؤسس',
        receiver_id: null
      });
    } else {
      insertPayload = selectedUserIds.map(id => ({
        title: title.trim(),
        body: body.trim(),
        target_url: targetUrl.trim() || null,
        sender_role: isFounder ? 'FOUNDER' : 'CO_FOUNDER',
        sender_name: isFounder ? 'المؤسس' : 'مساعد المؤسس',
        receiver_id: String(id)
      }));
    }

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
          target_url: targetUrl.trim() || null,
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
          text: successToastText,
          stats: data.stats
        });
        setTitle('');
        setBody('');
        setTargetUrl('');
        setSelectedTemplateIndex('');
        fetchHistoryAndStats();
      } else {
        // Fallback: If API had an issue, directly try inserting in Supabase for in-app realtime
        try {
          let { error: sbErr } = await supabase.from('notifications').insert(insertPayload);

          if (sbErr && (sbErr.code === 'PGRST204' || sbErr.message?.includes('column') || sbErr.code === '42703')) {
            const retryPayload = isSendToAll
              ? [{ title: title.trim(), body: body.trim(), receiver_id: null }]
              : selectedUserIds.map(id => ({
                  title: title.trim(),
                  body: body.trim(),
                  receiver_id: String(id)
                }));
            const retryRes = await supabase.from('notifications').insert(retryPayload);
            sbErr = retryRes.error;
          }

          if (!sbErr) {
            try {
              for (const p of insertPayload) {
                supabase.channel('public:notifications').send({
                  type: 'broadcast',
                  event: 'NOTIFICATION_UPDATED',
                  payload: p
                }).catch(() => {});
              }
            } catch {}

            setResultMessage({
              type: 'success',
              text: successToastText
            });
            setTitle('');
            setBody('');
            setTargetUrl('');
            setSelectedTemplateIndex('');
            fetchHistoryAndStats();
            return;
          }
        } catch (sbInsertErr) {
          console.warn('[NotificationAdmin] Supabase fallback insert warning:', sbInsertErr);
        }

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
                          className="px-2 py-1 text-[10px] font-bold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/70 hover:bg-[#d1fae5] rounded-lg transition-colors cursor-pointer flex items-center gap-1"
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
              <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" />
                  <span>رابط التوجيه (اختياري)</span>
                </span>
                <span className="text-[10px] text-[#78716c]">
                  بحث ذكي في المسارات والتحديات
                </span>
              </label>
              <SearchableRouteInput
                value={targetUrl}
                onChange={setTargetUrl}
                options={availableRoutes}
                placeholder="مثال: ابحث عن سورة، تحدي، أو اكتب /challenges"
              />
              <span className="text-[10px] text-[#78716c] block mt-1 text-right">
                ابحث باسم السورة أو التحدي (مثل: السيرة، الكهف، المتصدرين) أو اكتب رابطاً مخصصاً
              </span>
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
                      <span className="truncate max-w-[200px]">{item.target_url}</span>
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
                  <SearchableRouteInput
                    value={editTargetUrl}
                    onChange={setEditTargetUrl}
                    options={availableRoutes}
                    placeholder="مثال: ابحث عن سورة، تحدي، أو اكتب /challenges"
                  />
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

