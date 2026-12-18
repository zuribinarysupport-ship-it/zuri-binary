// Zuri Binary - Express Server + WebSocket Feed + Trades + Payments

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
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me';
const PAYOUT_RATE = 0.97; // 100 stake -> 197 payout
const PAYMENT_TEST_MODE = (process.env.PAYMENT_TEST_MODE || 'true') === 'true';

// ---------- Synthetic Index Feed (1 tick per second) ----------
let currentPrice = 1000.00;
let tickCount = 0;
const tickHistory = [];

function generateNextTick() {
  const volatility = 0.35;
  const drift = (1000 - currentPrice) * 0.005;
  const change = (Math.random() - 0.5) * 2 * volatility + drift;
  currentPrice = Math.max(999.00, Math.min(1001.00, +(currentPrice + change).toFixed(2)));
  tickCount++;

  const tick = { price: currentPrice, time: Date.now(), tick: tickCount };
  tickHistory.push(tick);
  if (tickHistory.length > 3600) tickHistory.shift();

  // Broadcast tick to all connected WebSocket clients
  const msg = JSON.stringify({ type: 'tick', data: tick });
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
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
      } else {
        won = trade.direction === 'OVER'
          ? tick.price > trade.barrier
          : tick.price < trade.barrier;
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
              () => {
                notifyUser(trade.user_id, {
                  type: 'settlement',
                  tradeId: trade.id,
                  status: 'WON',
                  payout: trade.payout,
                  accountType: trade.account_type
                });
              }
            );
          } else {
            notifyUser(trade.user_id, {
              type: 'settlement',
              tradeId: trade.id,
              status: 'LOST',
              payout: 0,
              accountType: trade.account_type
            });
          }
        }
      );
    });
  });
}

function notifyUser(userId, payload) {
  const msg = JSON.stringify(payload);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.userId === userId) {
      client.send(msg);
    }
  });
}

// Seed initial ticks so chart isn't empty on startup
for (let i = 0; i < 60; i++) generateNextTick();
setInterval(generateNextTick, 1000);

// ---------- WebSocket Auth ----------
wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'auth' && msg.token) {
        const decoded = jwt.verify(msg.token, JWT_SECRET);
        ws.userId = decoded.id;
      }
      if (msg.type === 'history') {
        ws.send(JSON.stringify({ type: 'history', data: tickHistory }));
      }
    } catch (e) {
      // ignore malformed messages
    }
  });
});

// ---------- Auth Middleware ----------
function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const token = header.replace('Bearer ', '');
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// ---------- Auth Routes ----------
app.post('/api/register', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

  try {
    const hash = await bcrypt.hash(password, 10);
    db.run(
      `INSERT INTO users (email, password_hash) VALUES (?, ?)`,
      [email.toLowerCase().trim(), hash],
      function (err) {
        if (err) return res.status(400).json({ error: 'Email already registered' });
        const token = jwt.sign({ id: this.lastID, email }, JWT_SECRET);
        res.json({
          token,
          user: {
            id: this.lastID,
            email,
            demo_balance: 10000,
            real_balance: 0
          }
        });
      }
    );
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  db.get(`SELECT * FROM users WHERE email = ?`, [email.toLowerCase().trim()], async (err, user) => {
    if (err || !user) return res.status(400).json({ error: 'Invalid email or password' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(400).json({ error: 'Invalid email or password' });

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        demo_balance: user.demo_balance,
        real_balance: user.real_balance
      }
    });
  });
});

app.get('/api/me', authMiddleware, (req, res) => {
  db.get(
    `SELECT id, email, demo_balance, real_balance FROM users WHERE id = ?`,
    [req.user.id],
    (err, user) => {
      if (err || !user) return res.status(404).json({ error: 'User not found' });
      res.json(user);
    }
  );
});

// ---------- Trade Routes ----------
app.post('/api/trades', authMiddleware, (req, res) => {
  const { account_type, market, direction, stake, duration_ticks, barrier } = req.body;
  const stakeNum = parseFloat(stake);
  const dur = parseInt(duration_ticks, 10);

  if (!['DEMO', 'REAL'].includes(account_type)) return res.status(400).json({ error: 'Invalid account type' });
  if (!['RISE_FALL', 'OVER_UNDER'].includes(market)) return res.status(400).json({ error: 'Invalid market' });
  if (!stakeNum || stakeNum < 1) return res.status(400).json({ error: 'Minimum stake is $1' });
  if (!dur || dur < 1) return res.status(400).json({ error: 'Invalid duration' });

  const balanceCol = account_type === 'DEMO' ? 'demo_balance' : 'real_balance';

  db.get(`SELECT ${balanceCol} AS balance FROM users WHERE id = ?`, [req.user.id], (err, row) => {
    if (err || !row) return res.status(500).json({ error: 'User lookup failed' });
    if (row.balance < stakeNum) return res.status(400).json({ error: 'Insufficient balance' });

    const payout = +(stakeNum * (1 + PAYOUT_RATE)).toFixed(2);
    const entryPrice = currentPrice;
    const settleAtTick = tickCount + dur;

    db.run(
      `UPDATE users SET ${balanceCol} = ${balanceCol} - ? WHERE id = ?`,
      [stakeNum, req.user.id],
      (err2) => {
        if (err2) return res.status(500).json({ error: 'Balance update failed' });

        db.run(
          `INSERT INTO trades (user_id, account_type, market, direction, barrier, stake, payout, entry_price, settle_at_tick)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [req.user.id, account_type, market, direction, barrier != null ? parseFloat(barrier) : null, stakeNum, payout, entryPrice, settleAtTick],
          function (err3) {
            if (err3) return res.status(500).json({ error: 'Trade creation failed' });

            res.json({
              trade: {
                id: this.lastID,
                account_type,
                market,
                direction,
                barrier: barrier != null ? parseFloat(barrier) : null,
                stake: stakeNum,
                payout,
                entry_price: entryPrice,
                settle_at_tick: settleAtTick,
                status: 'OPEN'
              },
              newBalance: +(row.balance - stakeNum).toFixed(2)
            });
          }
        );
      }
    );
  });
});

app.get('/api/trades/open', authMiddleware, (req, res) => {
  db.all(
    `SELECT * FROM trades WHERE user_id = ? AND status = 'OPEN' ORDER BY id DESC`,
    [req.user.id],
    (err, rows) => {
      if (err) return res.status(500).json({ error: 'Failed to load open trades' });
      res.json(rows || []);
    }
  );
});

app.get('/api/trades/history', authMiddleware, (req, res) => {
  db.all(
    `SELECT * FROM trades WHERE user_id = ? AND status IN ('WON','LOST') ORDER BY id DESC LIMIT 50`,
    [req.user.id],
    (err, rows) => {
      if (err) return res.status(500).json({ error: 'Failed to load history' });
      res.json(rows || []);
    }
  );
});

// ---------- Deposit Routes ----------
app.post('/api/deposits/initiate', authMiddleware, (req, res) => {
  const amountNum = parseFloat(req.body.amount);
  if (!amountNum || amountNum < 10) {
    return res.status(400).json({ error: 'Minimum deposit is $10' });
  }

  const reference = 'ZURI_' + crypto.randomBytes(8).toString('hex');

  db.run(
    `INSERT INTO deposits (user_id, reference, amount, status) VALUES (?, ?, ?, 'PENDING')`,
    [req.user.id, reference, amountNum],
    function (err) {
      if (err) return res.status(500).json({ error: 'Could not initiate deposit' });

      if (PAYMENT_TEST_MODE) {
        return res.json({
          reference,
          amount: amountNum,
          testMode: true,
          checkoutUrl: `/api/deposits/test-confirm?reference=${reference}`
        });
      }

      // Live mode placeholder: when real Paystack key is set, call Paystack initialize API here
      return res.json({
        reference,
        amount: amountNum,
        testMode: false,
        checkoutUrl: `https://checkout.paystack.com/${reference}`
      });
    }
  );
});

// Test-mode instant confirmation route
app.get('/api/deposits/test-confirm', (req, res) => {
  const { reference } = req.query;
  if (!reference) return res.status(400).send('Missing reference');

  db.get(`SELECT * FROM deposits WHERE reference = ? AND status = 'PENDING'`, [reference], (err, dep) => {
    if (err || !dep) return res.status(400).send('Invalid or already processed deposit');

    db.run(`UPDATE deposits SET status = 'COMPLETED', completed_at = CURRENT_TIMESTAMP WHERE id = ?`, [dep.id], () => {
      db.run(`UPDATE users SET real_balance = real_balance + ? WHERE id = ?`, [dep.amount, dep.user_id], () => {
        notifyUser(dep.user_id, {
          type: 'deposit_completed',
          amount: dep.amount,
          reference
        });
        res.redirect('/index.html?deposit=success');
      });
    });
  });
});

// Real payment processor webhook (Paystack/Stripe/etc.)
app.post('/api/deposits/webhook', express.raw({ type: '*/*' }), (req, res) => {
  const rawBody = req.body.toString('utf8');
  const expectedSig = crypto
    .createHmac('sha512', process.env.PAYSTACK_WEBHOOK_SECRET || 'whsec_placeholder')
    .update(rawBody)
    .digest('hex');

  const providedSig = req.headers['x-paystack-signature'];
  if (process.env.PAYMENT_TEST_MODE !== 'true' && providedSig !== expectedSig) {
    return res.status(401).send('Invalid signature');
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).send('Invalid JSON');
  }

  const reference = event?.data?.reference;
  const isSuccess = event?.event === 'charge.success';

  if (!reference) return res.sendStatus(200);

  db.get(`SELECT * FROM deposits WHERE reference = ? AND status = 'PENDING'`, [reference], (err, dep) => {
    if (err || !dep) return res.sendStatus(200);

    const newStatus = isSuccess ? 'COMPLETED' : 'FAILED';
    db.run(`UPDATE deposits SET status = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?`, [newStatus, dep.id], () => {
      if (isSuccess) {
        db.run(`UPDATE users SET real_balance = real_balance + ? WHERE id = ?`, [dep.amount, dep.user_id], () => {
          notifyUser(dep.user_id, {
            type: 'deposit_completed',
            amount: dep.amount,
            reference
          });
        });
      }
      res.sendStatus(200);
    });
  });
});

app.get('/api/deposits/status/:reference', authMiddleware, (req, res) => {
  db.get(
    `SELECT status, amount, reference FROM deposits WHERE reference = ? AND user_id = ?`,
    [req.params.reference, req.user.id],
    (err, dep) => {
      if (err || !dep) return res.status(404).json({ error: 'Deposit not found' });
      res.json(dep);
    }
  );
});

// Serve index.html for root
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Zuri Binary server running at http://localhost:${PORT}`);
});