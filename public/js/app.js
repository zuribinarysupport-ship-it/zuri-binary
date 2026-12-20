// Zuri Binary - Dashboard Controller (Persistent Login + 1s Candles + Mobile Market Toggle)

(() => {
  const $ = (id) => document.getElementById(id);
  const RISE_FALL_PROFIT = 0.97;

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
    transactions: [],
    history: [],
    tickCount: 0,
    currentDigit: null,
    digitStats: Array(10).fill(0),
    timeframe: '1s',
    authMode: 'login',
    placingTrade: false,
    confirmBeforeTrade: localStorage.getItem('zb_confirm_trade') === 'true',
    activeView: 'home',
  };

  const el = {
    offlineBanner: $('offlineBanner'),
    guestBar: $('guestBar'), openLoginBtn: $('openLoginBtn'), openRegisterBtn: $('openRegisterBtn'),
    appScreen: $('appScreen'), logoutBtn: $('logoutBtn'), logoutLabel: $('logoutLabel'),
    accountSwitcherBtn: $('accountSwitcherBtn'),
    demoBtn: $('demoBtn'), realBtn: $('realBtn'), accountLabel: $('accountLabel'), balanceDisplay: $('balanceDisplay'),
    depositBtn: $('depositBtn'), withdrawBtn: $('withdrawBtn'), quickPlusBtn: $('quickPlusBtn'),
    marketSwitcherBtn: $('marketSwitcherBtn'), marketDropdown: $('marketDropdown'), activeMarketName: $('activeMarketName'),
    mobileMarketToggle: $('mobileMarketToggle'),
    panelCurrentPrice: $('panelCurrentPrice'), currentPriceBadge: $('currentPriceBadge'),

    digitBarrierGroup: $('digitBarrierGroup'), digitSelector: $('digitSelector'), barrierHint: $('barrierHint'),
    digitStatsPanel: $('digitStatsPanel'), digitBars: $('digitBars'), currentDigitValue: $('currentDigitValue'),
    mostDigitText: $('mostDigitText'), leastDigitText: $('leastDigitText'), tickLog: $('tickLog'),

    durationInput: $('durationInput'), stakeInput: $('stakeInput'),

    riseFallButtons: $('riseFallButtons'), overUnderButtons: $('overUnderButtons'),
    buyRiseBtn: $('buyRiseBtn'), buyRisePayout: $('buyRisePayout'),
    buyFallBtn: $('buyFallBtn'), buyFallPayout: $('buyFallPayout'),
    buyOverBtn: $('buyOverBtn'), buyOverLabel: $('buyOverLabel'), buyOverPayout: $('buyOverPayout'),
    buyUnderBtn: $('buyUnderBtn'), buyUnderLabel: $('buyUnderLabel'), buyUnderPayout: $('buyUnderPayout'),

    openPositionsList: $('openPositionsList'), allOpenPositionsList: $('allOpenPositionsList'), closedPositionsList: $('closedPositionsList'),
    reportTotalTrades: $('reportTotalTrades'), reportWon: $('reportWon'), reportLost: $('reportLost'), reportPayout: $('reportPayout'),
    tradeHistoryTable: $('tradeHistoryTable'), transactionsTable: $('transactionsTable'),

    settingsEmail: $('settingsEmail'), settingsPhone: $('settingsPhone'),
    defaultStakeInput: $('defaultStakeInput'), confirmTradeToggle: $('confirmTradeToggle'),
    saveSettingsBtn: $('saveSettingsBtn'), resetDemoBalanceBtn: $('resetDemoBalanceBtn'), settingsStatus: $('settingsStatus'),
    darkModeToggle: $('darkModeToggle'),

    referralLinkInput: $('referralLinkInput'), copyReferralBtn: $('copyReferralBtn'), referralStatus: $('referralStatus'),
    currentPasswordInput: $('currentPasswordInput'), newPasswordInput: $('newPasswordInput'),
    changePasswordBtn: $('changePasswordBtn'), changePasswordStatus: $('changePasswordStatus'),

    authModal: $('authModal'), closeAuthModal: $('closeAuthModal'), authTitle: $('authTitle'), authSubtitle: $('authSubtitle'),
    authEmail: $('authEmail'), authPhoneField: $('authPhoneField'), authPhone: $('authPhone'),
    authReferralField: $('authReferralField'), authReferral: $('authReferral'),
    authPassword: $('authPassword'), togglePasswordBtn: $('togglePasswordBtn'),
    authError: $('authError'), authSubmitBtn: $('authSubmitBtn'),
    authSwitchText: $('authSwitchText'), authSwitchBtn: $('authSwitchBtn'),

    depositModal: $('depositModal'), closeDepositModal: $('closeDepositModal'), depositAmount: $('depositAmount'),
    depositPhone: $('depositPhone'), depositStatusMsg: $('depositStatusMsg'), cancelDeposit: $('cancelDeposit'), confirmDeposit: $('confirmDeposit'),

    withdrawModal: $('withdrawModal'), closeWithdrawModal: $('closeWithdrawModal'), withdrawAmount: $('withdrawAmount'),
    withdrawPhone: $('withdrawPhone'), withdrawStatusMsg: $('withdrawStatusMsg'), cancelWithdraw: $('cancelWithdraw'), confirmWithdraw: $('confirmWithdraw'),

    mobileMenuBtn: $('mobileMenuBtn'), menuBackdrop: $('menuBackdrop'), mobileMenuDrawer: $('mobileMenuDrawer'),
    closeMenuBtn: $('closeMenuBtn'), drawerAccountLabel: $('drawerAccountLabel'), drawerBalanceDisplay: $('drawerBalanceDisplay'),
    drawerGuestAuth: $('drawerGuestAuth'), drawerLoginBtn: $('drawerLoginBtn'), drawerRegisterBtn: $('drawerRegisterBtn'),
    drawerDepositBtn: $('drawerDepositBtn'), drawerWithdrawBtn: $('drawerWithdrawBtn'),
    drawerLogoutBtn: $('drawerLogoutBtn'), drawerLogoutLabel: $('drawerLogoutLabel'),

    toastContainer: $('toastContainer'),
    canvas: $('priceChart'),
  };
  const ctx = el.canvas.getContext('2d');

  const fmtMoney = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const currentBalance = () => state.balances[state.accountType] || 0;
  const setBalance = (acc, v) => { state.balances[acc] = +Number(v).toFixed(2); };
  const calcPayout = (rate, stake) => +(stake * (1 + rate)).toFixed(2);

  function showToast(message, type) {
    if (!el.toastContainer) return;
    const div = document.createElement('div');
    div.className = 'toast ' + (type || 'info');
    div.textContent = message;
    el.toastContainer.appendChild(div);
    setTimeout(() => { div.classList.add('fade'); setTimeout(() => div.remove(), 400); }, 3200);
  }
  function updateOnlineStatus() {
    if (!el.offlineBanner) return;
    if (navigator.onLine) el.offlineBanner.classList.add('hidden');
    else el.offlineBanner.classList.remove('hidden');
  }
  function applyTheme() {
    const dark = localStorage.getItem('zb_dark') === 'true';
    document.body.classList.toggle('dark-mode', dark);
    if (el.darkModeToggle) el.darkModeToggle.checked = dark;
  }

  function switchView(view) {
    state.activeView = view;
    document.querySelectorAll('.nav-btn[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    ['home', 'positions', 'reports', 'help', 'settings'].forEach((v) => {
      const panel = document.getElementById('view-' + v);
      if (panel) panel.classList.toggle('hidden', v !== view);
    });
    if (view === 'positions') renderPositionsView();
    if (view === 'reports') refreshReports();
    if (view === 'settings') renderSettingsView();
    if (view === 'home') { resizeCanvas(); drawChart(); }
  }

  function toggleMarketDropdown(open) {
    const shouldOpen = open !== undefined ? open : el.marketDropdown.classList.contains('hidden');
    el.marketDropdown.classList.toggle('hidden', !shouldOpen);
  }
  function setMarket(market) { state.market = market; toggleMarketDropdown(false); renderMarketUI(); }

  function openDrawer() { syncDrawer(); el.menuBackdrop.classList.remove('hidden'); el.mobileMenuDrawer.classList.remove('hidden'); }
  function closeDrawer() { el.menuBackdrop.classList.add('hidden'); el.mobileMenuDrawer.classList.add('hidden'); }
  function syncDrawer() {
    if (!el.drawerAccountLabel) return;
    el.drawerAccountLabel.textContent = state.accountType === 'DEMO' ? 'Demo account' : 'Real account';
    el.drawerBalanceDisplay.textContent = fmtMoney(currentBalance());
    el.drawerLogoutLabel.textContent = state.isGuest ? 'Log in' : 'Log out';
    if (el.drawerGuestAuth) el.drawerGuestAuth.classList.toggle('hidden', !state.isGuest);
  }

  function openAuthModal(mode, presetRef) {
    state.authMode = mode || 'login';
    renderAuthMode();
    if (presetRef && el.authReferral) el.authReferral.value = presetRef;
    el.authModal.classList.remove('hidden');
    setTimeout(() => el.authEmail.focus(), 50);
  }
  function closeAuthModal() { el.authModal.classList.add('hidden'); el.authError.classList.add('hidden'); }
  function renderAuthMode() {
    if (state.authMode === 'login') {
      el.authTitle.textContent = 'Welcome back';
      el.authSubtitle.textContent = 'Sign in to access your account and real balance';
      el.authSubmitBtn.textContent = 'Sign In';
      el.authSwitchText.textContent = "Don't have an account?";
      el.authSwitchBtn.textContent = 'Create one';
      el.authPhoneField.classList.add('hidden');
      if (el.authReferralField) el.authReferralField.classList.add('hidden');
    } else {
      el.authTitle.textContent = 'Create your account';
      el.authSubtitle.textContent = 'Start with a $10,000 demo balance instantly';
      el.authSubmitBtn.textContent = 'Create Account';
      el.authSwitchText.textContent = 'Already have an account?';
      el.authSwitchBtn.textContent = 'Sign in';
      el.authPhoneField.classList.remove('hidden');
      if (el.authReferralField) el.authReferralField.classList.remove('hidden');
    }
    el.authError.classList.add('hidden');
  }
  function showAuthError(msg) { el.authError.textContent = msg; el.authError.classList.remove('hidden'); }

  async function handleAuthSubmit() {
    const email = el.authEmail.value.trim();
    const password = el.authPassword.value;
    const phone = el.authPhone.value.trim();
    const refCode = el.authReferral ? el.authReferral.value.trim().toUpperCase() : '';
    if (!email || !password) return showAuthError('Please enter email and password');
    if (password.length < 6) return showAuthError('Password must be at least 6 characters');
    if (state.authMode === 'register' && !phone) return showAuthError('Phone number is required');

    el.authSubmitBtn.disabled = true;
    el.authError.classList.add('hidden');
    try {
      const res = state.authMode === 'login'
        ? await ZuriAPI.login(email, password)
        : await ZuriAPI.register(email, password, phone, refCode);

      ZuriAPI.setToken(res.token);
      state.token = res.token; state.user = res.user; state.isGuest = false;
      setBalance('DEMO', res.user.demo_balance);
      setBalance('REAL', res.user.real_balance);
      el.authEmail.value = ''; el.authPassword.value = ''; el.authPhone.value = '';
      if (el.authReferral) el.authReferral.value = '';
      closeAuthModal();
      showToast('Welcome, ' + res.user.email, 'success');
      await onLoggedIn();
    } catch (err) {
      showAuthError(err.message || 'Authentication failed');
    } finally {
      el.authSubmitBtn.disabled = false;
    }
  }

  async function onLoggedIn() {
    if (el.guestBar) el.guestBar.classList.add('hidden');
    el.logoutLabel.textContent = 'Log out';
    state.accountType = localStorage.getItem('zb_default_account') || 'DEMO';
    renderBalance(); renderMarketUI(); resizeCanvas(); drawChart();
    stopGuestFeed();
    ZuriAPI.connectWS();
    try { const open = await ZuriAPI.getOpenTrades(); state.openTrades = open || []; renderOpenPositions(); } catch {}
    await refreshTransactions();
    syncDrawer();
  }

  function onLoggedOut() {
    ZuriAPI.disconnectWS();
    ZuriAPI.setToken(null);
    state.token = null; state.user = null; state.isGuest = true; state.accountType = 'DEMO';
    setBalance('DEMO', 10000); setBalance('REAL', 0);
    state.openTrades = []; state.closedTrades = []; state.transactions = []; state.history = []; state.tickCount = 0;
    state.currentDigit = null; state.digitStats = Array(10).fill(0);
    if (el.guestBar) el.guestBar.classList.remove('hidden');
    el.logoutLabel.textContent = 'Log in';
    renderBalance(); renderOpenPositions(); renderPositionsView(); renderReportsView(); renderSettingsView();
    switchView('home');
    startGuestFeed(true);
    syncDrawer();
    showToast('Logged out', 'info');
  }

  async function refreshClosedTrades() {
    if (state.isGuest) { state.closedTrades = []; return; }
    try { state.closedTrades = (await ZuriAPI.getTradeHistory()) || []; } catch {}
  }
  async function refreshTransactions() {
    if (state.isGuest) { state.transactions = []; return; }
    try { state.transactions = (await ZuriAPI.getTransactions()) || []; } catch {}
  }
  async function refreshReports() { await refreshClosedTrades(); await refreshTransactions(); renderReportsView(); }

  function renderBalance() {
    el.accountLabel.textContent = state.accountType === 'DEMO' ? 'Demo account' : 'Real account';
    el.balanceDisplay.textContent = `${Number(currentBalance()).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
    el.demoBtn.classList.toggle('active', state.accountType === 'DEMO');
    el.realBtn.classList.toggle('active', state.accountType === 'REAL');
    syncDrawer();
  }

  function renderMarketUI() {
    const isRF = state.market === 'RISE_FALL';
    el.activeMarketName.textContent = isRF ? 'Rise/Fall' : 'Over/Under';

    document.querySelectorAll('.market-option').forEach((opt) => opt.classList.toggle('active', opt.dataset.market === state.market));
    if (el.mobileMarketToggle) {
      el.mobileMarketToggle.querySelectorAll('.mmt-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.market === state.market));
    }

    el.riseFallButtons.classList.toggle('hidden', !isRF);
    el.overUnderButtons.classList.toggle('hidden', isRF);
    el.digitBarrierGroup.classList.toggle('hidden', isRF);
    el.digitStatsPanel.classList.toggle('hidden', isRF);
    if (!isRF) { renderDigitSelector(); updateBarrierHint(); renderDigitStats(); renderTickLog(); }
    renderPayouts();
  }

  function renderDigitSelector() {
    el.digitSelector.querySelectorAll('.digit-btn').forEach((btn) => {
      btn.classList.toggle('active', parseInt(btn.dataset.digit, 10) === state.barrierDigit);
    });
  }
  function updateBarrierHint() {
    const d = state.barrierDigit;
    if (d >= 9) el.barrierHint.textContent = 'Over 9 cannot win — choose 0 to 8';
    else if (d <= 0) el.barrierHint.textContent = 'Under 0 cannot win — choose 1 to 9';
    else el.barrierHint.textContent = `Over ${d} / Under ${d}`;
  }
  function computeDigitStats() {
    const slice = state.history.slice(-100);
    const counts = Array(10).fill(0);
    slice.forEach((t) => { if (typeof t.digit === 'number') counts[t.digit]++; });
    const total = slice.length || 1;
    return counts.map((c) => +((c / total) * 100).toFixed(1));
  }
  function renderDigitStats() {
    if (!el.digitBars) return;
    const pcts = state.digitStats && state.digitStats.reduce((a, b) => a + b, 0) > 0 ? state.digitStats : computeDigitStats();
    const maxVal = Math.max(...pcts), minVal = Math.min(...pcts);
    const mostIdx = pcts.indexOf(maxVal), leastIdx = pcts.indexOf(minVal);
    el.digitBars.innerHTML = '';
    pcts.forEach((pct, d) => {
      const item = document.createElement('div');
      item.className = 'digit-bar-item';
      if (d === mostIdx) item.classList.add('is-most');
      if (d === leastIdx) item.classList.add('is-least');
      if (state.currentDigit === d) item.classList.add('is-current');
      const fillHeight = Math.max(6, Math.min(100, (pct / 25) * 100));
      item.innerHTML = `<div class="digit-bar-track"><div class="digit-bar-fill" style="height:${fillHeight}%"></div></div><span class="digit-bar-pct">${pct}%</span><span class="digit-bar-digit">${d}</span>`;
      el.digitBars.appendChild(item);
    });
    el.mostDigitText.textContent = `${mostIdx} (${maxVal}%)`;
    el.leastDigitText.textContent = `${leastIdx} (${minVal}%)`;
    el.currentDigitValue.textContent = state.currentDigit != null ? String(state.currentDigit) : '-';
  }
  function renderTickLog() {
    if (!el.tickLog) return;
    const recent = state.history.slice(-8).reverse();
    if (!recent.length) { el.tickLog.innerHTML = ''; return; }
    el.tickLog.innerHTML = recent.map((t) => `<span class="tick-chip"><b>${t.digit}</b> ${Number(t.price).toFixed(2)}</span>`).join('');
  }

  function renderPayouts() {
    const stake = state.stake || 0;
    const busy = state.placingTrade;
    el.buyRisePayout.textContent = 'Payout ' + fmtMoney(calcPayout(RISE_FALL_PROFIT, stake));
    el.buyFallPayout.textContent = 'Payout ' + fmtMoney(calcPayout(RISE_FALL_PROFIT, stake));
    el.buyRiseBtn.disabled = busy;
    el.buyFallBtn.disabled = busy;

    const overRate = getOverPayoutRate(state.barrierDigit);
    const underRate = getUnderPayoutRate(state.barrierDigit);

    if (overRate <= 0) { el.buyOverPayout.textContent = 'Cannot win'; el.buyOverBtn.disabled = true; }
    else { el.buyOverPayout.textContent = 'Payout ' + fmtMoney(calcPayout(overRate, stake)); el.buyOverBtn.disabled = busy; }
    if (underRate <= 0) { el.buyUnderPayout.textContent = 'Cannot win'; el.buyUnderBtn.disabled = true; }
    else { el.buyUnderPayout.textContent = 'Payout ' + fmtMoney(calcPayout(underRate, stake)); el.buyUnderBtn.disabled = busy; }
  }

  function renderOpenPositions() {
    if (!state.openTrades || state.openTrades.length === 0) { el.openPositionsList.innerHTML = '<p class="empty-msg">No trades yet</p>'; return; }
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
        <span class="pos-meta">${compact ? '' : `${t.account_type} &middot; `}Stake ${fmtMoney(t.stake)} &middot; ${remaining} ticks</span>
      </div>
      <div class="pos-right">
        ${fmtMoney(t.payout)}
        <button class="pos-sell-btn" data-close="${t.id}" type="button">Sell</button>
      </div>
    `;
    return div;
  }

  function renderPositionsView() {
    if (!state.openTrades.length) el.allOpenPositionsList.innerHTML = '<p class="empty-msg">No open positions</p>';
    else { el.allOpenPositionsList.innerHTML = ''; state.openTrades.forEach((t) => el.allOpenPositionsList.appendChild(buildOpenTradeNode(t, false))); }
    if (!state.closedTrades.length) el.closedPositionsList.innerHTML = '<p class="empty-msg">No closed positions yet</p>';
    else { el.closedPositionsList.innerHTML = ''; state.closedTrades.forEach((t) => el.closedPositionsList.appendChild(buildClosedTradeNode(t))); }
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
    div.innerHTML = `<div class="h-left"><span class="h-dir ${isDown ? 'down' : 'up'}">${dirLabel} &middot; ${marketLabel}</span><span class="h-meta">${t.account_type} &middot; Stake ${fmtMoney(t.stake)} &middot; ${t.status}</span></div><div class="h-right ${won ? 'won' : 'lost'}">${pnl}</div>`;
    return div;
  }

  function renderReportsView() {
    const closed = state.closedTrades || [];
    const total = closed.length;
    const won = closed.filter((t) => t.status === 'WON').length;
    const lost = closed.filter((t) => t.status === 'LOST').length;
    const payoutSum = closed.filter((t) => t.status === 'WON').reduce((acc, t) => acc + Number(t.payout || 0), 0);
    el.reportTotalTrades.textContent = String(total);
    el.reportWon.textContent = String(won);
    el.reportLost.textContent = String(lost);
    el.reportPayout.textContent = fmtMoney(payoutSum);

    if (el.tradeHistoryTable) {
      if (!closed.length) el.tradeHistoryTable.innerHTML = '<p class="empty-msg">No history yet</p>';
      else { el.tradeHistoryTable.innerHTML = ''; closed.forEach((t) => el.tradeHistoryTable.appendChild(buildClosedTradeNode(t))); }
    }
    if (el.transactionsTable) {
      const txs = state.transactions || [];
      if (!txs.length) el.transactionsTable.innerHTML = '<p class="empty-msg">No transactions yet</p>';
      else {
        el.transactionsTable.innerHTML = '';
        txs.forEach((tx) => {
          const row = document.createElement('div');
          row.className = 'history-row';
          const isCredit = ['DEPOSIT', 'REFERRAL', 'ADMIN_CREDIT'].includes(tx.type);
          const when = tx.created_at ? new Date(tx.created_at.replace(' ', 'T')).toLocaleString() : '';
          row.innerHTML = `
            <div class="h-left">
              <span class="h-dir ${isCredit ? 'up' : 'down'}">${tx.type.replace('_', ' ')} &middot; ${tx.status}</span>
              <span class="h-meta">${tx.reference ? 'Ref: ' + tx.reference + ' &middot; ' : ''}${when}</span>
            </div>
            <div class="h-right ${isCredit ? 'won' : 'lost'}">${isCredit ? '+' : '-'}${fmtMoney(tx.amount)}</div>
          `;
          el.transactionsTable.appendChild(row);
        });
      }
    }
  }

  function renderSettingsView() {
    el.settingsEmail.textContent = state.isGuest ? 'Not signed in (guest)' : (state.user?.email || 'Signed in');
    el.settingsPhone.textContent = state.isGuest ? '-' : (state.user?.phone || '-');
    el.defaultStakeInput.value = localStorage.getItem('zb_default_stake') || '100';
    el.confirmTradeToggle.checked = state.confirmBeforeTrade;
    el.settingsStatus.textContent = '';
    el.changePasswordStatus.textContent = '';
    el.referralStatus.textContent = '';
    if (el.darkModeToggle) el.darkModeToggle.checked = localStorage.getItem('zb_dark') === 'true';

    if (el.referralLinkInput) {
      if (state.isGuest || !state.user?.referral_code) {
        el.referralLinkInput.value = '';
        el.referralLinkInput.placeholder = 'Sign in to get your link';
      } else {
        el.referralLinkInput.value = `${location.origin}/?ref=${state.user.referral_code}`;
      }
    }
  }

  function saveSettings() {
    const stake = parseFloat(el.defaultStakeInput.value) || 100;
    const confirm = el.confirmTradeToggle.checked;
    localStorage.setItem('zb_default_stake', String(stake));
    localStorage.setItem('zb_confirm_trade', confirm ? 'true' : 'false');
    state.confirmBeforeTrade = confirm;
    state.stake = stake;
    el.stakeInput.value = stake;
    renderPayouts();
    el.settingsStatus.textContent = 'Settings saved.';
    setTimeout(() => { if (el.settingsStatus) el.settingsStatus.textContent = ''; }, 2200);
  }

  function resetDemoBalance() {
    setBalance('DEMO', 10000);
    renderBalance();
    el.settingsStatus.textContent = 'Demo balance reset to $10,000.00.';
  }

  async function handleChangePassword() {
    const cur = el.currentPasswordInput.value;
    const nw = el.newPasswordInput.value;
    if (!cur || !nw) { el.changePasswordStatus.textContent = 'Enter current and new password'; return; }
    if (nw.length < 6) { el.changePasswordStatus.textContent = 'New password must be at least 6 characters'; return; }
    el.changePasswordBtn.disabled = true;
    el.changePasswordStatus.textContent = 'Updating...';
    try {
      await ZuriAPI.changePassword(cur, nw);
      el.currentPasswordInput.value = '';
      el.newPasswordInput.value = '';
      el.changePasswordStatus.textContent = 'Password updated.';
      showToast('Password updated', 'success');
    } catch (err) {
      el.changePasswordStatus.textContent = err.message || 'Update failed';
    } finally {
      el.changePasswordBtn.disabled = false;
    }
  }

  // Chart with 1-second candles
  const TF_SECONDS = { '1s': 1, '1m': 60, '5m': 300, '15m': 900, '1h': 3600 };
  function buildCandles() {
    const bucketSec = TF_SECONDS[state.timeframe] || 1;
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
    const W = rect.width, H = rect.height;
    if (!W || !H) return;
    ctx.clearRect(0, 0, W, H);
    const padRight = 12, padLeft = 6, padTop = 14, padBottom = 14;
    const chartW = W - padRight - padLeft, chartH = H - padTop - padBottom;
    const candles = buildCandles();
    if (!candles.length) return;

    let minP = Infinity, maxP = -Infinity;
    candles.forEach((c) => { if (c.low < minP) minP = c.low; if (c.high > maxP) maxP = c.high; });
    if (maxP - minP < 0.01) { maxP += 0.5; minP -= 0.5; }
    const pad = (maxP - minP) * 0.1;
    minP -= pad; maxP += pad;
    const yFor = (p) => padTop + (1 - (p - minP) / (maxP - minP)) * chartH;

    ctx.strokeStyle = '#f2f4f5';
    const gridLines = 5;
    for (let i = 0; i <= gridLines; i++) {
      const p = minP + ((maxP - minP) * i) / gridLines;
      const y = yFor(p);
      ctx.beginPath(); ctx.moveTo(padLeft, y); ctx.lineTo(padLeft + chartW, y); ctx.stroke();
    }

    const count = candles.length;
    const slotW = chartW / Math.max(count, 26);
    const candleW = Math.max(2, Math.min(12, slotW * 0.62));
    candles.forEach((c, i) => {
      const xCenter = padLeft + i * slotW + slotW / 2;
      const up = c.close >= c.open;
      const color = up ? '#00a870' : '#e0243a';
      const yHigh = yFor(c.high), yLow = yFor(c.low), yOpen = yFor(c.open), yClose = yFor(c.close);
      ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(xCenter, yHigh); ctx.lineTo(xCenter, yLow); ctx.stroke();
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillStyle = color; ctx.fillRect(xCenter - candleW / 2, bodyTop, candleW, bodyH);
    });

    const last = candles[candles.length - 1];
    const lastY = yFor(last.close);
    ctx.setLineDash([4, 4]); ctx.strokeStyle = '#1a1a1a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padLeft, lastY); ctx.lineTo(padLeft + chartW, lastY); ctx.stroke(); ctx.setLineDash([]);
    const badgeTop = (lastY / H) * 100;
    el.currentPriceBadge.style.top = `calc(${badgeTop}% - 11px)`;
    el.currentPriceBadge.textContent = last.close.toFixed(2);
  }

  let guestPrice = 1000.00, guestTick = 0;
  function startGuestFeed(resetHistory) {
    if (resetHistory) { state.history = []; guestTick = 0; guestPrice = 1000.00; state.currentDigit = null; state.digitStats = Array(10).fill(0); }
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
    if (lastG) { state.currentDigit = lastG.digit; el.panelCurrentPrice.textContent = guestPrice.toFixed(2); }
    state.digitStats = computeDigitStats();
    resizeCanvas(); drawChart();
    if (state.market === 'OVER_UNDER') { renderDigitStats(); renderTickLog(); }

    startGuestFeed._timer = setInterval(() => {
      if (!state.isGuest) return;
      guestTick++;
      guestPrice = Math.max(999, Math.min(1001, +(guestPrice + (Math.random() - 0.5) * 0.45).toFixed(2)));
      const digit = Math.abs(Math.round(guestPrice * 100)) % 10;
      const tick = { price: guestPrice, time: Date.now(), tick: guestTick, digit };
      state.tickCount = guestTick; state.currentDigit = digit;
      state.history.push(tick);
      if (state.history.length > 3600) state.history.shift();
      state.digitStats = computeDigitStats();
      el.panelCurrentPrice.textContent = guestPrice.toFixed(2);
      drawChart();
      if (state.market === 'OVER_UNDER') { renderDigitStats(); renderTickLog(); }
    }, 1000);
  }
  function stopGuestFeed() { if (startGuestFeed._timer) { clearInterval(startGuestFeed._timer); startGuestFeed._timer = null; } }

  function handleWSEvent(msg) {
    if (msg.type === 'tick') {
      const tick = msg.data || { price: msg.price, tick: msg.tick, digit: msg.digit, time: msg.time || Date.now() };
      state.tickCount = tick.tick;
      if (typeof tick.digit === 'number') state.currentDigit = tick.digit;
      state.history.push(tick);
      if (state.history.length > 5000) state.history.shift();
      state.digitStats = (msg.stats && msg.stats.length === 10) ? msg.stats : computeDigitStats();
      el.panelCurrentPrice.textContent = Number(tick.price).toFixed(2);
      drawChart(); renderOpenPositions();
      if (state.activeView === 'positions') renderPositionsView();
      if (state.market === 'OVER_UNDER') { renderDigitStats(); renderTickLog(); }
    } else if (msg.type === 'history') {
      state.history = msg.data || [];
      if (state.history.length) {
        const last = state.history[state.history.length - 1];
        state.tickCount = last.tick;
        if (typeof last.digit === 'number') state.currentDigit = last.digit;
        el.panelCurrentPrice.textContent = Number(last.price).toFixed(2);
      }
      state.digitStats = (msg.stats && msg.stats.length === 10) ? msg.stats : computeDigitStats();
      drawChart();
      if (state.market === 'OVER_UNDER') { renderDigitStats(); renderTickLog(); }
    } else if (msg.type === 'settlement') {
      if (msg.status === 'WON') {
        showToast(`Won! +${fmtMoney(msg.payout)}`, 'success');
        ZuriAPI.me().then((u) => { setBalance('DEMO', u.demo_balance); setBalance('REAL', u.real_balance); renderBalance(); }).catch(() => {});
      } else if (msg.status === 'CLOSED') {
        showToast(`Closed early: +${fmtMoney(msg.payout)}`, 'info');
        ZuriAPI.me().then((u) => { setBalance('DEMO', u.demo_balance); setBalance('REAL', u.real_balance); renderBalance(); }).catch(() => {});
      } else {
        showToast('Trade lost', 'error');
      }
      ZuriAPI.getOpenTrades().then((open) => {
        state.openTrades = open || []; renderOpenPositions();
        if (state.activeView === 'positions') renderPositionsView();
      }).catch(() => {});
      refreshClosedTrades();
      if (state.activeView === 'reports') refreshReports();
    } else if (msg.type === 'deposit_completed') {
      state.balances.REAL = +(state.balances.REAL + Number(msg.amount)).toFixed(2);
      renderBalance();
      showToast(`Deposit received: +${fmtMoney(msg.amount)}`, 'success');
      refreshTransactions();
      if (window.ZuriDeposit && typeof window.ZuriDeposit.onDepositCompleted === 'function') {
        window.ZuriDeposit.onDepositCompleted(msg);
      }
    }
  }

  async function placeTrade(direction) {
    if (state.isGuest) { openAuthModal('register'); return; }
    if (state.placingTrade) return;
    if (state.stake < 1) return showToast('Minimum stake is $1', 'error');
    if (state.stake > 500) return showToast('Maximum stake is $500', 'error');
    if (state.stake > currentBalance()) return showToast('Insufficient balance on ' + state.accountType + ' account', 'error');
    if (state.durationTicks < 1 || state.durationTicks > 100) return showToast('Ticks must be between 1 and 100', 'error');
    if (state.market === 'OVER_UNDER') {
      if (direction === 'OVER' && state.barrierDigit >= 9) return showToast('Over 9 can never win', 'error');
      if (direction === 'UNDER' && state.barrierDigit <= 0) return showToast('Under 0 can never win', 'error');
    }
    if (state.confirmBeforeTrade) {
      const label = state.market === 'OVER_UNDER' ? `${direction} ${state.barrierDigit}` : direction;
      if (!confirm(`Confirm ${label} trade with stake ${fmtMoney(state.stake)} and ${state.durationTicks} ticks?`)) return;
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
      showToast(`Trade placed: ${direction} ${fmtMoney(state.stake)}`, 'info');
    } catch (err) {
      showToast(err.message || 'Trade failed', 'error');
    } finally {
      state.placingTrade = false;
      renderPayouts();
    }
  }

  async function handleSellTrade(tradeId) {
    if (!confirm('Close this trade early?')) return;
    try {
      const res = await ZuriAPI.closeTrade(tradeId);
      showToast('Closed early. Returned ' + fmtMoney(res.closeValue), 'info');
      const open = await ZuriAPI.getOpenTrades();
      state.openTrades = open || [];
      renderOpenPositions();
      if (state.activeView === 'positions') renderPositionsView();
      ZuriAPI.me().then((u) => { setBalance('DEMO', u.demo_balance); setBalance('REAL', u.real_balance); renderBalance(); }).catch(() => {});
    } catch (err) {
      showToast(err.message || 'Could not close trade', 'error');
    }
  }

  function bindEvents() {
    if (el.openLoginBtn) el.openLoginBtn.addEventListener('click', () => openAuthModal('login'));
    if (el.openRegisterBtn) el.openRegisterBtn.addEventListener('click', () => openAuthModal('register'));
    el.closeAuthModal.addEventListener('click', closeAuthModal);
    el.authModal.addEventListener('click', (e) => { if (e.target === el.authModal) closeAuthModal(); });

    el.togglePasswordBtn.addEventListener('click', () => {
      const isPass = el.authPassword.type === 'password';
      el.authPassword.type = isPass ? 'text' : 'password';
      el.togglePasswordBtn.textContent = isPass ? 'Hide' : 'Show';
    });

    el.authSubmitBtn.addEventListener('click', handleAuthSubmit);
    el.authPassword.addEventListener('keydown', (e) => { if (e.key === 'Enter') handleAuthSubmit(); });
    el.authSwitchBtn.addEventListener('click', () => {
      state.authMode = state.authMode === 'login' ? 'register' : 'login';
      renderAuthMode();
    });

    el.marketSwitcherBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMarketDropdown(); });
    document.querySelectorAll('.market-option').forEach((opt) => opt.addEventListener('click', () => setMarket(opt.dataset.market)));
    document.addEventListener('click', () => toggleMarketDropdown(false));

    if (el.mobileMarketToggle) {
      el.mobileMarketToggle.querySelectorAll('.mmt-btn').forEach((btn) => {
        btn.addEventListener('click', () => setMarket(btn.dataset.market));
      });
    }

    if (el.quickPlusBtn) el.quickPlusBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleMarketDropdown(); });

    el.demoBtn.addEventListener('click', () => { state.accountType = 'DEMO'; renderBalance(); });
    el.realBtn.addEventListener('click', () => { state.accountType = 'REAL'; renderBalance(); });
    el.accountSwitcherBtn.addEventListener('click', () => {
      state.accountType = state.accountType === 'DEMO' ? 'REAL' : 'DEMO';
      renderBalance();
    });

    el.depositBtn.addEventListener('click', () => {
      if (state.isGuest) { openAuthModal('login'); return; }
      el.depositModal.classList.remove('hidden');
      if (el.depositStatusMsg) el.depositStatusMsg.textContent = '';
    });
    el.closeDepositModal.addEventListener('click', () => el.depositModal.classList.add('hidden'));
    el.cancelDeposit.addEventListener('click', () => el.depositModal.classList.add('hidden'));

    el.withdrawBtn.addEventListener('click', () => {
      if (state.isGuest) { openAuthModal('login'); return; }
      el.withdrawModal.classList.remove('hidden');
      if (el.withdrawStatusMsg) el.withdrawStatusMsg.textContent = '';
    });
    el.closeWithdrawModal.addEventListener('click', () => el.withdrawModal.classList.add('hidden'));
    el.cancelWithdraw.addEventListener('click', () => el.withdrawModal.classList.add('hidden'));

    el.confirmWithdraw.addEventListener('click', async () => {
      const amount = parseFloat(el.withdrawAmount.value);
      const phone = el.withdrawPhone.value.trim();
      if (!amount || amount < 3) { el.withdrawStatusMsg.textContent = 'Minimum withdrawal is $3'; return; }
      if (amount > 300) { el.withdrawStatusMsg.textContent = 'Maximum withdrawal is $300'; return; }
      if (!phone) { el.withdrawStatusMsg.textContent = 'Enter M-Pesa phone number'; return; }
      el.confirmWithdraw.disabled = true;
      el.withdrawStatusMsg.textContent = 'Submitting request...';
      try {
        const res = await ZuriAPI.requestWithdrawal({ amount, phone });
        setBalance('REAL', res.newBalance);
        renderBalance();
        el.withdrawStatusMsg.textContent = 'Withdrawal request submitted. Processing manually.';
        showToast('Withdrawal requested', 'info');
        refreshTransactions();
        setTimeout(() => el.withdrawModal.classList.add('hidden'), 1500);
      } catch (err) {
        el.withdrawStatusMsg.textContent = err.message || 'Withdrawal failed';
      } finally {
        el.confirmWithdraw.disabled = false;
      }
    });

    if (el.mobileMenuBtn) el.mobileMenuBtn.addEventListener('click', openDrawer);
    if (el.closeMenuBtn) el.closeMenuBtn.addEventListener('click', closeDrawer);
    if (el.menuBackdrop) el.menuBackdrop.addEventListener('click', closeDrawer);
    if (el.drawerLoginBtn) el.drawerLoginBtn.addEventListener('click', () => { closeDrawer(); openAuthModal('login'); });
    if (el.drawerRegisterBtn) el.drawerRegisterBtn.addEventListener('click', () => { closeDrawer(); openAuthModal('register'); });
    if (el.drawerDepositBtn) el.drawerDepositBtn.addEventListener('click', () => {
      closeDrawer();
      if (state.isGuest) { openAuthModal('login'); return; }
      el.depositModal.classList.remove('hidden');
    });
    if (el.drawerWithdrawBtn) el.drawerWithdrawBtn.addEventListener('click', () => {
      closeDrawer();
      if (state.isGuest) { openAuthModal('login'); return; }
      el.withdrawModal.classList.remove('hidden');
    });
    if (el.drawerLogoutBtn) el.drawerLogoutBtn.addEventListener('click', () => {
      closeDrawer();
      if (state.isGuest) openAuthModal('login');
      else onLoggedOut();
    });
    document.querySelectorAll('[data-drawer-view]').forEach((btn) => {
      btn.addEventListener('click', () => { const v = btn.dataset.drawerView; closeDrawer(); switchView(v); });
    });

    el.digitSelector.querySelectorAll('.digit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.barrierDigit = parseInt(btn.dataset.digit, 10);
        renderDigitSelector(); updateBarrierHint(); renderPayouts();
      });
    });

    el.durationInput.addEventListener('input', () => {
      let v = parseInt(el.durationInput.value, 10);
      if (isNaN(v)) v = 1;
      if (v < 1) v = 1;
      if (v > 100) v = 100;
      state.durationTicks = v;
      el.durationInput.value = v;
    });
    el.stakeInput.addEventListener('input', () => {
      state.stake = parseFloat(el.stakeInput.value) || 0;
      renderPayouts();
    });

    el.buyRiseBtn.addEventListener('click', () => placeTrade('RISE'));
    el.buyFallBtn.addEventListener('click', () => placeTrade('FALL'));
    el.buyOverBtn.addEventListener('click', () => placeTrade('OVER'));
    el.buyUnderBtn.addEventListener('click', () => placeTrade('UNDER'));

    const sellHandler = (e) => {
      const btn = e.target.closest('button[data-close]');
      if (!btn) return;
      handleSellTrade(parseInt(btn.dataset.close, 10));
    };
    if (el.openPositionsList) el.openPositionsList.addEventListener('click', sellHandler);
    if (el.allOpenPositionsList) el.allOpenPositionsList.addEventListener('click', sellHandler);

    document.querySelectorAll('.tf').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tf').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.timeframe = btn.dataset.tf;
        drawChart();
      });
    });

    document.querySelectorAll('.nav-btn[data-view]').forEach((btn) => btn.addEventListener('click', () => switchView(btn.dataset.view)));

    el.saveSettingsBtn.addEventListener('click', saveSettings);
    el.resetDemoBalanceBtn.addEventListener('click', resetDemoBalance);
    el.changePasswordBtn.addEventListener('click', handleChangePassword);

    if (el.copyReferralBtn) {
      el.copyReferralBtn.addEventListener('click', async () => {
        if (!el.referralLinkInput.value) return;
        try {
          await navigator.clipboard.writeText(el.referralLinkInput.value);
          el.referralStatus.textContent = 'Referral link copied.';
          showToast('Referral link copied', 'success');
        } catch {
          el.referralStatus.textContent = 'Select and copy the link manually.';
        }
        setTimeout(() => { if (el.referralStatus) el.referralStatus.textContent = ''; }, 2500);
      });
    }

    if (el.darkModeToggle) {
      el.darkModeToggle.addEventListener('change', () => {
        localStorage.setItem('zb_dark', el.darkModeToggle.checked ? 'true' : 'false');
        applyTheme();
      });
    }

    el.logoutBtn.addEventListener('click', () => { if (state.isGuest) openAuthModal('login'); else onLoggedOut(); });

    window.addEventListener('resize', () => { resizeCanvas(); drawChart(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { resizeCanvas(); drawChart(); }, 200));
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
  }

  async function init() {
    bindEvents();
    applyTheme();
    updateOnlineStatus();
    renderBalance();
    renderMarketUI();
    resizeCanvas();
    el.stakeInput.value = state.stake;
    if (el.durationInput) el.durationInput.value = state.durationTicks;

    const params = new URLSearchParams(location.search);
    const refParam = params.get('ref');
    if (refParam) {
      localStorage.setItem('zb_ref', refParam.toUpperCase());
      if (el.authReferral) el.authReferral.value = refParam.toUpperCase();
      showToast(`Referral code ${refParam.toUpperCase()} applied`, 'info');
    } else {
      const stored = localStorage.getItem('zb_ref');
      if (stored && el.authReferral) el.authReferral.value = stored;
    }
    if (params.get('deposit') === 'success') showToast('Deposit completed successfully', 'success');

    ZuriAPI.onWSEvent(handleWSEvent);

    // PERSISTENT LOGIN: only clear token if server explicitly returns 401/403
    if (state.token) {
      try {
        const user = await ZuriAPI.me();
        state.user = user;
        state.isGuest = false;
        setBalance('DEMO', user.demo_balance);
        setBalance('REAL', user.real_balance);
        await onLoggedIn();
        return;
      } catch (err) {
        const msg = String(err && err.message ? err.message : '');
        if (msg.includes('401') || msg.includes('Invalid token') || msg.includes('Unauthorized') || msg.includes('suspended')) {
          ZuriAPI.setToken(null);
          state.token = null;
        } else {
          // Transient network error — stay logged in, show guest UI temporarily
          showToast('Connection issue — retrying login', 'info');
          setTimeout(async () => {
            try {
              const user = await ZuriAPI.me();
              state.user = user; state.isGuest = false;
              setBalance('DEMO', user.demo_balance); setBalance('REAL', user.real_balance);
              await onLoggedIn();
            } catch {}
          }, 2500);
        }
      }
    }

    state.isGuest = true;
    if (el.guestBar) el.guestBar.classList.remove('hidden');
    el.logoutLabel.textContent = 'Log in';
    renderSettingsView();
    switchView('home');
    startGuestFeed(true);
    syncDrawer();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
