// Zuri Binary - Deposit Modal (USD -> KES M-Pesa STK Push)

window.ZuriDeposit = (() => {
  const $ = (id) => document.getElementById(id);
  const USD_TO_KES = 127;
  let pollingTimer = null;

  function setStatus(text) {
    const el = $('depositStatusMsg');
    if (el) el.textContent = text || '';
  }

  function updateKesPreview() {
    const input = $('depositAmount');
    const preview = $('depositKesPreview');
    if (!input || !preview) return;
    const usd = parseFloat(input.value) || 0;
    preview.textContent = `You will pay KES ${(usd * USD_TO_KES).toLocaleString('en-US')}`;
  }

  async function handleProceed() {
    const amount = parseFloat($('depositAmount').value);
    const phone = ($('depositPhone') ? $('depositPhone').value : '').trim();

    if (!amount || amount < 3) return setStatus('Minimum deposit is $3');
    if (amount > 1000) return setStatus('Maximum deposit is $1000');
    if (!phone) return setStatus('Enter your M-Pesa phone number (e.g. 2547XXXXXXXX)');

    const btn = $('confirmDeposit');
    btn.disabled = true;
    setStatus('Sending M-Pesa prompt...');

    try {
      const res = await ZuriAPI.initiateDeposit({ amount, phone });
      if (res.testMode) {
        setStatus(`Test mode: crediting $${amount} (KES ${res.amountKES})...`);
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
      } catch {}
    }, 2000);
  }

  function stopPolling() { if (pollingTimer) { clearInterval(pollingTimer); pollingTimer = null; } }

  function onDepositCompleted(msg) {
    const amount = Number(msg.amount || 0);
    const balanceDisplay = $('balanceDisplay');
    const accountLabel = $('accountLabel');
    if (balanceDisplay && accountLabel && accountLabel.textContent === 'Real Account') {
      const current = parseFloat(balanceDisplay.textContent.replace(/[^0-9.-]+/g, '')) || 0;
      const next = current + amount;
      balanceDisplay.textContent = '$' + next.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    const amtInput = $('depositAmount');
    if (amtInput) amtInput.addEventListener('input', updateKesPreview);
  }

  function init() { bindEvents(); updateKesPreview(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  return { onDepositCompleted };
})();
