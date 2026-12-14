/* ==========================================================
   万星日报 · 每期打分 1~10（2026-11-27 重建）
   ---------------------------------------------------------
   分数越高 = 你越满意这一期推送的内容；越高分的主题，以后越优先推送。
   存储：localStorage（本机），配了 GitHub 令牌后自动同步到私有仓，
        电脑重置/换设备后填回令牌即可恢复，评分也会被每日选品读取。
   令牌只由用户粘贴、只进浏览器 localStorage，代码里不含任何凭据。
   ========================================================== */
(function (root) {
  'use strict';
  var LS = 'daily10k:ratings';
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var syncing = null;

  function loadAll() {
    try {
      var d = JSON.parse(localStorage.getItem(LS) || '{}');
      var out = {};
      Object.keys(d || {}).forEach(function (k) {
        var v = Number(d[k]);
        if (DATE_RE.test(k) && v >= 0 && v <= 10) out[k] = v;
      });
      return out;
    } catch (e) { return {}; }
  }

  function saveAll(obj) {
    try { localStorage.setItem(LS, JSON.stringify(obj)); } catch (e) { /* 隐私模式降级 */ }
  }

  function get(date) { return Number(loadAll()[date] || 0); }

  function set(date, v) {
    if (!DATE_RE.test(date)) return;
    var all = loadAll();
    if (v > 0) all[date] = Math.max(1, Math.min(10, Math.round(v)));
    else delete all[date];
    saveAll(all);
    emitSync();
    document.dispatchEvent(new CustomEvent('rating:changed', { detail: { date: date, value: all[date] || 0 } }));
  }

  /* ---------- 云同步 ----------
     写到 daily10k 仓库自己的 web/data/ratings.json（不是私有仓）：
     每日选品脚本就在这个仓里跑，只有放这里它才读得到你的偏好。
     复用收藏的同一个 GitHub 令牌（生成令牌时把 daily10k 仓库也勾上即可）。
     ⚠️ 这个文件在公开仓，只存「日期→分数」，不含任何隐私内容。 */
  function token() {
    var CF = root.CloudFavorites;
    return CF && CF.hasToken ? CF.getToken() : '';
  }

  function headers(tok) {
    var h = { 'Accept': 'application/vnd.github+json' };
    if (tok) h['Authorization'] = 'Bearer ' + tok;
    return h;
  }

  function apiUrl() {
    return {
      url: 'https://api.github.com/repos/kuangketongxue/daily10k/contents/web/data/ratings.json',
      branch: 'main',
    };
  }

  function b64encode(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }
  function b64decode(b) {
    return decodeURIComponent(escape(atob(String(b || '').replace(/\n/g, ''))));
  }

  /* 2026-12-14：把 HTTP 状态码带进异常，界面才能说人话。
     原来所有失败都变成一句「HTTP 401（联网后可再同步）」——401 是令牌失效，
     跟网络无关，照那句提示怎么等都等不好。 */
  function httpError(r) {
    var e = new Error('HTTP ' + r.status);
    e.status = r.status;
    return e;
  }

  // 拉取云端评分并合并（云端没有的本地项保留）
  function pull() {
    var tok = token();
    if (!tok) return Promise.resolve(loadAll());
    var u = apiUrl();
    return fetch(u.url + '?ref=' + encodeURIComponent(u.branch), { headers: headers(tok), cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) return null;
        if (!r.ok) throw httpError(r);
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.content) return loadAll();
        var remote = {};
        try { remote = JSON.parse(b64decode(j.content)) || {}; } catch (e) { remote = {}; }
        var merged = Object.assign({}, remote, loadAll()); // 本地优先（本机最新）
        saveAll(merged);
        return merged;
      });
  }

  // 推送本地评分（整体覆盖，评分是小数据、无并发编辑场景）
  function push() {
    var tok = token();
    if (!tok) return Promise.resolve(false);
    var u = apiUrl();
    var body = loadAll();
    return fetch(u.url + '?ref=' + encodeURIComponent(u.branch), { headers: headers(tok), cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cur) {
        /* 2026-12-04 修：先合并云端再写回。原来直接用本机内容整体覆盖 ——
           电脑重置后本机只有刚点的那一条，一写就把历史评分全抹掉。 */
        var remote = {};
        try { if (cur && cur.content) remote = JSON.parse(b64decode(cur.content)) || {}; } catch (e) { remote = {}; }
        var merged = Object.assign({}, remote, body);   // 本机优先，但不丢云端历史
        var payload = {
          message: 'update daily10k ratings', 
          content: b64encode(JSON.stringify(merged, null, 2)),
          branch: u.branch,
        };
        if (cur && cur.sha) payload.sha = cur.sha;
        return fetch(u.url, {
          method: 'PUT',
          headers: Object.assign({ 'Content-Type': 'application/json' }, headers(tok)),
          body: JSON.stringify(payload),
        });
      })
      .then(function (r) {
        if (!r.ok) throw httpError(r);
        return true;
      });
  }

  /* 2026-12-07：同步状态广播 —— 让界面能显示「真的同步了没有」。
     原来无令牌时静默返回 false，界面文字却写死「已同步到仓库」，等于假报。 */
  function emitState(phase, message, auth) {
    try {
      document.dispatchEvent(new CustomEvent('ratings:state',
        { detail: { phase: phase, message: message || '', auth: !!auth } }));
    } catch (e) { /* 无 document 环境降级 */ }
  }

  /* 状态码 → 人话。401/403 都是令牌问题，跟网络无关，要去收藏页换令牌。 */
  function syncFailMessage(e) {
    var s = e && e.status;
    if (s === 401) return { text: '同步令牌已失效，去收藏页重新粘贴一次令牌', auth: true };
    if (s === 403) return { text: '令牌没有这个仓库的写权限，去收藏页换一个能写 contents 的令牌', auth: true };
    if (s === 409) return { text: '仓库刚被别的设备改过，再点一次分数就会重试', auth: false };
    if (s === 404) return { text: '仓库里找不到评分文件，去收藏页确认令牌选对了仓库', auth: true };
    return { text: '同步失败：' + (e && e.message ? e.message : '未知错误'), auth: false };
  }

  function sync() {
    if (syncing) return syncing;
    if (!token()) { emitState('no-token', '未配置同步令牌：分数只在本机，配好后自动同步'); return Promise.resolve(false); }
    emitState('syncing', '正在同步…');
    syncing = push().then(
      function () { syncing = null; emitState('synced', '已同步到仓库'); return true; },
      function (e) {
        syncing = null;
        var f = syncFailMessage(e);
        emitState('error', '⚠️ ' + f.text, f.auth);
        return false;
      }
    );
    return syncing;
  }

  var syncTimer = null;
  function emitSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { sync(); }, 600); // 连点只同步最后一次
  }

  /* ---------- UI：1~10 按钮 ---------- */
  function mount(container, date) {
    if (!container || !date) return;
    var cur = get(date);
    var box = document.createElement('div');
    box.className = 'rate-box';
    var label = document.createElement('span');
    label.className = 'rate-label';
    label.textContent = '这期值得';
    box.appendChild(label);

    var stars = document.createElement('span');
    stars.className = 'rate-stars';
    for (var i = 1; i <= 10; i++) {
      (function (n) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'rate-btn' + (n <= cur ? ' is-on' : '');
        b.dataset.v = String(n);
        b.textContent = String(n);
        b.setAttribute('aria-label', '给这期打 ' + n + ' 分');
        b.setAttribute('aria-pressed', n <= cur ? 'true' : 'false');
        b.addEventListener('click', function () {
          var next = get(date) === n ? 0 : n; // 再点同分 = 取消
          set(date, next);
          box.querySelectorAll('.rate-btn').forEach(function (x) {
            var v = Number(x.dataset.v);
            x.classList.toggle('is-on', v <= next);
            x.setAttribute('aria-pressed', v <= next ? 'true' : 'false');
          });
          pts.textContent = next ? next + ' / 10' : '未评分';
          hint.hidden = !next;
        });
        stars.appendChild(b);
      })(i);
    }
    box.appendChild(stars);

    var pts = document.createElement('span');
    pts.className = 'rate-points';
    pts.textContent = cur ? cur + ' / 10' : '未评分';
    box.appendChild(pts);
    container.appendChild(box);

    var hint = document.createElement('p');
    hint.className = 'rate-hint';
    /* 2026-12-07：文案按真实令牌状态给，不再写死「已同步」。
       有令牌：改分后 0.6 秒自动推送（set→emitSync→sync），同步结果由 ratings:state 回报。
       无令牌：只存本机，明确引导去配令牌。 */
    function hintText() {
      if (!token()) return '分数已存本机。<a href="favorites.html">配一次同步令牌</a>后，以后每次打分都会自动同步到仓库（只存日期和分数）。';
      return '分越高，以后越优先推送这类内容；有令牌时打分后自动同步（只存日期和分数）。';
    }
    hint.innerHTML = hintText();
    hint.hidden = !cur;
    container.appendChild(hint);

    /* 同步状态实时回显：正在同步 / 已同步 / 失败 / 无令牌 */
    document.addEventListener('ratings:state', function (ev) {
      if (!container.isConnected) return;
      var d = ev && ev.detail;
      if (!d) return;
      if (d.phase === 'synced') { hint.innerHTML = '✓ 已同步到仓库'; hint.hidden = false; }
      else if (d.phase === 'syncing') { hint.innerHTML = '正在同步…'; hint.hidden = false; }
      else if (d.phase === 'error') {
        hint.innerHTML = d.auth
          ? (d.message || '同步失败') + '（分数仍存在本机，<a href="favorites.html">去改令牌</a>）'
          : '⚠️ ' + (d.message || '同步失败') + '（分数仍存在本机，联网后可再同步）';
        hint.hidden = false;
      }
    });

    /* 2026-12-04：进页面先拉一次云端，把换设备/重置前的评分显示出来。
       原来只读本机 → 重置后显示「未评分」，再点一下就按本机覆盖云端。 */
    if (token()) {
      pull().then(function () {
        var v = get(date);
        if (v === cur) return;
        cur = v;
        box.querySelectorAll('.rate-btn').forEach(function (x) {
          var n2 = Number(x.dataset.v);
          x.classList.toggle('is-on', n2 <= v);
          x.setAttribute('aria-pressed', n2 <= v ? 'true' : 'false');
        });
        pts.textContent = v ? v + ' / 10' : '未评分';
        hint.hidden = !v;
      }).catch(function (e) {
        /* 2026-12-14：进页面拉云端就 401/403，说明令牌已废——先告诉人，
           别等打完分再甩一句看不懂的失败。 */
        var s = e && e.status;
        if (s === 401 || s === 403 || s === 404) {
          var f = syncFailMessage(e);
          hint.innerHTML = '⚠️ ' + f.text + '（分数仍存在本机，<a href="favorites.html">去改令牌</a>）';
          hint.hidden = false;
        }
      });
    }
  }

  root.D10Ratings = { get: get, set: set, all: loadAll, pull: pull, sync: sync, mount: mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
