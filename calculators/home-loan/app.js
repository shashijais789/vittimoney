const amountInput = document.getElementById('amount');
    const rateInput = document.getElementById('rate');
    const yearsInput = document.getElementById('years');
    const startDateInput = document.getElementById('startDate');
    const fixedEmiInput = document.getElementById('fixedEmi');
    const rateModeInput = document.getElementById('rateMode');
    const calculateBtn = document.getElementById('calculate');
    const resultsDiv = document.getElementById('results');
    const errorDiv = document.getElementById('error');
    const monthlyEl = document.getElementById('monthly');
    const totalEl = document.getElementById('total');
    const interestEl = document.getElementById('interest');
    const scheduleSection = document.getElementById('scheduleSection');
    const scheduleBody = document.getElementById('scheduleBody');
    const scheduleCount = document.getElementById('scheduleCount');
    const sumLeft = document.getElementById('sumLeft');
    const sumEmisLeft = document.getElementById('sumEmisLeft');
    const saveBtn = document.getElementById('saveBtn');
    const saveMsg = document.getElementById('saveMsg');
    const eventList = document.getElementById('eventList');
    const addEventBtn = document.getElementById('addEvent');

    let currencySymbol = window.VittiCurrency ? window.VittiCurrency.symbol : '₹';
    let events = [];
    let eventSeq = 0;
    let lastRun = null;

    function syncCurrencySuffix() {
      document.querySelectorAll('.input-suffix[data-suffix]').forEach(el => {
        if (['$', 'R$', '\u00A5', '\u00A3', '\u20AC', '\u20B9'].includes(el.dataset.suffix)) {
          el.dataset.suffix = currencySymbol;
        }
      });
    }

    if (window.VittiCurrency) {
      window.VittiCurrency.onChange(function () {
        currencySymbol = window.VittiCurrency.symbol;
        syncCurrencySuffix();
        if (scheduleSection.classList.contains('show')) runCalculation();
      });
    }
    syncCurrencySuffix();

    function showSaved() {
      saveMsg.classList.add('show');
      setTimeout(() => saveMsg.classList.remove('show'), 2000);
    }

    function createEventEntry(type, dateVal, valueVal, endDateVal) {
      const n = ++eventSeq;
      const div = document.createElement('div');
      div.className = 'event-entry';
      const isRate = type === 'rate';
      const isTopup = type === 'topup';
      const valPlaceholder = isRate ? 'Rate %' : (isTopup ? 'Monthly amount' : 'Amount');
      const valLabel = isRate ? 'rate in percent' : (isTopup ? 'monthly top-up amount' : 'prepayment amount');
      div.innerHTML = `
        <select class="event-type" aria-label="Event ${n} type">
          <option value="prepay" ${type === 'prepay' ? 'selected' : ''}>Prepayment</option>
          <option value="topup" ${isTopup ? 'selected' : ''}>Monthly Top-up</option>
          <option value="rate" ${isRate ? 'selected' : ''}>Rate Change</option>
        </select>
        <input type="date" class="event-date" value="${dateVal || ''}" title="${isTopup ? 'Top-up start date' : 'Effective date'}" aria-label="Event ${n} date">
        <input type="number" class="event-value" placeholder="${valPlaceholder}" aria-label="Event ${n} ${valLabel}" min="0" step="${isRate ? '0.05' : '0.01'}" value="${valueVal || ''}">
        <span class="event-to" style="display:${isTopup ? '' : 'none'}">to</span>
        <input type="date" class="event-end" value="${endDateVal || ''}" title="End date (optional) — leave blank to continue till the loan ends" aria-label="Event ${n} top-up end date (optional)" style="display:${isTopup ? '' : 'none'}">
        <button type="button" class="danger" aria-label="Delete event ${n}">&times;</button>
      `;
      div.querySelector('.event-type').addEventListener('change', function() {
        const valInput = div.querySelector('.event-value');
        const endInput = div.querySelector('.event-end');
        if (this.value === 'rate') {
          valInput.placeholder = 'Rate %';
          valInput.step = '0.05';
        } else if (this.value === 'topup') {
          valInput.placeholder = 'Monthly amount';
          valInput.step = '0.01';
        } else {
          valInput.placeholder = 'Amount';
          valInput.step = '0.01';
        }
        const newValLabel = this.value === 'rate' ? 'rate in percent'
          : (this.value === 'topup' ? 'monthly top-up amount' : 'prepayment amount');
        valInput.setAttribute('aria-label', 'Event ' + n + ' ' + newValLabel);
        endInput.setAttribute('aria-label', 'Event ' + n + ' top-up end date (optional)');
        endInput.style.display = this.value === 'topup' ? '' : 'none';
        const toLabel = div.querySelector('.event-to');
        if (toLabel) toLabel.style.display = this.value === 'topup' ? '' : 'none';
        if (this.value !== 'topup') endInput.value = '';
        div.querySelector('.event-date').title = this.value === 'topup' ? 'Top-up start date' : 'Effective date';
        rebuildEvents();
        if (scheduleSection.classList.contains('show')) runCalculation();
      });
      div.querySelector('.danger').addEventListener('click', () => {
        div.remove();
        rebuildEvents();
        if (scheduleSection.classList.contains('show')) runCalculation();
      });
      div.querySelectorAll('input').forEach(inp => {
        inp.addEventListener('input', () => {
          rebuildEvents();
          if (scheduleSection.classList.contains('show')) runCalculation();
        });
      });
      eventList.appendChild(div);
      const ev = { type, date: dateVal || '', value: valueVal || '' };
      if (isTopup) ev.endDate = endDateVal || '';
      events.push(ev);
    }

    function rebuildEvents() {
      const entries = eventList.querySelectorAll('.event-entry');
      events = [];
      entries.forEach(e => {
        const type = e.querySelector('.event-type').value;
        const date = e.querySelector('.event-date').value;
        const value = parseFloat(e.querySelector('.event-value').value);
        const endEl = e.querySelector('.event-end');
        const endDate = endEl ? endEl.value : '';
        if (date && !isNaN(value) && value > 0) {
          const ev = { type, date, value };
          if (type === 'topup' && endDate) ev.endDate = endDate;
          events.push(ev);
        }
      });
    }

    addEventBtn.addEventListener('click', () => createEventEntry('prepay', '', ''));

    function formatMoney(n) {
      if (window.VittiCurrency) return window.VittiCurrency.format(n);
      if (n == null || isNaN(n)) n = 0;
      const [intPart, decPart] = n.toFixed(2).split('.');
      const last3 = intPart.slice(-3);
      const rest = intPart.slice(0, -3);
      if (rest) {
        return currencySymbol + rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 + '.' + decPart;
      }
      return currencySymbol + last3 + '.' + decPart;
    }

    function formatMoney0(n) {
      if (window.VittiCurrency) return window.VittiCurrency.format(n, { digits: 0 });
      if (n == null || isNaN(n)) n = 0;
      const rounded = Math.round(n);
      const abs = Math.abs(rounded);
      const intPart = String(abs);
      const last3 = intPart.slice(-3);
      const rest = intPart.slice(0, -3);
      const grouped = (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
      return (rounded < 0 ? '−' : '') + currencySymbol + grouped;
    }

    function ymd(date) {
      return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    }

    function emiForMonths(principal, annualRate, months) {
      const monthlyRate = annualRate / 100 / 12;
      const n = months;
      if (n <= 0) return 0;
      if (monthlyRate === 0) return principal / n;
      return principal * monthlyRate * Math.pow(1 + monthlyRate, n) / (Math.pow(1 + monthlyRate, n) - 1);
    }

    function calculateEMI(principal, annualRate, years) {
      return emiForMonths(principal, annualRate, years * 12);
    }

    function addMonths(date, n) {
      const d = new Date(date);
      d.setMonth(d.getMonth() + n);
      return d;
    }

    function formatDate(date) {
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      return date.getDate() + ' ' + months[date.getMonth()] + ' ' + date.getFullYear();
    }

    function formatMonths(months) {
      const total = Math.max(0, Math.round(months));
      const y = Math.floor(total / 12);
      const m = total % 12;
      const parts = [];
      if (y) parts.push(y + (y === 1 ? ' year' : ' years'));
      if (m) parts.push(m + (m === 1 ? ' month' : ' months'));
      return parts.length ? parts.join(' ') : '0 months';
    }

    function buildSchedule(principal, annualRate, years, startDate, prepays, rates, topups, fixedEmi, rateMode) {
      const calculatedEmi = calculateEMI(principal, annualRate, years);
      const fixedEmiSet = fixedEmi > 0;
      let emi = fixedEmiSet && fixedEmi > calculatedEmi ? fixedEmi : calculatedEmi;
      // A fixed EMI is an explicit "pay this every month" instruction, so it always
      // wins: rate changes then only move the payoff date, never the EMI.
      const keepTenure = rateMode === 'tenure' && !fixedEmiSet;
      const maxMonths = 600;
      const rows = [];
      let balance = principal;
      let currentRate = annualRate;

      const prepayMap = {};
      prepays.forEach(p => {
        const d = new Date(p.date + 'T00:00:00');
        const key = d.getFullYear() + '-' + d.getMonth();
        prepayMap[key] = (prepayMap[key] || 0) + p.amount;
      });

      const sortedTopups = [...topups]
        .map(t => ({
          amount: t.amount,
          d: new Date(t.date + 'T00:00:00'),
          endD: t.endDate ? new Date(t.endDate + 'T00:00:00') : null
        }))
        .sort((a, b) => a.d - b.d);

      const sortedRates = [...rates].sort((a, b) => new Date(a.date) - new Date(b.date));
      let rateIdx = 0;

      // "Keep tenure" reference: the schedule this loan would have had with no rate
      // changes at all. Its length is the payoff date a rate change must preserve.
      const tenureRef = keepTenure && sortedRates.length
        ? buildSchedule(principal, annualRate, years, startDate, prepays, [], topups, fixedEmi, 'emi')
        : null;

      for (let i = 1; i <= maxMonths; i++) {
        if (balance <= 0) break;
        const dueDate = addMonths(startDate, i - 1);
        const key = dueDate.getFullYear() + '-' + dueDate.getMonth();

        let rateChanged = false;
        while (rateIdx < sortedRates.length) {
          const rDate = new Date(sortedRates[rateIdx].date + 'T00:00:00');
          if (rDate <= dueDate) {
            currentRate = sortedRates[rateIdx].rate;
            rateIdx++;
            rateChanged = true;
          } else break;
        }

        // Re-amortise the opening balance over the EMIs this loan still had left, so
        // the payoff date stays put and the EMI absorbs the rate change instead.
        if (rateChanged && keepTenure && tenureRef) {
          const monthsLeft = tenureRef.length - (i - 1);
          if (monthsLeft > 0) emi = emiForMonths(balance, currentRate, monthsLeft);
        }

        const monthlyRate = currentRate / 100 / 12;
        const interest = balance * monthlyRate;
        let principalPart = emi - interest;
        if (principalPart > balance) principalPart = balance;
        if (principalPart < 0) principalPart = 0;
        balance -= principalPart;

        let prepayAmt = prepayMap[key] || 0;
        if (prepayAmt > balance) prepayAmt = balance;
        if (prepayAmt > 0) balance -= prepayAmt;

        let topupAmt = 0;
        sortedTopups.forEach(t => {
          if (t.d <= dueDate && (!t.endD || dueDate <= t.endD)) topupAmt += t.amount;
        });
        if (topupAmt > balance) topupAmt = balance;
        if (topupAmt > 0) balance -= topupAmt;

        if (balance < 0) balance = 0;
        if (balance < 0.01) balance = 0;

        const thisEmi = principalPart + interest;
        rows.push({ month: i, dueDate, rate: currentRate, emi: thisEmi, principal: principalPart, interest, prepay: prepayAmt, topup: topupAmt, balance });
        if (balance <= 0) break;
      }
      return rows;
    }

    function calcPaidMonths(startDate, today) {
      const startDay = startDate.getDate();
      const diffMonths = (today.getFullYear() - startDate.getFullYear()) * 12 + (today.getMonth() - startDate.getMonth());
      return today.getDate() >= startDay ? diffMonths + 1 : diffMonths;
    }

    function computeEventImpacts(principal, annualRate, years, startDate, prepays, rates, topups, fixedEmi, rateMode) {
      const timeline = [];
      prepays.forEach((p, i) => timeline.push({ type: 'prepay', idx: i, date: new Date(p.date + 'T00:00:00') }));
      topups.forEach((t, i) => timeline.push({ type: 'topup', idx: i, date: new Date(t.date + 'T00:00:00') }));
      rates.forEach((r, i) => timeline.push({ type: 'rate', idx: i, date: new Date(r.date + 'T00:00:00') }));
      timeline.sort((a, b) => a.date - b.date);

      const baseSchedule = buildSchedule(principal, annualRate, years, startDate, [], [], [], fixedEmi, rateMode);
      function schedStats(s) {
        return {
          interest: s.reduce((sum, r) => sum + r.interest, 0),
          emis: s.length,
          lastDate: s.length > 0 ? s[s.length - 1].dueDate : startDate,
        };
      }

      const cumPrepays = [], cumRates = [], cumTopups = [];
      const stepResults = [{ prepays: [], rates: [], topups: [], stats: schedStats(baseSchedule) }];

      for (const event of timeline) {
        if (event.type === 'prepay') cumPrepays.push(prepays[event.idx]);
        else if (event.type === 'topup') cumTopups.push(topups[event.idx]);
        else cumRates.push(rates[event.idx]);
        const sched = buildSchedule(principal, annualRate, years, startDate, [...cumPrepays], [...cumRates], [...cumTopups], fixedEmi, rateMode);
        stepResults.push({ stats: schedStats(sched) });
      }

      const impacts = { prepay: [], topup: [], rate: [] };
      for (let step = 1; step < stepResults.length; step++) {
        const event = timeline[step - 1];
        const prev = stepResults[step - 1].stats;
        const curr = stepResults[step].stats;
        impacts[event.type][event.idx] = {
          marginal: { interestSaved: prev.interest - curr.interest, emiReduced: prev.emis - curr.emis },
          cumulative: { interestSaved: stepResults[0].stats.interest - curr.interest, emiReduced: stepResults[0].stats.emis - curr.emis, lastDate: curr.lastDate },
        };
      }
      return impacts;
    }

    function renderEventsSummary(validEvents, impacts) {
      const container = document.getElementById('eventsSummary');
      const tbody = document.getElementById('eventsSummaryBody');

      if (validEvents.length === 0) {
        container.style.display = 'none';
        return;
      }

      const rows = [];
      let pi = 0, ri = 0, ti = 0;
      validEvents.forEach(ev => {
        if (ev.type === 'prepay' && impacts.prepay[pi]) {
          rows.push({ ...ev, impact: impacts.prepay[pi] });
          pi++;
        } else if (ev.type === 'topup' && impacts.topup[ti]) {
          rows.push({ ...ev, impact: impacts.topup[ti] });
          ti++;
        } else if (ev.type === 'rate' && impacts.rate[ri]) {
          rows.push({ ...ev, impact: impacts.rate[ri] });
          ri++;
        }
      });

      rows.sort((a, b) => new Date(b.date) - new Date(a.date));

      tbody.innerHTML = rows.map(r => {
        const isPrepay = r.type === 'prepay';
        const isTopup = r.type === 'topup';
        let detail, label;
        if (isTopup) {
          const endTxt = r.endDate ? ' · to ' + formatDate(new Date(r.endDate + 'T00:00:00')) : ' · till loan end';
          detail = formatMoney(r.value) + ' / month' + endTxt;
          label = 'Monthly Top-up';
        } else if (isPrepay) {
          detail = formatMoney(r.value);
          label = 'Prepayment';
        } else {
          detail = r.value + '%';
          label = 'Rate Change';
        }
        const m = r.impact.marginal;
        const c = r.impact.cumulative;

        const perEvent = [];
        if (m.interestSaved !== 0) {
          const cls = m.interestSaved > 0 ? 'saved' : 'cost';
          const sym = m.interestSaved > 0 ? '↓' : '↑';
          perEvent.push('<span class="' + cls + '">' + sym + ' ' + formatMoney(Math.abs(m.interestSaved)) + '</span>');
        }
        if (m.emiReduced !== 0) {
          const cls = m.emiReduced > 0 ? 'saved' : 'cost';
          const sym = m.emiReduced > 0 ? '↓' : '↑';
          perEvent.push('<span class="' + cls + '">' + sym + ' ' + Math.abs(m.emiReduced) + ' EMI</span>');
        }

        const cumulative = [];
        if (c.interestSaved !== 0) {
          const cls = c.interestSaved > 0 ? 'saved' : 'cost';
          const sym = c.interestSaved > 0 ? '↓' : '↑';
          cumulative.push('<span class="' + cls + '">' + sym + ' ' + formatMoney(Math.abs(c.interestSaved)) + '</span>');
        }
        if (c.emiReduced !== 0) {
          const cls = c.emiReduced > 0 ? 'saved' : 'cost';
          const sym = c.emiReduced > 0 ? '↓' : '↑';
          cumulative.push('<span class="' + cls + '">' + sym + ' ' + Math.abs(c.emiReduced) + ' EMI</span>');
        }
        return '<tr>' +
          '<td style="font-weight:600">' + label + '</td>' +
          '<td>' + formatDate(new Date(r.date + 'T00:00:00')) + '</td>' +
          '<td>' + detail + '</td>' +
          '<td>' + (perEvent.join(' · ') || '—') + '</td>' +
          '<td>' + (cumulative.length ? cumulative.join(' · ') : '—') + '</td>' +
          '<td>' + formatDate(c.lastDate) + '</td>' +
        '</tr>';
      }).join('');

      container.style.display = 'block';
    }

    function saveToStorage() {
      rebuildEvents();
      const data = {
        amount: amountInput.value,
        rate: rateInput.value,
        years: yearsInput.value,
        startDate: startDateInput.value,
        fixedEmi: fixedEmiInput.value,
        rateMode: rateModeInput.value,
        events: events.filter(e => e.date && e.value > 0)
      };
      localStorage.setItem('loanCalc', JSON.stringify(data));
    }

    function runCalculation() {
      errorDiv.textContent = '';
      lastRun = null;
      const principal = parseFloat(amountInput.value);
      const annualRate = parseFloat(rateInput.value);
      const years = parseFloat(yearsInput.value);
      const startDateVal = startDateInput.value;

      if (!principal || principal <= 0) {
        errorDiv.textContent = 'Please enter a valid loan amount.';
        return;
      }
      if (!window.VMFinance.validRate(rateInput.value)) {
        errorDiv.textContent = 'Please enter a valid interest rate.';
        return;
      }
      if (!years || years <= 0) {
        errorDiv.textContent = 'Please enter a valid loan term.';
        return;
      }
      if (!startDateVal) {
        errorDiv.textContent = 'Please select a start date.';
        return;
      }

      const startDate = new Date(startDateVal + 'T00:00:00');
      const today = new Date();
      const paidMonths = Math.min(Math.max(0, calcPaidMonths(startDate, today)), years * 12);

      const calculatedEmi = calculateEMI(principal, annualRate, years);
      const fixedEmi = parseFloat(fixedEmiInput.value);

      if (fixedEmiInput.value && (isNaN(fixedEmi) || fixedEmi < calculatedEmi)) {
        errorDiv.textContent = 'Fixed EMI must be greater than or equal to ' + formatMoney(calculatedEmi) + '.';
        return;
      }

      const emi = fixedEmi > calculatedEmi ? fixedEmi : calculatedEmi;
      const rateMode = rateModeInput.value === 'tenure' ? 'tenure' : 'emi';

      const validEvents = events.filter(e => e.date && e.value > 0);
      const validPrepayments = validEvents.filter(e => e.type === 'prepay').map(e => ({ date: e.date, amount: e.value }));
      const validTopups = validEvents.filter(e => e.type === 'topup').map(e => ({ date: e.date, endDate: e.endDate, amount: e.value }));
      const validRates = validEvents.filter(e => e.type === 'rate').map(e => ({ date: e.date, rate: e.value }));

      const data = buildSchedule(principal, annualRate, years, startDate, validPrepayments, validRates, validTopups, fixedEmi, rateMode);

      const totalInterest = data.reduce((sum, r) => sum + r.interest, 0);
      const totalEmi = data.reduce((sum, r) => sum + r.emi, 0);
      const totalExtras = data.reduce((sum, r) => sum + r.prepay + r.topup, 0);
      const totalPayment = totalEmi + totalExtras;

      // With "keep tenure" a rate change moves the EMI, so show the one being paid now.
      let emiNow = emi;
      if (data.length) {
        const idx = Math.min(paidMonths, data.length - 1);
        emiNow = data[idx].emi;
        // The final row is usually a part-payment; show the full EMI still in force.
        if (idx === data.length - 1 && idx > 0 && data[idx].emi < data[idx - 1].emi - 0.01) {
          emiNow = data[idx - 1].emi;
        }
      }
      monthlyEl.textContent = formatMoney(emiNow);
      totalEl.textContent = formatMoney(totalPayment);
      interestEl.textContent = formatMoney(totalInterest);

      resultsDiv.classList.add('show');

      renderSchedule(data, paidMonths, validPrepayments.length > 0, validRates.length > 0, validTopups.length > 0, principal);
      scheduleSection.classList.add('show');

      const baseSchedule = buildSchedule(principal, annualRate, years, startDate, [], [], [], fixedEmi, rateMode);
      const originalEnd = baseSchedule.length > 0 ? baseSchedule[baseSchedule.length - 1].dueDate : startDate;
      document.getElementById('originalEndDate').textContent = formatDate(originalEnd);

      const hasAnyEvents = validPrepayments.length > 0 || validRates.length > 0 || validTopups.length > 0;

      const baseInterest = baseSchedule.reduce((s, r) => s + r.interest, 0);
      const emisSaved = Math.max(0, baseSchedule.length - data.length);
      const amountSaved = Math.max(0, baseInterest - totalInterest);
      const savingsCard = document.getElementById('savingsCard');
      if (hasAnyEvents && (emisSaved > 0 || amountSaved > 1)) {
        document.getElementById('savedEmis').textContent = emisSaved;
        document.getElementById('savedAmount').textContent = formatMoney0(amountSaved);
        document.getElementById('savedDuration').textContent = formatMonths(emisSaved);
        savingsCard.style.display = '';
      } else {
        savingsCard.style.display = 'none';
      }

      if (hasAnyEvents) {
        const impacts = computeEventImpacts(principal, annualRate, years, startDate, validPrepayments, validRates, validTopups, fixedEmi, rateMode);
        renderEventsSummary(validEvents, impacts);
      } else {
        document.getElementById('eventsSummary').style.display = 'none';
      }

      renderPlanCompare(baseSchedule, baseInterest, data, totalInterest, totalPayment, principal, hasAnyEvents);
      renderInsights(data, paidMonths, principal, totalInterest);
      renderBoost(data, paidMonths, principal, annualRate, years, startDate, validPrepayments, validRates, validTopups, fixedEmi, totalInterest, rateMode);

      lastRun = {
        tool: 'home-loan',
        inputs: {
          principal,
          annualRate,
          years,
          startDate: startDateVal,
          fixedEmi: Number.isFinite(fixedEmi) ? fixedEmi : 0,
          rateMode,
          prepayments: validPrepayments,
          rateChanges: validRates,
          topups: validTopups
        },
        outputs: {
          monthlyEmi: emiNow,
          totalInterest,
          totalPayment,
          months: data.length,
          payoffDate: data.length ? formatDate(data[data.length - 1].dueDate) : startDateVal
        }
      };
    }

    function renderSchedule(rows, paidMonths, hasPrepay, hasRateChanges, hasTopup, principal) {
      let emiPaid = 0, interestPaid = 0;
      let prevRate = rows.length > 0 ? rows[0].rate : null;

      scheduleBody.innerHTML = rows.map((r, idx) => {
        const isPaid = idx < paidMonths;
        const isCurrent = idx === paidMonths;
        const hasPrepayThis = r.prepay > 0;
        const hasTopupThis = r.topup > 0;
        const rateChanged = r.rate !== prevRate;
        if (rateChanged) prevRate = r.rate;
        if (isPaid) {
          emiPaid += r.emi;
          interestPaid += r.interest;
        }
        let cls = isPaid ? 'paid' : isCurrent ? 'active' : '';
        if (hasPrepayThis) cls = (cls ? cls + ' ' : '') + 'prepay';
        if (hasTopupThis) cls = (cls ? cls + ' ' : '') + 'topup';
        if (rateChanged && idx > 0) cls = (cls ? cls + ' ' : '') + 'rate-change';
        return `
        <tr class="${cls}">
          <td>${r.month}</td>
          <td>${formatDate(r.dueDate)}</td>
          <td>${r.rate}%</td>
          <td>${formatMoney(r.emi)}</td>
          <td>${formatMoney(r.principal)}</td>
          <td>${formatMoney(r.interest)}</td>
          <td>${hasPrepayThis ? formatMoney(r.prepay) : '-'}</td>
          <td>${hasTopupThis ? formatMoney(r.topup) : '-'}</td>
          <td>${formatMoney(r.balance)}</td>
        </tr>`;
      }).join('');

      // Nothing has been paid yet, so the whole principal is still outstanding.
      const currentBalance = paidMonths <= 0
        ? principal
        : (paidMonths >= rows.length ? 0 : rows[paidMonths - 1].balance);

      const totalPrepayInPaid = rows.slice(0, paidMonths).reduce((s, r) => s + r.prepay, 0);
      const totalTopupInPaid = rows.slice(0, paidMonths).reduce((s, r) => s + r.topup, 0);
      const principalPaid = principal - currentBalance - totalPrepayInPaid - totalTopupInPaid;
      const totalPrincipalPaid = principalPaid + totalPrepayInPaid + totalTopupInPaid;

      const extras = (hasPrepay ? ' with prepayments' : '') + (hasTopup ? ' with monthly top-ups' : '') + (hasRateChanges ? ' with rate changes' : '');
      scheduleCount.textContent = rows.length + ' months' + extras;
      document.getElementById('sumEmisPaid').textContent = paidMonths;
      document.getElementById('sumTotalEmi').textContent = formatMoney(emiPaid);
      document.getElementById('sumPrincipalPaid').textContent = formatMoney(principalPaid);
      document.getElementById('sumInterestPaid').textContent = formatMoney(interestPaid);
      document.getElementById('sumPrepayments').textContent = formatMoney(totalPrepayInPaid);
      document.getElementById('sumTopups').textContent = formatMoney(totalTopupInPaid);
      document.getElementById('sumTotalPrincipalPaid').textContent = formatMoney(totalPrincipalPaid);
      const repaidPct = principal > 0 ? Math.min(100, (totalPrincipalPaid / principal) * 100) : 0;
      document.getElementById('progressFill').style.width = repaidPct.toFixed(1) + '%';
      document.getElementById('progressPct').textContent = Math.round(repaidPct) + '% repaid';
      document.getElementById('progressAmt').textContent = formatMoney0(totalPrincipalPaid) + ' of ' + formatMoney0(principal);
      sumLeft.textContent = formatMoney(currentBalance);
      const emisLeft = Math.max(0, rows.length - paidMonths);
      const interestLeft = rows.slice(paidMonths).reduce((s, r) => s + r.interest, 0);
      sumEmisLeft.textContent = emisLeft > 0 ? emisLeft + ' (' + formatMonths(emisLeft) + ')' : '0';
      document.getElementById('sumInterestLeft').textContent = formatMoney(interestLeft);
      const lastEmiDate = rows.length > 0 ? rows[rows.length - 1].dueDate : null;
      document.getElementById('sumLastEmiDate').textContent = lastEmiDate ? formatDate(lastEmiDate) : '—';
    }

    function monthsBetween(a, b) {
      return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
    }

    function deltaMoney(diff, fmt) {
      if (Math.abs(diff) < 0.005) return '<span class="cmp-none">—</span>';
      const cls = diff < 0 ? 'saved' : 'cost';
      const arrow = diff < 0 ? '↓' : '↑';
      return '<span class="' + cls + '">' + arrow + ' ' + (fmt || formatMoney0)(Math.abs(diff)) + '</span>';
    }

    function deltaMonths(diff) {
      if (diff === 0) return '<span class="cmp-none">—</span>';
      const cls = diff < 0 ? 'saved' : 'cost';
      const arrow = diff < 0 ? '↓' : '↑';
      return '<span class="' + cls + '">' + arrow + ' ' + Math.abs(diff) + (Math.abs(diff) === 1 ? ' EMI' : ' EMIs') + '</span>';
    }

    function deltaDuration(diff) {
      if (diff === 0) return '<span class="cmp-none">—</span>';
      const cls = diff < 0 ? 'saved' : 'cost';
      const arrow = diff < 0 ? '↓' : '↑';
      return '<span class="' + cls + '">' + arrow + ' ' + formatMonths(Math.abs(diff)) + '</span>';
    }

    function renderPlanCompare(baseRows, baseInterest, rows, totalInterest, totalPayment, principal, show) {
      const container = document.getElementById('planCompare');
      const tbody = document.getElementById('planCompareBody');
      if (!show || baseRows.length === 0 || rows.length === 0) {
        container.style.display = 'none';
        return;
      }

      const baseEmi = baseRows[0].emi;
      const planEmi = rows[0].emi;
      // With "keep tenure" a rate change moves the EMI, so show the range and compare
      // the EMI in force at the end (last row may be a partial final payment).
      const planEmiValues = [...new Set(rows.map(r => Math.round(r.emi * 100) / 100))];
      const planEmiFinal = Math.max(...rows.slice(-2).map(r => r.emi));
      const planEmiLabel = planEmiValues.length > 1
        ? formatMoney(Math.min(...planEmiValues)) + ' → ' + formatMoney(Math.max(...planEmiValues))
        : formatMoney(planEmi);
      const baseMonths = baseRows.length;
      const planMonths = rows.length;
      const baseLast = baseRows[baseRows.length - 1].dueDate;
      const planLast = rows[rows.length - 1].dueDate;
      const basePaid = baseRows.reduce((s, r) => s + r.emi + r.prepay + r.topup, 0);
      const planPaid = totalPayment;
      // Interest per rupee borrowed must divide by the amount borrowed, not by the
      // principal components in the schedule (those exclude prepayments/top-ups).
      const baseRatio = baseInterest / Math.max(1, principal);
      const planRatio = totalInterest / Math.max(1, principal);

      const emiDiff = planEmiFinal - baseEmi;
      const costRows = [
        { label: 'Monthly EMI', base: formatMoney(baseEmi), plan: planEmiLabel, change: deltaMoney(emiDiff) },
        { label: 'Number of EMIs', base: baseMonths + ' (' + formatMonths(baseMonths) + ')', plan: planMonths + ' (' + formatMonths(planMonths) + ')', change: deltaMonths(planMonths - baseMonths) },
        { label: 'Final EMI date', base: formatDate(baseLast), plan: formatDate(planLast), change: deltaDuration(monthsBetween(planLast, baseLast) * -1) },
        { label: 'Total interest', base: formatMoney0(baseInterest), plan: formatMoney0(totalInterest), change: deltaMoney(totalInterest - baseInterest) },
        { label: 'Total payment', base: formatMoney0(basePaid), plan: formatMoney0(planPaid), change: deltaMoney(planPaid - basePaid) },
        { label: 'Interest per ' + currencySymbol + '1 borrowed', base: formatMoney(baseRatio), plan: formatMoney(planRatio), change: deltaMoney(planRatio - baseRatio, formatMoney) },
      ];

      tbody.innerHTML = costRows.map(r =>
        '<tr><td>' + r.label + '</td><td>' + r.base + '</td><td>' + r.plan + '</td><td>' + r.change + '</td></tr>'
      ).join('');
      container.style.display = '';
    }

    function renderInsights(rows, paidMonths, principal, totalInterest) {
      if (!rows.length) return;
      const ratio = principal > 0 ? totalInterest / principal : 0;
      document.getElementById('factRatioLabel').textContent = 'Interest per ' + currencySymbol + '1 borrowed';
      document.getElementById('factRatio').textContent = formatMoney(ratio);
      document.getElementById('factRatioSub').textContent = 'Total interest = ' + Math.round(ratio * 100) + '% of the amount borrowed';

      const idx = Math.min(Math.max(0, paidMonths), rows.length - 1);
      const next = rows[idx];

      const principalShare = next.emi > 0 ? (next.principal / next.emi) * 100 : 0;
      document.getElementById('factNextEmi').textContent = Math.round(principalShare) + '% principal';
      document.getElementById('factNextEmiSub').textContent =
        formatMoney0(next.principal) + ' principal + ' + formatMoney0(next.interest) + ' interest';

      document.getElementById('factOutflow').textContent = formatMoney0(next.emi + next.topup) + ' /month';
      document.getElementById('factOutflowSub').textContent = next.topup > 0
        ? 'EMI ' + formatMoney0(next.emi) + ' + top-up ' + formatMoney0(next.topup)
        : 'EMI only · no top-up running';

      const days = Math.max(1, rows.length * 30.4375);
      document.getElementById('factDaily').textContent = formatMoney0(totalInterest / days) + ' /day';
      document.getElementById('factDailySub').textContent = 'Interest averaged over ' + formatMonths(rows.length);
    }

    function renderBoost(rows, paidMonths, principal, annualRate, years, startDate, prepays, rates, topups, fixedEmi, totalInterest, rateMode) {
      const card = document.getElementById('factBoostCard');
      const remaining = rows.length - paidMonths;
      if (remaining <= 0) {
        card.style.display = 'none';
        return;
      }
      card.style.display = '';

      const extra = 1000;
      const nextDate = rows[Math.min(paidMonths, rows.length - 1)].dueDate;
      const boosted = buildSchedule(
        principal, annualRate, years, startDate,
        prepays, rates,
        [...topups, { date: ymd(nextDate), amount: extra }],
        fixedEmi,
        rateMode
      );
      const boostedInterest = boosted.reduce((s, r) => s + r.interest, 0);
      const interestSaved = Math.max(0, totalInterest - boostedInterest);
      const earlier = Math.max(0, rows.length - boosted.length);

      document.getElementById('factBoostLabel').textContent = 'What if you added ' + formatMoney0(extra) + '/month';
      document.getElementById('factBoost').textContent = interestSaved > 0 ? formatMoney0(interestSaved) + ' saved' : 'No change';
      document.getElementById('factBoostSub').textContent = earlier > 0
        ? 'Loan ends ' + earlier + (earlier === 1 ? ' EMI' : ' EMIs') + ' sooner (' + formatMonths(earlier) + ')'
        : 'Interest saved over the remaining term';

      card.style.display = '';
    }

    calculateBtn.addEventListener('click', runCalculation);

    rateModeInput.addEventListener('change', () => {
      if (scheduleSection.classList.contains('show')) runCalculation();
    });

    if (window.VMCalcShare) {
      window.VMCalcShare.attachSave({
        buttonId: 'saveBtn',
        statusId: 'planStatus',
        calculate: () => { rebuildEvents(); runCalculation(); },
        saveLocal: saveToStorage,
        showSaved,
        getRun: () => lastRun,
        savedMessage: 'Saved to your dashboard.'
      });
    } else {
      saveBtn.addEventListener('click', () => {
        rebuildEvents();
        saveToStorage();
        showSaved();
      });
    }

    function loadFromStorage() {
      const raw = localStorage.getItem('loanCalc');
      if (!raw) return false;
      try {
        const data = JSON.parse(raw);
        if (data.amount) amountInput.value = data.amount;
        if (data.rate) rateInput.value = data.rate;
        if (data.years) yearsInput.value = data.years;
        if (data.startDate) startDateInput.value = data.startDate;
        if (data.fixedEmi) fixedEmiInput.value = data.fixedEmi;
        if (data.rateMode) rateModeInput.value = data.rateMode === 'tenure' ? 'tenure' : 'emi';
        if (data.events && data.events.length) {
          eventList.innerHTML = '';
          events = [];
          data.events.forEach(e => createEventEntry(e.type || 'prepay', e.date, e.value, e.endDate));
        } else if (data.prepayments && data.prepayments.length) {
          eventList.innerHTML = '';
          events = [];
          data.prepayments.forEach(p => createEventEntry('prepay', p.date, p.amount));
          if (data.rateChanges && data.rateChanges.length) {
            data.rateChanges.forEach(r => createEventEntry('rate', r.date, r.rate));
          }
        }
        return true;
      } catch(e) {
        return false;
      }
    }

    if (!loadFromStorage()) {
      startDateInput.value = '2024-04-05';
    }

    // Restore the last result on refresh: recalculate straight from the saved
    // (or default) values so the schedule and summaries are always on screen.
    if (amountInput.value && rateInput.value && yearsInput.value && startDateInput.value) {
      runCalculation();
    }

    document.getElementById('downloadPdf').addEventListener('click', () => {
      const existing = document.querySelector('.print-only');
      if (existing) existing.remove();

      const wrap = document.querySelector('.schedule-wrap');
      wrap.style.maxHeight = 'none';
      wrap.style.overflow = 'visible';

      const printContainer = document.getElementById('scheduleSection').cloneNode(true);
      printContainer.classList.add('print-only');

      const formSummary = document.createElement('div');
      formSummary.style.cssText = 'padding:0 0 16px 0;font-family:sans-serif;font-size:13px;color:#333';
      let eventsHtml = '';
      const validEvts = events.filter(e => e.date && e.value > 0);
      if (validEvts.length) {
        const prepayEvts = validEvts.filter(e => e.type === 'prepay');
        const topupEvts = validEvts.filter(e => e.type === 'topup');
        const rateEvts = validEvts.filter(e => e.type === 'rate');
        if (prepayEvts.length) {
          eventsHtml += '<div style="margin-top:6px"><strong>Prepayments:</strong> ' +
            prepayEvts.map(e => formatDate(new Date(e.date + 'T00:00:00')) + ' - ' + formatMoney(e.value)).join(' | ') + '</div>';
        }
        if (topupEvts.length) {
          eventsHtml += '<div style="margin-top:6px"><strong>Monthly Top-ups:</strong> ' +
            topupEvts.map(e => formatMoney(e.value) + '/month from ' + formatDate(new Date(e.date + 'T00:00:00')) + (e.endDate ? ' to ' + formatDate(new Date(e.endDate + 'T00:00:00')) : ' till loan end')).join(' | ') + '</div>';
        }
        if (rateEvts.length) {
          eventsHtml += '<div style="margin-top:6px"><strong>Rate Changes:</strong> ' +
            rateEvts.map(e => formatDate(new Date(e.date + 'T00:00:00')) + ' - ' + e.value + '%').join(' | ') +
            ' <em>(' + (rateModeInput.value === 'tenure' ? 'tenure kept, EMI recalculated' : 'EMI kept, tenure adjusted') + ')</em></div>';
        }
      }
      formSummary.innerHTML = `
        <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:12px">
          <div><strong>Loan Amount:</strong> ${formatMoney(parseFloat(amountInput.value))}</div>
          <div><strong>Rate:</strong> ${rateInput.value}%</div>
          <div><strong>Term:</strong> ${yearsInput.value} yrs</div>
          <div><strong>Start Date:</strong> ${formatDate(new Date(startDateInput.value + 'T00:00:00'))}</div>
          <div><strong>EMI:</strong> ${monthlyEl.textContent}</div>
        </div>
        ${eventsHtml}
      `;
      printContainer.prepend(formSummary);

      document.body.appendChild(printContainer);

      setTimeout(() => {
        window.print();
        document.body.removeChild(printContainer);
        wrap.style.maxHeight = '';
        wrap.style.overflow = '';
      }, 100);
    });
