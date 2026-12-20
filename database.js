// Zuri Binary - SQLite Database Setup

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'zuri.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) console.error('Error opening database:', err.message);
  else console.log('Connected to SQLite database at:', dbPath);
});

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      demo_balance REAL DEFAULT 10000.00,
      real_balance REAL DEFAULT 0.00,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS trades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('DEMO','REAL')),
      market TEXT NOT NULL CHECK(market IN ('RISE_FALL','OVER_UNDER')),
      direction TEXT NOT NULL,
      barrier REAL,
      stake REAL NOT NULL,
      payout REAL NOT NULL,
      entry_price REAL NOT NULL,
      exit_price REAL,
      settle_at_tick INTEGER NOT NULL,
      status TEXT DEFAULT 'OPEN' CHECK(status IN ('OPEN','WON','LOST')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      settled_at DATETIME,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS deposits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      reference TEXT UNIQUE NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'USD',
      phone TEXT,
      status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPLETED','FAILED')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS withdrawals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'USD',
      phone TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPLETED','FAILED')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  // Safe migrations if old DB exists
  db.all(`PRAGMA table_info(users)`, (err, cols) => {
    if (err || !cols) return;
    const names = cols.map((c) => c.name);
    if (!names.includes('phone')) db.run(`ALTER TABLE users ADD COLUMN phone TEXT`);
  });
});

module.exports = db;
