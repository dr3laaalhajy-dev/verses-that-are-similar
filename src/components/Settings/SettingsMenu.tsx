/**
 * The look of the settings screen: the profile card, the grouped rows, and the flat bar of each
 * inner page. The screen uses the app background and the main area's 12px side margins (no panel
 * of its own). Presentational only (no hooks, no state, no API): SettingsView owns every handler.
 */
import React from 'react';
import {
  ArrowRight,
  Award,
  Ban,
  Bell,
  BookOpen,
  BookOpenCheck,
  Check,
  ChevronLeft,
  Copy,
  Download,
  FileText,
  Frame,
  Lock,
  LogOut,
  Moon,
  Pencil,
  Radio,
  ShieldCheck,
  Star,
  Sun,
  Trash2,
  Type,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { FONT_SIZE_LABELS, type FontSizeOption } from '../../lib/userPreferences';

/** The inner pages; 'main' is the grouped list. */
export type SettingsPageId = 'main' | 'profile' | 'password' | 'blocked' | 'avatar' | 'frames' | 'certificates' | 'admin';

/** Title of each inner page (also the row text in the list). */
export const SETTINGS_PAGE_TITLES: Record<Exclude<SettingsPageId, 'main'>, string> = {
  profile: 'البيانات الشخصية',
  password: 'كلمة المرور',
  blocked: 'اللاعبون المحظورون',
  avatar: 'صورة البروفايل',
  frames: 'إطارات الصورة',
  certificates: 'إنجازاتي',
  admin: 'لوحة الإدارة',
};

/** The version shown in the footer (was "إصدار التطبيق v2.5" in the old admin box). */
export const SETTINGS_APP_VERSION = '2.5';

export const SETTINGS_IPHONE_PUSH_HINT =
  'لمستخدمي الآيفون: أضف التطبيق إلى الشاشة الرئيسية أولاً "Add to Home Screen" لتتمكن من تفعيل واستقبال إشعارات الويب.';
export const SETTINGS_PUSH_OFF_HINT = 'تم إيقاف الإشعارات وإلغاء تسجيل هذا الجهاز';

/**
 * Inner page bar: flat and white, edge to edge right under the app bar (it cancels the main
 * area's side padding), with a back arrow and the page title.
 */
export function SettingsPageBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div
      data-settings-top
      className="-mx-3 sm:-mx-6 bg-white border-b border-[#e7e0cc] dark:bg-[#181D21] dark:border-zinc-800 flex items-center gap-2 px-3 sm:px-6 py-2"
    >
      <button
        type="button"
        onClick={onBack}
        aria-label="رجوع إلى الإعدادات"
        data-settings-back
        className="w-9 h-9 rounded-full hover:bg-[#f5f5f4] dark:hover:bg-zinc-800 text-[#1c1917] dark:text-zinc-100 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
      >
        <ArrowRight className="w-5 h-5" />
      </button>
      <h1 className="flex-1 text-base font-medium text-[#1c1917] dark:text-zinc-100">{title}</h1>
    </div>
  );
}

/** Profile card at the top of the list: picture, name, @username, one-tap copyable MT id, and the pencil. */
export function SettingsProfileCard({
  avatarId,
  name,
  username,
  uniqueId,
  idCopied = false,
  onCopyUniqueId,
  onEditAvatar,
}: {
  avatarId: string | null;
  name: string;
  username: string;
  uniqueId: string | null;
  idCopied?: boolean;
  onCopyUniqueId?: () => void;
  onEditAvatar: () => void;
}) {
  return (
    <div
      data-settings-profile-card
      className="mt-3 bg-white dark:bg-[#181D21] rounded-[18px] border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 p-3.5 flex items-center gap-3"
    >
      {/* The picture opens the picture picker; the small pencil says it can be changed. */}
      <button
        type="button"
        onClick={onEditAvatar}
        aria-label="تغيير صورة البروفايل"
        data-settings-avatar
        className="relative w-14 h-14 shrink-0 cursor-pointer active:scale-95 transition-all"
      >
        <span className="w-14 h-14 rounded-full overflow-hidden bg-[#d1fae5] text-[#064e3b] text-xl font-bold flex items-center justify-center">
          <PlayerAvatar avatarId={avatarId} name={name} fallback="ع" />
        </span>
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-full bg-white border border-[#e7e0cc] text-[#065f46] flex items-center justify-center shadow-sm"
        >
          <Pencil className="w-3 h-3" />
        </span>
      </button>
      <div className="min-w-0 flex-1">
        <b className="block text-base font-medium text-[#1c1917] dark:text-zinc-100 truncate">{name}</b>
        {username && (
          <span className="block text-xs text-[#78716c] dark:text-zinc-400 mt-0.5 truncate" dir="ltr" style={{ textAlign: 'right' }}>
            @{username}
          </span>
        )}
        {uniqueId && (
          <div className="mt-1 flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={onCopyUniqueId}
              data-settings-copy-id
              aria-label={idCopied ? 'تم نسخ معرف اللاعب' : 'نسخ معرف اللاعب'}
              className="inline-flex items-center gap-1.5 min-h-[24px] text-[11px] bg-[#fef3c7] hover:bg-[#fde68a] dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-[#92400e] dark:text-amber-300 border border-[#f59e0b]/25 px-2 py-0.5 rounded-lg font-mono cursor-pointer active:scale-95 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#064e3b]"
            >
              <span>{uniqueId}</span>
              {idCopied ? (
                <Check className="w-3 h-3 text-[#065f46] dark:text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 opacity-80 shrink-0" aria-hidden="true" />
              )}
            </button>
            <span
              role="status"
              data-settings-copy-status
              className={`text-[11px] font-medium transition-opacity duration-150 ${
                idCopied ? 'opacity-100 text-[#065f46] dark:text-emerald-400' : 'opacity-0 pointer-events-none select-none'
              }`}
            >
              {idCopied ? 'تم النسخ' : ''}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function GroupLabel({ children }: { children?: React.ReactNode }) {
  return <div className="text-xs text-[#78716c] dark:text-zinc-400 mt-4 mb-1.5 mx-1.5 min-h-[1em]">{children}</div>;
}

function Group({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden [&>*:last-child]:border-b-0">
      {children}
    </div>
  );
}

const ROW_CLASS =
  'w-full flex items-center gap-3 px-3.5 py-3 bg-transparent text-right border-b-[0.5px] border-[#efeae0] dark:border-zinc-800 cursor-pointer hover:bg-[#faf8f2] dark:hover:bg-zinc-800/60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#064e3b]';

function RowIcon({ bg, color, children }: { bg: string; color: string; children: React.ReactNode }) {
  return (
    <span
      className="w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0"
      style={{ background: bg, color }}
    >
      {children}
    </span>
  );
}

/** One row: icon, text, and (unless it acts at once) the arrow. */
export function SettingsRow({
  id,
  icon,
  bg,
  color,
  text,
  onClick,
  danger = false,
  arrow = true,
  sub,
}: {
  id: string;
  icon: React.ReactNode;
  bg: string;
  color: string;
  text: string;
  onClick: () => void;
  danger?: boolean;
  arrow?: boolean;
  /** A short second line under the text. */
  sub?: string;
}) {
  return (
    <button type="button" data-settings-row={id} onClick={onClick} className={ROW_CLASS}>
      <RowIcon bg={bg} color={color}>{icon}</RowIcon>
      <span className={`flex-1 text-[15px] ${danger ? 'text-[#b91c1c] dark:text-red-400' : 'text-[#1c1917] dark:text-zinc-100'}`}>
        {text}
        {sub && <span data-settings-row-sub className="block text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">{sub}</span>}
      </span>
      {arrow && <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] dark:text-zinc-500 shrink-0" />}
    </button>
  );
}

/** Accessible boolean switch row matching the Notifications switch visual language. */
export function SettingsSwitchRow({
  id,
  icon,
  bg,
  color,
  text,
  sub,
  checked,
  onToggle,
}: {
  id: string;
  icon: React.ReactNode;
  bg: string;
  color: string;
  text: string;
  sub?: string;
  checked: boolean;
  onToggle?: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-settings-row={id}
      onClick={onToggle}
      className={ROW_CLASS}
    >
      <RowIcon bg={bg} color={color}>{icon}</RowIcon>
      <span className="flex-1 text-[15px] text-[#1c1917] dark:text-zinc-100">
        {text}
        {sub && <span data-settings-row-sub className="block text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">{sub}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`relative w-[42px] h-6 rounded-xl shrink-0 transition-colors ${checked ? 'bg-[#064e3b] dark:bg-emerald-600' : 'bg-[#d6d3d1] dark:bg-zinc-700'}`}
      >
        <span
          className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all"
          style={checked ? { left: 2 } : { right: 2 }}
        />
      </span>
    </button>
  );
}

/** Segmented option row (e.g. font size small / medium / large) inside a Settings group. */
export function SettingsFontSizeRow({
  value,
  onChange,
}: {
  value: FontSizeOption;
  onChange?: (next: FontSizeOption) => void;
}) {
  return (
    <div
      data-settings-row="fontSize"
      className="w-full flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-3 border-b-[0.5px] border-[#efeae0] dark:border-zinc-800"
    >
      <div className="flex items-center gap-3 min-w-0">
        <RowIcon bg="#ede9fe" color="#5b21b6">
          <Type className={ICON} />
        </RowIcon>
        <div className="text-right">
          <span className="block text-[15px] text-[#1c1917] dark:text-zinc-100">حجم الخط</span>
          <span className="block text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">تخصيص حجم القراءة والواجهة</span>
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label="حجم الخط"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#faf8f2] dark:bg-zinc-900 border-[0.5px] border-[#e7e0cc] dark:border-zinc-700 shrink-0 mr-auto"
      >
        {FONT_SIZE_LABELS.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-font-size-option={opt.id}
              onClick={() => onChange?.(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#064e3b] ${
                active
                  ? 'bg-[#064e3b] text-[#ffffff] shadow-xs'
                  : 'text-[#57534e] dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-zinc-800'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Notifications row: a switch. On = permission granted (it cannot be taken back from the app). */
export function SettingsNotificationsRow({
  granted,
  loading,
  hint,
  onToggle,
  adhkarEnabled = true,
  occasionsEnabled = true,
  onToggleAdhkar,
  onToggleOccasions,
}: {
  granted: boolean;
  loading: boolean;
  hint: string | null;
  onToggle: () => void;
  adhkarEnabled?: boolean;
  occasionsEnabled?: boolean;
  onToggleAdhkar?: () => void;
  onToggleOccasions?: () => void;
}) {
  return (
    <div className="border-b-[0.5px] border-[#efeae0] dark:border-zinc-800">
      <button
        type="button"
        role="switch"
        aria-checked={granted}
        aria-busy={loading}
        disabled={loading}
        data-settings-row="notifications"
        onClick={onToggle}
        className={`${ROW_CLASS} border-b-0 disabled:cursor-wait`}
      >
        <RowIcon bg="#d1fae5" color="#065f46"><Bell className="w-[18px] h-[18px]" /></RowIcon>
        <span className="flex-1 text-[15px] text-[#1c1917] dark:text-zinc-100">
          الإشعارات
          {loading && <span className="text-xs text-[#78716c] dark:text-zinc-400 mr-2">جاري التحديث...</span>}
          {!loading && (
            <span className="block text-xs text-[#78716c] dark:text-zinc-400 mt-0.5">
              {granted ? 'مفعّلة لهذا الجهاز — اضغط للإيقاف' : 'متوقفة — اضغط لتفعيل الإشعارات'}
            </span>
          )}
        </span>
        <span
          aria-hidden="true"
          className={`relative w-[42px] h-6 rounded-xl shrink-0 transition-colors ${granted ? 'bg-[#064e3b] dark:bg-emerald-600' : 'bg-[#d6d3d1] dark:bg-zinc-700'} ${loading ? 'opacity-60' : ''}`}
        >
          <span
            className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all"
            style={granted ? { left: 2 } : { right: 2 }}
          />
        </span>
      </button>
      {onToggleAdhkar && onToggleOccasions && (
        <div className="px-3.5 pb-3">
          <div className="rounded-xl bg-[#faf8f2] dark:bg-zinc-900/70 border-[0.5px] border-[#efeae0] dark:border-zinc-800 divide-y-[0.5px] divide-[#efeae0] dark:divide-zinc-800 overflow-hidden">
          <button
            type="button"
            role="switch"
            aria-checked={adhkarEnabled}
            data-notification-pref="adhkar"
            onClick={onToggleAdhkar}
            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-right hover:bg-[#f5f5f4]/60 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <span className="block text-xs font-bold text-[#1c1917] dark:text-zinc-100">
                إشعارات أذكار الصباح والمساء
              </span>
              <span className="block text-[11px] text-[#78716c] dark:text-zinc-400 mt-0.5">
                تذكير يومي بأذكار الصباح والمساء وفتحها مباشرة
              </span>
            </div>
            <span
              aria-hidden="true"
              className={`relative w-[36px] h-5 rounded-xl shrink-0 transition-colors ${adhkarEnabled ? 'bg-[#064e3b] dark:bg-emerald-600' : 'bg-[#d6d3d1] dark:bg-zinc-700'}`}
            >
              <span
                className="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-all"
                style={adhkarEnabled ? { left: 2 } : { right: 2 }}
              />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={occasionsEnabled}
            data-notification-pref="occasions"
            onClick={onToggleOccasions}
            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-right hover:bg-[#f5f5f4]/60 dark:hover:bg-zinc-800/50 transition-colors cursor-pointer"
          >
            <div className="min-w-0">
              <span className="block text-xs font-bold text-[#1c1917] dark:text-zinc-100">
                إشعارات مواسم الطاعات وسنن الأيام
              </span>
              <span className="block text-[11px] text-[#78716c] dark:text-zinc-400 mt-0.5">
                تنبيه قبل كل موسم طاعة بيوم مع فضله وثوابه
              </span>
            </div>
            <span
              aria-hidden="true"
              className={`relative w-[36px] h-5 rounded-xl shrink-0 transition-colors ${occasionsEnabled ? 'bg-[#064e3b] dark:bg-emerald-600' : 'bg-[#d6d3d1] dark:bg-zinc-700'}`}
            >
              <span
                className="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-all"
                style={occasionsEnabled ? { left: 2 } : { right: 2 }}
              />
            </span>
          </button>
          </div>
        </div>
      )}
      {hint && (
        <p role="status" data-settings-push-hint className="px-3.5 pb-2.5 -mt-1 text-[11px] leading-relaxed text-[#78716c] dark:text-zinc-400">
          {hint}
        </p>
      )}
    </div>
  );
}

export interface SettingsMenuProps {
  avatarId: string | null;
  name: string;
  username: string;
  uniqueId: string | null;
  idCopied?: boolean;
  onCopyUniqueId?: () => void;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  fontSize?: FontSizeOption;
  onChangeFontSize?: (size: FontSizeOption) => void;
  showDailyAyah?: boolean;
  onToggleDailyAyah?: () => void;
  receiveInvites?: boolean;
  onToggleReceiveInvites?: () => void;
  showOnlineStatus?: boolean;
  onToggleShowOnlineStatus?: () => void;
  pushGranted: boolean;
  pushLoading: boolean;
  pushHint: string | null;
  adhkarNotifications?: boolean;
  occasionsNotifications?: boolean;
  onToggleAdhkarNotifications?: () => void;
  onToggleOccasionsNotifications?: () => void;
  showAdminRow: boolean;
  /** Under "لوحة الإدارة": enter with the PIN, or activate first. */
  adminRowSub?: string;
  installSub?: string;
  onInstallApp?: () => void;
  rateSub?: string;
  onOpenRateApp?: () => void;
  onOpenPage: (page: Exclude<SettingsPageId, 'main'>) => void;
  onToggleNotifications: () => void;
  onOpenGuide: () => void;
  onOpenAdmin: () => void;
  onOpenPrivacy: () => void;
  onOpenTerms: () => void;
  onLogout: () => void;
  onDeleteAccount: () => void;
}

const ICON = 'w-[18px] h-[18px]';

/** The main settings screen: profile card, then the groups (right under the app bar). */
export function SettingsMenu(p: SettingsMenuProps) {
  const darkMode = Boolean(p.darkMode);
  const fontSize: FontSizeOption = p.fontSize ?? 'medium';
  const showDailyAyah = p.showDailyAyah !== false;
  const receiveInvites = p.receiveInvites !== false;
  const showOnlineStatus = p.showOnlineStatus !== false;

  return (
    <div data-settings-menu>
      <SettingsProfileCard
        avatarId={p.avatarId}
        name={p.name}
        username={p.username}
        uniqueId={p.uniqueId}
        idCopied={Boolean(p.idCopied)}
        onCopyUniqueId={p.onCopyUniqueId}
        onEditAvatar={() => p.onOpenPage('avatar')}
      />

      <GroupLabel>الحساب</GroupLabel>
      <Group>
        <SettingsRow id="profile" icon={<UserRound className={ICON} />} bg="#d1fae5" color="#065f46"
          text={SETTINGS_PAGE_TITLES.profile} onClick={() => p.onOpenPage('profile')} />
        <SettingsRow id="password" icon={<Lock className={ICON} />} bg="#dbeafe" color="#1e3a8a"
          text={SETTINGS_PAGE_TITLES.password} onClick={() => p.onOpenPage('password')} />
        <SettingsRow id="blocked" icon={<Ban className={ICON} />} bg="#fee2e2" color="#b91c1c"
          text={SETTINGS_PAGE_TITLES.blocked} onClick={() => p.onOpenPage('blocked')} />
      </Group>

      <GroupLabel>إنجازاتك</GroupLabel>
      <Group>
        <SettingsRow id="frames" icon={<Frame className={ICON} />} bg="#fef3c7" color="#92400e"
          text={SETTINGS_PAGE_TITLES.frames} onClick={() => p.onOpenPage('frames')} />
        <SettingsRow id="certificates" icon={<Award className={ICON} />} bg="#ffedd5" color="#9a3412"
          text={SETTINGS_PAGE_TITLES.certificates} onClick={() => p.onOpenPage('certificates')} />
      </Group>

      <GroupLabel>المظهر والعرض</GroupLabel>
      <Group>
        <SettingsSwitchRow
          id="darkMode"
          icon={darkMode ? <Moon className={ICON} /> : <Sun className={ICON} />}
          bg="#fef3c7"
          color="#92400e"
          text="الوضع الليلي"
          sub={darkMode ? 'مفعّل — مريح للقراءة الليلية' : 'المظهر الفاتح الافتراضي'}
          checked={darkMode}
          onToggle={p.onToggleDarkMode}
        />
        <SettingsFontSizeRow value={fontSize} onChange={p.onChangeFontSize} />
        <SettingsSwitchRow
          id="dailyAyah"
          icon={<BookOpenCheck className={ICON} />}
          bg="#d1fae5"
          color="#065f46"
          text="آية اليوم"
          sub={showDailyAyah ? 'تظهر في أعلى الشاشة الرئيسية' : 'مخفية من الشاشة الرئيسية'}
          checked={showDailyAyah}
          onToggle={p.onToggleDailyAyah}
        />
      </Group>

      <GroupLabel>الخصوصية واللعب</GroupLabel>
      <Group>
        <SettingsSwitchRow
          id="receiveInvites"
          icon={<UserPlus className={ICON} />}
          bg="#dbeafe"
          color="#1e3a8a"
          text="استقبال دعوات الأصدقاء"
          sub={receiveInvites ? 'استلام دعوات الغرف والتحديات المباشرة' : 'متوقفة مؤقتاً — لن تظهر لك دعوات اللعب'}
          checked={receiveInvites}
          onToggle={p.onToggleReceiveInvites}
        />
        <SettingsSwitchRow
          id="showOnlineStatus"
          icon={<Radio className={ICON} />}
          bg="#dcfce7"
          color="#166534"
          text="إظهار حالة متصل الآن"
          sub={showOnlineStatus ? 'يظهر للأصدقاء أنك متواجد الآن' : 'حالة التواجد مخفية عن الأصدقاء'}
          checked={showOnlineStatus}
          onToggle={p.onToggleShowOnlineStatus}
        />
      </Group>

      <GroupLabel>التطبيق</GroupLabel>
      <Group>
        <SettingsNotificationsRow granted={p.pushGranted} loading={p.pushLoading} hint={p.pushHint}
          onToggle={p.onToggleNotifications}
          adhkarEnabled={p.adhkarNotifications !== false}
          occasionsEnabled={p.occasionsNotifications !== false}
          onToggleAdhkar={p.onToggleAdhkarNotifications}
          onToggleOccasions={p.onToggleOccasionsNotifications} />
        <SettingsRow id="guide" icon={<BookOpen className={ICON} />} bg="#dbeafe" color="#1e3a8a"
          text="دليل متين" onClick={p.onOpenGuide} />
        <SettingsRow id="install" icon={<Download className={ICON} />} bg="#e0f2fe" color="#0369a1"
          text="تثبيت التطبيق" sub={p.installSub || 'تثبيت على الهاتف أو الكمبيوتر'}
          onClick={p.onInstallApp ?? (() => {})} />
        <SettingsRow id="rate" icon={<Star className={ICON} />} bg="#fef3c7" color="#b45309"
          text="تقييم التطبيق" sub={p.rateSub || 'شاركنا تقييمك وملاحظاتك'}
          onClick={p.onOpenRateApp ?? (() => {})} />
        {p.showAdminRow && (
          <SettingsRow id="admin" icon={<ShieldCheck className={ICON} />} bg="#d1fae5" color="#065f46"
            text={SETTINGS_PAGE_TITLES.admin} sub={p.adminRowSub} onClick={p.onOpenAdmin} />
        )}
      </Group>

      <GroupLabel>القانونية</GroupLabel>
      <Group>
        <SettingsRow id="privacy" icon={<ShieldCheck className={ICON} />} bg="#f5f5f4" color="#57534e"
          text="سياسة الخصوصية" onClick={p.onOpenPrivacy} />
        <SettingsRow id="terms" icon={<FileText className={ICON} />} bg="#f5f5f4" color="#57534e"
          text="شروط الاستخدام" onClick={p.onOpenTerms} />
      </Group>

      <GroupLabel />
      <Group>
        <SettingsRow id="logout" icon={<LogOut className={ICON} />} bg="#f5f5f4" color="#57534e"
          text="تسجيل الخروج" onClick={p.onLogout} arrow={false} />
        <SettingsRow id="delete" icon={<Trash2 className={ICON} />} bg="#fee2e2" color="#b91c1c"
          text="حذف الحساب نهائياً" onClick={p.onDeleteAccount} arrow={false} danger />
      </Group>

      <div className="text-center text-[11px] text-[#a8a29e] dark:text-zinc-500 pt-3.5 pb-[18px]">
        متين، الإصدار {SETTINGS_APP_VERSION}
      </div>
    </div>
  );
}

/** An inner page: the flat bar with "back to the list", then the section's own content. */
export function SettingsSubPage({
  page,
  onBack,
  children,
  bare = false,
}: {
  page: Exclude<SettingsPageId, 'main'>;
  onBack: () => void;
  children: React.ReactNode;
  /** The page lays out its own white cards (achievements); no shared box. */
  bare?: boolean;
}) {
  return (
    <div data-settings-page={page}>
      <SettingsPageBar title={SETTINGS_PAGE_TITLES[page]} onBack={onBack} />
      {bare ? (
        <div className="mt-3">{children}</div>
      ) : (
        <div className="mt-3 bg-white dark:bg-[#181D21] rounded-2xl border-[0.5px] border-[#e7e0cc] dark:border-zinc-800 overflow-hidden">{children}</div>
      )}
    </div>
  );
}

export default SettingsMenu;
