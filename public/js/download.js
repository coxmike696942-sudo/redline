// Finds the newest installer among the repository's releases. Until there is one, the page says so.
import { REPO } from './config.js';

const $ = s => document.querySelector(s);
const wait = text => { $('#get').hidden = true; $('#state').textContent = text; };

try {
  if (!REPO) throw 404;
  const answer = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
  if (!answer.ok) throw answer.status;
  const release = await answer.json();
  const file = release.assets.find(a => a.name.endsWith('.exe'));
  if (!file) throw 404;
  $('#get').href = file.browser_download_url;
  $('#get').hidden = false;
  $('#state').textContent = `Version ${release.tag_name.replace(/^v/, '')}, ${Math.round(file.size / 1e6)} MB, released ${new Date(release.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`;
  if (file.digest) { $('#sum').textContent = file.digest.replace('sha256:', ''); $('#check').hidden = false; }
} catch (why) {
  if (why === 404) wait('The installer is not out yet. It will appear here when it is.');
  else {
    // GitHub did not answer: its own page always works
    $('#get').href = `https://github.com/${REPO}/releases/latest`;
    $('#get').textContent = 'Download from GitHub';
    $('#get').hidden = false;
    $('#state').textContent = 'The version could not be looked up just now.';
  }
}
