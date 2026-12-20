// Zuri Binary - Full Dashboard Controller (Rise/Fall + Deriv Digit Over/Under + Live Digit Stats)

(() => {
  const $ = (id) => document.getElementById(id);

  const RISE_FALL_PROFIT = 0.97;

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

  const state = {
    token: ZuriAPI.getToken(),
    user: null,
    isGuest: true,
    accountType: localStorage.getItem('zb_default_account') || 'DEMO',
    balances: { DEMO: 10000, REAL: 0 },
    market: 'RISE_FALL',
    durationTicks: 5,
    stake: parseFloat(localStorage.getItem('zb_default_stake')) || 100,
    barrierDigit: 4,
    openTrades: [],
    closedTrades: [],
    history: [],
    tickCount: 0,
    currentDigit: null,
    digitStats: Array(10).fill(0),
    timeframe: '1m',
    authMode: 'login',
    placingTrade: false,
    confirmBeforeTrade: localStorage.getItem('zb_confirm_trade') === 'true',
    activeView: 'home',
  };

  const el = {
    guestBar: $('guestBar'),
    openLoginBtn: $('openLoginBtn'),
    openRegisterBtn: $('openRegisterBtn'),

    appScreen: $('appScreen'),
    logoutBtn: $('logoutBtn'),
    logoutLabel: $('logoutLabel'),

    marketSwitcherBtn: $('marketSwitcherBtn'),
    marketDropdown: $('marketDropdown'),
    activeMarketName: $('activeMarketName'),

    demoBtn: $('demoBtn'),
    realBtn: $('realBtn'),
    accountLabel: $('accountLabel'),
    balanceDisplay: $('balanceDisplay'),
    depositBtn: $('depositBtn'),

    formTitle: $('formTitle'),
    panelCurrentPrice: $('panelCurrentPrice'),
    currentPriceBadge: $('currentPriceBadge'),

    digitStatsPanel: $('digitStatsPanel'),
    digitBars: $('digitBars'),
    currentDigitValue: $('currentDigitValue'),
    mostDigitText: $('mostDigitText'),
    leastDigitText: $('leastDigitText'),

    digitBarrierGroup: $('digitBarrierGroup'),
    digitSelector: $('digitSelector'),
    barrierHint: $('barrierHint'),

    durationSelect: $('durationSelect'),
    stakeInput: $('stakeInput'),
    stakeMinus: $('stakeMinus'),
    stakePlus: $('stakePlus'),

    riseFallBuyRow: $('riseFallBuyRow'),
    overUnderBuyRow: $('overUnderBuyRow'),

    buyRiseBtn: $('buyRiseBtn'),
    buyRisePayout: $('buyRisePayout'),
    buyFallBtn: $('buyFallBtn'),
    buyFallPayout: $('buyFallPayout'),

    buyOverBtn: $('buyOverBtn'),
    buyOverLabel: $('buyOverLabel'),
    buyOverPayout: $('buyOverPayout'),
    buyUnderBtn: $('buyUnderBtn'),
    buyUnderLabel: $('buyUnderLabel'),
    buyUnderPayout: $('buyUnderPayout'),

    openPositionsList: $('openPositionsList'),
    allOpenPositionsList: $('allOpenPositionsList'),
    closedPositionsList: $('closedPositionsList'),

    reportTotalTrades: $('reportTotalTrades'),
    reportWon: $('reportWon'),
    reportLost: $('reportLost'),
    reportPayout: $('reportPayout'),
    tradeHistoryList: $('tradeHistoryList'),

    settingsEmail: $('settingsEmail'),
    defaultAccountSelect: $('defaultAccountSelect'),
    defaultStakeInput: $('defaultStakeInput'),
    confirmTradeToggle: $('confirmTradeToggle'),
    saveSettingsBtn: $('saveSettingsBtn'),
    resetDemoBalanceBtn: $('resetDemoBalanceBtn'),
    settingsStatus: $('settingsStatus'),

    authModal: $('authModal'),
    closeAuthModal: $('closeAuthModal'),
    authTitle: $('authTitle'),
    authSubtitle: $('authSubtitle'),
    authEmail: $('authEmail'),
    authPassword: $('authPassword'),
    authError: $('authError'),
    authSubmitBtn: $('authSubmitBtn'),
    authSwitchText: $('authSwitchText'),
    authSwitchBtn: $('authSwitchBtn'),

    depositModal: $('depositModal'),
    closeDepositModal: $('closeDepositModal'),
    depositAmount: $('depositAmount'),
    depositStatusMsg: $('depositStatusMsg'),
    cancelDeposit: $('cancelDeposit'),
    confirmDeposit: $('confirmDeposit'),

    canvas: $('priceChart'),
  };

  const ctx = el.canvas.getContext('2d');

  function fmtMoney(n) {
    return '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function currentBalance() { return state.balances[state.accountType] || 0; }
  function setBalance(accountType, value) { state.balances[accountType] = +Number(value).toFixed(2); }
  function calcPayout(rate, stake) { return +(stake * (1 + rate)).toFixed(2); }

  function switchView(view) {
    state.activeView = view;
    document.querySelectorAll('.nav-btn[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === view);
    });
    ['home', 'positions', 'reports', 'help', 'settings'].forEach((v) => {
      const panel = document.getElementById('view-' + v);
      if (panel) panel.classList.toggle('hidden', v !== view);
    });
    if (view === 'positions') renderPositionsView();
    if (view === 'reports') refreshClosedTrades().then(renderReportsView);
    if (view === 'settings') renderSettingsView();
    if (view === 'home') { resizeCanvas(); drawChart(); }
  }

  function toggleMarketDropdown(open) {
    const shouldOpen = open !== undefined ? open : el.marketDropdown.classList.contains('hidden');
    el.marketDropdown.classList.toggle('hidden', !shouldOpen);
  }

  function setMarket(market) {
    state.market = market;
    toggleMarketDropdown(false);
    renderMarketUI();
  }

  // ---------- Auth Modal ----------
  function openAuthModal(mode) {
    state.authMode = mode || 'login';
    renderAuthMode();
    el.authModal.classList.remove('hidden');
    setTimeout(() => el.authEmail.focus(), 50);
  }
  function closeAuthModal() {
    el.authModal.classList.add('hidden');
    el.authError.classList.add('hidden');
  }
  function renderAuthMode() {
    if (state.authMode === 'login') {
      el.authTitle.textContent = 'Welcome back';
      el.authSubtitle.textContent = 'Sign in to access your account and real balance';
      el.authSubmitBtn.textContent = 'Sign In';
      el.authSwitchText.textContent = "Don't have an account?";
      el.authSwitchBtn.textContent = 'Create one';
    } else {
      el.authTitle.textContent = 'Create your account';
      el.authSubtitle.textContent = 'Start with a $10,000 demo balance instantly';
      el.authSubmitBtn.textContent = 'Create Account';
      el.authSwitchText.textContent = 'Already have an account?';
      el.authSwitchBtn.textContent = 'Sign in';
    }
    el.authError.classList.add('hidden');
  }
  function showAuthError(msg) {
    el.authError.textContent = msg;
    el.authError.classList.remove('hidden');
  }

  async function handleAuthSubmit() {
    const email = el.authEmail.value.trim();
    const password = el.authPassword.value;
    if (!email || !password) { showAuthError('Please enter email and password'); return; }
    if (password.length < 6) { showAuthError('Password must be at least 6 characters'); return; }

    el.authSubmitBtn.disabled = true;
    el.authError.classList.add('hidden');

    try {
      const res = state.authMode === 'login'
        ? await ZuriAPI.login(email, password)
        : await ZuriAPI.register(email, password);

      ZuriAPI.setToken(res.token);
      state.token = res.token;
      state.user = res.user;
      state.isGuest = false;

      setBalance('DEMO', res.user.demo_balance);
      setBalance('REAL', res.user.real_balance);

      el.authEmail.value = '';
      el.authPassword.value = '';
      closeAuthModal();
      await onLoggedIn();
    } catch (err) {
      showAuthError(err.message || 'Authentication failed');
    } finally {
      el.authSubmitBtn.disabled = false;
    }
  }

  async function onLoggedIn() {
    el.guestBar.classList.add('hidden');
    el.logoutLabel.textContent = 'Log out';
    state.accountType = localStorage.getItem('zb_default_account') || 'DEMO';
    renderBalance();
    renderMarketUI();
    resizeCanvas();
    drawChart();

    stopGuestFeed();
    ZuriAPI.connectWS();

    try {
      const open = await ZuriAPI.getOpenTrades();
      state.openTrades = open || [];
      renderOpenPositions();
    } catch {}
  }

  function onLoggedOut() {
    ZuriAPI.disconnectWS();
    ZuriAPI.setToken(null);
    state.token = null;
    state.user = null;
    state.isGuest = true;
    state.accountType = 'DEMO';
    setBalance('DEMO', 10000);
    setBalance('REAL', 0);
    state.openTrades = [];
    state.closedTrades = [];
    state.history = [];
    state.tickCount = 0;
    state.currentDigit = null;
    state.digitStats = Array(10).fill(0);

    el.guestBar.classList.remove('hidden');
    el.logoutLabel.textContent = 'Log in';
    renderBalance();
    renderOpenPositions();
    renderPositionsView();
    renderReportsView();
    renderSettingsView();
    switchView('home');
    startGuestFeed(true);
  }

  async function refreshClosedTrades() {
    if (state.isGuest) { state.closedTrades = []; return; }
    try {
      const hist = await ZuriAPI.getTradeHistory();
      state.closedTrades = hist || [];
    } catch {}
  }

  function renderBalance() {
    el.accountLabel.textContent = state.accountType === 'DEMO' ? 'Demo Account' : 'Real Account';
    el.balanceDisplay.textContent = fmtMoney(currentBalance());
    el.demoBtn.classList.toggle('active', state.accountType === 'DEMO');
    el.realBtn.classList.toggle('active', state.accountType === 'REAL');
  }

  // ---------- Market UI ----------
  function renderMarketUI() {
    const isRF = state.market === 'RISE_FALL';
    el.activeMarketName.textContent = isRF ? 'Rise/Fall' : 'Over/Under';
    el.formTitle.textContent = isRF ? 'Rise / Fall' : 'Over / Under (Digits)';

    document.querySelectorAll('.market-option').forEach((opt) => {
      opt.classList.toggle('active', opt.dataset.market === state.market);
    });

    el.digitBarrierGroup.classList.toggle('hidden', isRF);
    el.digitStatsPanel.classList.toggle('hidden', isRF);
    el.riseFallBuyRow.classList.toggle('hidden', !isRF);
    el.overUnderBuyRow.classList.toggle('hidden', isRF);

    if (!isRF) {
      renderDigitSelector();
      updateBarrierHint();
      renderDigitStats();
    }
    renderPayouts();
  }

  function renderDigitSelector() {
    el.digitSelector.querySelectorAll('.digit-btn').forEach((btn) => {
      const d = parseInt(btn.dataset.digit, 10);
      btn.classList.toggle('active', d === state.barrierDigit);
    });
  }

  function updateBarrierHint() {
    const d = state.barrierDigit;
    if (d >= 9) el.barrierHint.textContent = 'Over 9 cannot win — choose 0 to 8';
    else if (d <= 0) el.barrierHint.textContent = 'Under 0 cannot win — choose 1 to 9';
    else el.barrierHint.textContent = `Over ${d} / Under ${d} — pick direction and place trade`;
  }

  // ---------- Deriv-style Digit Stats ----------
  function computeDigitStats() {
    const slice = state.history.slice(-100);
    const counts = Array(10).fill(0);
    slice.forEach((t) => {
      if (typeof t.digit === 'number') counts[t.digit]++;
    });
    const total = slice.length || 1;
    return counts.map((c) => +((c / total) * 100).toFixed(1));
  }

  function renderDigitStats() {
    if (!el.digitBars) return;
    const stats = state.digitStats && state.digitStats.length === 10
      ? state.digitStats
      : computeDigitStats();
    const totalCheck = stats.reduce((a, b) => a + b, 0);
    const pcts = totalCheck > 0 ? stats : computeDigitStats();

    const maxVal = Math.max(...pcts);
    const minVal = Math.min(...pcts);
    const mostIdx = pcts.indexOf(maxVal);
    const leastIdx = pcts.indexOf(minVal);

    el.digitBars.innerHTML = '';
    pcts.forEach((pct, d) => {
      const item = document.createElement('div');
      item.className = 'digit-bar-item';
      if (d === mostIdx) item.classList.add('is-most');
      if (d === leastIdx) item.classList.add('is-least');
      if (state.currentDigit === d) item.classList.add('is-current');

      const fillHeight = Math.max(6, Math.min(100, (pct / 25) * 100));
      item.innerHTML = `
        <div class="digit-bar-track">
          <div class="digit-bar-fill" style="height:${fillHeight}%"></div>
        </div>
        <span class="digit-bar-pct">${pct}%</span>
        <span class="digit-bar-digit">${d}</span>
      `;
      el.digitBars.appendChild(item);
    });

    el.mostDigitText.textContent = `${mostIdx} (${maxVal}%)`;
    el.leastDigitText.textContent = `${leastIdx} (${minVal}%)`;
    el.currentDigitValue.textContent = state.currentDigit != null ? String(state.currentDigit) : '-';
  }

  function renderPayouts() {
    const stake = state.stake || 0;

    el.buyRisePayout.textContent = 'Payout ' + fmtMoney(calcPayout(RISE_FALL_PROFIT, stake));
    el.buyFallPayout.textContent = 'Payout ' + fmtMoney(calcPayout(RISE_FALL_PROFIT, stake));

    const overRate = getOverPayoutRate(state.barrierDigit);
    const underRate = getUnderPayoutRate(state.barrierDigit);

    el.buyOverLabel.textContent = `Buy Over ${state.barrierDigit}`;
    el.buyUnderLabel.textContent = `Buy Under ${state.barrierDigit}`;

    // Only disable if not currently placing AND option cannot win
    const busy = state.placingTrade;

    if (overRate <= 0) {
      el.buyOverPayout.textContent = 'Cannot win';
      el.buyOverBtn.disabled = true;
    } else {
      el.buyOverPayout.textContent = 'Payout ' + fmtMoney(calcPayout(overRate, stake));
      el.buyOverBtn.disabled = busy;
    }

    if (underRate <= 0) {
      el.buyUnderPayout.textContent = 'Cannot win';
      el.buyUnderBtn.disabled = true;
    } else {
      el.buyUnderPayout.textContent = 'Payout ' + fmtMoney(calcPayout(underRate, stake));
      el.buyUnderBtn.disabled = busy;
    }

    el.buyRiseBtn.disabled = busy;
    el.buyFallBtn.disabled = busy;
  }

  // ---------- Open Positions ----------
  function renderOpenPositions() {
    if (!state.openTrades || state.openTrades.length === 0) {
      el.openPositionsList.innerHTML = '<p class="empty-msg">No trades yet</p>';
      return;
    }
    el.openPositionsList.innerHTML = '';
    state.openTrades.forEach((t) => el.openPositionsList.appendChild(buildOpenTradeNode(t, true)));
  }

  function buildOpenTradeNode(t, compact) {
    const div = document.createElement('div');
    div.className = 'position-item';
    const settleAt = t.settle_at_tick || t.settleAtTick || 0;
    const remaining = Math.max(0, settleAt - state.tickCount);
    const dir = t.direction;
    const isDown = dir === 'FALL' || dir === 'UNDER';
    const marketLabel = t.market === 'RISE_FALL' ? 'Rise/Fall' : `Over/Under (${t.barrier})`;
    const dirLabel = t.market === 'OVER_UNDER' ? `${dir} ${t.barrier}` : dir;

    div.innerHTML = `
      <div class="pos-left">
        <span class="pos-dir ${isDown ? 'down' : 'up'}">${dirLabel} &middot; ${marketLabel}</span>
        <span class="pos-meta">${compact ? '' : `${t.account_type} &middot; `}Stake ${fmtMoney(t.stake)} &middot; ${remaining} ticks left</span>
      </div>
      <div class="pos-right">${fmtMoney(t.payout)}</div>
    `;
    return div;
  }

  function renderPositionsView() {
    if (!state.openTrades.length) el.allOpenPositionsList.innerHTML = '<p class="empty-msg">No open positions</p>';
    else {
      el.allOpenPositionsList.innerHTML = '';
      state.openTrades.forEach((t) => el.allOpenPositionsList.appendChild(buildOpenTradeNode(t, false)));
    }
    if (!state.closedTrades.length) el.closedPositionsList.innerHTML = '<p class="empty-msg">No closed positions yet</p>';
    else {
      el.closedPositionsList.innerHTML = '';
      state.closedTrades.forEach((t) => el.closedPositionsList.appendChild(buildClosedTradeNode(t)));
    }
  }

  function buildClosedTradeNode(t) {
    const div = document.createElement('div');
    div.className = 'history-row';
    const dir = t.direction;
    const isDown = dir === 'FALL' || dir === 'UNDER';
    const marketLabel = t.market === 'RISE_FALL' ? 'Rise/Fall' : `Over/Under (${t.barrier})`;
    const dirLabel = t.market === 'OVER_UNDER' ? `${dir} ${t.barrier}` : dir;
    const won = t.status === 'WON';
    const pnl = won ? `+${fmtMoney(t.payout)}` : `-${fmtMoney(t.stake)}`;
    div.innerHTML = `
      <div class="h-left">
        <span class="h-dir ${isDown ? 'down' : 'up'}">${dirLabel} &middot; ${marketLabel}</span>
        <span class="h-meta">${t.account_type} &middot; Stake ${fmtMoney(t.stake)} &middot; ${t.status}</span>
      </div>
      <div class="h-right ${won ? 'won' : 'lost'}">${pnl}</div>
    `;
    return div;
  }

  function renderReportsView() {
    const closed = state.closedTrades || [];
    const total = closed.length;
    const won = closed.filter((t) => t.status === 'WON').length;
    const lost = closed.filter((t) => t.status === 'LOST').length;
    const payoutSum = closed
      .filter((t) => t.status === 'WON')
      .reduce((acc, t) => acc + Number(t.payout || 0), 0);

    el.reportTotalTrades.textContent = String(total);
    el.reportWon.textContent = String(won);
    el.reportLost.textContent = String(lost);
    el.reportPayout.textContent = fmtMoney(payoutSum);

    if (!closed.length) el.tradeHistoryList.innerHTML = '<p class="empty-msg">No history yet</p>';
    else {
      el.tradeHistoryList.innerHTML = '';
      closed.forEach((t) => el.tradeHistoryList.appendChild(buildClosedTradeNode(t)));
    }
  }

  function renderSettingsView() {
    el.settingsEmail.textContent = state.isGuest ? 'Not signed in (guest)' : (state.user?.email || 'Signed in');
    el.defaultAccountSelect.value = localStorage.getItem('zb_default_account') || 'DEMO';
    el.defaultStakeInput.value = localStorage.getItem('zb_default_stake') || '100';
    el.confirmTradeToggle.checked = state.confirmBeforeTrade;
    el.settingsStatus.textContent = '';
  }

  function saveSettings() {
    const acc = el.defaultAccountSelect.value;
    const stake = parseFloat(el.defaultStakeInput.value) || 100;
    const confirm = el.confirmTradeToggle.checked;

    localStorage.setItem('zb_default_account', acc);
    localStorage.setItem('zb_default_stake', String(stake));
    localStorage.setItem('zb_confirm_trade', confirm ? 'true' : 'false');

    state.confirmBeforeTrade = confirm;
    state.stake = stake;
    el.stakeInput.value = stake;
    renderPayouts();

    el.settingsStatus.textContent = 'Settings saved.';
    setTimeout(() => { if (el.settingsStatus) el.settingsStatus.textContent = ''; }, 2500);
  }

  function resetDemoBalance() {
    setBalance('DEMO', 10000);
    renderBalance();
    el.settingsStatus.textContent = 'Demo balance reset to $10,000.00.';
  }

  // ---------- Candlestick Chart ----------
  const TF_SECONDS = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 };

  function buildCandles() {
    const bucketSec = TF_SECONDS[state.timeframe] || 60;
    const ticks = state.history;
    if (!ticks.length) return [];

    const candles = [];
    let current = null;

    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      const bucket = Math.floor(t.time / 1000 / bucketSec) * bucketSec;

      if (!current || current.bucket !== bucket) {
        if (current) candles.push(current);
        current = { bucket, open: t.price, high: t.price, low: t.price, close: t.price };
      } else {
        current.high = Math.max(current.high, t.price);
        current.low = Math.min(current.low, t.price);
        current.close = t.price;
      }
    }
    if (current) candles.push(current);
    return candles.slice(-80);
  }

  function resizeCanvas() {
    if (state.activeView !== 'home') return;
    const dpr = window.devicePixelRatio || 1;
    const rect = el.canvas.parentElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    el.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    el.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawChart() {
    if (state.activeView !== 'home') return;
    const rect = el.canvas.parentElement.getBoundingClientRect();
    const W = rect.width;
    const H = rect.height;
    if (!W || !H) return;

    ctx.clearRect(0, 0, W, H);

    const padRight = 80;
    const padTop = 20;
    const padBottom = 30;
    const chartW = W - padRight;
    const chartH = H - padTop - padBottom;

    const candles = buildCandles();
    if (!candles.length) return;

    let minP = Infinity, maxP = -Infinity;
    candles.forEach((c) => {
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
    });

    if (maxP - minP < 0.01) { maxP += 0.5; minP -= 0.5; }
    const pad = (maxP - minP) * 0.1;
    minP -= pad; maxP += pad;

    const yFor = (p) => padTop + (1 - (p - minP) / (maxP - minP)) * chartH;

    ctx.strokeStyle = '#f0f2f4';
    ctx.fillStyle = '#7a8691';
    ctx.font = '11px Inter, sans-serif';
    ctx.textBaseline = 'middle';
    const gridLines = 8;
    for (let i = 0; i <= gridLines; i++) {
      const p = minP + ((maxP - minP) * i) / gridLines;
      const y = yFor(p);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartW, y);
      ctx.stroke();
      ctx.fillText(p.toFixed(2), chartW + 8, y);
    }

    ctx.strokeStyle = '#d8dde1';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    const midX = chartW * 0.5;
    ctx.moveTo(midX, padTop);
    ctx.lineTo(midX, padTop + chartH);
    ctx.stroke();
    ctx.setLineDash([]);

    const count = candles.length;
    const slotW = chartW / Math.max(count, 30);
    const candleW = Math.max(2, Math.min(14, slotW * 0.65));

    candles.forEach((c, i) => {
      const xCenter = i * slotW + slotW / 2;
      const up = c.close >= c.open;
      const color = up ? '#00a870' : '#e0243a';

      const yHigh = yFor(c.high);
      const yLow = yFor(c.low);
      const yOpen = yFor(c.open);
      const yClose = yFor(c.close);

      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xCenter, yHigh);
      ctx.lineTo(xCenter, yLow);
      ctx.stroke();

      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(xCenter - candleW / 2, bodyTop, candleW, bodyH);
    });

    const last = candles[candles.length - 1];
    const lastY = yFor(last.close);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#00a870';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, lastY);
    ctx.lineTo(chartW, lastY);
    ctx.stroke();
    ctx.setLineDash([]);

    const badgeTop = (lastY / H) * 100;
    el.currentPriceBadge.style.top = `calc(${badgeTop}% - 12px)`;
    el.currentPriceBadge.textContent = last.close.toFixed(2);
  }

  // ---------- Guest local feed ----------
  let guestPrice = 1000.00;
  let guestTick = 0;

  function startGuestFeed(resetHistory) {
    if (resetHistory) {
      state.history = [];
      guestTick = 0;
      guestPrice = 1000.00;
      state.currentDigit = null;
      state.digitStats = Array(10).fill(0);
    }
    if (startGuestFeed._timer) clearInterval(startGuestFeed._timer);

    if (state.history.length === 0) {
      for (let i = 0; i < 100; i++) {
        guestTick++;
        guestPrice = Math.max(999, Math.min(1001, +(guestPrice + (Math.random() - 0.5) * 0.45).toFixed(2)));
        const digit = Math.abs(Math.round(guestPrice * 100)) % 10;
        state.history.push({ price: guestPrice, time: Date.now() - (100 - i) * 1000, tick: guestTick, digit });
      }
    }

    state.tickCount = guestTick;
    const lastG = state.history[state.history.length - 1];
    if (lastG) {
      state.currentDigit = lastG.digit;
      el.panelCurrentPrice.textContent = guestPrice.toFixed(2);
    }
    state.digitStats = computeDigitStats();

    resizeCanvas();
    drawChart();
    if (state.market === 'OVER_UNDER') renderDigitStats();

    startGuestFeed._timer = setInterval(() => {
      if (!state.isGuest) return;
      guestTick++;
      guestPrice = Math.max(999, Math.min(1001, +(guestPrice + (Math.random() - 0.5) * 0.45).toFixed(2)));
      const digit = Math.abs(Math.round(guestPrice * 100)) % 10;
      const tick = { price: guestPrice, time: Date.now(), tick: guestTick, digit };
      state.tickCount = guestTick;
      state.currentDigit = digit;
      state.history.push(tick);
      if (state.history.length > 3600) state.history.shift();
      state.digitStats = computeDigitStats();

      el.panelCurrentPrice.textContent = guestPrice.toFixed(2);
      drawChart();
      if (state.market === 'OVER_UNDER') renderDigitStats();
    }, 1000);
  }

  function stopGuestFeed() {
    if (startGuestFeed._timer) {
      clearInterval(startGuestFeed._timer);
      startGuestFeed._timer = null;
    }
  }

  // ---------- WebSocket Events ----------
  function handleWSEvent(msg) {
    if (msg.type === 'tick') {
      const tick = msg.data || {
        price: msg.price,
        tick: msg.tick,
        digit: msg.digit,
        time: msg.time || Date.now(),
      };
      state.tickCount = tick.tick;
      if (typeof tick.digit === 'number') state.currentDigit = tick.digit;
      state.history.push(tick);
      if (state.history.length > 3600) state.history.shift();

      if (msg.stats && Array.isArray(msg.stats) && msg.stats.length === 10) {
        state.digitStats = msg.stats;
      } else {
        state.digitStats = computeDigitStats();
      }

      el.panelCurrentPrice.textContent = Number(tick.price).toFixed(2);
      drawChart();
      renderOpenPositions();
      if (state.activeView === 'positions') renderPositionsView();
      if (state.market === 'OVER_UNDER') renderDigitStats();
    } else if (msg.type === 'history') {
      state.history = msg.data || [];
      if (state.history.length) {
        const last = state.history[state.history.length - 1];
        state.tickCount = last.tick;
        if (typeof last.digit === 'number') state.currentDigit = last.digit;
        el.panelCurrentPrice.textContent = Number(last.price).toFixed(2);
      }
      if (msg.stats && Array.isArray(msg.stats) && msg.stats.length === 10) {
        state.digitStats = msg.stats;
      } else {
        state.digitStats = computeDigitStats();
      }
      drawChart();
      if (state.market === 'OVER_UNDER') renderDigitStats();
    } else if (msg.type === 'settlement') {
      if (msg.status === 'WON') {
        ZuriAPI.me().then((u) => {
          setBalance('DEMO', u.demo_balance);
          setBalance('REAL', u.real_balance);
          renderBalance();
        }).catch(() => {});
      }
      ZuriAPI.getOpenTrades().then((open) => {
        state.openTrades = open || [];
        renderOpenPositions();
        if (state.activeView === 'positions') renderPositionsView();
      }).catch(() => {});
      refreshClosedTrades();
    } else if (msg.type === 'deposit_completed') {
      state.balances.REAL = +(state.balances.REAL + Number(msg.amount)).toFixed(2);
      renderBalance();
      if (window.ZuriDeposit && typeof window.ZuriDeposit.onDepositCompleted === 'function') {
        window.ZuriDeposit.onDepositCompleted(msg);
      }
    }
  }

  // ---------- Place Trade ----------
  async function placeTrade(direction) {
    if (state.isGuest) { openAuthModal('register'); return; }
    if (state.placingTrade) return;
    if (state.stake < 1) { alert('Minimum stake is $1'); return; }
    if (state.stake > currentBalance()) {
      alert('Insufficient balance on ' + state.accountType + ' account');
      return;
    }
    if (state.market === 'OVER_UNDER') {
      if (direction === 'OVER' && state.barrierDigit >= 9) { alert('Over 9 can never win'); return; }
      if (direction === 'UNDER' && state.barrierDigit <= 0) { alert('Under 0 can never win'); return; }
    }
    if (state.confirmBeforeTrade) {
      const label = state.market === 'OVER_UNDER' ? `${direction} ${state.barrierDigit}` : direction;
      if (!confirm(`Confirm ${label} trade with stake ${fmtMoney(state.stake)}?`)) return;
    }

    state.placingTrade = true;
    renderPayouts();

    try {
      const res = await ZuriAPI.placeTrade({
        account_type: state.accountType,
        market: state.market,
        direction,
        stake: state.stake,
        duration_ticks: state.durationTicks,
        barrier: state.market === 'OVER_UNDER' ? state.barrierDigit : null,
      });

      setBalance(state.accountType, res.newBalance);
      renderBalance();
      state.openTrades = [res.trade, ...state.openTrades];
      renderOpenPositions();
      if (state.activeView === 'positions') renderPositionsView();
    } catch (err) {
      alert(err.message || 'Trade failed');
    } finally {
      state.placingTrade = false;
      renderPayouts(); // re-enables all buttons cleanly
    }
  }

  // ---------- Events ----------
  function bindEvents() {
    el.openLoginBtn.addEventListener('click', () => openAuthModal('login'));
    el.openRegisterBtn.addEventListener('click', () => openAuthModal('register'));
    el.closeAuthModal.addEventListener('click', closeAuthModal);
    el.authModal.addEventListener('click', (e) => { if (e.target === el.authModal) closeAuthModal(); });

    el.authSubmitBtn.addEventListener('click', handleAuthSubmit);
    el.authPassword.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleAuthSubmit(); });
    el.authSwitchBtn.addEventListener('click', () => {
      state.authMode = state.authMode === 'login' ? 'register' : 'login';
      renderAuthMode();
    });

    el.marketSwitcherBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMarketDropdown();
    });
    document.querySelectorAll('.market-option').forEach((opt) => {
      opt.addEventListener('click', () => setMarket(opt.dataset.market));
    });
    document.addEventListener('click', () => toggleMarketDropdown(false));

    el.demoBtn.addEventListener('click', () => { state.accountType = 'DEMO'; renderBalance(); });
    el.realBtn.addEventListener('click', () => { state.accountType = 'REAL'; renderBalance(); });

    el.depositBtn.addEventListener('click', () => {
      if (state.isGuest) { openAuthModal('login'); return; }
      el.depositModal.classList.remove('hidden');
      if (el.depositStatusMsg) el.depositStatusMsg.textContent = '';
    });
    el.closeDepositModal.addEventListener('click', () => el.depositModal.classList.add('hidden'));
    el.cancelDeposit.addEventListener('click', () => el.depositModal.classList.add('hidden'));

    el.digitSelector.querySelectorAll('.digit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.barrierDigit = parseInt(btn.dataset.digit, 10);
        renderDigitSelector();
        updateBarrierHint();
        renderPayouts();
      });
    });

    el.durationSelect.addEventListener('change', () => {
      state.durationTicks = parseInt(el.durationSelect.value, 10);
    });

    el.stakeInput.addEventListener('input', () => {
      state.stake = parseFloat(el.stakeInput.value) || 0;
      renderPayouts();
    });
    el.stakeMinus.addEventListener('click', () => {
      state.stake = Math.max(1, (state.stake || 0) - 10);
      el.stakeInput.value = state.stake;
      renderPayouts();
    });
    el.stakePlus.addEventListener('click', () => {
      state.stake = (state.stake || 0) + 10;
      el.stakeInput.value = state.stake;
      renderPayouts();
    });

    el.buyRiseBtn.addEventListener('click', () => placeTrade('RISE'));
    el.buyFallBtn.addEventListener('click', () => placeTrade('FALL'));
    el.buyOverBtn.addEventListener('click', () => placeTrade('OVER'));
    el.buyUnderBtn.addEventListener('click', () => placeTrade('UNDER'));

    document.querySelectorAll('.tf').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tf').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.timeframe = btn.dataset.tf;
        drawChart();
      });
    });

    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    const tradeHelpLink = $('tradeHelpLink');
    if (tradeHelpLink) tradeHelpLink.addEventListener('click', () => switchView('help'));

    el.saveSettingsBtn.addEventListener('click', saveSettings);
    el.resetDemoBalanceBtn.addEventListener('click', resetDemoBalance);

    el.logoutBtn.addEventListener('click', () => {
      if (state.isGuest) openAuthModal('login');
      else onLoggedOut();
    });

    window.addEventListener('resize', () => { resizeCanvas(); drawChart(); });
    window.addEventListener('orientationchange', () => {
      setTimeout(() => { resizeCanvas(); drawChart(); }, 200);
    });
  }

  // ---------- Init ----------
  async function init() {
    bindEvents();
    renderBalance();
    renderMarketUI();
    resizeCanvas();
    el.stakeInput.value = state.stake;

    ZuriAPI.onWSEvent(handleWSEvent);

    if (state.token) {
      try {
        const user = await ZuriAPI.me();
        state.user = user;
        state.isGuest = false;
        setBalance('DEMO', user.demo_balance);
        setBalance('REAL', user.real_balance);
        await onLoggedIn();
        return;
      } catch {
        ZuriAPI.setToken(null);
        state.token = null;
      }
    }

    state.isGuest = true;
    el.guestBar.classList.remove('hidden');
    el.logoutLabel.textContent = 'Log in';
    renderSettingsView();
    switchView('home');
    startGuestFeed(true);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
