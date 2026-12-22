'use strict';

// 站內播放器：邊轉地球邊聽。音檔直接用 RSS 裡的網址（Firstory 照常計算下載數），網址與時間軸在 data/episode_media.json。
// 和 app.js 共用全域狀態（ix、media、loadDetail…），由 app.js 的 bindEvents() 啟動；播到哪裡存在本機，下次接著聽。

const player = { ep: null, audio: null, savedAt: 0, seeking: false };
const PLAYER_RATES = [1, 1.25, 1.5, 2];

const clockText = s => {
  s = Math.max(0, Math.floor(s || 0));
  const mm = String(Math.floor(s % 3600 / 60)), ss = String(s % 60).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};
const isPlaying = epNum => player.ep === epNum && !!player.audio && !player.audio.paused;
const playLabel = epNum => isPlaying(epNum) ? '❚❚ 暫停' : '▶ 收聽';

function readPositions() {
  try {
    const p = JSON.parse(readStore('ute-positions') || '{}');
    return p && typeof p === 'object' ? p : {};
  } catch (e) { return {}; }
}
function savePosition(done = false) {
  if (!player.ep) return;
  const all = readPositions();
  const t = Math.floor(player.audio.currentTime);
  if (done) delete all[player.ep];
  else if (t > 0) all[player.ep] = t;
  writeStore('ute-positions', JSON.stringify(all));
}

// 段落時間軸：節目說明有寫的集數才有，點了從那一段開始播
function chaptersHtml(epNum) {
  const cs = media?.[epNum]?.c;
  if (!cs) return '';
  return `<h3 class="d-section">段落時間軸</h3>
    <ol class="chapters">${cs.map(([t, title]) =>
      `<li><button data-act="seek" data-ep="${epNum}" data-t="${t}"><time>${clockText(t)}</time><span>${escHtml(title)}</span></button></li>`).join('')}</ol>
    <p class="d-more">音檔可能插入廣告，實際時間會差幾十秒</p>`;
}

function togglePlay(epNum) {
  if (isPlaying(epNum)) player.audio.pause();
  else playEpisode(epNum);
}

async function playEpisode(epNum, at = null) {
  if (!media) await loadDetail();
  const src = media?.[epNum]?.a;
  const ep = ix.epMeta.get(epNum);
  if (!src || !ep) return toast('音檔暫時載不到，請從 Firstory 收聽');
  const a = player.audio;

  if (player.ep !== epNum) {
    if (player.ep) savePosition();
    player.ep = epNum;
    const start = at ?? readPositions()[epNum] ?? 0;
    const rate = a.playbackRate;
    a.src = src;
    a.playbackRate = a.defaultPlaybackRate = rate;   // 換音檔時瀏覽器會重設速度
    if (start) a.addEventListener('loadedmetadata', () => { if (player.ep === epNum) a.currentTime = start; }, { once: true });
    document.getElementById('pl-title').textContent = `Ep.${epNum} ${ep.title}`;
    paintProgress(start, ep.duration);
    document.body.classList.add('has-player');
    setMediaSession(ep);
  } else if (at !== null) {
    if (a.readyState) a.currentTime = at;
    else a.addEventListener('loadedmetadata', () => { if (player.ep === epNum) a.currentTime = at; }, { once: true });
  }
  try {
    await a.play();
  } catch (e) {
    if (e.name !== 'AbortError' && player.ep === epNum) toast(e.name === 'NotAllowedError' ? '請按播放鍵開始收聽' : '音檔播放失敗，請從 Firstory 收聽');
  }
}

function closePlayer() {
  savePosition();
  player.ep = null;
  player.audio.pause();
  player.audio.removeAttribute('src');
  player.audio.load();
  document.body.classList.remove('has-player');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  syncPlayButtons();
}

function setMediaSession(ep) {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: `Ep.${ep.episode} ${ep.title}`, artist: '解鎖地球', artwork: [{ src: epCover(ep) }] });
}

function paintProgress(now, dur) {
  const seek = document.getElementById('pl-seek');
  const max = Math.floor(dur || 0);
  if (Number(seek.max) !== max) seek.max = max;
  if (!player.seeking) seek.value = now;
  const shown = player.seeking ? Number(seek.value) : now;
  seek.style.setProperty('--pct', `${max ? (shown / max * 100).toFixed(2) : 0}%`);
  seek.setAttribute('aria-valuetext', `${clockText(shown)} / ${clockText(max)}`);
  document.getElementById('pl-now').textContent = clockText(shown);
  document.getElementById('pl-dur').textContent = clockText(max);
}

// 播放器、集數面板、導覽模式的播放鈕顯示同一個狀態
function syncPlayButtons() {
  const on = !!player.ep && !player.audio.paused;
  const b = document.getElementById('pl-toggle');
  b.textContent = on ? '❚❚' : '▶';
  b.setAttribute('aria-label', on ? '暫停' : '播放');
  document.querySelectorAll('[data-act="play"]').forEach(x => { x.textContent = playLabel(Number(x.dataset.ep)); });
}

function bindPlayer() {
  const $ = id => document.getElementById(id);
  const a = player.audio = new Audio();
  a.preload = 'none';
  const duration = () => Number.isFinite(a.duration) ? a.duration : ix.epMeta.get(player.ep)?.duration;
  const skip = s => { if (a.readyState) a.currentTime = Math.max(0, Math.min((duration() || Infinity) - 1, a.currentTime + s)); };

  a.addEventListener('play', syncPlayButtons);
  a.addEventListener('pause', () => { if (player.ep && !a.ended) savePosition(); syncPlayButtons(); });
  a.addEventListener('ended', () => { savePosition(true); syncPlayButtons(); });
  a.addEventListener('timeupdate', () => {
    if (!player.ep || !a.readyState) return;
    paintProgress(a.currentTime, duration());
    if (Math.abs(a.currentTime - player.savedAt) > 5 && !a.ended) { player.savedAt = a.currentTime; savePosition(); }
  });

  $('pl-toggle').addEventListener('click', () => player.ep && togglePlay(player.ep));
  $('pl-back').addEventListener('click', () => skip(-15));
  $('pl-fwd').addEventListener('click', () => skip(30));
  $('pl-close').addEventListener('click', closePlayer);
  $('pl-seek').addEventListener('input', () => { player.seeking = true; paintProgress(a.currentTime, duration()); });
  $('pl-seek').addEventListener('change', e => { player.seeking = false; if (player.ep) playEpisode(player.ep, Number(e.target.value)); });
  $('pl-rate').addEventListener('click', e => {
    const r = PLAYER_RATES[(PLAYER_RATES.indexOf(a.playbackRate) + 1) % PLAYER_RATES.length];
    a.playbackRate = a.defaultPlaybackRate = r;
    e.currentTarget.textContent = `${r}×`;
    e.currentTarget.setAttribute('aria-label', `播放速度 ${r} 倍`);
  });
  $('pl-title').addEventListener('click', () => {
    if (!player.ep || story.on) return;
    if (timeline.on) exitTimeline();
    if (visitedOn) exitVisited();
    showEpisode(player.ep);
  });
  $('story-listen').addEventListener('click', e => togglePlay(Number(e.currentTarget.dataset.ep)));

  if ('mediaSession' in navigator) {
    const on = (name, fn) => { try { navigator.mediaSession.setActionHandler(name, fn); } catch (e) { /* 瀏覽器不支援這個按鍵 */ } };
    on('play', () => player.ep && playEpisode(player.ep));
    on('pause', () => a.pause());
    on('seekbackward', () => skip(-15));
    on('seekforward', () => skip(30));
  }
}
