#!/usr/bin/env node
/*
 * 由資料檔產生網站的靜態部分（取代舊的 build_ep_pages.py）：
 *   data/landmarks_core.json    首頁先載入：座標、國家、出現集數
 *   data/landmarks_detail.json  地球出來後才載入：金句、說明、圖片（順序與 core 相同）
 *   ep/{集數}.html、ep/index.html、country/{國碼}.html、sitemap.xml
 *   index.html 的簡介數字
 *
 * 靜態頁有真正的內容，搜尋引擎讀得到；網址帶 #globe（站內「複製連結」給的）會直接轉到地球上的那一集。
 * 國家的分法直接用網頁的 js/globe/data.js，兩邊數字才會一致。
 *
 *   node scripts/build_site.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const UTE = require('../js/globe/data.js');

const ROOT = path.resolve(__dirname, '..');
const SITE = 'https://deromanx.github.io/unlock-the-earth/';
const FALLBACK_IMAGE = `${SITE}assets/banner-2400.jpg`;
const PLATFORMS = [
  ['Apple Podcasts', 'https://podcasts.apple.com/tw/podcast/id1476564589'],
  ['Spotify', 'https://open.spotify.com/show/0KAH1lIkmtgoe4kPEGed4a'],
  ['YouTube', 'https://www.youtube.com/@unlocktheearthpodcast'],
  ['Instagram', 'https://www.instagram.com/unlock.the.earth.podcast/'],
];
const esc = UTE.escHtml;
const read = f => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
let written = 0;
function write(f, text) {
  const p = path.join(ROOT, f);
  if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === text) return;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  written++;
}

const episodes = read('data/episodes.json');
const landmarks = read('data/landmarks_global.json');
const media = read('data/episode_media.json');

// ── 網頁資料：核心＋細節 ──────────────────────────────
const round = v => Math.round(v * 1e4) / 1e4;   // 小數 4 位約 11 公尺，地球上看不出差別
write('data/landmarks_core.json', JSON.stringify(landmarks.map(l => ({
  name: l.name, name_en: l.name_en || undefined, lat: round(l.lat), lon: round(l.lon),
  country: l.country, region: l.region, eps: l.appearances.map(a => a.ep),
}))));
write('data/landmarks_detail.json', JSON.stringify(landmarks.map(l =>
  [l.image || 0, ...l.appearances.map(a => [a.quote || '', a.context || ''])])));

// ── 靜態頁 ────────────────────────────────────────────
const ix = UTE.buildIndex(episodes, landmarks);
const countries = [...ix.countries.values()].filter(c => c.a2)
  .sort((a, b) => b.eps.size - a.eps.size || b.landmarks.length - a.landmarks.length);
const countryFile = c => `country/${c.a2.toLowerCase()}.html`;
const jsonLd = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const isoDuration = s => `PT${Math.floor(s / 3600)}H${Math.floor(s % 3600 / 60)}M${s % 60}S`;
const clock = s => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}`) + `:${String(s % 60).padStart(2, '0')}`;
const thumb = ep => `../assets/covers/${ep.episode}.jpg`;
const epItem = ep => `<li><a class="row" href="../ep/${ep.episode}.html"><img src="${thumb(ep)}" alt="" width="56" height="56" loading="lazy"><span><b>Ep.${ep.episode}</b> <time datetime="${esc(ep.pubDate)}">${esc(ep.pubDate)}</time><br>${esc(ep.title)}</span></a></li>`;

function page({ file, title, desc, image, type = 'website', globe, ld, body }) {
  const url = SITE + file.replace(/index\.html$/, '');
  write(file, `<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)} — 解鎖地球</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<link rel="icon" type="image/png" href="../assets/favicon-48.png">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="解鎖地球">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image || FALLBACK_IMAGE)}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary_large_image">
<script>if (location.hash === '#globe') location.replace('../${globe}');</script>
<link rel="stylesheet" href="../css/page.css?v=1">
${jsonLd(ld)}
</head>
<body>
<header class="site"><a href="../"><img src="../assets/logo-192.webp" alt="" width="40" height="40">解鎖地球</a><nav><a href="../ep/">所有集數</a></nav></header>
<main>
${body}
</main>
<footer><p>在其他平台收聽《解鎖地球》</p><p>${PLATFORMS.map(([n, u]) => `<a href="${u}">${n}</a>`).join(' · ')}</p></footer>
</body>
</html>
`);
}

const series = { '@type': 'PodcastSeries', name: '解鎖地球：旅行、歷史、文化', url: SITE, webFeed: 'https://feed.firstory.me/rss/user/cjzryn64q34i607580oyblh1u' };

for (const ep of ix.mainEps) {
  const n = ep.episode;
  const lms = ix.lmByEp.get(n) || [];
  const cs = [...new Set(lms.map(l => l.countryKey).filter(Boolean))].map(k => ix.countries.get(k));
  let desc = '《解鎖地球》Podcast：旅行、歷史、文化。';
  if (lms.length) {
    desc = `跟著這集走過 ${lms.length} 個地方：${lms.slice(0, 5).map(l => l.name).join('、')}${lms.length > 5 ? '…' : ''}`;
    if (cs.length) desc += `（${cs.slice(0, 4).map(c => c.key).join('、')}）`;
  }
  const m = media[n] || {};
  const near = [ix.epMeta.get(n + 1), ix.epMeta.get(n - 1)].filter(Boolean);
  page({
    file: `ep/${n}.html`, title: `Ep.${n} ${ep.title}`, desc, image: ep.image, type: 'article', globe: `?ep=${n}`,
    ld: {
      '@context': 'https://schema.org', '@type': 'PodcastEpisode', name: ep.title, episodeNumber: n, datePublished: ep.pubDate,
      url: `${SITE}ep/${n}.html`, description: desc, image: ep.image, partOfSeries: series,
      ...(ep.duration ? { timeRequired: isoDuration(ep.duration) } : {}),
      ...(m.a ? { associatedMedia: { '@type': 'MediaObject', contentUrl: m.a, encodingFormat: 'audio/mpeg' } } : {}),
    },
    body: `<article>
<p class="kicker">Ep.${n} · <time datetime="${esc(ep.pubDate)}">${esc(ep.pubDate)}</time>${ep.duration ? ` · ${UTE.formatDuration(ep.duration)}` : ''}</p>
<h1>${esc(ep.title)}</h1>
<p class="cta"><a class="btn" href="../?ep=${n}">在 3D 地球上看這集</a>${ep.link ? ` <a class="btn ghost" href="${esc(ep.link)}">在 Firstory 開啟</a>` : ''}</p>
${m.a ? `<audio controls preload="none" src="${esc(m.a)}"></audio>` : ''}
${ep.image ? `<img class="cover" src="${esc(ep.image)}" alt="Ep.${n} 封面" loading="lazy">` : ''}
${cs.length ? `<p class="chips">${cs.map(c => c.a2 ? `<a href="../${countryFile(c)}">${esc(c.key)}</a>` : `<span>${esc(c.key)}</span>`).join('')}</p>` : ''}
${m.c ? `<h2>段落時間軸</h2>\n<ol class="chapters">${m.c.map(([s, t]) => `<li><time>${clock(s)}</time> ${esc(t)}</li>`).join('')}</ol>` : ''}
${lms.length ? `<h2>這集去了 ${lms.length} 個地方</h2>\n<ul class="places">${lms.map(l => {
      const a = l.appearances.find(x => x.ep === n) || {};
      return `<li><h3>${esc(l.name)}${l.name_en && l.name_en !== l.name ? ` <small>${esc(l.name_en)}</small>` : ''}</h3>${a.context ? `<p>${esc(a.context)}</p>` : ''}${a.quote && a.quote !== a.context ? `<blockquote>「${esc(a.quote)}」</blockquote>` : ''}</li>`;
    }).join('\n')}</ul>` : ''}
${near.length ? `<h2>前後集</h2>\n<ul class="list">${near.map(epItem).join('')}</ul>` : ''}
</article>`,
  });
}

for (const c of countries) {
  const eps = [...c.eps].map(n => ix.epMeta.get(n)).sort((a, b) => b.episode - a.episode);
  const desc = `《解鎖地球》談${c.key}的 ${eps.length} 集節目與 ${c.landmarks.length} 個地點：${c.landmarks.slice(0, 6).map(l => l.name).join('、')}${c.landmarks.length > 6 ? '…' : ''}`;
  page({
    file: countryFile(c), title: `${c.key} Podcast：${eps.length} 集旅行、歷史與文化故事`, desc, image: eps[0].image, globe: `?country=${encodeURIComponent(c.key)}`,
    ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: `解鎖地球：${c.key}`, url: SITE + countryFile(c), description: desc, about: { '@type': 'Country', name: c.key }, isPartOf: series },
    body: `<p class="kicker">國家專頁 · ${esc(c.region || '')}</p>
<h1>${esc(c.key)}</h1>
<p>節目有 ${eps.length} 集談到${esc(c.key)}，提過 ${c.landmarks.length} 個地點。</p>
<p class="cta"><a class="btn" href="../?country=${encodeURIComponent(c.key)}">在 3D 地球上看${esc(c.key)}</a></p>
<h2>相關集數</h2>
<ul class="list">${eps.map(epItem).join('\n')}</ul>
<h2>節目提過的地點</h2>
<p class="chips">${c.landmarks.map(l => `<span>${esc(l.name)}</span>`).join('')}</p>`,
  });
}
// 國家改名或地標移走後，不留下沒人更新的舊頁
const keep = new Set(countries.map(c => path.basename(countryFile(c))));
for (const f of fs.readdirSync(path.join(ROOT, 'country'))) if (f.endsWith('.html') && !keep.has(f)) fs.unlinkSync(path.join(ROOT, 'country', f));

page({
  file: 'ep/index.html', title: `所有集數（${ix.mainEps.length} 集）`, globe: '',
  desc: `《解鎖地球》Podcast 全部 ${ix.mainEps.length} 集節目，去過 ${countries.length} 個國家。`,
  ld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: '解鎖地球所有集數', url: `${SITE}ep/`, isPartOf: series },
  body: `<h1>所有集數</h1>
<p>${ix.mainEps.length} 集節目、${countries.length} 個國家、${landmarks.length.toLocaleString('en-US')} 個地標。</p>
<p class="cta"><a class="btn" href="../">打開 3D 地球</a></p>
<h2>依國家找</h2>
<p class="chips">${countries.map(c => `<a href="../${countryFile(c)}">${esc(c.key)} <small>${c.eps.size}</small></a>`).join('')}</p>
<h2>由新到舊</h2>
<ul class="list">${ix.mainEps.map(epItem).join('\n')}</ul>`,
});

const latest = ix.mainEps[0].pubDate;
const urls = [['', latest], ['ep/', latest], ...ix.mainEps.map(e => [`ep/${e.episode}.html`, e.pubDate]), ...countries.map(c => [countryFile(c), null])];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d]) => `<url><loc>${SITE}${u}</loc>${d ? `<lastmod>${d}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);

// 首頁簡介的數字（百位、十位無條件捨去，不必每集都改）
const about = `轉動地球，探索《解鎖地球》每一集去過的地方：${(Math.floor(landmarks.length / 100) * 100).toLocaleString('en-US')} 多個地標、${Math.floor(countries.length / 10) * 10} 多個國家。`;
const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
write('index.html', index.replace(/(<meta (?:property="og:description"|name="description") content=")[^"]*(">)/g, (_, a, b) => a + about + b));

console.log(`網站靜態頁：${ix.mainEps.length} 集、${countries.length} 國，更新 ${written} 個檔案`);
