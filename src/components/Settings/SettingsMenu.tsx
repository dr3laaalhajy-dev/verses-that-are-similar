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
  ChevronLeft,
  FileText,
  Frame,
  Lock,
  LogOut,
  Pencil,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import { PlayerAvatar } from '../common/PlayerAvatar';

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
export const SETTINGS_PUSH_OFF_HINT = 'يمكنك إيقاف الإشعارات من إعدادات الجهاز';

/**
 * Inner page bar: flat and white, edge to edge right under the app bar (it cancels the main
 * area's side padding), with a back arrow and the page title.
 */
export function SettingsPageBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div
      data-settings-top
      className="-mx-3 sm:-mx-6 bg-white border-b border-[#e7e0cc] flex items-center gap-2 px-3 sm:px-6 py-2"
    >
      <button
        type="button"
        onClick={onBack}
        aria-label="رجوع إلى الإعدادات"
        data-settings-back
        className="w-9 h-9 rounded-full hover:bg-[#f5f5f4] text-[#1c1917] flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
      >
        <ArrowRight className="w-5 h-5" />
      </button>
      <h1 className="flex-1 text-base font-medium text-[#1c1917]">{title}</h1>
    </div>
  );
}

/** Profile card at the top of the list: picture, name, @username, MT id, and the pencil. */
export function SettingsProfileCard({
  avatarId,
  name,
  username,
  uniqueId,
  onEditAvatar,
}: {
  avatarId: string | null;
  name: string;
  username: string;
  uniqueId: string | null;
  onEditAvatar: () => void;
}) {
  return (
    <div
      data-settings-profile-card
      className="mt-3 bg-white rounded-[18px] border-[0.5px] border-[#e7e0cc] p-3.5 flex items-center gap-3"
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
      <div className="min-w-0">
        <b className="block text-base font-medium text-[#1c1917] truncate">{name}</b>
        {username && (
          <span className="block text-xs text-[#78716c] mt-0.5 truncate" dir="ltr" style={{ textAlign: 'right' }}>
            @{username}
          </span>
        )}
        {uniqueId && (
          <span className="inline-block text-[11px] bg-[#fef3c7] text-[#92400e] px-2 rounded-lg mt-1 font-mono">
            {uniqueId}
          </span>
        )}
      </div>
    </div>
  );
}

function GroupLabel({ children }: { children?: React.ReactNode }) {
  return <div className="text-xs text-[#78716c] mt-4 mb-1.5 mx-1.5 min-h-[1em]">{children}</div>;
}

function Group({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border-[0.5px] border-[#e7e0cc] overflow-hidden [&>*:last-child]:border-b-0">
      {children}
    </div>
  );
}

const ROW_CLASS =
  'w-full flex items-center gap-3 px-3.5 py-3 bg-transparent text-right border-b-[0.5px] border-[#efeae0] cursor-pointer hover:bg-[#faf8f2] transition-colors';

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
      <span className={`flex-1 text-[15px] ${danger ? 'text-[#b91c1c]' : 'text-[#1c1917]'}`}>
        {text}
        {sub && <span data-settings-row-sub className="block text-xs text-[#78716c] mt-0.5">{sub}</span>}
      </span>
      {arrow && <ChevronLeft className="w-[18px] h-[18px] text-[#a8a29e] shrink-0" />}
    </button>
  );
}

/** Notifications row: a switch. On = permission granted (it cannot be taken back from the app). */
export function SettingsNotificationsRow({
  granted,
  loading,
  hint,
  onToggle,
}: {
  granted: boolean;
  loading: boolean;
  hint: string | null;
  onToggle: () => void;
}) {
  return (
    <div className="border-b-[0.5px] border-[#efeae0]">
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
        <span className="flex-1 text-[15px] text-[#1c1917]">
          الإشعارات
          {loading && <span className="text-xs text-[#78716c] mr-2">جاري التفعيل...</span>}
        </span>
        <span
          aria-hidden="true"
          className={`relative w-[42px] h-6 rounded-xl shrink-0 transition-colors ${granted ? 'bg-[#064e3b]' : 'bg-[#d6d3d1]'} ${loading ? 'opacity-60' : ''}`}
        >
          <span
            className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-all"
            style={granted ? { left: 2 } : { right: 2 }}
          />
        </span>
      </button>
      {hint && (
        <p role="status" data-settings-push-hint className="px-3.5 pb-2.5 -mt-1 text-[11px] leading-relaxed text-[#78716c]">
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
  pushGranted: boolean;
  pushLoading: boolean;
  pushHint: string | null;
  showAdminRow: boolean;
  /** Under "لوحة الإدارة": enter with the PIN, or activate first. */
  adminRowSub?: string;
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
  return (
    <div data-settings-menu>
      <SettingsProfileCard
        avatarId={p.avatarId}
        name={p.name}
        username={p.username}
        uniqueId={p.uniqueId}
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

      <GroupLabel>التطبيق</GroupLabel>
      <Group>
        <SettingsNotificationsRow granted={p.pushGranted} loading={p.pushLoading} hint={p.pushHint}
          onToggle={p.onToggleNotifications} />
        <SettingsRow id="guide" icon={<BookOpen className={ICON} />} bg="#dbeafe" color="#1e3a8a"
          text="دليل متين" onClick={p.onOpenGuide} />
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

      <div className="text-center text-[11px] text-[#a8a29e] pt-3.5 pb-[18px]">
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
        <div className="mt-3 bg-white rounded-2xl border-[0.5px] border-[#e7e0cc] overflow-hidden">{children}</div>
      )}
    </div>
  );
}

export default SettingsMenu;
