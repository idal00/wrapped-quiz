# New Year's Music Quiz

A phone quiz for 2 to 10 players: guess whose Spotify Wrapped is whose.

- `index.html`, `style.css`, `app.js`: the app. No build step.
- `api.js`: calls to the Supabase functions. The key in it is the public one.
- `demo.js`: practice mode with simulated guests and no database.
- `test/play.mjs`: plays a full practice game in a browser (`PLAYERS=4 SIZE=360x640 node test/play.mjs [screenshot folder]`). Needs Playwright.

Practice: open `?demo` (or `?demo=4` for four players), then `?demo=4#host` once to enter the practice code `demo`. A phone with the code gets the buttons that move the game on; everyone plays. In practice, Henrik is away during the listening age part. With nine or ten players, two couples share an account: each couple is one answer option, but everyone plays and scores on their own.

This repository is public. Never add the real host code, screenshots or player data.
