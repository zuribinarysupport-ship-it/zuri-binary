// Zuri Binary - Backend API & WebSocket Client

const ZuriAPI = (() => {
  const TOKEN_KEY = 'zb_token';
  let token = localStorage.getItem(TOKEN_KEY) || null;
  let ws = null;
  const wsListeners = new Set();
  let reconnectTimer = null;

  function setToken(t) {
    token = t;
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function getToken() {
    return token;
  }

  async function request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch('/api' + path, { ...options, headers });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = { error: 'Server returned invalid response' };
    }
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  // ---------- REST calls ----------
  function register(email, password) {
    return request('/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  function login(email, password) {
    return request('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  function me() {
    return request('/me');
  }

  function placeTrade(payload) {
    return request('/trades', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  function getOpenTrades() {
    return request('/trades/open');
  }

  function getTradeHistory() {
    return request('/trades/history');
  }

  function initiateDeposit(amount) {
    return request('/deposits/initiate', {
      method: 'POST',
      body: JSON.stringify({ amount }),
    });
  }

  function getDepositStatus(reference) {
    return request('/deposits/status/' + encodeURIComponent(reference));
  }

  // ---------- WebSocket ----------
  function connectWS() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${location.host}/ws`;

    ws = new WebSocket(wsUrl);

    ws.addEventListener('open', () => {
      if (token) {
        ws.send(JSON.stringify({ type: 'auth', token }));
      }
      ws.send(JSON.stringify({ type: 'history' }));
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        wsListeners.forEach((fn) => fn(msg));
      } catch {
        // ignore
      }
    });

    ws.addEventListener('close', () => {
      ws = null;
      if (token) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connectWS, 2000);
      }
    });

    ws.addEventListener('error', () => {
      // close event handles reconnect
    });
  }

  function disconnectWS() {
    clearTimeout(reconnectTimer);
    if (ws) {
      ws.close();
      ws = null;
    }
  }

  function onWSEvent(fn) {
    wsListeners.add(fn);
    return () => wsListeners.delete(fn);
  }

  return {
    setToken,
    getToken,
    register,
    login,
    me,
    placeTrade,
    getOpenTrades,
    getTradeHistory,
    initiateDeposit,
    getDepositStatus,
    connectWS,
    disconnectWS,
    onWSEvent,
  };
})();