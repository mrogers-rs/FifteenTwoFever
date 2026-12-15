-- Global leaderboard for Fifteen-Two Fever (D1 database fifteentwofever-scores, bound as DB).
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player TEXT NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_score ON scores(score DESC);
CREATE INDEX IF NOT EXISTS scores_player ON scores(player, created);
CREATE INDEX IF NOT EXISTS scores_created ON scores(created);

-- No longer used (chips were removed from the game); kept so the live table matches.
CREATE TABLE IF NOT EXISTS players (
  player TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  chips INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS players_chips ON players(chips DESC);
