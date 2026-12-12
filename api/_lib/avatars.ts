/**
 * Preset profile pictures (public/avatars/avatar-01.webp ... avatar-24.webp, designed by the
 * owner; 256x256, transparent outside the circle): one list for the
 * server (api/player-register.ts set-avatar accepts only these ids, or null) and the app.
 * Pure, no imports: safe for the API (Node) and the app.
 */
export const AVATAR_COUNT = 24;

/** 'avatar-01' ... 'avatar-24' */
export const AVATAR_IDS: readonly string[] = Array.from({ length: AVATAR_COUNT }, (_, i) => `avatar-${String(i + 1).padStart(2, '0')}`);

const AVATAR_SET = new Set(AVATAR_IDS);

export function isValidAvatarId(value: unknown): value is string {
  return typeof value === 'string' && AVATAR_SET.has(value);
}

/** The picture's path, or null for no picture / an unknown id (then the first letter is shown). */
export function avatarSrc(value: unknown): string | null {
  return isValidAvatarId(value) ? `/avatars/${value}.webp` : null;
}
