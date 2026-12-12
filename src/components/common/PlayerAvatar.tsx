/**
 * What goes inside a player's round avatar, everywhere a player is shown: the preset picture
 * (avatarId, public/avatars) when there is one, else the first letter as before.
 * The circle itself (size, colours, ring, frame) stays with each screen; give it overflow-hidden.
 */
import { avatarSrc } from '../../../api/_lib/avatars';

interface PlayerAvatarProps {
  avatarId?: string | null;
  name?: string | null;
  /** Shown when the name is empty. */
  fallback?: string;
  /** Letter in upper case (Latin names). Default true. */
  upper?: boolean;
  className?: string;
}

export function PlayerAvatar({ avatarId, name, fallback = 'ل', upper = true, className = '' }: PlayerAvatarProps) {
  const src = avatarSrc(avatarId);
  if (src) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden="true"
        draggable={false}
        loading="lazy"
        className={`w-full h-full rounded-full object-cover select-none pointer-events-none ${className}`}
      />
    );
  }
  const letter = (name || '').trim().charAt(0);
  return <span className={className}>{(upper ? letter.toUpperCase() : letter) || fallback}</span>;
}

export default PlayerAvatar;
