/** For the trials on matin-test: these test accounts may use the chat, as after "yes" to being 13 or older (SQL 55). Gives back the undoing. Before SQL 55 there is nothing to do. */
export async function confirmAge(db: any, players: number[]): Promise<() => Promise<void>> {
  const { data, error } = await db.from('chat_age_confirmations').select('player_id, withdrawn_at').in('player_id', players);
  if (error?.code === 'PGRST205' || error?.code === '42P01') return async () => {};
  if (error) throw new Error(`confirmAge ${error.code}`);
  if (data.some((r: any) => r.withdrawn_at)) throw new Error('confirmAge: one of the accounts is closed for the age');
  const added = players.filter((id) => !data.some((r: any) => r.player_id === id));
  if (added.length) {
    const made = await db.from('chat_age_confirmations').insert(added.map((player_id) => ({ player_id, confirmed_at: new Date().toISOString() })));
    if (made.error) throw new Error(`confirmAge ${made.error.code}`);
  }
  return async () => {
    if (!added.length) return;
    const gone = await db.from('chat_age_confirmations').delete().in('player_id', added);
    if (gone.error) throw new Error(`confirmAge ${gone.error.code}`);
  };
}
