import type { CurrentAdmin } from './adminAuth.js';
import type { AdminActivityEntry } from './adminActivity.js';

export interface NotificationRowLike {
  id?: string | number | null;
  sender_role?: string | null;
  sender_name?: string | null;
  sender_admin_id?: number | string | null;
  [key: string]: any;
}

/**
 * Collects notification row IDs recorded in admin activity logs for a given admin id.
 */
export function extractSentNotificationIds(
  logs: ReadonlyArray<Pick<AdminActivityEntry, 'actorAdminId' | 'action' | 'targetId' | 'details'>>,
  adminId: number
): Set<string> {
  const ids = new Set<string>();
  const numericAdminId = Number(adminId);
  if (!Number.isSafeInteger(numericAdminId) || numericAdminId <= 0) return ids;

  for (const entry of logs) {
    if (entry.action !== 'send_notification') continue;
    if (Number(entry.actorAdminId) !== numericAdminId) continue;
    if (entry.targetId) ids.add(String(entry.targetId));
    const list = entry.details?.notificationIds;
    if (Array.isArray(list)) {
      for (const id of list) {
        if (id != null && String(id).trim()) ids.add(String(id).trim());
      }
    }
  }
  return ids;
}

/**
 * Returns true if the given admin is allowed to view / manage this notification in the admin history.
 * FOUNDER sees the complete history across all admins and automated system broadcasts.
 * Other admins only see notifications they themselves sent.
 */
export function isNotificationOwnedByAdmin(
  item: NotificationRowLike,
  admin: Pick<CurrentAdmin, 'id' | 'role' | 'name' | 'username'>,
  sentNotificationIds: ReadonlySet<string> = new Set()
): boolean {
  if (!item) return false;
  if (admin.role === 'FOUNDER') return true;

  if (item.sender_admin_id != null && String(item.sender_admin_id).trim() !== '') {
    return Number(item.sender_admin_id) === Number(admin.id);
  }

  if (item.id != null && sentNotificationIds.has(String(item.id))) {
    return true;
  }

  // Legacy fallback for rows sent before activity notificationIds / sender_admin_id were recorded:
  // never match FOUNDER, system, cron, or blank sender rows; match exact non-founder sender identity only.
  const senderRole = String(item.sender_role || '').trim();
  if (!senderRole || senderRole === 'FOUNDER' || senderRole !== admin.role) {
    return false;
  }

  const senderName = String(item.sender_name || '').trim().toLowerCase();
  if (!senderName) return false;

  const myName = String(admin.name || '').trim().toLowerCase();
  const myUsername = String(admin.username || '').trim().replace(/^@+/, '').toLowerCase();

  if (myName && senderName === myName) return true;
  if (myUsername && senderName.replace(/^@+/, '') === myUsername) return true;

  return !myName && !myUsername && senderName === 'مساعد المؤسس';
}

export function filterAdminNotificationHistory<T extends NotificationRowLike>(
  rows: ReadonlyArray<T>,
  admin: Pick<CurrentAdmin, 'id' | 'role' | 'name' | 'username'>,
  sentNotificationIds: ReadonlySet<string> = new Set(),
  limit = 50
): T[] {
  if (admin.role === 'FOUNDER') {
    return rows.slice(0, limit);
  }
  return rows
    .filter((item) => isNotificationOwnedByAdmin(item, admin, sentNotificationIds))
    .slice(0, limit);
}
