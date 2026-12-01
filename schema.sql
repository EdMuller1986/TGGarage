-- TGGarage Database Schema
-- All TEXT dates use ISO 8601 format: YYYY-MM-DD or YYYY-MM-DDTHH:MM:SSZ

CREATE TABLE IF NOT EXISTS cars (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL,
  make        TEXT    NOT NULL,
  model       TEXT    NOT NULL,
  year        INTEGER NOT NULL,
  vin         TEXT,
  mileage     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (user_id, make, model, year)
);

-- Mileage history
CREATE TABLE IF NOT EXISTS mileage_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  car_id      INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  mileage     INTEGER NOT NULL,
  recorded_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- Maintenance intervals defined by user (e.g. oil every 10000 km)
CREATE TABLE IF NOT EXISTS maintenance_items (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  car_id          INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  interval_km     INTEGER,
  interval_months INTEGER,
  last_done_km    INTEGER,
  last_done_date  TEXT,   -- YYYY-MM-DD
  notes           TEXT
);

-- Log of completed maintenance events
CREATE TABLE IF NOT EXISTS maintenance_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  car_id       INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  item_id      INTEGER REFERENCES maintenance_items(id) ON DELETE SET NULL,
  description  TEXT    NOT NULL,
  mileage      INTEGER NOT NULL,
  done_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  cost         REAL,
  notes        TEXT
);

-- Parts/components tracking (tyres, brakes, etc.)
-- Each row is one install-remove cycle. To reinstall a removed part, insert a new row.
CREATE TABLE IF NOT EXISTS parts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  car_id       INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  installed_km INTEGER NOT NULL,
  installed_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  removed_km   INTEGER,
  removed_at   TEXT,   -- YYYY-MM-DDTHH:MM:SSZ when set
  notes        TEXT
);

-- Fuel fill-ups for consumption tracking
CREATE TABLE IF NOT EXISTS fuel_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  car_id      INTEGER NOT NULL REFERENCES cars(id) ON DELETE CASCADE,
  mileage     INTEGER NOT NULL,
  liters      REAL    NOT NULL,
  price_per_l REAL,
  full_tank   INTEGER NOT NULL DEFAULT 1,
  filled_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  notes       TEXT
);
