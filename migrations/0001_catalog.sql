CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY, name TEXT NOT NULL, image TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prices (game_id INTEGER NOT NULL REFERENCES games(id), region TEXT NOT NULL, currency TEXT NOT NULL, final INTEGER NOT NULL, initial INTEGER, discount INTEGER, observed_at TEXT NOT NULL, PRIMARY KEY(game_id,region));
CREATE TABLE IF NOT EXISTS price_history (game_id INTEGER NOT NULL REFERENCES games(id), region TEXT NOT NULL, currency TEXT NOT NULL, final INTEGER NOT NULL, initial INTEGER, discount INTEGER, observed_at TEXT NOT NULL, PRIMARY KEY(game_id,region,observed_at));
CREATE INDEX IF NOT EXISTS prices_region_final ON prices(region,final);
CREATE INDEX IF NOT EXISTS history_lookup ON price_history(game_id,region,observed_at DESC);
CREATE TABLE IF NOT EXISTS reviews (game_id INTEGER PRIMARY KEY REFERENCES games(id), score INTEGER, total INTEGER, positive INTEGER, observed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS collection_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
