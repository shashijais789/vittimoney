(async function() {
  const ready = await window.AppReady;
  const card = document.getElementById('authCard');
  const pendingRedirect = new URLSearchParams(window.location.search).get('redirect');

  // Local storage is unavailable (private mode, blocked site data, or the
  // database is locked by another tab). Nothing can be saved, so say so plainly
  // instead of showing a form that silently fails.
  if (ready === 'error') {
    card.innerHTML = `
      <div class="auth-brand">
        <div class="brand-mark">v</div>
        <h1>Storage unavailable</h1>
        <p>VittiMoney keeps your data in this browser, and the browser is blocking it right now.</p>
      </div>
      <p class="auth-note">
        Try turning off private browsing, allowing site data for this site, or closing other
        VittiMoney tabs and reloading.
      </p>
    `;
    return;
  }

  // Check for secure context (required for crypto)
  if (!window.crypto || !window.crypto.subtle) {
    card.innerHTML = `
      <div class="auth-brand">
        <div class="brand-mark">v</div>
        <h1>Secure connection required</h1>
        <p>Your browser blocks encryption on this page. Open VittiMoney over HTTPS
        (vittimoney.com) or from a local web server, and everything will work.</p>
      </div>
      <p class="auth-note">
        Open the site from its web address rather than a local file to use your account.
      </p>
    `;
    return;
  }

  async function showCreate() {
    card.innerHTML = `
      <div class="auth-brand">
        <div class="brand-mark">v</div>
        <h1>Create your profile</h1>
        <p>Your data stays on your device, encrypted with your passphrase.</p>
      </div>
      <div class="form-card">
        <form id="createForm">
          <div class="form-group">
            <label for="newName">Profile name</label>
            <input type="text" id="newName" placeholder="Your name" autocomplete="username" autofocus>
          </div>
          <div class="form-group">
            <label for="newPass">Passphrase <span class="opt-label">(min 8 characters)</span></label>
            <input type="password" id="newPass" placeholder="••••••••" autocomplete="new-password">
          </div>
          <div class="form-group">
            <label for="newPass2">Confirm passphrase</label>
            <input type="password" id="newPass2" placeholder="••••••••" autocomplete="new-password">
          </div>
          <label class="consent-row" for="insightsConsent">
            <input type="checkbox" id="insightsConsent">
            <span>Help improve VittiMoney with broad, non-identifying insights stored only in this browser.</span>
          </label>
          <details class="consent-details">
            <summary>What would be stored?</summary>
            <ul>
              <li>Example: <code>ageBand: "25-34"</code>, not your date of birth.</li>
              <li>Example: <code>incomeBand: "₹50k-₹1L / month"</code>, not your exact income.</li>
              <li>Example: <code>taxRegime: "new"</code> and <code>savingsRateBand: "20-30%"</code>.</li>
              <li>Never: name, email, phone, PAN, Aadhaar, account numbers, UPI IDs, passphrases, file names, raw statements or exact dates.</li>
            </ul>
            <p>Off unless you check the box. Nothing is uploaded. Remote insights would need fresh consent.</p>
          </details>
          <div class="error" id="createError" role="alert" aria-live="polite"></div>
          <button class="calc-btn auth-submit" id="createBtn" type="submit">Create profile</button>
          <p class="auth-switch">
            Already have a profile? <a href="#" id="showUnlock">Sign in</a>
          </p>
        </form>
      </div>
      <p class="auth-note">
        🔒 We cannot recover a lost passphrase. Export a recovery file after setup.
      </p>
    `;
    const consentBox = document.getElementById('insightsConsent');
    let consentAtOpen = false;
    if (window.Analytics && consentBox) {
      try {
        const consent = await Analytics.getConsent();
        consentAtOpen = !!consent.enabled;
        consentBox.checked = consentAtOpen;
      } catch (e) {
        console.warn('Could not load insight consent:', e.message);
        consentBox.checked = false;
      }
    }
    document.getElementById('createForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = document.getElementById('newName').value.trim();
      const pass = document.getElementById('newPass').value;
      const pass2 = document.getElementById('newPass2').value;
      const err = document.getElementById('createError');
      err.textContent = '';
      if (!name) { err.textContent = 'Please enter a name.'; return; }
      if (pass.length < 8) { err.textContent = 'Passphrase must be at least 8 characters.'; return; }
      if (pass !== pass2) { err.textContent = 'Passphrases do not match.'; return; }
      const btn = document.getElementById('createBtn');
      btn.disabled = true;
      btn.textContent = 'Creating...';
      try {
        await DataProvider.createProfile(name, pass);
        // An untouched checkbox is not an instruction to delete another
        // profile's device-wide insights. Only act on an explicit change.
        if (window.Analytics && consentBox && consentBox.checked !== consentAtOpen) {
          try {
            if (consentBox.checked) await Analytics.setLocalConsent(true);
            else await Analytics.withdraw();
          } catch (e) {
            console.warn('Could not save insight consent:', e.message);
          }
        }
        const params = new URLSearchParams(window.location.search);
        showOnboarding(params.get('redirect'));
      } catch (e) {
        err.textContent = e.message || 'Could not create profile.';
        btn.disabled = false;
        btn.textContent = 'Create profile';
      }
    });
    document.getElementById('showUnlock').addEventListener('click', (e) => {
      e.preventDefault();
      showUnlock();
    });
  }

  function showOnboarding(redirect) {
    const maxDob = window.VMPlan ? window.VMPlan.localDateString(new Date()) : new Date().toISOString().slice(0, 10);
    const minDob = window.VMPlan ? window.VMPlan.yearsAgoDate(100) : '1926-01-01';
    const symbolText = escapeHtml(window.VittiCurrency ? window.VittiCurrency.symbol : '₹');
    card.innerHTML = `
      <div class="auth-brand">
        <div class="brand-mark">v</div>
        <h1>Set up your money snapshot</h1>
        <p>Just three details. VittiMoney starts with no assets, conservative risk, and retirement at 60. You can refine those assumptions with the dashboard edit form and calculators.</p>
      </div>
      <div class="form-card">
        <form id="onboardingForm">
          <div class="form-group">
            <label for="onIncomePeriod">Income period</label>
            <select id="onIncomePeriod">
              <option value="monthly" selected>Gross monthly income</option>
              <option value="annual">Gross annual income</option>
            </select>
          </div>
          <div class="form-group input-suffix" data-suffix="${symbolText}">
            <label for="onIncome">Gross income <span aria-hidden="true">*</span></label>
            <input type="number" id="onIncome" min="1" step="any" required placeholder="100000" autocomplete="off" autofocus>
          </div>
          <div class="form-group">
            <label for="onDob">Date of birth <span aria-hidden="true">*</span></label>
            <input type="date" id="onDob" min="${minDob}" max="${maxDob}" required aria-describedby="onDobHint">
            <span class="opt-label" id="onDobHint">Age 18–100</span>
          </div>
          <div class="form-group input-suffix" data-suffix="${symbolText}">
            <label for="onExpenses">Monthly expenses <span aria-hidden="true">*</span></label>
            <input type="number" id="onExpenses" min="0" step="any" required placeholder="40000">
          </div>
          <p class="auth-note">Your age is derived from your date of birth. Only broad bands are ever stored as insights, and only if you opted in.</p>
          <div class="error" id="onboardingError" role="alert" aria-live="polite"></div>
          <button class="calc-btn auth-submit" id="onboardingBtn" type="submit">Continue to dashboard</button>
        </form>
      </div>
    `;
    if (window.VittiCurrency) {
      window.VittiCurrency.onChange(function (value) {
        document.querySelectorAll('#onboardingForm [data-suffix]').forEach((el) => {
          if (document.contains(el)) el.dataset.suffix = value;
        });
      });
    }
    const form = document.getElementById('onboardingForm');
    const err = document.getElementById('onboardingError');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      err.textContent = '';
      if (!window.VMPlan) {
        err.textContent = 'Plan setup is not ready. Please reload the page.';
        return;
      }
      const btn = document.getElementById('onboardingBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';
      try {
        await window.VMPlan.saveBaseline({
          income: document.getElementById('onIncome').value,
          period: document.getElementById('onIncomePeriod').value,
          dob: document.getElementById('onDob').value,
          expenses: document.getElementById('onExpenses').value
        });
        window.location.href = window.VMRedirect(redirect);
      } catch (e) {
        err.textContent = e.message || 'Could not save your snapshot.';
        btn.disabled = false;
        btn.textContent = 'Continue to dashboard';
      }
    });
  }

  async function showUnlock() {
    const profiles = await DataProvider.listProfiles();
    const hasProfiles = profiles.length > 0;
    // The passphrase form is the default entry point. When no profile exists
    // on this device, keep it visible and explain how to create one instead of
    // silently switching the page out from under the user.
    card.innerHTML = `
      <div class="auth-brand">
        <div class="brand-mark">v</div>
        <h1>Welcome back</h1>
        <p>${pendingRedirect ? 'Unlock to continue to your dashboard.' : 'Sign in to your VittiMoney account.'}</p>
      </div>
      <div class="form-card">
        ${hasProfiles && profiles.length > 1 ? `
        <div class="form-group">
          <label for="profileSelect">Profile</label>
          <select id="profileSelect">
            ${profiles.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </div>` : `<input type="hidden" id="profileSelect" value="${escapeHtml(hasProfiles ? profiles[0].id : '')}">`}
        ${hasProfiles ? '' : '<p class="auth-note">No profile found on this device. Create one with the link below, then sign in here.</p>'}
        <div class="form-group">
          <label for="unlockPass">Passphrase</label>
          <input type="password" id="unlockPass" placeholder="••••••••" autocomplete="current-password" autofocus>
        </div>
        <div class="error" id="unlockError" role="alert" aria-live="polite"></div>
        <button class="calc-btn auth-submit" id="unlockBtn">Unlock</button>
        <p class="auth-switch">
          New here? <a href="#" id="showCreate">Create a profile</a>
        </p>
      </div>
      <p class="auth-note">
        🔒 Your data is encrypted on this device. Optional statement imports are parsed locally from standard CSV/text-PDF layouts only; files are never uploaded. We cannot recover a lost passphrase.
      </p>
    `;
    document.getElementById('unlockBtn').addEventListener('click', async () => {
      const profileId = document.getElementById('profileSelect').value;
      const pass = document.getElementById('unlockPass').value;
      const err = document.getElementById('unlockError');
      const btn = document.getElementById('unlockBtn');
      err.textContent = '';
      const profile = profiles.find(p => p.id === profileId);
      if (!profile) {
        err.textContent = 'No profile found on this device. Create a profile first.';
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Unlocking...';
      try {
        await DataProvider.unlock(profile, pass);
        const params = new URLSearchParams(window.location.search);
        const redirect = params.get('redirect');
        window.location.href = window.VMRedirect(redirect);
      } catch (e) {
        err.textContent = e.message || 'Incorrect passphrase.';
        btn.disabled = false;
        btn.textContent = 'Unlock';
      }
    });
    document.getElementById('unlockPass').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('unlockBtn').click();
    });
    document.getElementById('showCreate').addEventListener('click', (e) => {
      e.preventDefault();
      showCreate();
    });
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  // If already logged in, redirect to dashboard
  if (DataProvider.isLoggedIn()) {
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get('redirect');
    window.location.href = window.VMRedirect(redirect);
    return;
  }

  await showUnlock();
})();
