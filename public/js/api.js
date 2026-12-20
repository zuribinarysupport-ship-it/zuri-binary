// Zuri Binary - API + WebSocket Client

const ZuriAPI = (() => {
  const TOKEN_KEY = 'zb_token';
  let token = localStorage.getItem(TOKEN_KEY) || null;
  let ws = null;
  const wsListeners = new Set();
  let reconnectTimer = null;
  let paused = false;

  function setToken(t) {
    token = t;
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  }
  function getToken() { return token; }

  async function request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api' + path, { ...options, headers });
    let data = null;
    try { data = await res.json(); } catch { data = { error: 'Server returned invalid response' }; }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function register(email, password, phone, referral_code) {
    return request('/register', { method: 'POST', body: JSON.stringify({ email, password, phone, referral_code }) });
  }
  function login(email, password) {
    return request('/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  }
  function me() { return request('/me'); }
  function changePassword(current_password, new_password) {
    return request('/change-password', { method: 'POST', body: JSON.stringify({ current_password, new_password }) });
  }
  function placeTrade(payload) {
    return request('/trades', { method: 'POST', body: JSON.stringify(payload) });
  }
  function closeTrade(tradeId) {
    return request(`/trades/${tradeId}/close`, { method: 'POST' });
  }
  function getOpenTrades() { return request('/trades/open'); }
  function getTradeHistory() { return request('/trades/history'); }
  function getTransactions() { return request('/transactions'); }
  function initiateDeposit(payload) {
    return request('/deposits/initiate', { method: 'POST', body: JSON.stringify(payload) });
  }
  function getDepositStatus(reference) { return request('/deposits/status/' + encodeURIComponent(reference)); }
  function requestWithdrawal(payload) {
    return request('/withdrawals/request', { method: 'POST', body: JSON.stringify(payload) });
  }
  function getWithdrawalHistory() { return request('/withdrawals/history'); }

  function connectWS() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/ws`);
    ws.addEventListener('open', () => {
      if (token) ws.send('a|' + token);
      ws.send('h');
    });
    ws.addEventListener('message', (event) => {
      if (paused) return;
      const text = event.data;
      if (text.startsWith('t|')) {
        const parts = text.split('|');
        const stats = parts[4] ? parts[4].split(',').map(Number) : null;
        wsListeners.forEach((fn) => fn({
          type: 'tick', price: parseFloat(parts[1]), tick: parseInt(parts[2], 10),
          digit: parseInt(parts[3], 10), stats, time: Date.now(),
        }));
      } else if (text.startsWith('H|')) {
        const body = text.slice(2);
        const lastPipe = body.lastIndexOf('|');
        const rawHist = lastPipe >= 0 ? body.slice(0, lastPipe) : body;
        const statsRaw = lastPipe >= 0 ? body.slice(lastPipe + 1) : '';
        const hist = rawHist ? rawHist.split(';').map((s) => {
          const p = s.split('|');
          return { price: parseFloat(p[0]), time: parseInt(p[1], 10), tick: parseInt(p[2], 10), digit: parseInt(p[3], 10) };
        }) : [];
        const stats = statsRaw ? statsRaw.split(',').map(Number) : null;
        wsListeners.forEach((fn) => fn({ type: 'history', data: hist, stats }));
      } else if (text.startsWith('s|')) {
        const p = text.split('|');
        wsListeners.forEach((fn) => fn({
          type: 'settlement', tradeId: parseInt(p[1], 10), status: p[2],
          payout: parseFloat(p[3]), accountType: p[4],
        }));
      } else if (text.startsWith('d|')) {
        const p = text.split('|');
        wsListeners.forEach((fn) => fn({ type: 'deposit_completed', amount: parseFloat(p[1]), reference: p[2] }));
      }
    });
    ws.addEventListener('close', () => {
      ws = null;
      if (token && !paused) { clearTimeout(reconnectTimer); reconnectTimer = setTimeout(connectWS, 4000); }
    });
  }
  function disconnectWS() { clearTimeout(reconnectTimer); if (ws) { ws.close(); ws = null; } }
  function setPaused(v) { paused = v; if (paused) disconnectWS(); else if (token) connectWS(); }
  function onWSEvent(fn) { wsListeners.add(fn); return () => wsListeners.delete(fn); }
  document.addEventListener('visibilitychange', () => setPaused(document.hidden));

  return {
    setToken, getToken, register, login, me, changePassword,
    placeTrade, closeTrade, getOpenTrades, getTradeHistory, getTransactions,
    initiateDeposit, getDepositStatus, requestWithdrawal, getWithdrawalHistory,
    connectWS, disconnectWS, onWSEvent, setPaused,
  };
})();
