// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a live-token view, a per-protocol detail view and a model sandbox
// that re-ranks the board under constants the reader chooses. No network: every number it
// shows comes from data.js, and every farm plan is derived in this file from the same
// category, chain, TVL and age rules lib/model.ts uses for board.json.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board-table');
  if (!DATA || !app) return;

  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var sandbox = {};
  var MODEL_KEYS = ['base_multiple', 'growth_weight', 'growth_floor', 'growth_cap', 'maturity_floor', 'maturity_range', 'reach_per_chain'];
  MODEL_KEYS.forEach(function (k) { sandbox[k] = DATA.model[k]; });

  var usdShort = function (n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  };
  var fmtPct = function (n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  };
  var fmtAge = function (days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  };
  var esc = function (s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };

  // The model's arithmetic, exactly as lib/model.ts scores it: TVL times the base multiple,
  // scaled by clamped growth, by maturity over the listing age, and by reach over extra chains.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var extra = Math.min(Math.max(row.chains.length - 1, 0), model.reach_max_extra_chains);
    var reach = 1 + model.reach_per_chain * extra;
    return Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growthMult * maturity * reach));
  }

  // The farm plan, derived the same way lib/model.ts derives it for board.json: category,
  // chains, TVL and age decide the action, the capital, the hold and every cost and time.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and borrow a small amount against it, so the position shows both sides.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('yield aggregator') >= 0 || c.indexOf('yield') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s main strategy on " + chain + ' and leave the yield compounding.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + " through " + name + "'s own route and use it in one app there.";
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('farm') >= 0) return 'Deposit $' + capital + ' into ' + name + "'s main farm on " + chain + ' and keep the position open.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function weeklyFor(p, chain) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Adjust the position once: repay a little, top it up, or borrow a small amount and repay it.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('farm') >= 0) return 'Swap a small amount through ' + p.name + "'s main pool on " + chain + ' so the position records a trade.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis') >= 0) return 'Open and close one small hedge on ' + p.name + ' so the account records a trade.';
    if (c.indexOf('prediction') >= 0) return 'Place one small market position on ' + p.name + ' each week.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('yield') >= 0) return "Claim the vault's yield, or add a small amount to the same vault, once a week.";
    if (c.indexOf('rwa') >= 0 || c.indexOf('stable') >= 0) return 'Mint a small amount more through ' + p.name + ' on ' + chain + ' once a week.';
    return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyFor(p, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // State in the hash, so a board, a filter and a detail are all one link.
  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  function catOf(r) { return r.category || 'Other'; }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && catOf(r) !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function compareNullable(a, b, dir) {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    if (a < b) return -dir;
    if (a > b) return dir;
    return 0;
  }
  function sortedRows(list) {
    var key = state.sort;
    var dir = state.dir;
    return list.slice().sort(function (a, b) {
      var c = 0;
      if (key === 'name') c = a.name.toLowerCase() < b.name.toLowerCase() ? -dir : a.name.toLowerCase() > b.name.toLowerCase() ? dir : 0;
      else if (key === 'tvl') c = a.tvl_usd < b.tvl_usd ? -dir : a.tvl_usd > b.tvl_usd ? dir : 0;
      else if (key === 'growth') c = compareNullable(a.change_7d, b.change_7d, dir);
      else if (key === 'age') c = compareNullable(a.age_days, b.age_days, dir);
      else if (key === 'rank') c = a.rank < b.rank ? -dir : a.rank > b.rank ? dir : 0;
      else c = a.implied_value_usd < b.implied_value_usd ? -dir : a.implied_value_usd > b.implied_value_usd ? dir : 0;
      if (c !== 0) return c;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function rowHtml(r, maxImplied) {
    var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
    var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
    var chains = r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') : 'an unnamed chain';
    var watch = r.on_watchlist ? '<span class="watch">watchlist</span>' : '';
    var width = Math.max(3, Math.round((r.implied_value_usd / maxImplied) * 100));
    return '<tr data-slug="' + esc(r.slug) + '" data-selected="' + (state.selected === r.slug) + '" tabindex="0">'
      + '<td class="num">' + r.rank + '</td>'
      + '<td class="namecell"><b>' + esc(r.name) + '</b><span class="sub">' + esc(catOf(r)) + ' on ' + esc(chains) + '</span>' + watch + '</td>'
      + '<td class="num">' + usdShort(r.tvl_usd) + '</td>'
      + '<td class="num ' + growthClass + '">' + growth + '</td>'
      + '<td class="num">' + fmtAge(r.age_days) + '</td>'
      + '<td><span class="implied"><span class="bar" aria-hidden="true"><i style="width:' + width + '%"></i></span><span class="num">' + usdShort(r.implied_value_usd) + '</span></span></td>'
      + '<td><span class="tag">no token</span></td>'
      + '</tr>';
  }

  function renderBoard() {
    var body = document.getElementById('board-body');
    var empty = document.getElementById('board-empty');
    var list = sortedRows(filteredRows());
    var maxImplied = list.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
    body.innerHTML = list.map(function (r) { return rowHtml(r, maxImplied); }).join('');
    empty.hidden = list.length > 0;
    document.getElementById('board-table').style.display = list.length > 0 ? '' : 'none';
    document.getElementById('count').textContent = list.length + ' rows shown';
    document.querySelectorAll('#board-table th button').forEach(function (btn) {
      var key = btn.getAttribute('data-sort');
      var arrow = btn.querySelector('.arrow');
      if (arrow) arrow.remove();
      if (state.sort === key) {
        var mark = document.createElement('span');
        mark.className = 'arrow';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = state.dir < 0 ? ' ↓' : ' ↑';
        btn.appendChild(mark);
      }
    });
  }

  function renderLive() {
    var body = document.getElementById('live-body');
    body.innerHTML = DATA.live.map(function (r) {
      var chains = r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain';
      return '<tr>'
        + '<td class="num">live</td>'
        + '<td class="namecell"><b>' + esc(r.name) + '</b><span class="sub">' + esc(catOf(r)) + ' on ' + esc(chains) + '</span></td>'
        + '<td class="num">' + usdShort(r.tvl_usd) + '</td>'
        + '<td class="num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>'
        + '<td class="num">' + usdShort(r.mcap_usd) + '</td>'
        + '<td><span class="tag live">already trades</span></td>'
        + '</tr>';
    }).join('');
    document.getElementById('count').textContent = DATA.live.length + ' live-token protocols';
  }

  function formulaText(m) {
    return 'implied = round( tvl_usd x ' + m.base_multiple + ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.reach_per_chain + ' x min(chains - 1, ' + m.reach_max_extra_chains + ')) )';
  }

  var SANDBOX_FIELDS = [
    { key: 'base_multiple', label: 'Base multiple', min: 0.05, max: 0.5, step: 0.01 },
    { key: 'growth_weight', label: 'Growth weight', min: 0, max: 1, step: 0.05 },
    { key: 'growth_floor', label: 'Growth floor, %', min: -60, max: 0, step: 5 },
    { key: 'growth_cap', label: 'Growth cap, %', min: 0, max: 200, step: 10 },
    { key: 'maturity_floor', label: 'Maturity floor', min: 0, max: 1, step: 0.05 },
    { key: 'maturity_range', label: 'Maturity range', min: 0, max: 1, step: 0.05 },
    { key: 'reach_per_chain', label: 'Reach per extra chain', min: 0, max: 0.1, step: 0.01 }
  ];
  function renderSandbox() {
    var grid = document.getElementById('sandbox-grid');
    if (!grid.dataset.built) {
      grid.innerHTML = SANDBOX_FIELDS.map(function (f) {
        return '<div class="sandbox-field"><label for="sb-' + f.key + '">' + f.label + ' <output id="sb-' + f.key + '-out">' + sandbox[f.key] + '</output></label>'
          + '<input type="range" id="sb-' + f.key + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + sandbox[f.key] + '"></div>';
      }).join('');
      grid.dataset.built = '1';
      SANDBOX_FIELDS.forEach(function (f) {
        document.getElementById('sb-' + f.key).addEventListener('input', function (e) {
          sandbox[f.key] = Number(e.target.value);
          document.getElementById('sb-' + f.key + '-out').textContent = String(sandbox[f.key]);
          renderSandboxTop();
        });
      });
    }
    document.getElementById('sandbox-formula').textContent = formulaText(Object.assign({}, DATA.model, sandbox));
    renderSandboxTop();
  }
  function renderSandboxTop() {
    var model = Object.assign({}, DATA.model, sandbox);
    var scored = DATA.rows.map(function (r) { return { row: r, value: impliedOf(r, model) }; });
    scored.sort(function (a, b) { return b.value - a.value || (a.row.slug < b.row.slug ? -1 : 1); });
    var top = scored.slice(0, 5);
    var shippedTop10 = DATA.rows.slice(0, 10).map(function (r) { return r.slug; });
    var sandboxTop10 = new Set(scored.slice(0, 10).map(function (s) { return s.row.slug; }));
    var movedOut = shippedTop10.filter(function (s) { return !sandboxTop10.has(s); }).length;
    document.getElementById('sandbox-top').innerHTML = top.map(function (s, i) {
      return '<li><b>' + esc(s.row.name) + '</b> <span class="num">' + usdShort(s.value) + '</span> <span class="delta">shipped #' + s.row.rank + '</span></li>';
    }).join('');
    document.getElementById('sandbox-moved').textContent = movedOut === 0
      ? 'The shipped top 10 is unchanged under your model.'
      : movedOut + ' of the shipped top 10 ' + (movedOut === 1 ? 'falls' : 'fall') + ' out of the top 10 under your model.';
  }

  var dialog = document.getElementById('detail');
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var recomputed = impliedOf(row, DATA.model);
    var steps = farmSteps(row);
    var stepsHtml = steps.map(function (s) {
      var at = s.indexOf(' Cost: ');
      var action = at >= 0 ? s.slice(0, at) : s;
      var tail = at >= 0 ? s.slice(at + 1) : '';
      return '<li><b>' + esc(action) + '</b><span class="cost">' + esc(tail) + '</span></li>';
    }).join('');
    var chains = row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain';
    document.getElementById('detail-body').innerHTML =
      '<div class="detail-head"><div><span class="rankline">RANK ' + row.rank + ' OF ' + DATA.board_size + (row.on_watchlist ? ' · WATCHLIST' : '') + '</span>'
      + '<h2 id="detail-title">' + esc(row.name) + '</h2>'
      + '<p class="sub">' + esc(catOf(row)) + ' on ' + esc(chains) + '</p></div>'
      + '<button type="button" class="close" id="detail-close" aria-label="Close details">Close</button></div>'
      + '<section class="detail-section"><h3>Implied value</h3><div class="equation">'
      + '<div><span>TVL</span><b>' + usdShort(row.tvl_usd) + '</b></div>'
      + '<div><span>Seven-day growth</span><b>' + fmtPct(row.change_7d) + '</b></div>'
      + '<div><span>Age with no token</span><b>' + fmtAge(row.age_days) + '</b></div>'
      + '<div><span>Chains</span><b>' + row.chains.length + '</b></div>'
      + '<div><span>Growth multiplier</span><b>' + row.growth_multiplier + '</b></div>'
      + '<div><span>Maturity multiplier</span><b>' + row.maturity_multiplier + '</b></div>'
      + '<div><span>Reach multiplier</span><b>' + row.reach_multiplier + '</b></div>'
      + '<div><span>Implied value</span><b>' + usdShort(row.implied_value_usd) + '</b></div>'
      + '</div><p class="sub" style="margin-top:12px">Model ' + esc(DATA.model_version) + ': the page recomputes this row as ' + usdShort(recomputed)
      + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.')
      + ' This is an estimate, not a price.</p></section>'
      + '<section class="detail-section"><h3>Farm plan</h3><ol class="steps">' + stepsHtml + '</ol></section>';
    document.getElementById('detail-close').addEventListener('click', function () { dialog.close(); });
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
    renderBoard();
  }
  dialog.addEventListener('close', function () {
    if (state.selected) { state.selected = null; writeHash(); renderBoard(); }
  });

  function render() {
    document.getElementById('tab-pre').setAttribute('aria-pressed', state.tab === 'pre-token' ? 'true' : 'false');
    document.getElementById('tab-live').setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
    document.getElementById('board-panel').hidden = state.tab !== 'pre-token';
    document.getElementById('live-panel').hidden = state.tab !== 'live';
    if (state.tab === 'pre-token') renderBoard();
    else renderLive();
    if (state.selected && state.tab === 'pre-token' && !dialog.open) openDetail(state.selected);
  }

  function syncControls() {
    document.getElementById('q').value = state.q;
    document.getElementById('category').value = state.category;
    document.getElementById('chain').value = state.chain;
  }

  function fillSelects() {
    var categories = Array.from(new Set(DATA.rows.map(catOf))).sort();
    var category = document.getElementById('category');
    categories.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c; opt.textContent = c;
      if (c === state.category) opt.selected = true;
      category.appendChild(opt);
    });
    var chains = Array.from(new Set(DATA.rows.reduce(function (all, r) { return all.concat(r.chains || []); }, []))).sort();
    var chain = document.getElementById('chain');
    chains.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c; opt.textContent = c;
      if (c === state.chain) opt.selected = true;
      chain.appendChild(opt);
    });
  }

  // Static facts, once.
  document.getElementById('meta-date').textContent = 'Snapshot ' + DATA.as_of;
  document.getElementById('meta-model').textContent = DATA.model_version + ' model';
  document.getElementById('stat-watchlist').textContent = DATA.watchlist_size + ' / ' + DATA.watchlist_size;
  document.getElementById('stat-rows').textContent = String(DATA.board_size);
  document.getElementById('stat-early').textContent = String(DATA.early_size);
  document.getElementById('stat-live').textContent = String(DATA.live_size);
  document.getElementById('model-formula').textContent = formulaText(DATA.model);

  var q = document.getElementById('q');
  q.value = state.q;
  q.addEventListener('input', function () { state.q = q.value; writeHash(); renderBoard(); });
  document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; writeHash(); renderBoard(); });
  document.getElementById('chain').addEventListener('change', function (e) { state.chain = e.target.value; writeHash(); renderBoard(); });
  document.getElementById('tab-pre').addEventListener('click', function () { state.tab = 'pre-token'; writeHash(); render(); });
  document.getElementById('tab-live').addEventListener('click', function () { state.tab = 'live'; writeHash(); render(); });
  document.getElementById('clear-filters').addEventListener('click', function () {
    state.q = ''; state.category = 'all'; state.chain = 'all';
    q.value = '';
    document.getElementById('category').value = 'all';
    document.getElementById('chain').value = 'all';
    writeHash(); renderBoard();
  });
  document.querySelectorAll('#board-table th button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'name' || key === 'rank') ? 1 : -1; }
      renderBoard();
    });
  });
  document.getElementById('board-body').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.getAttribute('data-slug'));
  });
  document.getElementById('board-body').addEventListener('keydown', function (e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('tr[data-slug]')) {
      e.preventDefault();
      openDetail(e.target.closest('tr[data-slug]').getAttribute('data-slug'));
    }
  });
  document.getElementById('sandbox-reset').addEventListener('click', function () {
    MODEL_KEYS.forEach(function (k) {
      sandbox[k] = DATA.model[k];
      var input = document.getElementById('sb-' + k);
      if (input) input.value = String(sandbox[k]);
      var out = document.getElementById('sb-' + k + '-out');
      if (out) out.textContent = String(sandbox[k]);
    });
    document.getElementById('sandbox-formula').textContent = formulaText(Object.assign({}, DATA.model, sandbox));
    renderSandboxTop();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
  window.addEventListener('hashchange', function () {
    readHash();
    syncControls();
    render();
  });

  readHash();
  fillSelects();
  render();
  renderSandbox();
})();
