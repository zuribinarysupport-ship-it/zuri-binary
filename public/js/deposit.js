// Zuri Binary - Deposit Modal (M-Pesa STK Push via Paystack)

window.ZuriDeposit = (() => {
  const $ = (id) => document.getElementById(id);

  let pollingTimer = null;

  function setStatus(text) {
    const el = $('depositStatusMsg');
    if (el) el.textContent = text || '';
  }

  async function handleProceed() {
    const amount = parseFloat($('depositAmount').value);
    const phone = ($('depositPhone') ? $('depositPhone').value : '').trim();

    if (!amount || amount < 10) {
      setStatus('Minimum deposit is KES 10');
      return;
    }
    if (!phone) {
      setStatus('Enter your M-Pesa phone number (e.g. 2547XXXXXXXX)');
      return;
    }

    const btn = $('confirmDeposit');
    btn.disabled = true;
    setStatus('Sending M-Pesa prompt...');

    try {
      const res = await ZuriAPI.initiateDeposit({ amount, phone });

      if (res.testMode) {
        setStatus('Test mode: crediting your REAL balance...');
        startPolling(res.reference, amount);
        try { await fetch(res.checkoutUrl, { redirect: 'follow' }); } catch {}
      } else {
        setStatus(res.displayText || 'Check your phone and enter your M-Pesa PIN.');
        startPolling(res.reference, amount);
      }
    } catch (err) {
      setStatus(err.message || 'Could not start M-Pesa prompt');
      btn.disabled = false;
    }
  }

  function startPolling(reference, amount) {
    stopPolling();
    let attempts = 0;
    pollingTimer = setInterval(async () => {
      attempts++;
      if (attempts > 60) {
        stopPolling();
        const btn = $('confirmDeposit');
        if (btn) btn.disabled = false;
        setStatus('Timed out. If you entered your PIN, balance will update shortly.');
        return;
      }

      try {
        const status = await ZuriAPI.getDepositStatus(reference);
        if (status.status === 'COMPLETED') {
          stopPolling();
          onDepositCompleted({ amount: status.amount, reference });
          const btn = $('confirmDeposit');
          if (btn) btn.disabled = false;
          setStatus('Deposit completed successfully.');
          $('depositModal').classList.add('hidden');
        } else if (status.status === 'FAILED') {
          stopPolling();
          const btn = $('confirmDeposit');
          if (btn) btn.disabled = false;
          setStatus('M-Pesa payment failed or was cancelled.');
        }
      } catch {
        // keep polling
      }
    }, 2000);
  }

  function stopPolling() {
    if (pollingTimer) {
      clearInterval(pollingTimer);
      pollingTimer = null;
    }
  }

  function onDepositCompleted(msg) {
    const amount = Number(msg.amount || 0);
    const balanceDisplay = $('balanceDisplay');
    const accountLabel = $('accountLabel');
    if (balanceDisplay && accountLabel && accountLabel.textContent === 'Real Account') {
      const current = parseFloat(balanceDisplay.textContent.replace(/[^0-9.-]+/g, '')) || 0;
      const next = current + amount;
      balanceDisplay.textContent = '$' + next.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    const realBtn = $('realBtn');
    if (realBtn) realBtn.click();
  }

  function bindEvents() {
    const modal = $('depositModal');
    if (!modal) return;

    const cancelBtn = $('cancelDeposit');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        stopPolling();
        modal.classList.add('hidden');
        const btn = $('confirmDeposit');
        if (btn) btn.disabled = false;
        setStatus('');
      });
    }

    const confirmBtn = $('confirmDeposit');
    if (confirmBtn) confirmBtn.addEventListener('click', handleProceed);
  }

  function init() {
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { onDepositCompleted };
})();
