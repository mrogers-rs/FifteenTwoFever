# Fifteen-Two Fever

A 12-turn solitaire card game that plays like Yahtzee and scores like cribbage, with a bet on every cut card and a 1970s rec-room look. Part of [MikeroSoft Games](https://mikerosoftgames.pages.dev/#fifteentwofever).

Live: https://fifteentwofever.pages.dev/

## How it plays
Each turn deals four cards from a fresh deck. Hold any of them and redraw the rest up to twice, then two cut cards flip and the player picks one as the fifth card (about one hand in twenty, Papa Doc's Magic Flip picks the best card in the deck instead), and the five cards are counted with standard cribbage rules (fifteens, pairs, runs, flush, nobs). The hand goes into one of 12 scorecard boxes.

Stats (games played, best score, 29 hands and more) and a game in progress are saved on the device. There are no chips or bets.

## Files
- `public/scoring.js`: cribbage counting, the scorecard boxes, Papa Doc's pick and the odds (hint) engine. Shared by the page, the worker and the tests.
- `public/game.js`: the game screens and flow. `public/sound.js`: synthesized sound effects. `public/odds-worker.js`: runs the hint engine off the main thread.
- `public/mikerosoft-save.js`: keeps the save inside the MikeroSoft home-screen app (see the MikeroSoft README).
- `functions/api/scores.js`: the global leaderboard (Cloudflare Pages Function on D1). `schema.sql`: its table.
- `test/`: scoring tests. Run `node --test test/*.test.js`.

## Leaderboard
`GET /api/scores?period=all|week&player=<id>` returns the top 25 games (every game counts, so a player can hold several spots) and the player's own best and rank. `POST /api/scores` with `{ player, name, score, sheet }` adds a finished game; the server re-adds the scorecard and rejects boxes that can't be real. `PUT /api/scores` with `{ player, name }` renames a player. Players are anonymous ids kept on the device with a display name they choose. Games finished offline are posted the next time the game is online.

## Deploy
Cloudflare Pages project `fifteentwofever`, deployed on every push to `main`.
- Build command: (empty)
- Build output directory: `public`
- D1 binding: `DB` → database `fifteentwofever-scores` (create the table with `schema.sql`)

Run locally with `npx wrangler pages dev public --d1 DB=fifteentwofever-scores`, after `npx wrangler d1 execute fifteentwofever-scores --local --file schema.sql`.
