// Keeps the result of a finished campaign for a player who is signed in.
export async function keep(result) {
  const { db } = await import('./session.js');
  const { data } = await db.auth.getSession();
  if (!data.session) return false;
  const { error } = await db.from('campaigns').insert(result);
  if (error) throw error;
  return true;
}
