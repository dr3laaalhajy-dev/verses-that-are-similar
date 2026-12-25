/** The names of the bell's two channels, for the server that signals and the app that listens. */
export const ALL_CHANNEL = 'notifications-all';
export const playerChannel = (playerId: string | number): string => `notifications-${playerId}`;
