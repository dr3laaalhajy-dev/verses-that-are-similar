/**
 * The sections of the activity log, for its filter. Used by the server (adminActivityPage.ts) and by the panel.
 * An entry belongs to the section of its target, except the few actions named here. So a new action is in the right section by
 * itself, and one with a target this list does not know is in 'other': nothing in the log is out of reach of the filter.
 */
export interface ActivitySection {
  id: string;
  label: string;
  /** target_type of its entries. */
  targets: readonly string[];
  /** Entries of another section's target that belong here. */
  actions?: readonly string[];
}

export const ACTIVITY_SECTIONS: readonly ActivitySection[] = [
  { id: 'users', label: 'إدارة المستخدمين', targets: ['player'] },
  { id: 'admins', label: 'المشرفون والصلاحيات', targets: ['admin'] },
  { id: 'reports', label: 'بلاغات اللاعبين والرسائل', targets: ['report', 'kept_evidence'] },
  { id: 'question_reports', label: 'بلاغات الأسئلة', targets: ['question_report'] },
  { id: 'groups', label: 'المجموعات وبلاغاتها', targets: ['group_report', 'group'] },
  { id: 'support', label: 'محادثات الدعم', targets: ['support'], actions: ['block_support', 'unblock_support'] },
  { id: 'questions', label: 'الأسئلة والمكتبة المرئية', targets: ['challenge'] },
  { id: 'who_am_i', label: 'من أنا؟', targets: ['who_am_i_category', 'who_am_i_question'] },
  { id: 'notifications', label: 'الإشعارات', targets: ['notification'] },
  { id: 'ratings', label: 'التقييمات', targets: ['rating'] },
  { id: 'testers', label: 'المختبرون', targets: ['tester'] },
  { id: 'whats_new', label: 'ما الجديد', targets: ['whats_new'] },
  { id: 'settings', label: 'الإعدادات وتحديث التطبيق', targets: ['settings', 'app_update'] },
  { id: 'other', label: 'أخرى', targets: [] },
];

export const isActivitySection = (id: unknown): id is string => ACTIVITY_SECTIONS.some((s) => s.id === id);

/** The actions that left the section of their target for another one. */
export const MOVED_ACTIONS: readonly string[] = ACTIVITY_SECTIONS.flatMap((s) => s.actions ?? []);
export const KNOWN_TARGETS: readonly string[] = ACTIVITY_SECTIONS.flatMap((s) => s.targets);

export function activitySectionOf(entry: { action?: string | null; targetType?: string | null }): string {
  return (
    ACTIVITY_SECTIONS.find((s) => s.actions?.includes(String(entry.action))) ??
    ACTIVITY_SECTIONS.find((s) => s.targets.includes(String(entry.targetType)))
  )?.id ?? 'other';
}
