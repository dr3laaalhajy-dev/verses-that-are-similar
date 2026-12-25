/**
 * Every limit of the groups, in one place. The server gives them to the functions of SQL 43 and 44 (p_limits), which
 * count under a lock: a limit that is missing or not between 1 and 1000 (100 for maxMembers) stops the action.
 * Not here: how long things are kept. Those are written inside the functions that delete, and in groupSafety.ts.
 */
/** The highest number group_limit takes (SQL 43): a limit the owner of the app took away. */
const NONE = 1000;
export const GROUP_LIMITS = {
  maxMembers: 30,
  /** Groups a player leads, and groups a player is in (the led ones too). */
  maxOwned: 5,
  maxJoined: 20,
  createsPerDay: 3,
  /** The age of an account before it can make a group. */
  accountHours: 24,
  /** The leader and the admins together. */
  maxStaff: 5,

  /**
   * Inviting is not counted by the day: not in all, not to the same player, not by how many refused. What still protects
   * a player: only friends invite, "nobody" and a block, one waiting invitation from a group and the numbers below.
   */
  invitesPerDay: NONE,
  invitesPerTarget: NONE,
  declinersPerDay: NONE,
  pendingInvites: 10,
  inviteDays: 14,
  /** After a refusal: how long before the same group asks again, and how many refusals end it. */
  declineWaitDays: 7,
  declinesMax: 2,

  /** One player in all their groups, then one group. Apart from the limits of the private chat. */
  messagesPerMinute: 20,
  messagesPerHour: 300,
  groupMessagesPerMinute: 60,

  /** By one player in all their groups: changes to the group, its settings, its roles and mutes in an hour; new links in a day. */
  changesPerHour: 60,
  linksPerDay: 10,
  /** Looking at a link or asking to join by it, right or wrong: in 10 minutes, and in a day. */
  linkTries: 10,
  linkTriesPerDay: 30,
} as const;

/** The same numbers as the CHECKs of SQL 43. */
export const GROUP_NAME_MIN = 2;
export const GROUP_NAME_MAX = 40;
export const GROUP_DESCRIPTION_MAX = 300;
export const GROUP_ICONS = 12;
export const GROUP_COLORS = 8;
