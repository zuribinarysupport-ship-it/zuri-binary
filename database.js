// Zuri Binary - SQLite Database Setup (with referrals + transactions)

const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'zuri.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) console.error('Error opening database:', err.message);
  else console.log('Connected to SQLite database at:', dbPath);
});

db.serialize(() => {
  // USERS
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password_hash TEXT NOT NULL,
      demo_balance REAL DEFAULT 10000.00,
      real_balance REAL DEFAULT 0.00,
      referral_code TEXT UNIQUE,
      referred_by INTEGER,
      referral_credit_locked REAL DEFAULT 0.00,
      is_banned INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // TRADES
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
      payout_rate REAL,
      entry_price REAL NOT NULL,
      exit_price REAL,
      settle_at_tick INTEGER NOT NULL,
      status TEXT DEFAULT 'OPEN' CHECK(status IN ('OPEN','WON','LOST')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      settled_at DATETIME,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  // DEPOSITS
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

  // WITHDRAWALS
  db.run(`
    CREATE TABLE IF NOT EXISTS withdrawals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'USD',
      phone TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING','COMPLETED','FAILED')),
      admin_note TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  // REFERRALS
  db.run(`
    CREATE TABLE IF NOT EXISTS referrals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referrer_id INTEGER NOT NULL,
      referred_id INTEGER UNIQUE NOT NULL,
      reward_amount REAL DEFAULT 0.00,
      reward_paid INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      paid_at DATETIME,
      FOREIGN KEY(referrer_id) REFERENCES users(id),
      FOREIGN KEY(referred_id) REFERENCES users(id)
    )
  `);

  // UNIFIED TRANSACTIONS LOG (for user-facing history + admin audit)
  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,           -- DEPOSIT | WITHDRAWAL | REFERRAL | ADMIN_CREDIT | ADMIN_DEBIT
      amount REAL NOT NULL,
      currency TEXT DEFAULT 'USD',
      status TEXT DEFAULT 'COMPLETED',
      reference TEXT,
      note TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  // ---- SAFE MIGRATIONS for existing DB ----
  db.all(`PRAGMA table_info(users)`, (err, cols) => {
    if (err || !cols) return;
    const names = cols.map((c) => c.name);
    if (!names.includes('phone')) db.run(`ALTER TABLE users ADD COLUMN phone TEXT`);
    if (!names.includes('referral_code')) db.run(`ALTER TABLE users ADD COLUMN referral_code TEXT`);
    if (!names.includes('referred_by')) db.run(`ALTER TABLE users ADD COLUMN referred_by INTEGER`);
    if (!names.includes('referral_credit_locked')) db.run(`ALTER TABLE users ADD COLUMN referral_credit_locked REAL DEFAULT 0.00`);
    if (!names.includes('is_banned')) db.run(`ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0`);
  });

  db.all(`PRAGMA table_info(trades)`, (err, cols) => {
    if (err || !cols) return;
    const names = cols.map((c) => c.name);
    if (!names.includes('payout_rate')) db.run(`ALTER TABLE trades ADD COLUMN payout_rate REAL`);
  });

  db.all(`PRAGMA table_info(withdrawals)`, (err, cols) => {
    if (err || !cols) return;
    const names = cols.map((c) => c.name);
    if (!names.includes('admin_note')) db.run(`ALTER TABLE withdrawals ADD COLUMN admin_note TEXT`);
  });
});

module.exports = db;
