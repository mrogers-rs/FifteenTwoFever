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
