#!/usr/bin/env node
/*
 * 煙霧測試：jsdom＋假的 Globe，不開瀏覽器，走一遍主要互動。只驗邏輯，不驗畫面。
 *   npm i --prefix /tmp/ute-test jsdom && NODE_PATH=/tmp/ute-test/node_modules node scripts/tests/smoke.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = path.resolve(__dirname, '../..');
const BASE = 'https://deromanx.github.io/unlock-the-earth/';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function fakeGlobe(calls) {
  const vec = { set() {}, setRGB() {}, setScalar() {} };
  const special = {
    controls: () => ({ addEventListener() {} }), lights: () => [], scene: () => ({ traverse() {}, add() {} }),
    renderer: () => ({ setPixelRatio() {}, getPixelRatio: () => 1 }), camera: () => ({ fov: 50 }), getGlobeRadius: () => 100,
    globeMaterial: () => ({ color: vec, emissive: vec, map: null }),
  };
  let pov = { lat: 0, lng: 0, altitude: 2 };
  const g = new Proxy({}, { get: (_, k) => special[k] || ((...a) => {
    if (k === 'pointOfView') { if (!a.length) return pov; pov = { ...pov, ...a[0] }; return g; }
    if (k === 'globeOffset' && !a.length) return [0, 0];
    calls[k] = a[0];
    if (k === 'onGlobeReady') setTimeout(a[0], 5);
    return g;
  }) });
  return g;
}

async function open(query = '', { store = {}, failFirstCdn = false } = {}) {
  const errors = [], calls = {}, libs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/not implemented|Could not parse CSS/i.test(e.message)) errors.push(e.detail?.stack || e.message); });
  vc.on('error', (...a) => errors.push(a.map(x => x?.stack || x).join(' ')));
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/<script src="(js\/[^?"]+)[^"]*"><\/script>/g, (_, f) => `<script>${fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/<\/script/g, '<\\/script')}</script>`)
    .replace(/<link rel="(stylesheet|preload)"[^>]*>/g, '');
  const dom = new JSDOM(html, {
    url: BASE + query, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
      w.matchMedia = q => ({ matches: /reduced-motion/.test(q) });
      w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (t, k) => k in t ? t[k] : () => ({ addColorStop() {}, data: [], width: 1 }), set: (t, k, v) => (t[k] = v, true) });
      w.fetch = async u => {
        const f = path.join(ROOT, new URL(u, BASE).pathname.replace('/unlock-the-earth/', ''));
        return { ok: fs.existsSync(f), status: 404, json: async () => JSON.parse(fs.readFileSync(f, 'utf8')) };
      };
      w.Globe = function () { return fakeGlobe(calls); };
      w.HTMLMediaElement.prototype.play = function () { this._on = true; this.dispatchEvent(new w.Event('play')); return Promise.resolve(); };
      w.HTMLMediaElement.prototype.pause = function () { this._on = false; this.dispatchEvent(new w.Event('pause')); };
      w.HTMLMediaElement.prototype.load = () => {};
      Object.defineProperty(w.HTMLMediaElement.prototype, 'paused', { get() { return !this._on; } });
      const append = w.HTMLHeadElement.prototype.appendChild;
      w.HTMLHeadElement.prototype.appendChild = function (el) {
        if (el.tagName !== 'SCRIPT') return append.call(this, el);
        libs.push(el);
        setTimeout(() => failFirstCdn && libs.length === 1 ? el.onerror(new Error('cdn')) : el.onload(), 1);
        return el;
      };
    },
  });
  const w = dom.window, $ = s => w.document.querySelector(s);
  // 等地球就緒、細節資料載完；有深層連結就等到面板打開（固定等幾秒在電腦忙的時候會誤判）
  const ready = () => !$('body').classList.contains('globe-pending') && $('#loading').classList.contains('done') && w.eval('!!media')
    && (!/^\?(ep|lm|country)=/.test(query) || $('#detail').classList.contains('open'));
  for (let i = 0; i < 200 && !ready(); i++) await sleep(50);
  assert(ready(), `10 秒內沒有就緒：${query}`);
  return { w, $, errors, calls, libs, click: s => { const e = $(s); assert(e, `找不到 ${s}`); e.click(); }, close: () => w.close() };
}

const tests = {
  async '首頁載入、統計數字、細節資料'() {
    const t = await open();
    assert(!t.$('body').classList.contains('globe-pending'));
    assert.equal(Number(t.$('#hs-lms').textContent.replace(/,/g, '')), JSON.parse(fs.readFileSync(ROOT + '/data/landmarks_global.json')).length);
    const pts = t.calls.particlesData.flatMap(s => s.items);
    assert(pts.length > 1500 && pts.every(p => Number.isFinite(p.lat) && Number.isFinite(p.lon)));
    assert(t.w.eval('landmarks.every(l => l.appearances.every(a => typeof a.quote === "string"))'));
    return t;
  },
  async '集數 → 地標 → 上一頁／下一頁'() {
    const t = await open();
    const len = t.w.history.length;
    t.click('.ep-card[data-ep="295"]');
    assert.equal(t.w.location.search, '?ep=295');
    t.click('.lm-row');
    assert(t.w.location.search.startsWith('?lm='));
    assert.equal(t.w.history.length, len + 2);
    const name = t.$('.d-title').textContent;
    t.w.history.back(); await sleep(80);
    assert.equal(t.w.location.search, '?ep=295');
    assert(t.$('.d-kicker').textContent.includes('Ep.295'));
    t.w.history.back(); await sleep(80);
    assert(!t.$('#detail').classList.contains('open'));
    t.w.history.go(2); await sleep(80);
    assert.equal(t.$('.d-title').textContent, name);
    assert.equal(t.w.history.length, len + 2, '還原畫面時不該再新增紀錄');
    return t;
  },
  async '深層連結：集數、地標、國家'() {
    for (const [q, text] of [['?ep=99', '印度工作三年'], ['?country=%E6%97%A5%E6%9C%AC', '日本'], ['?lm=' + encodeURIComponent('富士山'), '富士山']]) {
      const t = await open(q);
      assert(t.$('.d-title')?.textContent.includes(text), q);
      assert.deepEqual(t.errors, []);
      t.close();
    }
  },
  async '別人的足跡連結不覆蓋自己的，惡意參數不會變成 HTML'() {
    const own = '["JP","TW"]';
    let t = await open('?visited=FR,DE', { store: { 'ute-visited': own } });
    assert.equal(t.w.localStorage.getItem('ute-visited'), own);
    assert(t.$('#detail .d-title').textContent.includes('這位旅人'));
    t.click('[data-close-visited]');
    assert.equal(t.w.localStorage.getItem('ute-visited'), own);
    assert.equal(t.$('#btn-visited').dataset.count, '2');
    t.close();
    t = await open('?visited=FR,DE', { store: { 'ute-visited': own } });
    t.click('[data-act="v-save"]');
    assert.deepEqual(JSON.parse(t.w.localStorage.getItem('ute-visited')).sort(), ['DE', 'FR', 'JP', 'TW']);
    t.close();
    t = await open('?visited=' + encodeURIComponent('FR,"><img src=x id=xss>'));
    assert.equal(t.$('#xss'), null);
    return t;
  },
  async '播放器：播放、時間軸、暫停、關閉'() {
    const t = await open();
    t.click('.ep-card[data-ep="295"]');
    t.click('#detail [data-act="play"]'); await sleep(20);
    assert(t.$('body').classList.contains('has-player'));
    assert(t.$('#detail [data-act="play"]').textContent.includes('暫停'));
    assert(t.w.eval('player.audio.src').startsWith('https://m.cdn.firstory.me/'));
    assert.equal(t.w.document.querySelectorAll('.chapters button').length, 13);
    t.click('.chapters li:nth-child(3) button'); await sleep(20);
    t.click('#pl-toggle');
    assert(t.$('#detail [data-act="play"]').textContent.includes('收聽'));
    t.click('#pl-close');
    assert(!t.$('body').classList.contains('has-player'));
    return t;
  },
  async '搜尋直接列出國家與地標、篩選狀態'() {
    const t = await open();
    t.$('#search').value = '韓國';
    t.$('#search').dispatchEvent(new t.w.Event('input')); await sleep(200);
    assert.equal(t.$('.search-hits [data-act="country"]').dataset.c, '南韓');
    t.click('.search-hits [data-act="country"]');
    assert(t.$('.d-title').textContent.includes('南韓'));
    t.click('#region-pills [data-region="歐洲"]');
    assert.equal(t.$('#region-pills [data-region="歐洲"]').getAttribute('aria-pressed'), 'true');
    return t;
  },
  async '第一個 CDN 失敗會換第二個'() {
    const t = await open('', { failFirstCdn: true });
    assert.equal(t.libs.length, 2);
    assert(!t.$('#loading').classList.contains('fatal'));
    return t;
  },
};
tests['對話框焦點、導覽、時間線、隨機、足跡、主題'] = async () => {
  const t = await open();
  const key = k => t.w.document.body.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: k, bubbles: true }));
  t.$('#btn-stats').focus(); t.click('#btn-stats');
  assert(t.$('#topbar').inert && !t.$('#stats-modal').inert);
  key('Escape');
  assert(!t.$('#topbar').inert);
  assert.equal(t.w.document.activeElement.id, 'btn-stats');
  t.click('.ep-card[data-ep="295"]');
  t.click('#detail [data-act="story"]'); await sleep(50);
  assert(t.$('body').classList.contains('story-mode'));
  t.click('#story-listen'); await sleep(20);
  assert(t.$('#story-listen').textContent.includes('暫停'));
  t.w.history.back(); await sleep(80);
  assert(!t.$('body').classList.contains('story-mode'));
  t.click('#btn-timeline'); t.w.eval('setTimeline(timeline.max)');
  assert.equal(Number(t.$('#tl-lms').textContent.replace(/,/g, '')), t.w.eval('landmarks.length'));
  t.click('#tl-exit');
  t.click('#btn-visited'); t.w.eval("onCountryClick(countryFeatures.find(f => f.a2 === 'JP'))");
  assert.equal(t.w.localStorage.getItem('ute-visited'), '["JP"]');
  t.click('#btn-visited');
  t.click('#btn-mosaic'); t.click('.mz');
  for (let i = 0; i < 3; i++) t.click('#btn-theme');
  const len = t.w.history.length;
  t.click('#btn-random'); await sleep(1400);
  assert(t.$('#detail').classList.contains('open'));
  assert(t.w.history.length <= len + 1);
  return t;
};

(async () => {
  let failed = 0;
  // 可只跑其中一份：smoke.js 1/3（分三份同時跑比較快）
  const [part, of] = (process.argv[2] || '1/1').split('/').map(Number);
  for (const [name, fn] of Object.entries(tests).filter((_, i) => i % of === part - 1)) {
    try {
      const t = await fn();
      if (t) { assert.deepEqual(t.errors, []); t.close(); }
      console.log('✓', name);
    } catch (e) { failed++; console.log('✗', name, '\n ', e.stack.split('\n').slice(0, 7).join('\n  ')); }
  }
  console.log(failed ? `${failed} 項失敗` : '全部通過');
  process.exit(failed ? 1 : 0);
})();
