'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const selectTab = (group, id) => {
  for (const button of group.children) button.setAttribute('aria-pressed', button.dataset.id === id);
};
function tabs(selector, change) {
  const group = $(selector);
  group.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.getAttribute('aria-pressed') === 'true') return;
    selectTab(group, button.dataset.id);
    change(button.dataset.id);
  });
}
// Scroll tracking also handles a final section shorter than the viewport.
const links = $$('nav a');
const sections = links.map(link => $(link.hash));
const topbar = $('.topbar');
const menu = $('.menu');
function setMenu(open) {
  topbar.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
}
menu.onclick = () => setMenu(!topbar.classList.contains('open'));
document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
topbar.addEventListener('focusout', e => {
  if (e.relatedTarget && !topbar.contains(e.relatedTarget)) setMenu(false);
});
matchMedia('(max-width:760px)').addEventListener('change', () => setMenu(false));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && topbar.classList.contains('open')) {
    setMenu(false);
    menu.focus();
  }
});
let tracking = false;
function markSection() {
  tracking = false;
  const atBottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 3;
  const sectionStart = topbar.getBoundingClientRect().bottom + 12;
  const index = atBottom ? sections.length - 1 :
    Math.max(0, sections.findLastIndex(section => section.getBoundingClientRect().top <= sectionStart));
  const current = links[index];
  if (current.hasAttribute('aria-current')) return;
  for (const link of links) link.removeAttribute('aria-current');
  current.setAttribute('aria-current', 'location');
  $('span', menu).textContent = current.textContent;
}
function trackScroll() {
  if (!tracking) requestAnimationFrame(markSection);
  tracking = true;
}
window.addEventListener('scroll', trackScroll, {passive: true});
window.addEventListener('resize', trackScroll);
window.addEventListener('load', markSection);

// One pair of decoders for all clips. The restored video is the master clock.
const samples = {
  'twelve-oaks': {title:'Twelve Oaks', length:101.685, aspect:'494 / 360', rate:24000/1001},
  'oz-scarecrow': {title:'The Scarecrow', length:90.007, aspect:'494 / 360', rate:24000/1001},
  'journey-e18': {title:'Episode 18', length:99.04, aspect:'16 / 9', rate:25}
};
const player = $('.player');
const [input, output] = [$('.input'), $('.output')];
const videos = [input, output];
const quality = $('.quality'), wipe = $('.wipe'), timeline = $('.timeline');
const playButton = $('.play'), bigPlay = $('.bigplay'), fullscreen = $('.fullscreen');
let sampleId, duration, position = 0, playing = false, loaded = false, frame;
let pending, requestId = 0, attempt = 0, lastCheck = 0, wasPlaying = false;
function clock(seconds) {
  const time = Math.floor(seconds);
  return Math.floor(time/60) + ':' + String(time%60).padStart(2,'0');
}
function render() {
  timeline.max = Math.round(duration * 1000);
  timeline.value = Math.round(position * 1000);
  timeline.style.setProperty('--elapsed', 100 * position / duration + '%');
  timeline.setAttribute('aria-valuetext', clock(position));
  $('.clock').textContent = clock(position) + ' / ' + clock(duration);
}
function statusText(text = '') {
  $('.status').textContent = text;
  $('.status').hidden = !text;
}
function showPlaying(yes) {
  playing = yes;
  playButton.setAttribute('aria-label', yes ? 'Pause' : 'Play');
  $('use', playButton).setAttribute('href', yes ? '#pause' : '#play');
  bigPlay.hidden = yes || (loaded && position > .001 && position < duration - .04);
}
function pause(snap = true) {
  attempt++;
  cancelAnimationFrame(frame);
  for (const video of videos) video.pause();
  input.playbackRate = 1;
  if (loaded && snap && playing) {
    position = Math.min(output.currentTime, duration);
    input.currentTime = position;
    render();
  }
  showPlaying(false);
  statusText();
}
function release() {
  pause(false);
  requestId++;
  pending?.controller.abort();
  pending = undefined;
  loaded = false;
  wipe.classList.remove('is-ready');
  for (const video of videos) {
    const src = video.getAttribute('src');
    if (!src) continue;
    video.removeAttribute('src');
    video.load();
    if (src.startsWith('blob:')) URL.revokeObjectURL(src);
  }
  showPlaying(false);
}
function chooseClip(id) {
  release();
  sampleId = id;
  const sample = samples[id];
  duration = sample.length;
  position = 0;
  player.style.setProperty('--aspect', sample.aspect);
  for (const side of ['input','output']) {
    $('.' + side + '-poster').src = 'videos/' + id + '/' + side + '.jpg';
  }
  const rates = sample.rate.toFixed(2) + ' → ' + (sample.rate * 2).toFixed(2) + ' FPS';
  $('#clip-detail').textContent = sample.title + '  ·  ' + rates;
  render();
}
function openVideo(video, name, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(failed, 30000);
    function cleanup() {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', ready);
      video.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
    }
    function ready() { cleanup(); resolve(); }
    function failed() { cleanup(); reject(new Error(name)); }
    signal.addEventListener('abort', failed);
    video.addEventListener('loadeddata', ready);
    video.addEventListener('error', failed);
    video.muted = true;
    video.preload = 'auto';
    video.src = name;
  });
}
// Register only when 1440p is selected. A newly installed worker claims this tab
// so the first playback can issue ordinary MP4 range requests without a reload.
async function canStreamParts() {
  if (!navigator.serviceWorker) return false;
  const workerURL = new URL('video-worker.js', document.baseURI).href;
  const workers = navigator.serviceWorker;
  const controlsPage = () => workers.controller?.scriptURL === workerURL;
  if (controlsPage()) return true;
  try {
    await workers.register(workerURL);
    if (controlsPage()) return true;
    return await new Promise(resolve => {
      const timer = setTimeout(finish, 5000);
      function finish() {
        clearTimeout(timer);
        workers.removeEventListener('controllerchange', finish);
        resolve(controlsPage());
      }
      workers.addEventListener('controllerchange', finish);
    });
  } catch {
    return false;
  }
}
async function openOriginal(id, signal) {
  const path = 'videos/' + id + '/tiny-1440p';
  const streaming = await canStreamParts();
  signal.throwIfAborted();
  if (streaming) return openVideo(output, path + '.mp4', signal);

  // Browsers without service workers can still play the intact file via a Blob.
  const manifest = await fetch('videos/parts.json', {signal});
  if (!manifest.ok) throw new Error('Missing video manifest');
  const {partSize, clips} = await manifest.json();
  const {size} = clips[id];
  const parts = [];
  for (let offset = 0; offset < size; offset += partSize) {
    const name = String(parts.length).padStart(3, '0') + '.bin';
    const response = await fetch(path + '/' + name, {signal});
    if (!response.ok) throw new Error(name);
    const part = await response.blob();
    signal.throwIfAborted();
    if (part.size !== Math.min(partSize, size - offset)) throw new Error(name);
    parts.push(part);
    statusText('Loading 1440p… ' + Math.round((offset + part.size) * 100 / size) + '%');
  }
  const url = URL.createObjectURL(new Blob(parts, {type: 'video/mp4'}));
  return openVideo(output, url, signal);
}
function seekPair() {
  if (!loaded) return;
  for (const video of videos) {
    video.currentTime = Math.min(position, video.duration - .001);
  }
  input.playbackRate = 1;
}
function loadPair() {
  if (loaded) return Promise.resolve(true);
  if (pending) return pending.promise;
  statusText('Loading comparison…');
  const ticket = ++requestId;
  const controller = new AbortController();
  const folder = 'videos/' + sampleId + '/';
  const promise = Promise.all([
    openVideo(input, folder + 'lr.mp4', controller.signal),
    quality.value === 'native'
      ? openOriginal(sampleId, controller.signal)
      : openVideo(output, folder + 'tiny-720p.mp4', controller.signal)
  ]).then(() => {
    if (ticket !== requestId) return false;
    duration = Math.min(input.duration, output.duration);
    position = Math.min(duration, position);
    loaded = true;
    if (position) seekPair();
    wipe.classList.add('is-ready');
    statusText();
    showPlaying(playing);
    render();
    return true;
  }).catch(() => {
    if (ticket === requestId) {
      release();
      statusText('Could not load the videos. Press Play to retry.');
    }
    return false;
  }).finally(() => {
    if (ticket === requestId) pending = undefined;
  });
  pending = {controller, promise};
  return promise;
}
function follow(now) {
  if (!playing) return;
  position = Math.min(output.currentTime, duration);
  if (videos.some(video => video.ended) || position >= duration) {
    pause(false);
    position = duration;
    render();
    return;
  }
  if (now - lastCheck >= 90 && videos.every(v => v.readyState >= 2 && !v.seeking)) {
    const drift = position - input.currentTime;
    if (Math.abs(drift) > .075) {
      input.currentTime = position;
      input.playbackRate = 1;
    } else {
      input.playbackRate = Math.abs(drift) < .008 ? 1 : 1 + drift * .8;
    }
    lastCheck = now;
  }
  render();
  frame = requestAnimationFrame(follow);
}
async function play() {
  const ticket = ++attempt;
  showPlaying(true);
  if (!(await loadPair()) || ticket !== attempt) return;
  statusText();
  if (position >= duration - .04) {
    position = 0;
    seekPair();
  }
  try {
    await Promise.all(videos.map(v => v.play()));
    if (ticket === attempt) frame = requestAnimationFrame(follow);
  } catch {
    if (ticket !== attempt) return;
    pause();
    statusText('Playback paused. Press Play to retry.');
  }
}
function toggle() { if (playing) pause(); else play(); }
playButton.onclick = bigPlay.onclick = toggle;
$('.split').oninput = event => {
  wipe.style.setProperty('--split', event.target.value + '%');
  event.target.setAttribute('aria-valuetext', Math.round(event.target.value) + '% input');
};
timeline.addEventListener('pointerdown', () => {
  wasPlaying = playing;
  if (playing) pause();
});
timeline.addEventListener('input', () => {
  position = Number(timeline.value) / 1000;
  render();
  if (loaded) { seekPair(); showPlaying(playing); }
  else loadPair();
});
function finishScrub() {
  if (wasPlaying && position < duration - .04) play();
  wasPlaying = false;
}
timeline.addEventListener('change', finishScrub);
timeline.addEventListener('pointerup', finishScrub);
timeline.addEventListener('pointercancel', finishScrub);
quality.addEventListener('change', () => {
  const resume = playing;
  release();
  if (resume) play();
  else loadPair();
});
tabs('#clips', id => {
  const resume = playing;
  chooseClip(id);
  if (resume) play();
});
for (const video of videos) {
  video.addEventListener('error', () => {
    if (!loaded) return;
    release();
    statusText('Playback stopped. Press Play to reload the pair.');
  });
}
function syncFullscreen() {
  const expanded = document.fullscreenElement === player || player.classList.contains('expanded');
  fullscreen.setAttribute('aria-label', expanded ? 'Exit fullscreen' : 'Fullscreen');
  $('use', fullscreen).setAttribute('href', expanded ? '#shrink' : '#expand');
}
fullscreen.onclick = async () => {
  if (document.fullscreenElement === player) await document.exitFullscreen();
  else if (player.classList.contains('expanded')) player.classList.remove('expanded');
  else {
    try { await player.requestFullscreen(); }
    catch { player.classList.add('expanded'); }
  }
  syncFullscreen();
};
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && player.classList.contains('expanded')) fullscreen.click();
  if (event.code === 'Space' && player.contains(event.target) && event.target.matches('input')) {
    event.preventDefault();
    toggle();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && playing) pause(); });
chooseClip('twelve-oaks');

const crops = [
  ['lr','LR input'], ['seedvr2-momo','SeedVR2 + MoMo'], ['flashvsr-momo','FlashVSR + MoMo'],
  ['sparkvsr-momo','SparkVSR + MoMo'], ['osdenhancer','OSDEnhancer'], ['swiftvr-rife','SwiftVR + RIFE'],
  ['ours-base','Ours-Base'], ['ours-tiny','Ours-Tiny']
];
const regions = {'tiger':[1200,1080,344,336], 'stone-wall':[1200,1080,392,390], 'harbor':[2134,1920,1118,1101]};
function chooseScene(id) {
  const folder = 'comparisons/' + id + '/';
  const [width, height, x, y] = regions[id];
  $('.scene img').src = folder + 'overview.jpg';
  const region = $('.scene span').style;
  region.left = 100*x/width + '%';
  region.top = 100*y/height + '%';
  region.width = 100*512/width + '%';
  region.height = 100*256/height + '%';
  $('.crops').replaceChildren(...crops.map(([file,label], i) => {
    const button = document.createElement('button');
    const img = new Image();
    img.alt = '';
    img.loading = 'lazy';
    img.src = folder + file + '.png';
    button.append(img,label);
    button.onclick = () => showImage(i);
    return button;
  }));
}
tabs('#scenes', chooseScene);
chooseScene('tiger');

const viewer = $('#viewer');
let cropIndex = -1;
function showImage(index, target) {
  cropIndex = index;
  const isCrop = index >= 0;
  const source = isCrop ? $$('.crops img')[index] : target;
  const label = isCrop ? crops[index][1] + '  ·  ' + (index+1) + ' / ' + crops.length :
    source.parentElement.getAttribute('aria-label').replace('Enlarge ','').replace(/^./, c => c.toUpperCase());
  viewer.classList.toggle('cropped',isCrop);
  viewer.classList.remove('enlarged');
  $('.prev', viewer).hidden = $('.next', viewer).hidden = !isCrop;
  $('#view-label').textContent = label;
  $('img',viewer).src = source.src;
  $('img',viewer).alt = source.alt || label;
  if (!viewer.open) viewer.showModal();
  viewer.scrollTo(0,0);
}
for (const zoom of $$('.zoom')) zoom.onclick = () => showImage(-1,$('img',zoom));
$('.prev',viewer).onclick = () => showImage((cropIndex + crops.length - 1) % crops.length);
$('.next',viewer).onclick = () => showImage((cropIndex + 1) % crops.length);
$('.close',viewer).onclick = () => viewer.close();
$('img',viewer).onclick = () => viewer.classList.toggle('enlarged');
viewer.addEventListener('click', event => {
  if (event.target === viewer) viewer.close();
});
viewer.addEventListener('keydown', event => {
  if (cropIndex < 0) return;
  if (event.key === 'ArrowLeft') $('.prev',viewer).click();
  if (event.key === 'ArrowRight') $('.next',viewer).click();
});
let copyTimer;
$('.copy').onclick = async () => {
  const label = $('.copy span');
  try {
    await navigator.clipboard.writeText($('#bibtex').textContent);
    label.textContent = 'Copied';
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('#bibtex'));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (document.execCommand('copy')) {
      selection.removeAllRanges();
      label.textContent = 'Copied';
    } else label.textContent = 'Select and copy';
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => label.textContent = 'Copy BibTeX', 2200);
};
