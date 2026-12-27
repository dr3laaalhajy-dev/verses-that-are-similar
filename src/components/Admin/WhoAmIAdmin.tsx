import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  HelpCircle, Plus, Edit2, Trash2, Search, Filter, FolderPlus, Users, BookOpen, Shield, ChevronDown, Check, X,
  AlertCircle, RefreshCw, Layers, CheckCircle2, MessageSquare, Info
} from 'lucide-react';
import { composeWhoAmIAnswer, parseWhoAmIAnswer, WHO_AM_I_NAME_REQUIRED_MESSAGE } from '../../lib/whoAmI';
import { ADMIN_FOCUS_EVENT, type ActivityNavigationTarget } from '../../lib/adminActivityNavigation';
import { appAlert } from '../../lib/appDialog';
import { useBackLayer } from '../../lib/backLayers';

interface Category {
  id: string;
  name: string;
  description?: string | null;
  icon?: string | null;
  count: number;
}

interface Question {
  id: string;
  category: string;
  hint_1: string;
  hint_2: string;
  answer: string;
  created_at: string;
}

interface WhoAmIAdminProps {
  /** What the founder allows this admin (the server checks it too). */
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
  /** Opens the edit window of this question when the screen opens (from "بلاغات الأسئلة"). */
  editQuestion?: Pick<Question, 'id' | 'category' | 'hint_1' | 'hint_2' | 'answer'> | null;
  onEditOpened?: () => void;
}

type QuestionForm = { id?: string; category: string; hint_1: string; hint_2: string; answer: string; titles?: string };

function formOf(q: NonNullable<WhoAmIAdminProps['editQuestion']>): QuestionForm {
  return {
    id: q.id,
    category: q.category,
    hint_1: q.hint_1,
    hint_2: q.hint_2,
    answer: parseWhoAmIAnswer(q.answer).name,
    titles: parseWhoAmIAnswer(q.answer).titles.join(' / ')
  };
}

/** The admin token: the server only accepts question-bank changes from an admin. */
function adminHeaders(): Record<string, string> {
  let token: string | null = null;
  try {
    token = localStorage.getItem('quran_admin_token');
  } catch {
    token = null;
  }
  return token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
    : { 'Content-Type': 'application/json' };
}

export default function WhoAmIAdmin({ onNotify, editQuestion, onEditOpened, canAdd = true, canEdit = true, canDelete = true }: WhoAmIAdminProps) {
  // Tabs: 'questions' | 'categories'
  const [subTab, setSubTab] = useState<'questions' | 'categories'>('questions');

  // Data states
  const [categories, setCategories] = useState<Category[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onFocus = (e: Event) => {
      const detail = (e as CustomEvent<ActivityNavigationTarget>)?.detail;
      if (detail?.tab === 'who_am_i') {
        if (detail.subMode) setSubTab(detail.subMode);
        setSearchQuery('');
        setSelectedCategoryFilter('ALL');
      }
    };
    window.addEventListener(ADMIN_FOCUS_EVENT, onFocus);
    return () => window.removeEventListener(ADMIN_FOCUS_EVENT, onFocus);
  }, []);

  // Modals
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [categoryForm, setCategoryForm] = useState<{ id?: string; name: string; description: string; icon: string }>({
    name: '',
    description: '',
    icon: 'HelpCircle'
  });

  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(Boolean(editQuestion));
  useEffect(() => { if (editQuestion) onEditOpened?.(); }, []);
  useBackLayer(isCategoryModalOpen, () => setIsCategoryModalOpen(false));
  useBackLayer(isQuestionModalOpen, () => setIsQuestionModalOpen(false));
  // answer = the full name (required), titles = optional "لقب / لقب آخر". Saved together in the
  // same `answer` column as "الاسم الكامل / لقب" (no new column).
  const [questionForm, setQuestionForm] = useState<QuestionForm>(() => (editQuestion ? formOf(editQuestion) : {
    category: '',
    hint_1: '',
    hint_2: '',
    answer: ''
  }));

  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: 'category' | 'question';
    id: string;
    title: string;
  } | null>(null);
  useBackLayer(Boolean(deleteConfirm?.isOpen), () => setDeleteConfirm(null));

  // Body scroll lock when any modal is open
  useEffect(() => {
    const isAnyModalOpen = isCategoryModalOpen || isQuestionModalOpen || Boolean(deleteConfirm?.isOpen);
    if (isAnyModalOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isCategoryModalOpen, isQuestionModalOpen, deleteConfirm?.isOpen]);

  // Load Categories
  const fetchCategories = async () => {
    try {
      const res = await fetch('/api/who-am-i?action=categories');
      const data = await res.json();
      if (data.categories) {
        setCategories(data.categories);
        if (!questionForm.category && data.categories.length > 0) {
          setQuestionForm(prev => ({ ...prev, category: data.categories[0].name }));
        }
      }
    } catch (err) {
      console.error('Failed to load categories', err);
    }
  };

  // Load Questions
  const fetchQuestions = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ action: 'questions' });
      if (selectedCategoryFilter !== 'ALL') {
        params.append('category', selectedCategoryFilter);
      }
      if (searchQuery.trim()) {
        params.append('search', searchQuery.trim());
      }
      const res = await fetch(`/api/who-am-i?${params.toString()}`);
      const data = await res.json();
      if (data.questions) {
        setQuestions(data.questions);
      }
    } catch (err) {
      console.error('Failed to load questions', err);
      notify('فشل تحميل الأسئلة', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    fetchQuestions();
  }, [selectedCategoryFilter, searchQuery]);

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    if (onNotify) {
      onNotify(msg, type);
    } else {
      void appAlert(msg, { tone: type === 'error' ? 'danger' : 'success' });
    }
  };

  // ---------------- Category Handlers ----------------
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryForm.name.trim()) {
      notify('يرجى إدخال اسم الفئة', 'error');
      return;
    }

    try {
      const isEditing = Boolean(categoryForm.id);
      const res = await fetch('/api/who-am-i', {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({
          action: isEditing ? 'update-category' : 'add-category',
          id: categoryForm.id,
          name: categoryForm.name.trim(),
          description: categoryForm.description.trim(),
          icon: categoryForm.icon.trim() || 'HelpCircle'
        })
      });

      const data = await res.json();
      if (res.ok) {
        notify(isEditing ? 'تم تحديث الفئة بنجاح' : 'تمت إضافة الفئة بنجاح');
        setIsCategoryModalOpen(false);
        setCategoryForm({ name: '', description: '', icon: 'HelpCircle' });
        await fetchCategories();
      } else {
        notify(data.error || 'حدث خطأ أثناء حفظ الفئة', 'error');
      }
    } catch (err) {
      notify('فشل الاتصال بالخادم', 'error');
    }
  };

  const handleDeleteCategory = async (id: string) => {
    try {
      const res = await fetch('/api/who-am-i', {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({ action: 'delete-category', id })
      });
      if (res.ok) {
        notify('تم حذف الفئة بنجاح');
        setDeleteConfirm(null);
        await fetchCategories();
        await fetchQuestions();
      } else {
        notify('فشل حذف الفئة', 'error');
      }
    } catch (err) {
      notify('فشل الاتصال بالخادم', 'error');
    }
  };

  // ---------------- Question Handlers ----------------
  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    // The full name is required (the title is optional): nothing is saved without it.
    const fullAnswer = composeWhoAmIAnswer(questionForm.answer, questionForm.titles);
    if (!fullAnswer) {
      notify(WHO_AM_I_NAME_REQUIRED_MESSAGE, 'error');
      return;
    }
    if (!questionForm.hint_1.trim() || !questionForm.hint_2.trim()) {
      notify('يرجى ملء التلميحين', 'error');
      return;
    }

    const catName = questionForm.category || (categories[0]?.name ?? 'الصحابة');

    try {
      const isEditing = Boolean(questionForm.id);
      const res = await fetch('/api/who-am-i', {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({
          action: isEditing ? 'update-question' : 'add-question',
          id: questionForm.id,
          category: catName,
          hint_1: questionForm.hint_1.trim(),
          hint_2: questionForm.hint_2.trim(),
          answer: fullAnswer
        })
      });

      const data = await res.json();
      if (res.ok) {
        notify(isEditing ? 'تم تحديث السؤال بنجاح' : 'تمت إضافة السؤال بنجاح');
        setIsQuestionModalOpen(false);
        setQuestionForm({
          category: categories[0]?.name || 'الصحابة',
          hint_1: '',
          hint_2: '',
          answer: '',
          titles: ''
        });
        await fetchQuestions();
        await fetchCategories(); // refresh question counts
      } else {
        notify(data.error || 'حدث خطأ أثناء حفظ السؤال', 'error');
      }
    } catch (err) {
      notify('فشل الاتصال بالخادم', 'error');
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    try {
      const res = await fetch('/api/who-am-i', {
        method: 'POST',
        headers: adminHeaders(),
        body: JSON.stringify({ action: 'delete-question', id })
      });
      if (res.ok) {
        notify('تم حذف السؤال بنجاح');
        setDeleteConfirm(null);
        await fetchQuestions();
        await fetchCategories();
      } else {
        notify('فشل حذف السؤال', 'error');
      }
    } catch (err) {
      notify('فشل الاتصال بالخادم', 'error');
    }
  };

  const totalQuestionsCount = useMemo(() => {
    return categories.reduce((sum, c) => sum + (c.count || 0), 0);
  }, [categories]);

  return (
    <div className="space-y-3.5 text-right text-[#1c1917] dark:text-regalGold-100" dir="rtl">
      {/* Top Banner Card */}
      <div className="bg-white dark:bg-obsidian-900 p-3.5 sm:p-4 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[38px] h-[38px] rounded-[11px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100">إدارة تحدي "من أنا؟"</h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#dbeafe]/70 dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300">
                  نظام التلميحات المتدرجة
                </span>
              </div>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 truncate">
                التحكم بالفئات وبنك الأسئلة والتلميحات الذكية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="bg-[#faf8f2] dark:bg-obsidian-850 px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-center">
              <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 block">إجمالي الأسئلة</span>
              <span className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 tabular-nums">{totalQuestionsCount}</span>
            </div>
            <div className="bg-[#faf8f2] dark:bg-obsidian-850 px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-center">
              <span className="text-[10px] text-[#78716c] dark:text-regalGold-300/75 block">الفئات النشطة</span>
              <span className="text-sm sm:text-base font-bold text-[#065f46] dark:text-holyEmerald-400 tabular-nums">{categories.length}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs & Action Buttons */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-white dark:bg-obsidian-900 p-2.5 sm:p-3 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
        <div className="flex items-center gap-1 p-1 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setSubTab('questions')}
            className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg font-bold text-xs transition-colors cursor-pointer ${
              subTab === 'questions'
                ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'
                : 'text-[#57534e] dark:text-regalGold-200 hover:text-[#1c1917]'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>بنك الأسئلة</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold tabular-nums ${
              subTab === 'questions'
                ? 'bg-white/20 text-white'
                : 'bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400'
            }`}>
              {questions.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('categories')}
            className={`flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg font-bold text-xs transition-colors cursor-pointer ${
              subTab === 'categories'
                ? 'bg-[#064e3b] dark:bg-holyEmerald-600 text-white'
                : 'text-[#57534e] dark:text-regalGold-200 hover:text-[#1c1917]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>إدارة الفئات</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold tabular-nums ${
              subTab === 'categories'
                ? 'bg-white/20 text-white'
                : 'bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300'
            }`}>
              {categories.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          {!canAdd ? null : subTab === 'categories' ? (
            <button
              type="button"
              onClick={() => {
                setCategoryForm({ name: '', description: '', icon: 'HelpCircle' });
                setIsCategoryModalOpen(true);
              }}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>إضافة فئة جديدة</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setQuestionForm({
                  category: selectedCategoryFilter !== 'ALL' ? selectedCategoryFilter : (categories[0]?.name || 'الصحابة'),
                  hint_1: '',
                  hint_2: '',
                  answer: '',
                  titles: ''
                });
                setIsQuestionModalOpen(true);
              }}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>إضافة سؤال جديد</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              fetchCategories();
              fetchQuestions();
            }}
            title="تحديث البيانات"
            aria-label="تحديث البيانات"
            className="w-9 h-9 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 hover:bg-[#f5f5f4] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: QUESTIONS MANAGEMENT                              */}
      {/* ======================================================== */}
      {subTab === 'questions' && (
        <div className="space-y-3">
          {/* Filters Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white dark:bg-obsidian-900 p-3 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
            {/* Search Input */}
            <div className="relative sm:col-span-2">
              <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#78716c]" />
              <input
                type="text"
                placeholder="ابحث في نص التلميحات أو الإجابة..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pr-9 pl-3 py-2 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl text-xs sm:text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors"
              />
            </div>

            {/* Category Filter */}
            <div className="relative">
              <Filter className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#78716c] pointer-events-none" />
              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="w-full pr-9 pl-3 py-2 bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl text-xs sm:text-[13px] font-bold text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors appearance-none cursor-pointer"
              >
                <option value="ALL">جميع الفئات ({totalQuestionsCount})</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({c.count || 0})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Questions List */}
          {isLoading ? (
            <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20">
              <RefreshCw className="w-6 h-6 text-[#065f46] animate-spin mx-auto mb-2" />
              <p className="text-[#78716c] text-xs font-medium">جاري تحميل بنك الأسئلة...</p>
            </div>
          ) : questions.length === 0 ? (
            <div className="py-12 text-center bg-white dark:bg-obsidian-900 rounded-[18px] border-[0.5px] border-dashed border-[#e7e0cc] dark:border-regalGold-500/20">
              <HelpCircle className="w-9 h-9 text-[#a8a29e] mx-auto mb-2" />
              <h3 className="text-sm font-bold text-[#1c1917] dark:text-regalGold-100">لا توجد أسئلة مطابقة</h3>
              <p className="text-[#78716c] text-xs mt-1">
                {searchQuery ? 'جرّب البحث بكلمات أخرى أو اختر فئة مختلفة' : 'ابدأ بإضافة أول سؤال في هذا التصنيف'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {questions.map((q, idx) => (
                <div
                  key={q.id}
                  data-who-am-i-question={q.id}
                  className="bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#faf8f2]/40 dark:hover:bg-obsidian-850/40 transition-colors flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                        <span className="w-6 h-6 rounded-[7px] bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 text-[11px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 text-[11px] font-bold">
                          {q.category}
                        </span>
                        <div className="flex items-center gap-1 text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-400 bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 px-2 py-0.5 rounded-lg">
                          <span>الإجابة:</span>
                          <span>{q.answer}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {canEdit && <button
                          type="button"
                          onClick={() => {
                            setQuestionForm(formOf(q));
                            setIsQuestionModalOpen(true);
                          }}
                          className="w-7 h-7 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:text-[#064e3b] text-[#57534e] dark:text-regalGold-200 flex items-center justify-center transition-colors cursor-pointer"
                          title="تعديل السؤال"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>}
                        {canDelete && <button
                          type="button"
                          onClick={() => {
                            setDeleteConfirm({
                              isOpen: true,
                              type: 'question',
                              id: q.id,
                              title: `السؤال الخاص بـ: "${q.answer}"`
                            });
                          }}
                          className="w-7 h-7 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#fee2e2] hover:text-[#b91c1c] text-[#57534e] dark:text-regalGold-200 flex items-center justify-center transition-colors cursor-pointer"
                          title="حذف السؤال"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>}
                      </div>
                    </div>

                    {/* Hint 1 */}
                    <div className="p-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#92400e] dark:text-regalGold-400 mb-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#92400e] dark:bg-regalGold-400 inline-block" />
                        <span>التلميح الأول (الصعب - ١٠ نقاط):</span>
                      </div>
                      <p className="text-xs text-[#1c1917] dark:text-regalGold-100 leading-relaxed">
                        {q.hint_1}
                      </p>
                    </div>

                    {/* Hint 2 */}
                    <div className="p-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold text-[#1e3a8a] dark:text-sky-300 mb-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#1e3a8a] dark:bg-sky-400 inline-block" />
                        <span>التلميح الثاني (السهل - ٥ نقاط):</span>
                      </div>
                      <p className="text-xs text-[#1c1917] dark:text-regalGold-100 leading-relaxed">
                        {q.hint_2}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: CATEGORIES MANAGEMENT                            */}
      {/* ======================================================== */}
      {subTab === 'categories' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {categories.map((cat) => (
            <div
              key={cat.id}
              data-who-am-i-category={cat.id}
              className="bg-white dark:bg-obsidian-900 p-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 flex flex-col justify-between gap-2.5"
            >
              <div>
                <div className="flex items-start justify-between gap-2.5 mb-2">
                  <div className="w-[34px] h-[34px] rounded-[10px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center shrink-0">
                    <HelpCircle className="w-[18px] h-[18px]" />
                  </div>
                  <div className="flex items-center gap-1">
                    {canEdit && <button
                      type="button"
                      onClick={() => {
                        setCategoryForm({
                          id: cat.id,
                          name: cat.name,
                          description: cat.description || '',
                          icon: cat.icon || 'HelpCircle'
                        });
                        setIsCategoryModalOpen(true);
                      }}
                      className="w-7 h-7 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:text-[#064e3b] text-[#57534e] dark:text-regalGold-200 flex items-center justify-center transition-colors cursor-pointer"
                      title="تعديل الفئة"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>}
                    {canDelete && <button
                      type="button"
                      onClick={() => {
                        setDeleteConfirm({
                          isOpen: true,
                          type: 'category',
                          id: cat.id,
                          title: `الفئة: "${cat.name}"`
                        });
                      }}
                      className="w-7 h-7 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 hover:bg-[#fee2e2] hover:text-[#b91c1c] text-[#57534e] dark:text-regalGold-200 flex items-center justify-center transition-colors cursor-pointer"
                      title="حذف الفئة"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>}
                  </div>
                </div>

                <h4 className="text-[14px] font-bold text-[#1c1917] dark:text-regalGold-100">{cat.name}</h4>
                <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5 leading-relaxed line-clamp-2">
                  {cat.description || 'لا يوجد وصف مضاف لهذه الفئة'}
                </p>
              </div>

              <div className="pt-2.5 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex items-center justify-between">
                <span className="text-[11px] text-[#78716c] dark:text-regalGold-300/75">الأسئلة المتوفرة:</span>
                <span className="px-2 py-0.5 rounded-lg bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 text-[11px] font-bold">
                  {cat.count || 0} سؤال
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: ADD / EDIT CATEGORY                               */}
      {/* ======================================================== */}
      <AnimatePresence>
        {isCategoryModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-white dark:bg-obsidian-900 w-full max-w-md rounded-[20px] p-5 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-[34px] h-[34px] rounded-[10px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center">
                    <FolderPlus className="w-[18px] h-[18px]" />
                  </div>
                  <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">
                    {categoryForm.id ? 'تعديل الفئة' : 'إضافة فئة جديدة'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="w-8 h-8 rounded-full text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveCategory} className="space-y-3.5">
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    اسم الفئة <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: الصحابة، الأنبياء، العلماء، الغزوات..."
                    value={categoryForm.name}
                    onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-medium text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    الوصف (اختياري)
                  </label>
                  <textarea
                    rows={3}
                    placeholder="وصف مختصر يوضح محتوى الأسئلة في هذه الفئة..."
                    value={categoryForm.description}
                    onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-medium text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors resize-none"
                  />
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="submit"
                    className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-xl font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                  >
                    {categoryForm.id ? 'حفظ التعديلات' : 'إضافة الفئة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCategoryModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#57534e] dark:text-regalGold-200 font-bold text-xs sm:text-sm hover:bg-[#f5f5f4] transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ======================================================== */}
      {/* MODAL: ADD / EDIT QUESTION                               */}
      {/* ======================================================== */}
      <AnimatePresence>
        {isQuestionModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-white dark:bg-obsidian-900 w-full max-w-lg rounded-[20px] p-5 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-right max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-[34px] h-[34px] rounded-[10px] bg-[#dbeafe] dark:bg-sky-500/15 text-[#1e3a8a] dark:text-sky-300 flex items-center justify-center">
                    <HelpCircle className="w-[18px] h-[18px]" />
                  </div>
                  <h3 className="text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100">
                    {questionForm.id ? 'تعديل السؤال' : 'إضافة سؤال جديد'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsQuestionModalOpen(false)}
                  className="w-8 h-8 rounded-full text-[#78716c] hover:text-[#1c1917] hover:bg-[#faf8f2] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveQuestion} className="space-y-3.5">
                {/* Category Dropdown */}
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    الفئة <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={questionForm.category}
                    onChange={(e) => setQuestionForm({ ...questionForm, category: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors cursor-pointer"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Hint 1 */}
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    التلميح الأول (الصعب - المرحلة الأولى 10 نقاط) <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    required
                    placeholder="مثال: أسلم في السنة السادسة للبعثة بعد أن ضرب أبا جهل بقوسه، واستشهد في أحد..."
                    value={questionForm.hint_1}
                    onChange={(e) => setQuestionForm({ ...questionForm, hint_1: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-medium text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors resize-none"
                  />
                </div>

                {/* Hint 2 */}
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    التلميح الثاني (السهل - المرحلة الثانية 5 نقاط) <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={2}
                    required
                    placeholder="مثال: هو عم النبي ﷺ وأخوه في الرضاعة، ولقبه 'أسد الله'..."
                    value={questionForm.hint_2}
                    onChange={(e) => setQuestionForm({ ...questionForm, hint_2: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-xs font-medium text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors resize-none"
                  />
                </div>

                {/* Answer: full name (required) + titles (optional), saved as "الاسم / لقب" */}
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    الاسم الكامل <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="مثال: عمر بن الخطاب"
                    value={questionForm.answer}
                    onChange={(e) => setQuestionForm({ ...questionForm, answer: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                    data-testid="who-am-i-answer-name"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#57534e] dark:text-regalGold-300/75 mb-1">
                    اللقب <span className="text-slate-400 font-bold">(اختياري)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="مثال: الفاروق (لأكثر من لقب: الفاروق / أبو حفص)"
                    value={questionForm.titles ?? ''}
                    onChange={(e) => setQuestionForm({ ...questionForm, titles: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-sm font-bold text-[#1c1917] dark:text-regalGold-100 focus:outline-none focus:border-[#065f46] focus:bg-white transition-colors"
                    data-testid="who-am-i-answer-titles"
                  />
                  <span className="text-[11px] text-[#78716c] font-medium block mt-1" data-testid="who-am-i-answer-format">
                    الصيغة: الاسم الكامل / لقب / لقب آخر — مثال: عمر بن الخطاب / الفاروق
                  </span>
                  <span className="text-[10px] text-[#a8a29e] block mt-0.5">
                    * يُقبل الاسم كاملًا أو أي لقب أو كلمات من الاسم مع لقب. يقوم النظام تلقائياً بتطبيع الحروف العربية وإزالة التشكيل والأل التعريفية عند المقارنة.
                  </span>
                </div>

                <div className="pt-2 flex items-center gap-2">
                  <button
                    type="submit"
                    className="flex-1 py-2.5 bg-[#064e3b] hover:bg-[#053e2f] dark:bg-holyEmerald-600 text-white rounded-xl font-bold text-xs sm:text-sm transition-colors cursor-pointer"
                  >
                    {questionForm.id ? 'حفظ التعديلات' : 'إضافة السؤال'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsQuestionModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#57534e] dark:text-regalGold-200 font-bold text-xs sm:text-sm hover:bg-[#f5f5f4] transition-colors cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ======================================================== */}
      {/* CONFIRM DELETE MODAL                                     */}
      {/* ======================================================== */}
      <AnimatePresence>
        {deleteConfirm?.isOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-white dark:bg-obsidian-900 w-full max-w-sm rounded-[20px] p-5 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-center max-h-[90vh] overflow-y-auto"
            >
              <div className="w-11 h-11 rounded-[12px] bg-[#fee2e2] text-[#b91c1c] flex items-center justify-center mx-auto mb-3">
                <Trash2 className="w-5 h-5" />
              </div>
              <h4 className="text-[15px] font-bold text-[#1c1917] dark:text-regalGold-100 mb-1">تأكيد عملية الحذف</h4>
              <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mb-4">
                هل أنت متأكد من رغبتك في حذف {deleteConfirm.title}؟ لا يمكن التراجع عن هذا الإجراء.
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (deleteConfirm.type === 'category') {
                      handleDeleteCategory(deleteConfirm.id);
                    } else {
                      handleDeleteQuestion(deleteConfirm.id);
                    }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-[#b91c1c] hover:bg-[#991b1b] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  نعم، احذف
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="flex-1 py-2.5 rounded-xl bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] text-[#57534e] dark:text-regalGold-200 text-xs font-bold hover:bg-[#f5f5f4] transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

