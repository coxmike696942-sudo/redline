# Redline website

Plain HTML, CSS and JavaScript. There is no build step: change a file in `public/`, reload, done.

- `public/*.html`: the pages. `public/style.css`: all the styling; colours are at the top.
- `public/js/config.js`: the site's settings. Only public values belong there.
- `public/js/`: `home.js`, `globe.js`, `map.js`, `motion.js`, `campaign.js` and `viewer.js` run the front page; every other page has a script of its own name. `session.js` decides where someone goes after signing in; `parts.js` holds what setup and account share.
- `public/vendor/`: three.js and supabase-js, not edited by hand (`npm run vendor`).
- `supabase/`: the database table, its access rules and the sign-in settings.

```
npm install
npm start                      look at it on this computer
npm test                       the front page, in Chrome (`node tools/test.mjs shots desktop fit`: sizes and calendar only; `play`: the rest)
node tools/look.mjs shots      pictures of every section at several window sizes; `day@.3` is 30% into a section
node tools/test_pages.mjs      all other pages, with a pretend Supabase and GitHub
```

Never put a Supabase secret key, a client secret or a password in this repository.
