// Zuri Binary - Dashboard Controller (Two Trade Buttons + No Chart Axis Numbers)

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
    guestBar: $('guestBar'), openLoginBtn: $('openLoginBtn'), openRegisterBtn: $('openRegisterBtn'),
    appScreen: $('appScreen'), logoutBtn: $('logoutBtn'), logoutLabel: $('logoutLabel'),
    accountSwitcherBtn: $('accountSwitcherBtn'),
    demoBtn: $('demoBtn'), realBtn: $('realBtn'), accountLabel: $('accountLabel'), balanceDisplay: $('balanceDisplay'),
    depositBtn: $('depositBtn'), withdrawBtn: $('withdrawBtn'),
    quickPlusBtn: $('quickPlusBtn'),
    marketSwitcherBtn: $('marketSwitcherBtn'), marketDropdown: $('marketDropdown'), activeMarketName: $('activeMarketName'),
    panelCurrentPrice: $('panelCurrentPrice'), currentPriceBadge: $('currentPriceBadge'),

    digitBarrierGroup: $('digitBarrierGroup'), digitSelector: $('digitSelector'), barrierHint: $('barrierHint'),
    digitStatsPanel: $('digitStatsPanel'), digitBars: $('digitBars'), currentDigitValue: $('currentDigitValue'),
    mostDigitText: $('mostDigitText'), leastDigitText: $('leastDigitText'),

    durationInput: $('durationInput'), stakeInput: $('stakeInput'),

    riseFallButtons: $('riseFallButtons'), overUnderButtons: $('overUnderButtons'),
    buyRiseBtn: $('buyRiseBtn'), buyRisePayout: $('buyRisePayout'),
    buyFallBtn: $('buyFallBtn'), buyFallPayout: $('buyFallPayout'),
    buyOverBtn: $('buyOverBtn'), buyOverLabel: $('buyOverLabel'), buyOverPayout: $('buyOverPayout'),
    buyUnderBtn: $('buyUnderBtn'), buyUnderLabel: $('buyUnderLabel'), buyUnderPayout: $('buyUnderPayout'),

    openPositionsList: $('openPositionsList'), allOpenPositionsList: $('allOpenPositionsList'), closedPositionsList: $('closedPositionsList'),
    reportTotalTrades: $('reportTotalTrades'), reportWon: $('reportWon'), reportLost: $('reportLost'), reportPayout: $('reportPayout'),
    tradeHistoryList: $('tradeHistoryList'),

    settingsEmail: $('settingsEmail'), settingsPhone: $('settingsPhone'),
    defaultStakeInput: $('defaultStakeInput'), confirmTradeToggle: $('confirmTradeToggle'),
    saveSettingsBtn: $('saveSettingsBtn'), resetDemoBalanceBtn: $('resetDemoBalanceBtn'), settingsStatus: $('settingsStatus'),

    authModal: $('authModal'), closeAuthModal: $('closeAuthModal'), authTitle: $('authTitle'), authSubtitle: $('authSubtitle'),
    authEmail: $('authEmail'), authPhoneField: $('authPhoneField'), authPhone: $('authPhone'), authPassword: $('authPassword'),
    togglePasswordBtn: $('togglePasswordBtn'), authError: $('authError'), authSubmitBtn: $('authSubmitBtn'),
    authSwitchText: $('authSwitchText'), authSwitchBtn: $('authSwitchBtn'),

    depositModal: $('depositModal'), closeDepositModal: $('closeDepositModal'), depositAmount: $('depositAmount'),
    depositPhone: $('depositPhone'), depositStatusMsg: $('depositStatusMsg'), cancelDeposit: $('cancelDeposit'), confirmDeposit: $('confirmDeposit'),

    withdrawModal: $('withdrawModal'), closeWithdrawModal: $('closeWithdrawModal'), withdrawAmount: $('withdrawAmount'),
    withdrawPhone: $('withdrawPhone'), withdrawStatusMsg: $('withdrawStatusMsg'), cancelWithdraw: $('cancelWithdraw'), confirmWithdraw: $('confirmWithdraw'),

    canvas: $('priceChart'),
  };
  const ctx = el.canvas.getContext('2d');

  const fmtMoney = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const currentBalance = () => state.balances[state.accountType] || 0;
  const setBalance = (acc, v) => { state.balances[acc] = +Number(v).toFixed(2); };
  const calcPayout = (rate, stake) => +(stake * (1 + rate)).toFixed(2);

  function switchView(view) {
    state.activeView = view;
    document.querySelectorAll('.nav-btn[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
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

  // AUTH
  function openAuthModal(mode) {
    state.authMode = mode || 'login';
    renderAuthMode();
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
    } else {
      el.authTitle.textContent = 'Create your account';
      el.authSubtitle.textContent = 'Start with a $10,000 demo balance instantly';
      el.authSubmitBtn.textContent = 'Create Account';
      el.authSwitchText.textContent = 'Already have an account?';
      el.authSwitchBtn.textContent = 'Sign in';
      el.authPhoneField.classList.remove('hidden');
    }
    el.authError.classList.add('hidden');
  }
  function showAuthError(msg) { el.authError.textContent = msg; el.authError.classList.remove('hidden'); }

  async function handleAuthSubmit() {
    const email = el.authEmail.value.trim();
    const password = el.authPassword.value;
    const phone = el.authPhone.value.trim();
    if (!email || !password) return showAuthError('Please enter email and password');
    if (password.length < 6) return showAuthError('Password must be at least 6 characters');
    if (state.authMode === 'register' && !phone) return showAuthError('Phone number is required');

    el.authSubmitBtn.disabled = true;
    el.authError.classList.add('hidden');
    try {
      const res = state.authMode === 'login'
        ? await ZuriAPI.login(email, password)
        : await ZuriAPI.register(email, password, phone);

      ZuriAPI.setToken(res.token);
      state.token = res.token;
      state.user = res.user;
      state.isGuest = false;
      setBalance('DEMO', res.user.demo_balance);
      setBalance('REAL', res.user.real_balance);
      el.authEmail.value = ''; el.authPassword.value = ''; el.authPhone.value = '';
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
    state.token = null; state.user = null; state.isGuest = true; state.accountType = 'DEMO';
    setBalance('DEMO', 10000); setBalance('REAL', 0);
    state.openTrades = []; state.closedTrades = []; state.history = []; state.tickCount = 0;
    state.currentDigit = null; state.digitStats = Array(10).fill(0);
    el.guestBar.classList.remove('hidden');
    el.logoutLabel.textContent = 'Log in';
    renderBalance(); renderOpenPositions(); renderPositionsView(); renderReportsView(); renderSettingsView();
    switchView('home');
    startGuestFeed(true);
  }

  async function refreshClosedTrades() {
    if (state.isGuest) { state.closedTrades = []; return; }
    try { state.closedTrades = (await ZuriAPI.getTradeHistory()) || []; } catch {}
  }

  function renderBalance() {
    el.accountLabel.textContent = state.accountType === 'DEMO' ? 'Demo account' : 'Real account';
    el.balanceDisplay.textContent = `${Number(currentBalance()).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
    el.demoBtn.classList.toggle('active', state.accountType === 'DEMO');
    el.realBtn.classList.toggle('active', state.accountType === 'REAL');
  }

  function renderMarketUI() {
    const isRF = state.market === 'RISE_FALL';
    el.activeMarketName.textContent = isRF ? 'Rise/Fall' : 'Over/Under';

    document.querySelectorAll('.market-option').forEach((opt) => opt.classList.toggle('active', opt.dataset.market === state.market));

    el.riseFallButtons.classList.toggle('hidden', !isRF);
    el.overUnderButtons.classList.toggle('hidden', isRF);
    el.digitBarrierGroup.classList.toggle('hidden', isRF);
    el.digitStatsPanel.classList.toggle('hidden', isRF);

    if (!isRF) {
      renderDigitSelector();
      updateBarrierHint();
      renderDigitStats();
    }
    renderPayouts();
  }
