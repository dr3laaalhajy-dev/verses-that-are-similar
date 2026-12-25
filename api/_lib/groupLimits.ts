/**
 * Every limit of the groups, in one place. The server gives them to the functions of SQL 43, 44, 46, 47 and 49 (p_limits), which
 * count under a lock: a limit that is missing or not between 1 and 1000 (100 for maxMembers) stops the action.
 * Not here: how long things are kept. Those are written inside the functions that delete, and in groupSafety.ts.
 */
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

  /** Invitations and direct additions by one player, in all their groups; and to the same player. */
  invitesPerDay: 30,
  invitesPerTarget: 2,
  pendingInvites: 10,
  inviteDays: 14,
  /** After a refusal: how long before the same group asks again, and how many refusals end it. */
  declineWaitDays: 7,
  declinesMax: 2,
  /** This many players refusing one inviter in a day stop their invitations. */
  declinersPerDay: 5,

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

  /** Messages pinned for everyone in one group. */
  maxPinned: 3,

  /** Reports by one player, about anything in any group, in a day. */
  reportsPerDay: 10,

  /** Polls open together in one group. */
  openPolls: 5,
  /** Challenge cards of one player, to friends and groups together. */
  cardsPer10Minutes: 3,
} as const;

/** The same numbers as the CHECKs of SQL 43. */
export const GROUP_NAME_MIN = 2;
export const GROUP_NAME_MAX = 40;
export const GROUP_DESCRIPTION_MAX = 300;
export const GROUP_ICONS = 12;
export const GROUP_COLORS = 8;
