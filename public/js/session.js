// The connection to Supabase, and the way through the door: signed in, second step given, account set up.
import { createClient } from '../vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce' } });
export const OWN = '@redline-strategy.pages.dev';       // the ending of username accounts; they receive no mail
export const NAMES = { google: 'Google', discord: 'Discord' };
export const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

// where to go once everything is in order: only ever the page that connects the game
const NEXT = 'redline-next';
export const goLater = path => sessionStorage.setItem(NEXT, path);
export const next = () => { const to = sessionStorage.getItem(NEXT); return to?.startsWith('/link?code=') ? to : null; };
export const arrived = () => sessionStorage.removeItem(NEXT);

export const openProviders = () => fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } }).then(r => r.json()).then(s => s.external);
export const withProvider = provider => db.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + '/account', queryParams: provider === 'google' ? { prompt: 'select_account' } : {} } });

export async function needsCode() {
  const { data } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

const away = to => { location.replace(to); return new Promise(() => {}); };     // the page is leaving: nothing after this runs

// `at` is the page asking: "welcome", "link" or "account"
export async function enter(at) {
  // Google and Discord send people back here; the first call reads the session from the address
  const { data: { session } } = await db.auth.getSession();
  if (!session) { const back = new URLSearchParams(location.search + '&' + location.hash.slice(1)); return away(at === 'account' && (back.has('error') || back.has('code')) ? '/signin?failed' : '/signin'); }
  if (await needsCode()) return away('/signin?step=2');
  let { data: profile, error } = await db.from('profiles').select('*').maybeSingle();
  if (error) throw error;
  if (!profile) {                                        // hidden: the second step was switched on elsewhere, or the account is gone
    const fresh = await db.auth.refreshSession();
    if (fresh.error || !fresh.data.session) { await db.auth.signOut({ scope: 'local' }); return away('/signin'); }
    return away('/signin?step=2');
  }
  if (!profile.onboarded_at && at !== 'welcome') return away('/welcome');
  if (profile.onboarded_at && at !== 'link' && next()) return away(next());
  if (profile.onboarded_at && at === 'welcome') return away('/account');
  return { user: session.user, profile };
}

export async function useAnother() {
  await db.auth.signOut({ scope: 'local' });
  localStorage.removeItem('redline-home');
  location.replace('/signin');
}
