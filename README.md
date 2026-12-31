# Redline website

Plain HTML, CSS and JavaScript. There is no build step: change a file in `public/`, reload, done.

- `public/*.html`: the pages. `public/style.css`: all the styling; colours are at the top.
- `public/js/config.js`: the site's settings. Only public values belong there.
- `public/js/`: `home.js`, `map.js`, `campaign.js` and `viewer.js` run the front page; `signin.js`, `account.js` and `download.js` run the page of the same name.
- `public/vendor/`: three.js and supabase-js, not edited by hand (`npm run vendor`).
- `supabase/`: the database table, its access rules and the sign-in settings.

```
npm install
npm start                      look at it on this computer
npm test                       the front page, in Chrome
node tools/test_pages.mjs      all other pages, with a pretend Supabase and GitHub
```

Never put a Supabase secret key, a client secret or a password in this repository.
