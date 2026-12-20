// Zuri Binary - Dashboard Controller (Menu Drawer + Two Trade Buttons + No Chart Axis Numbers)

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

    // Drawer
    mobileMenuBtn: $('mobileMenuBtn'),
    menuBackdrop: $('menuBackdrop'),
    mobileMenuDrawer: $('mobileMenuDrawer'),
    closeMenuBtn: $('closeMenuBtn'),
    drawerAccountLabel: $('drawerAccountLabel'),
    drawerBalanceDisplay: $('drawerBalanceDisplay'),
    drawerDepositBtn: $('drawerDepositBtn'),
    drawerWithdrawBtn: $('drawerWithdrawBtn'),
    drawerLogoutBtn: $('drawerLogoutBtn'),
    drawerLogoutLabel: $('drawerLogoutLabel
