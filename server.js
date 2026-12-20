// Zuri Binary - Full Server (Trades + Early Close + Deposits + Withdrawals + Referrals + Admin)

require('dotenv').config();
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const cors = require('cors');
const path = require('path');
const db = require('./database');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

app.use(cors());
app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const PAYMENT_TEST_MODE = (process.env.PAYMENT_TEST_MODE || 'true') === 'true';
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY || '';
const ADMIN_KEY = process.env.ADMIN_KEY || 'ZuriAdmin#2026!';

const USD_TO_KES = 127;
const MIN_DEPOSIT_USD = 3;
const MAX_DEPOSIT_USD = 1000;
const MIN_WITHDRAW_USD = 3;
const MAX_WITHDRAW_USD = 300;
const MAX_STAKE_USD = 500;
const MAX_PAYOUT_USD = 2000;
const MAX_OPEN_TRADES = 10;
const REFERRAL_PERCENT = 0.05;
const REFERRAL_CAP_USD = 20;

// ---------- Synthetic Index Feed ----------
let currentPrice = 1000.00;
let tickCount = 0;
let lastDigit = 0;
const tickHistory = [];
const MAX_HISTORY = 10000;

function getLastDigit(price) {
  const cents = Math.round(price * 100);
  return Math.abs(cents) % 10;
}
function getOverPayoutRate(barrier) {
  const d = Math.max(0, Math.min(9, parseInt(barrier, 10)));
  if (d >= 9) return 0;
  return +(((10 / (9 - d)) * 0.92) - 1).toFixed(2);
}
function getUnderPayoutRate(barrier) {
  const d = Math.max(0, Math.min(9, parseInt(barrier, 10)));
  if (d <= 0) return 0;
  return +(((10 / d) * 0.92) - 1).toFixed(2);
}
const RISE_FALL_PROFIT = 0.97;
function getPayoutRate(market, direction, barrier) {
  if (market === 'RISE_FALL') return RISE_FALL_PROFIT;
  if (market === 'OVER_UNDER') {
    if (direction === 'OVER') return getOverPayoutRate(barrier);
    if (direction === 'UNDER') return getUnderPayoutRate(barrier);
  }
  return RISE_FALL_PROFIT;
}
function getDigitStats() {
  const slice = tickHistory.slice(-100);
  const counts = Array(10).fill(0);
  slice.forEach((t) => counts[t.digit]++);
  const total = slice.length || 1;
  return counts.map((c) => +((c / total) * 100).toFixed(1));
}

function generateNextTick() {
  const volatility = 0.35;
  const drift = (1000 - currentPrice) * 0.005;
  const change = (Math.random() - 0.5) * 2 * volatility + drift;
  currentPrice = Math.max(999.00, Math.min(1001.00, +(currentPrice + change).toFixed(2)));
  tickCount++;
  lastDigit = getLastDigit(currentPrice);

  const tick = { price: currentPrice, time: Date.now(), tick: tickCount, digit: lastDigit };
  tickHistory.push(tick);
  if (tickHistory.length > MAX_HISTORY) tickHistory.shift();

  const statsStr = getDigitStats().map((p) => p.toFixed(1)).join(',');
  const compact = `t|${currentPrice.toFixed(2)}|${tickCount}|${lastDigit}|${statsStr}`;
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) client.send(compact);
  });

  settleOpenTrades(tick);
}

function settleOpenTrades(tick) {
  db.all(`SELECT * FROM trades WHERE status = 'OPEN' AND settle_at_tick <= ?`, [tick.tick], (err, trades) => {
    if (err || !trades || trades.length === 0) return;

    trades.forEach((trade) => {
      let won = false;
      if (trade.market === 'RISE_FALL') {
        won = trade.direction === 'RISE'
          ? tick.price >= trade.entry_price
          : tick.price < trade.entry_price;
      } else if (trade.market === 'OVER_UNDER') {
        const barrier = parseInt(trade.barrier, 10);
        won = trade.direction === 'OVER' ? tick.digit > barrier : tick.digit < barrier;
      }

      const newStatus = won ? 'WON' : 'LOST';
      const balanceCol = trade.account_type === 'DEMO' ? 'demo_balance' : 'real_balance';

      db.run(
        `UPDATE trades SET status = ?, exit_price = ?, settled_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [newStatus, tick.price, trade.id],
        () => {
          if (won) {
            db.run(
              `UPDATE users SET ${balanceCol} = ${balanceCol} + ? WHERE id = ?`,
              [trade.payout, trade.user_id],
              () => notifyUser(trade.user_id, `s|${trade.id}|WON|${trade.payout}|${trade.account_type}`)
            );
          } else {
            notifyUser(trade.user_id, `s|${trade.id}|LOST|0|${trade.account_type}`);
          }
        }
      );
    });
  });
}

function notifyUser(userId, payload) {
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.userId === userId) client.send(payload);
  });
}

for (let i = 0; i < 600; i++) generateNextTick();
setInterval(generateNextTick, 1000);

// ---------- WebSocket Auth ----------
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    try {
      const text = raw.toString();
      if (text.startsWith('a|')) {
        const decoded = jwt.verify(text.slice(2), JWT_SECRET);
        ws.userId = decoded.id;
      } else if (text === 'h') {
        const recent = tickHistory.slice(-2000);
        const compactHistory = recent.map((t) => `${t.price.toFixed(2)}|${t.time}|${t.tick}|${t.digit}`).join(';');
        const statsStr = getDigitStats().map((p) => p.toFixed(1)).join(',');
        ws.send(`H|${compactHistory}|${statsStr}`);
      }
    } catch {}
  });
});

// ---------- Helpers ----------
function generateReferralCode() {
  return 'ZB' + crypto.randomBytes(3).toString('hex').toUpperCase();
}
function addTransaction(userId, type, amount, status, reference, note) {
  db.run(
    `INSERT INTO transactions (user_id, type, amount, currency, status, reference, note) VALUES (?, ?, ?, 'USD', ?, ?, ?)`,
    [userId, type, amount, status || 'COMPLETED', reference || null, note || null]
  );
}
function processReferralReward(referredUserId, firstDepositAmount) {
  db.get(`SELECT * FROM referrals WHERE referred_id = ? AND reward_paid = 0`, [referredUserId], (err, ref) => {
    if (err || !ref) return;
    const reward = Math.min(+(firstDepositAmount * REFERRAL_PERCENT).toFixed(2), REFERRAL_CAP_USD);
    if (reward <= 0) return;

    db.run(
      `UPDATE users SET real_balance = real_balance + ?, referral_credit_locked = referral_credit_locked + ? WHERE id = ?`,
      [reward, reward, ref.referrer_id],
      () => {
        db.run(
          `UPDATE referrals SET reward_amount = ?, reward_paid = 1, paid_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [reward, ref.id]
        );
        addTransaction(ref.referrer_id, 'REFERRAL', reward, 'COMPLETED', null, `Referral reward from user #${referredUserId}`);
        notifyUser(ref.referrer_id, `d|${reward}|REFERRAL`);
      }
    );
  });
}

// ---------- Middleware ----------
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(header.replace('Bearer ', ''), JWT_SECRET);
    db.get(`SELECT is_banned FROM users WHERE id = ?`, [req.user.id], (err, row) => {
      if (row && row.is_banned) return res.status(403).json({ error: 'Account suspended' });
      next();
    });
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}
function adminMiddleware(req, res, next) {
  const key = req.headers['x-admin-key'] || req.query.key;
  if (!key || key !== ADMIN_KEY) return res.status(401).json({ error: 'Invalid admin key' });
  next();
}

// ---------- Auth Routes ----------
app.post('/api/register', async (req, res) => {
  const email = (req.body.email || '').toLowerCase().trim();
  const password = req.body.password || '';
  const phone = (req.body.phone || '').replace(/\s+/g, '');
  const refCode = (req.body.referral_code || '').trim().toUpperCase();

  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (!phone) return res.status(400).json({ error: 'Phone number required' });

  try {
    const hash = await bcrypt.hash(password, 10);
    const myCode = generateReferralCode();

    let referredBy = null;
    if (refCode) {
      db.get(`SELECT id FROM users WHERE referral_code = ?`, [refCode], (err, referrer) => {
        if (!err && referrer) referredBy = referrer.id;
        createUser();
      });
    } else {
      createUser();
    }

    function createUser() {
      db.run(
        `INSERT INTO users (email, phone, password_hash, referral_code, referred_by) VALUES (?, ?, ?, ?, ?)`,
        [email, phone, hash, myCode, referredBy],
        function (err) {
          if (err) return res.status(400).json({ error: 'Email already registered' });
          const newId = this.lastID;

          if (referredBy) {
            db.run(`INSERT OR IGNORE INTO referrals (referrer_id, referred_id) VALUES (?, ?)`, [referredBy, newId]);
          }

          const token = jwt.sign({ id: newId, email }, JWT_SECRET);
          res.json({
            token,
            user: { id: newId, email, phone, demo_balance: 10000, real_balance: 0, referral_code: myCode },
          });
        }
      );
    }
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', (req, res) => {
  const email = (req.body.email || '').toLowerCase().trim();
  const password = req.body.password || '';
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  db.get(`SELECT * FROM users WHERE email = ?`, [email], async (err, user) => {
    if (err || !user) return res.status(400).json({ error: 'Invalid email or password' });
    if (user.is_banned) return res.status(403).json({ error: 'Account suspended' });
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(400).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET);
    res.json({
      token,
      user: {
        id: user.id, email: user.email, phone: user.phone,
        demo_balance: user.demo_balance, real_balance: user.real_balance,
        referral_code: user.referral_code,
      },
    });
  });
});

app.get('/api/me', authMiddleware, (req, res) => {
  db.get(
    `SELECT id, email, phone, demo_balance, real_balance, referral_code, referral_credit_locked FROM users WHERE id = ?`,
    [req.user.id],
    (err, user) => {
      if (err || !user) return res.status(404).json({ error: 'User not found' });
      res.json(user);
    }
  );
});

app.post('/api/change-password', authMiddleware, async (req, res) => {
  const currentPassword = req.body.current_password || '';
  const newPassword = req.body.new_password || '';
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Current and new password required' });
  if (newPassword.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters' });

  db.get(`SELECT password_hash FROM users WHERE id = ?`, [req.user.id], async (err, user) => {
    if (err || !user) return res.status(400).json({ error: 'User not found' });
    const valid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!valid) return res.status(400).json({ error: 'Current password is incorrect' });
    const hash = await bcrypt.hash(newPassword, 10);
    db.run(`UPDATE users SET password_hash = ? WHERE id = ?`, [hash, req.user.id], (err2) => {
      if (err2) return res.status(500).json({ error: 'Could not update password' });
      res.json({ success: true });
    });
  });
});

// ---------- Trade Routes ----------
app.post('/api/trades', authMiddleware, (req, res) => {
  const { account_type, market, direction, stake, duration_ticks, barrier } = req.body;
  const stakeNum = parseFloat(stake);
  const dur = parseInt(duration_ticks, 10);

  if (!['DEMO', 'REAL'].includes(account_type)) return res.status(400).json({ error: 'Invalid account type' });
  if (!['RISE_FALL', 'OVER_UNDER'].includes(market)) return res.status(400).json({ error: 'Invalid market' });
  if (!stakeNum || stakeNum < 1) return res.status(400).json({ error: 'Minimum stake is $1' });
  if (stakeNum > MAX_STAKE_USD) return res.status(400).json({ error: `Maximum stake is $${MAX_STAKE_USD}` });
  if (!dur || dur < 1 || dur > 100) return res.status(400).json({ error: 'Ticks must be between 1 and 100' });

  const barrierVal = market === 'OVER_UNDER' ? parseInt(barrier, 10) : null;
  if (market === 'OVER_UNDER' && (isNaN(barrierVal) || barrierVal < 0 || barrierVal > 9)) {
    return res.status(400).json({ error: 'Barrier must be a digit between 0 and 9' });
  }
  if (market === 'OVER_UNDER' && direction === 'OVER' && barrierVal === 9) {
    return res.status(400).json({ error: 'Over 9 can never win' });
  }
  if (market === 'OVER_UNDER' && direction === 'UNDER' && barrierVal === 0) {
    return res.status(400).json({ error: 'Under 0 can never win' });
  }

  const rate = getPayoutRate(market, direction, barrierVal);
  const payout = +(stakeNum * (1 + rate)).toFixed(2);
  if (payout > MAX_PAYOUT_USD) return res.status(400).json({ error: `Maximum payout is $${MAX_PAYOUT_USD}` });

  const balanceCol = account_type === 'DEMO' ? 'demo_balance' : 'real_balance';

  db.get(`SELECT ${balanceCol} AS balance FROM users WHERE id = ?`, [req.user.id], (err, row) => {
    if (err || !row) return res.status(500).json({ error: 'User lookup failed' });
    if (row.balance < stakeNum) return res.status(400).json({ error: 'Insufficient balance' });

    db.get(`SELECT COUNT(*) AS cnt FROM trades WHERE user_id = ? AND status = 'OPEN'`, [req.user.id], (errC, rowC) => {
      if (!errC && rowC && rowC.cnt >= MAX_OPEN_TRADES) {
        return res.status(400).json({ error: `Maximum ${MAX_OPEN_TRADES} open trades allowed` });
      }

      const entryPrice = currentPrice;
      const settleAtTick = tickCount + dur;

      db.run(`UPDATE users SET ${balanceCol} = ${balanceCol} - ? WHERE id = ?`, [stakeNum, req.user.id], (err2) => {
        if (err2) return res.status(500).json({ error: 'Balance update failed' });

        db.run(
          `INSERT INTO trades (user_id, account_type, market, direction, barrier, stake, payout, payout_rate, entry_price, settle_at_tick)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [req.user.id, account_type, market, direction, barrierVal, stakeNum, payout, rate, entryPrice, settleAtTick],
          function (err3) {
            if (err3) return res.status(500).json({ error: 'Trade creation failed' });
            res.json({
              trade: {
                id: this.lastID, account_type, market, direction, barrier: barrierVal,
                stake: stakeNum, payout, payout_rate: rate, entry_price: entryPrice,
                settle_at_tick: settleAtTick, status: 'OPEN',
              },
              newBalance: +(row.balance - stakeNum).toFixed(2),
            });
          }
        );
      });
    });
  });
});

app.get('/api/trades/open', authMiddleware, (req, res) => {
  db.all(`SELECT * FROM trades WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC`, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load open trades' });
    res.json(rows || []);
  });
});

app.get('/api/trades/history', authMiddleware, (req, res) => {
  db.all(`SELECT * FROM trades WHERE user_id = ? AND status IN ('WON','LOST') ORDER BY id DESC LIMIT 100`, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load history' });
    res.json(rows || []);
  });
});

// ---------- EARLY CLOSE ----------
app.post('/api/trades/:id/close', authMiddleware, (req, res) => {
  const tradeId = parseInt(req.params.id, 10);
  if (!tradeId) return res.status(400).json({ error: 'Invalid trade id' });

  db.get(`SELECT * FROM trades WHERE id = ? AND user_id = ? AND status = 'OPEN'`, [tradeId, req.user.id], (err, trade) => {
    if (err || !trade) return res.status(404).json({ error: 'Open trade not found' });

    // Estimate live value: return a fraction of stake based on whether currently winning
    let winning = false;
    if (trade.market === 'RISE_FALL') {
      winning = trade.direction === 'RISE' ? currentPrice >= trade.entry_price : currentPrice < trade.entry_price;
    } else {
      const barrier = parseInt(trade.barrier, 10);
      winning = trade.direction === 'OVER' ? lastDigit > barrier : lastDigit < barrier;
    }
    const closeValue = winning ? +(trade.stake * 0.75).toFixed(2) : +(trade.stake * 0.25).toFixed(2);
    const balanceCol = trade.account_type === 'DEMO' ? 'demo_balance' : 'real_balance';

    db.run(
      `UPDATE trades SET status = 'LOST', exit_price = ?, settled_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [currentPrice, trade.id],
      () => {
        db.run(`UPDATE users SET ${balanceCol} = ${balanceCol} + ? WHERE id = ?`, [closeValue, trade.user_id], () => {
          notifyUser(trade.user_id, `s|${trade.id}|CLOSED|${closeValue}|${trade.account_type}`);
          res.json({ success: true, closeValue });
        });
      }
    );
  });
});

// ---------- Transactions ----------
app.get('/api/transactions', authMiddleware, (req, res) => {
  db.all(`SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 100`, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load transactions' });
    res.json(rows || []);
  });
});

// ---------- Deposits ----------
app.post('/api/deposits/initiate', authMiddleware, async (req, res) => {
  const amountUSD = parseFloat(req.body.amount);
  const phone = (req.body.phone || '').replace(/\s+/g, '');
  if (!amountUSD || amountUSD < MIN_DEPOSIT_USD) return res.status(400).json({ error: `Minimum deposit is $${MIN_DEPOSIT_USD}` });
  if (amountUSD > MAX_DEPOSIT_USD) return res.status(400).json({ error: `Maximum deposit is $${MAX_DEPOSIT_USD}` });
  if (!phone || (!/^(254|0)7\d{8}$/.test(phone) && !/^(254|0)1\d{8}$/.test(phone))) {
    return res.status(400).json({ error: 'Enter a valid Kenyan M-Pesa phone number (2547XXXXXXXX)' });
  }

  const amountKES = Math.round(amountUSD * USD_TO_KES);
  const normalizedPhone = phone.startsWith('0') ? '254' + phone.slice(1) : phone;
  const reference = 'ZURI_' + crypto.randomBytes(8).toString('hex');

  db.run(
    `INSERT INTO deposits (user_id, reference, amount, currency, phone, status) VALUES (?, ?, ?, 'USD', ?, 'PENDING')`,
    [req.user.id, reference, amountUSD, normalizedPhone],
    async function (err) {
      if (err) return res.status(500).json({ error: 'Could not initiate deposit' });
      if (PAYMENT_TEST_MODE) {
        return res.json({ reference, amountUSD, amountKES, testMode: true, checkoutUrl: `/api/deposits/test-confirm?reference=${reference}` });
      }
      try {
        const response = await fetch('https://api.paystack.co/charge', {
          method: 'POST',
          headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: req.user.email, amount: amountKES * 100, currency: 'KES', reference,
            mobile_money: { phone: normalizedPhone, provider: 'mpesa' },
          }),
        });
        const data = await response.json();
        if (!data.status) return res.status(400).json({ error: data.message || 'M-Pesa prompt failed' });
        return res.json({
          reference, amountUSD, amountKES, testMode: false, status: data.data.status,
          displayText: data.data.display_text || 'Check your phone for M-Pesa PIN prompt',
        });
      } catch {
        return res.status(500).json({ error: 'Could not reach payment provider' });
      }
    }
  );
});

app.get('/api/deposits/test-confirm', (req, res) => {
  const { reference } = req.query;
  if (!reference) return res.status(400).send('Missing reference');
  db.get(`SELECT * FROM deposits WHERE reference = ? AND status = 'PENDING'`, [reference], (err, dep) => {
    if (err || !dep) return res.status(400).send('Invalid or already processed deposit');
    db.run(`UPDATE deposits SET status = 'COMPLETED', completed_at = CURRENT_TIMESTAMP WHERE id = ?`, [dep.id], () => {
      db.run(`UPDATE users SET real_balance = real_balance + ? WHERE id = ?`, [dep.amount, dep.user_id], () => {
        addTransaction(dep.user_id, 'DEPOSIT', dep.amount, 'COMPLETED', dep.reference, 'M-Pesa deposit (test mode)');
        processReferralReward(dep.user_id, dep.amount);
        notifyUser(dep.user_id, `d|${dep.amount}|${dep.reference}`);
        res.redirect('/index.html?deposit=success');
      });
    });
  });
});

app.post('/api/deposits/webhook', express.raw({ type: '*/*' }), (req, res) => {
  const rawBody = req.body.toString('utf8');
  const expectedSig = crypto.createHmac('sha512', process.env.PAYSTACK_WEBHOOK_SECRET || 'whsec_placeholder').update(rawBody).digest('hex');
  const providedSig = req.headers['x-paystack-signature'];
  if (process.env.PAYMENT_TEST_MODE !== 'true' && providedSig !== expectedSig) return res.status(401).send('Invalid signature');

  let event;
  try { event = JSON.parse(rawBody); } catch { return res.status(400).send('Invalid JSON'); }
  const reference = event?.data?.reference;
  const isSuccess = event?.event === 'charge.success';
  if (!reference) return res.sendStatus(200);

  db.get(`SELECT * FROM deposits WHERE reference = ? AND status = 'PENDING'`, [reference], (err, dep) => {
    if (err || !dep) return res.sendStatus(200);
    const newStatus = isSuccess ? 'COMPLETED' : 'FAILED';
    db.run(`UPDATE deposits SET status = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?`, [newStatus, dep.id], () => {
      if (isSuccess) {
        db.run(`UPDATE users SET real_balance = real_balance + ? WHERE id = ?`, [dep.amount, dep.user_id], () => {
          addTransaction(dep.user_id, 'DEPOSIT', dep.amount, 'COMPLETED', dep.reference, 'M-Pesa deposit');
          processReferralReward(dep.user_id, dep.amount);
          notifyUser(dep.user_id, `d|${dep.amount}|${reference}`);
        });
      } else {
        addTransaction(dep.user_id, 'DEPOSIT', dep.amount, 'FAILED', dep.reference, 'M-Pesa deposit failed');
      }
      res.sendStatus(200);
    });
  });
});

app.get('/api/deposits/status/:reference', authMiddleware, (req, res) => {
  db.get(`SELECT status, amount, currency, reference FROM deposits WHERE reference = ? AND user_id = ?`, [req.params.reference, req.user.id], (err, dep) => {
    if (err || !dep) return res.status(404).json({ error: 'Deposit not found' });
    res.json(dep);
  });
});

// ---------- Withdrawals ----------
app.post('/api/withdrawals/request', authMiddleware, (req, res) => {
  const amountUSD = parseFloat(req.body.amount);
  const phone = (req.body.phone || '').replace(/\s+/g, '');
  if (!amountUSD || amountUSD < MIN_WITHDRAW_USD) return res.status(400).json({ error: `Minimum withdrawal is $${MIN_WITHDRAW_USD}` });
  if (amountUSD > MAX_WITHDRAW_USD) return res.status(400).json({ error: `Maximum withdrawal is $${MAX_WITHDRAW_USD}` });
  if (!phone || (!/^(254|0)7\d{8}$/.test(phone) && !/^(254|0)1\d{8}$/.test(phone))) {
    return res.status(400).json({ error: 'Enter a valid M-Pesa number' });
  }

  db.get(`SELECT real_balance FROM users WHERE id = ?`, [req.user.id], (err, row) => {
    if (err || !row) return res.status(500).json({ error: 'User lookup failed' });
    if (row.real_balance < amountUSD) return res.status(400).json({ error: 'Insufficient real balance' });

    db.run(`UPDATE users SET real_balance = real_balance - ? WHERE id = ?`, [amountUSD, req.user.id], (err2) => {
      if (err2) return res.status(500).json({ error: 'Balance update failed' });
      db.run(
        `INSERT INTO withdrawals (user_id, amount, currency, phone, status) VALUES (?, ?, 'USD', ?, 'PENDING')`,
        [req.user.id, amountUSD, phone],
        function (err3) {
          if (err3) return res.status(500).json({ error: 'Withdrawal request failed' });
          addTransaction(req.user.id, 'WITHDRAWAL', amountUSD, 'PENDING', null, `Withdrawal to ${phone}`);
          res.json({ id: this.lastID, amount: amountUSD, phone, status: 'PENDING', newBalance: +(row.real_balance - amountUSD).toFixed(2) });
        }
      );
    });
  });
});

app.get('/api/withdrawals/history', authMiddleware, (req, res) => {
  db.all(`SELECT id, amount, currency, phone, status, admin_note, created_at, completed_at FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 100`, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load withdrawals' });
    res.json(rows || []);
  });
});

// ---------- Admin ----------
app.get('/api/admin/users', adminMiddleware, (req, res) => {
  db.all(`SELECT id, email, phone, demo_balance, real_balance, referral_code, referred_by, is_banned, created_at FROM users ORDER BY id DESC LIMIT 200`, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load users' });
    res.json(rows || []);
  });
});
app.get('/api/admin/deposits', adminMiddleware, (req, res) => {
  db.all(`SELECT d.*, u.email FROM deposits d LEFT JOIN users u ON u.id = d.user_id ORDER BY d.id DESC LIMIT 200`, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load deposits' });
    res.json(rows || []);
  });
});
app.get('/api/admin/withdrawals', adminMiddleware, (req, res) => {
  db.all(`SELECT w.*, u.email FROM withdrawals w LEFT JOIN users u ON u.id = w.user_id ORDER BY w.id DESC LIMIT 200`, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load withdrawals' });
    res.json(rows || []);
  });
});
app.post('/api/admin/withdrawals/:id/status', adminMiddleware, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const status = req.body.status;
  const note = req.body.note || '';
  if (!['COMPLETED', 'FAILED'].includes(status)) return res.status(400).json({ error: 'Invalid status' });

  db.get(`SELECT * FROM withdrawals WHERE id = ?`, [id], (err, w) => {
    if (err || !w) return res.status(404).json({ error: 'Withdrawal not found' });
    if (w.status !== 'PENDING') return res.status(400).json({ error: 'Already processed' });
    db.run(`UPDATE withdrawals SET status = ?, admin_note = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?`, [status, note, id], () => {
      if (status === 'FAILED') {
        db.run(`UPDATE users SET real_balance = real_balance + ? WHERE id = ?`, [w.amount, w.user_id], () => {
          addTransaction(w.user_id, 'WITHDRAWAL', w.amount, 'FAILED', null, `Withdrawal failed — refunded. ${note}`);
        });
      } else {
        addTransaction(w.user_id, 'WITHDRAWAL', w.amount, 'COMPLETED', null, `Withdrawal paid. ${note}`);
      }
      res.json({ success: true });
    });
  });
});
app.post('/api/admin/balance', adminMiddleware, (req, res) => {
  const { user_id, account_type, amount, note } = req.body;
  const amt = parseFloat(amount);
  if (!user_id || !['DEMO', 'REAL'].includes(account_type) || !amt) {
    return res.status(400).json({ error: 'user_id, account_type, amount required' });
  }
  const col = account_type === 'DEMO' ? 'demo_balance' : 'real_balance';
  const type = amt > 0 ? 'ADMIN_CREDIT' : 'ADMIN_DEBIT';
  db.run(`UPDATE users SET ${col} = ${col} + ? WHERE id = ?`, [amt, user_id], (err) => {
    if (err) return res.status(500).json({ error: 'Balance update failed' });
    addTransaction(user_id, type, Math.abs(amt), 'COMPLETED', null, note || 'Manual admin adjustment');
    res.json({ success: true });
  });
});
app.post('/api/admin/user/:id/ban', adminMiddleware, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const banned = req.body.banned ? 1 : 0;
  db.run(`UPDATE users SET is_banned = ? WHERE id = ?`, [banned, id], (err) => {
    if (err) return res.status(500).json({ error: 'Failed to update' });
    res.json({ success: true });
  });
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/robots.txt', (req, res) => res.sendFile(path.join(__dirname, 'public', 'robots.txt')));
app.get('/sitemap.xml', (req, res) => res.sendFile(path.join(__dirname, 'public', 'sitemap.xml')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Zuri Binary server running on port ${PORT}`);
});
