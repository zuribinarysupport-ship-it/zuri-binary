// Zuri Binary - Deposit Modal & Payment Flow Controller

window.ZuriDeposit = (() => {
  const $ = (id) => document.getElementById(id);

  const el = {
    modal: $('depositModal'),
    amount: $('depositAmount'),
    statusMsg: $('depositStatusMsg'),
    cancelBtn: $('cancelDeposit'),
    confirmBtn: $('confirmDeposit'),
  };

  let pollingTimer = null;

  function setStatus(text) {
    if (el.statusMsg) el.statusMsg.textContent = text || '';
  }

  async function handleProceed() {
    const amount = parseFloat(el.amount.value);
    if (!amount || amount < 10) {
      setStatus('Minimum deposit is $10');
      return;
    }

    el.confirmBtn.disabled = true;
    setStatus('Creating payment session...');

    try {
      const res = await ZuriAPI.initiateDeposit(amount);

      if (res.testMode) {
        setStatus('Test mode: confirming deposit...');
        startPolling(res.reference, amount);

        // Hit the local test-confirm endpoint directly via fetch (avoids popup blockers)
        try {
          await fetch(res.checkoutUrl, { redirect: 'follow' });
        } catch {
          // polling will catch completion anyway
        }
      } else {
        setStatus('Redirecting to payment checkout...');
        startPolling(res.reference, amount);
        window.location.href = res.checkoutUrl;
      }
    } catch (err) {
      setStatus(err.message || 'Could not start deposit');
      el.confirmBtn.disabled = false;
    }
  }

  function startPolling(reference, amount) {
    stopPolling();
    let attempts = 0;
    pollingTimer = setInterval(async () => {
      attempts++;
      if (attempts > 60) {
        stopPolling();
        el.confirmBtn.disabled = false;
        setStatus('Payment timed out. Please check your balance later.');
        return;
      }

      try {
        const status = await ZuriAPI.getDepositStatus(reference);
        if (status.status === 'COMPLETED') {
          stopPolling();
          onDepositCompleted({ amount: status.amount, reference });
          el.confirmBtn.disabled = false;
          setStatus('Deposit completed successfully.');
          el.modal.classList.add('hidden');
        } else if (status.status === 'FAILED') {
          stopPolling();
          el.confirmBtn.disabled = false;
          setStatus('Deposit failed. Please try again.');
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
    if (!el.modal) return;

    el.cancelBtn.addEventListener('click', () => {
      stopPolling();
      el.modal.classList.add('hidden');
      el.confirmBtn.disabled = false;
      setStatus('');
    });

    el.confirmBtn.addEventListener('click', handleProceed);
  }

  function init() {
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return {
    onDepositCompleted,
  };
})();