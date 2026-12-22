(async function () {
  if (!window.Analytics) return;
  const status = document.getElementById('insightsStatus');
  const toggleBtn = document.getElementById('insightsToggleBtn');
  const clearBtn = document.getElementById('clearInsightsBtn');

  async function render() {
    const consent = await Analytics.getConsent();
    status.textContent = consent.enabled
      ? 'On. Anonymous insights are stored in this browser only. Nothing is uploaded.'
      : 'Off. No insights are stored.';
    toggleBtn.textContent = consent.enabled ? 'Turn off and delete insights' : 'Turn on local insights';
  }

  toggleBtn.addEventListener('click', async () => {
    try {
      const consent = await Analytics.getConsent();
      if (consent.enabled) await Analytics.withdraw();
      else await Analytics.setLocalConsent(true);
      await render();
    } catch (e) {
      status.textContent = 'Could not change insight settings. Please reload and try again.';
    }
  });

  clearBtn.addEventListener('click', async () => {
    const ok = window.VMModal
      ? await window.VMModal.confirm({ title: 'Delete insights', message: 'Delete all anonymous insights stored on this device?', confirmLabel: 'Delete', danger: true })
      : window.confirm('Delete all anonymous insights stored on this device?');
    if (!ok) return;
    try {
      await Analytics.clear();
      await render();
    } catch (e) {
      status.textContent = 'Could not delete insights. Please reload and try again.';
    }
  });

  try {
    await render();
  } catch (e) {
    status.textContent = 'Insight settings are unavailable right now. Please reload the page.';
    toggleBtn.disabled = true;
    clearBtn.disabled = true;
  }
})();
