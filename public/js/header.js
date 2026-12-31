// On every page: the door in the header says "Account" to someone who is signed in.
import { SUPABASE_URL } from './config.js';

const project = SUPABASE_URL.split('//')[1]?.split('.')[0];
const door = document.querySelector('#door');
if (door && project && localStorage.getItem(`sb-${project}-auth-token`)) {
  door.textContent = 'Account';
  door.href = '/account';
}
