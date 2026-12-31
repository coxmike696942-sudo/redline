// Keeps the result of a finished campaign for a player who is signed in.
export async function keep(result) {
  const { db } = await import('./session.js');
  const { data } = await db.auth.getSession();
  if (!data.session) return false;
  const { data: me } = await db.from('profiles').select('keep_record').maybeSingle();
  if (!me) return false;                      // signed in, but the second step is still open
  if (!me.keep_record) return 'off';
  const { error } = await db.from('campaigns').insert(result);
  if (error) throw error;
  return true;
}
