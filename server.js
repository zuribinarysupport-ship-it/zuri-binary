// Zuri Binary - Full Server (Continuous Shared Feed + Trades + M-Pesa Deposits + Withdrawals)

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
const USD_TO_KES = 127;
const MIN_DEPOSIT_USD = 3;
const MAX_DEPOSIT_USD = 1000;

// ---------- Continuous Synthetic Index Feed ----------
let currentPrice = 1000.00;
let tickCount = 0;
let lastDigit = 0;
const tickHistory = [];
const MAX_HISTORY = 10000; // ~2.7 hours at 1 tick/sec; persists while server runs

function getLastDigit(price) {
  const cents = Math.round(price * 100);
  return Math.abs(cents) % 10;
}

function getOverPayoutRate(barrier) {
  const d = Math.max(0, Math.min(9, parseInt(barrier, 10)));
  if (d >= 9) return 0;
  const winningDigits = 9 - d;
  const fairMultiplier = 10 / winningDigits;
  const houseEdge = 0.92;
  return +((fairMultiplier * houseEdge) - 1).toFixed(2);
}

function getUnderPayoutRate(barrier) {
  const d = Math.max(0, Math.min(9, parseInt(barrier, 10)));
  if (d <= 0) return 0;
  const winningDigits = d;
  const fairMultiplier = 10 / winningDigits;
  const houseEdge = 0.92;
  return +((fairMultiplier * houseEdge) - 1).toFixed(2);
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

// Seed 10,000 continuous history on server start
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
        // Send full recent history (last 2000 ticks) so every device sees same continuous chart
        const recent = tickHistory.slice(-2000);
        const compactHistory = recent.map((t) => `${t.price.toFixed(2)}|${t.time}|${t.tick}|${t.digit}`).join(';');
        const statsStr = getDigitStats().map((p) => p.toFixed(1)).join(',');
        ws.send(`H|${compactHistory}|${statsStr}`);
      }
    } catch {}
  });
});

// ---------- Auth Middleware ----------
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(header.replace('Bearer ', ''), JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// ---------- Auth Routes ----------
app.post('/api/register', async (req, res) => {
  const email = (req.body.email || '').toLowerCase().trim();
  const password = req.body.password || '';
  const phone = (req.body.phone || '').replace(/\s+/g, '');

  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (!phone) return res.status(400).json({ error: 'Phone number required' });

  try {
    const hash = await bcrypt.hash(password, 10);
    db.run(
      `INSERT INTO users (email, phone, password_hash) VALUES (?, ?, ?)`,
      [email, phone, hash],
      function (err) {
        if (err) return res.status(400).json({ error: 'Email already registered' });
        const token = jwt.sign({ id: this.lastID, email }, JWT_SECRET);
        res.json({ token, user: { id: this.lastID, email, phone, demo_balance: 10000, real_balance: 0 } });
      }
    );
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
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(400).json({ error: 'Invalid email or password' });
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        demo_balance: user.demo_balance,
        real_balance: user.real_balance,
      },
    });
  });
});

app.get('/api/me', authMiddleware, (req, res) => {
  db.get(`SELECT id, email, phone, demo_balance, real_balance FROM users WHERE id = ?`, [req.user.id], (err, user) => {
    if (err || !user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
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

  const balanceCol = account_type === 'DEMO' ? 'demo_balance' : 'real_balance';

  db.get(`SELECT ${balanceCol} AS balance FROM users WHERE id = ?`, [req.user.id], (err, row) => {
    if (err || !row) return res.status(500).json({ error: 'User lookup failed' });
    if (row.balance < stakeNum) return res.status(400).json({ error: 'Insufficient balance' });

    const rate = getPayoutRate(market, direction, barrierVal);
    const payout = +(stakeNum * (1 + rate)).toFixed(2);
    const entryPrice = currentPrice;
    const settleAtTick = tickCount + dur;

    db.run(`UPDATE users SET ${balanceCol} = ${balanceCol} - ? WHERE id = ?`, [stakeNum, req.user.id], (err2) => {
      if (err2) return res.status(500).json({ error: 'Balance update failed' });

      db.run(
        `INSERT INTO trades (user_id, account_type, market, direction, barrier, stake, payout, entry_price, settle_at_tick)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [req.user.id, account_type, market, direction, barrierVal, stakeNum, payout, entryPrice, settleAtTick],
        function (err3) {
          if (err3) return res.status(500).json({ error: 'Trade creation failed' });
          res.json({
            trade: {
              id: this.lastID,
              account_type,
              market,
              direction,
              barrier: barrierVal,
              stake: stakeNum,
              payout,
              entry_price: entryPrice,
              settle_at_tick: settleAtTick,
              status: 'OPEN',
            },
            newBalance: +(row.balance - stakeNum).toFixed(2),
          });
        }
      );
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
  db.all(`SELECT * FROM trades WHERE user_id = ? AND status IN ('WON','LOST') ORDER BY id DESC LIMIT 50`, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load history' });
    res.json(rows || []);
  });
});

// ---------- Deposit Routes (USD -> KES, $3 - $1000) ----------
app.post('/api/deposits/initiate', authMiddleware, async (req, res) => {
  const amountUSD = parseFloat(req.body.amount);
  const phone = (req.body.phone || '').replace(/\s+/g, '');

  if (!amountUSD || amountUSD < MIN_DEPOSIT_USD) {
    return res.status(400).json({ error: `Minimum deposit is $${MIN_DEPOSIT_USD}` });
  }
  if (amountUSD > MAX_DEPOSIT_USD) {
    return res.status(400).json({ error: `Maximum deposit is $${MAX_DEPOSIT_USD}` });
  }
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
        return res.json({
          reference,
          amountUSD,
          amountKES,
          testMode: true,
          checkoutUrl: `/api/deposits/test-confirm?reference=${reference}`,
        });
      }

      try {
        const response = await fetch('https://api.paystack.co/charge', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${PAYSTACK_SECRET_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            email: req.user.email,
            amount: amountKES * 100,
            currency: 'KES',
            reference,
            mobile_money: { phone: normalizedPhone, provider: 'mpesa' },
          }),
        });

        const data = await response.json();
        if (!data.status) return res.status(400).json({ error: data.message || 'M-Pesa prompt failed' });

        return res.json({
          reference,
          amountUSD,
          amountKES,
          testMode: false,
          status: data.data.status,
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
        notifyUser(dep.user_id, `d|${dep.amount}|${reference}`);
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
          notifyUser(dep.user_id, `d|${dep.amount}|${reference}`);
        });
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

// ---------- Withdrawal Routes ----------
app.post('/api/withdrawals/request', authMiddleware, (req, res) => {
  const amountUSD = parseFloat(req.body.amount);
  const phone = (req.body.phone || '').replace(/\s+/g, '');

  if (!amountUSD || amountUSD < 3) return res.status(400).json({ error: 'Minimum withdrawal is $3' });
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
          res.json({ id: this.lastID, amount: amountUSD, phone, status: 'PENDING', newBalance: +(row.real_balance - amountUSD).toFixed(2) });
        }
      );
    });
  });
});

app.get('/api/withdrawals/history', authMiddleware, (req, res) => {
  db.all(`SELECT id, amount, currency, phone, status, created_at FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 50`, [req.user.id], (err, rows) => {
    if (err) return res.status(500).json({ error: 'Failed to load withdrawals' });
    res.json(rows || []);
  });
});

// Static frontend routes
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/robots.txt', (req, res) => res.sendFile(path.join(__dirname, 'public', 'robots.txt')));
app.get('/sitemap.xml', (req, res) => res.sendFile(path.join(__dirname, 'public', 'sitemap.xml')));

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Zuri Binary server running on port ${PORT}`);
});
