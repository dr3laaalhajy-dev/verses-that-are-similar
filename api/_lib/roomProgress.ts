/**
 * Writing rooms.playersProgress from outside api/1v1.ts (roomCards.ts): the same function and numbers as there,
 * copied so that file stays as it is. tests/room-cards.test.ts fails when the two differ.
 */
import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from './supabaseAdmin.js';

export const INVITE_TTL_MS = 10 * 60 * 1000;
export const ROOM_WRITE_TRIES = 40;

/** playersProgress holds each player under their number, and __kicked as texts: their number, name, username and public number (kick-player). */
export const isInside = (progress: any, id: number): boolean => Boolean(progress?.[String(id)]);
export const wasKicked = (progress: any, id: number): boolean => Array.isArray(progress?.__kicked) && progress.__kicked.includes(String(id));

/** Compare-and-set on playersProgress.__v: nothing another writer changed is erased. See updatePlayersProgress in api/1v1.ts. */
export async function updatePlayersProgress(
  roomId: string,
  mutate: (progress: any, room: any) => void | false,
  extra?: (room: any, progress: any) => Record<string, any>,
  tries = 8
): Promise<{ room: any; progress: any } | null> {
  for (let attempt = 0; attempt < tries; attempt++) {
    const { data: room } = await supabaseAdmin.from('rooms').select('*').eq('id', String(roomId)).maybeSingle()
    if (!room) return null
    const current = (room.playersProgress as any) || {}
    const version = current.__v ?? null
    const next = JSON.parse(JSON.stringify(current))
    if (mutate(next, room) === false) return { room, progress: current }
    next.__v = randomUUID()
    let write = supabaseAdmin.from('rooms').update({ ...(extra ? extra(room, next) : {}), playersProgress: next }).eq('id', room.id)
    write = version === null ? write.is('playersProgress->__v', null) : write.eq('playersProgress->>__v', version)
    const { data: written } = await write.select('id')
    if (Array.isArray(written) && written.length > 0) return { room: { ...room, playersProgress: next }, progress: next }
    await new Promise((r) => setTimeout(r, 10 + Math.floor(Math.random() * 40)))
  }
  return null
}
