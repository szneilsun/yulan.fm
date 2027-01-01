import { stationGroups, stations } from './stations.js';
import { hlsRelay } from './runtime.js';

const settingsKey = 'web-radio-settings-v1';
const appleMobile = /iP(hone|od|ad)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const preferNativeHls = appleMobile || navigator.vendor === 'Apple Computer, Inc.';
const stationById = new Map(stations.map((station) => [station.id, station]));
const stationGroup = (station) => station.group || '其他';
const preferredGroupOrder = ['中央电台', '江苏', '上海', '北京', '外国电台', '安徽', '浙江'];
const groupPriority = new Map(preferredGroupOrder.map((name, index) => [name, index]));
const defaultGroupPriority = preferredGroupOrder.length;
groupPriority.set('其他', defaultGroupPriority + 1);
const groupCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin');
const stationsByGroup = [...stations].sort((a, b) => {
  const first = stationGroup(a);
  const second = stationGroup(b);
  const firstPriority = groupPriority.get(first) ?? defaultGroupPriority;
  const secondPriority = groupPriority.get(second) ?? defaultGroupPriority;
  return firstPriority - secondPriority || groupCollator.compare(first, second);
});
const categories = ['全部', '收藏', '新闻资讯', '音乐', '交通出行', '财经商业', '戏曲故事', '生活服务', '体育'];
const settings = loadSettings();
const favorites = new Set(settings.favorites);
let selected = stationById.get(settings.stationId) ?? stations[0];
let category = '全部';
let group = '';
let active = null;
let retryTimer = null;
let retryCount = 0;

const byId = (id) => document.getElementById(id);
const status = byId('playback-status');
const play = byId('toggle-play');
const volume = byId('volume');
const audioHost = byId('audio-host');
const filters = byId('filters');
const stationList = byId('station-list');
const regionFilter = byId('region-filter');
const regionDialog = byId('region-dialog');
const regionOptions = byId('region-options');
const search = byId('search');

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey)) ?? {};
    return {
      stationId: saved.stationId,
      volume: Number.isFinite(saved.volume) ? Math.min(100, Math.max(0, saved.volume)) : 75,
      favorites: Array.isArray(saved.favorites) ? saved.favorites.filter((id) => stationById.has(id)) : [],
    };
  } catch {
    return { volume: 75, favorites: [] };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(settingsKey, JSON.stringify({
      stationId: selected.id,
      volume: Number(volume.value),
      favorites: [...favorites],
    }));
  } catch {
    // The player can still run when browser storage is unavailable.
  }
}

function stationDetail(station) {
  return [station.language, station.region ?? station.group].filter(Boolean).join(' · ');
}

function stationMark(station) {
  return station.mark ?? station.name.match(/^[A-Za-z]{2,4}/)?.[0].toUpperCase() ??
    Array.from(station.name).slice(0, 2).join('');
}

function renderLogo(image, logo) {
  image.onload = () => { image.dataset.loaded = 'true'; };
  image.onerror = () => { delete image.dataset.loaded; };
  if (image.getAttribute('src') === logo) return;
  delete image.dataset.loaded;
  if (logo) {
    image.src = logo;
  } else {
    image.removeAttribute('src');
  }
}

function activeGroup() {
  return category === '收藏' ? '' : group;
}

function visibleStations() {
  const region = activeGroup();
  const query = search.value.trim().toLocaleLowerCase();
  const catalog = category === '全部' ? stationsByGroup : stations;
  return catalog.filter((station) => {
    const inCategory = category === '全部' || station.categories?.includes(category) ||
      (category === '收藏' && favorites.has(station.id));
    const regionGroup = stationGroup(station);
    const inGroup = !region || regionGroup === region;
    const description = [station.name, station.alias, station.language, station.region, regionGroup, station.mark].join(' ');
    return inCategory && inGroup && description.toLocaleLowerCase().includes(query);
  });
}

function selectCategory(name) {
  category = name;
  for (const button of filters.children) {
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  renderDirectory();
}

function renderFilters() {
  for (const name of categories) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'filter';
    button.textContent = name;
    if (name === '收藏') button.prepend(createHeart());
    button.dataset.category = name;
    button.setAttribute('aria-pressed', String(name === category));
    button.addEventListener('click', () => selectCategory(name));
    filters.append(button);
  }
}

function renderRegionOptions() {
  const availableGroups = new Set(stations.map(stationGroup));
  const groups = ['', ...stationGroups.filter((name) => availableGroups.has(name))];
  for (const name of groups) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'filter';
    button.textContent = name || '所有地区';
    button.dataset.group = name;
    button.setAttribute('aria-pressed', String(name === group));
    button.addEventListener('click', () => {
      group = name;
      for (const option of regionOptions.children) {
        option.setAttribute('aria-pressed', String(option.dataset.group === group));
      }
      regionDialog.close();
      renderDirectory();
    });
    regionOptions.append(button);
  }
}

function createHeart() {
  const heart = document.createElement('span');
  heart.className = 'heart';
  heart.setAttribute('aria-hidden', 'true');
  return heart;
}

function updateFavoriteButton(button, station) {
  const favorite = favorites.has(station.id);
  button.setAttribute('aria-pressed', String(favorite));
}

function stationRow(station) {
  const row = document.createElement('li');
  row.className = 'station-row';
  row.dataset.id = station.id;

  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'station-select';
  choose.addEventListener('click', () => chooseStation(station));

  const mark = document.createElement('span');
  mark.className = 'station-mark';
  mark.setAttribute('aria-hidden', 'true');
  if (station.color) mark.style.setProperty('--station-color', station.color);
  mark.textContent = stationMark(station);
  if (station.logo) {
    const image = document.createElement('img');
    image.className = 'station-logo';
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    renderLogo(image, station.logo);
    mark.append(image);
  }

  const label = document.createElement('span');
  label.className = 'station-label';
  const name = document.createElement('span');
  name.className = 'station-name';
  name.textContent = station.name;
  const detail = document.createElement('span');
  detail.className = 'station-detail';
  detail.textContent = stationDetail(station);
  label.append(name, detail);
  choose.append(mark, label);

  const favorite = document.createElement('button');
  favorite.type = 'button';
  favorite.className = 'favorite';
  favorite.setAttribute('aria-label', `收藏 ${station.name}`);
  favorite.append(createHeart());
  updateFavoriteButton(favorite, station);
  favorite.addEventListener('click', () => {
    if (favorites.has(station.id)) favorites.delete(station.id);
    else favorites.add(station.id);
    saveSettings();
    if (category === '收藏') {
      const nextRow = row.nextElementSibling ?? row.previousElementSibling;
      renderDirectory();
      const nextId = nextRow?.dataset.id;
      const nextFavorite = [...stationList.querySelectorAll('.station-row')].find((item) => item.dataset.id === nextId);
      (nextFavorite?.querySelector('.favorite') ?? filters.querySelector('[aria-pressed="true"]')).focus();
    } else {
      updateFavoriteButton(favorite, station);
    }
  });
  row.append(choose, favorite);
  return row;
}

function highlightCurrent() {
  for (const row of stationList.querySelectorAll('.station-row')) {
    const current = row.dataset.id === selected.id;
    row.dataset.current = String(current);
    const button = row.querySelector('.station-select');
    if (current) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}

function stationRows(list, label) {
  const rows = document.createElement('ul');
  rows.className = 'station-list';
  rows.setAttribute('aria-label', label);
  rows.append(...list.map(stationRow));
  return rows;
}

function stationSections(list) {
  const sections = new Map();
  for (const station of list) {
    const name = stationGroup(station);
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name).push(station);
  }

  return Array.from(sections, ([name, entries]) => {
    const section = document.createElement('section');
    section.className = 'station-group';
    const heading = document.createElement('h3');
    heading.textContent = name;
    section.append(heading, stationRows(entries, name));
    return section;
  });
}

function renderDirectory() {
  const region = activeGroup();
  regionFilter.disabled = category === '收藏';
  regionFilter.textContent = region ? `地区 · ${region}` : '地区';
  regionFilter.dataset.active = String(Boolean(region));
  const visible = visibleStations();
  const lists = category === '全部' ? stationSections(visible) : [stationRows(visible, '电台列表')];
  stationList.replaceChildren(...lists);
  highlightCurrent();
  byId('station-count').textContent = `${visible.length} 个电台`;
  const empty = byId('empty-state');
  empty.hidden = visible.length > 0;
  empty.textContent = category === '收藏' && !favorites.size ? '还没有收藏的电台' : '没有找到匹配的电台';
}

function renderCurrent() {
  byId('current-name').textContent = selected.name;
  byId('current-detail').textContent = stationDetail(selected);
  byId('station-mark').textContent = stationMark(selected);
  byId('station-art').style.setProperty('--station-color', selected.color ?? '');
  renderLogo(byId('station-logo'), selected.logo);
  highlightCurrent();

  if ('mediaSession' in navigator && 'MediaMetadata' in window) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: selected.name,
      artist: stationDetail(selected),
      artwork: selected.logo ? [{ src: new URL(selected.logo, document.baseURI).href }] : [],
    });
  }
}

function setPlaybackState(state, message) {
  if (status.textContent !== message) status.textContent = message;
  status.dataset.state = state;
  const running = state === 'playing' || state === 'loading';
  const label = state === 'error' ? '重试' : running ? '暂停' : '播放';
  play.dataset.active = String(running);
  play.setAttribute('aria-label', label);
  play.title = label;

  if ('mediaSession' in navigator) {
    navigator.mediaSession.playbackState = state === 'idle' ? 'none' : running ? 'playing' : 'paused';
  }
}

function releaseAudio() {
  if (!active) return;
  const playback = active;
  active = null;
  clearTimeout(playback.timeout);
  playback.hls?.destroy();
  playback.audio.pause();
  playback.audio.removeAttribute('src');
  playback.audio.load();
  playback.audio.remove();
}

function stopPlayback() {
  clearTimeout(retryTimer);
  retryTimer = null;
  releaseAudio();
  setPlaybackState('paused', '已暂停');
}

function playbackFailed(playback, message, recoverable) {
  if (active !== playback) return;
  releaseAudio();

  if (!recoverable || retryCount >= 2) {
    setPlaybackState('error', message);
    return;
  }

  retryCount += 1;
  setPlaybackState('loading', `连接中断，正在重连（${retryCount}/2）`);
  const station = playback.station;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    openAudio(station);
  }, retryCount * 1200);
}

function watchBuffering(playback, message) {
  setPlaybackState('loading', message);
  if (playback.timeout !== null) return;
  playback.timeout = setTimeout(() => {
    playbackFailed(playback, '连接电台超时，请重试', true);
  }, 18000);
}

function openAudio(station) {
  const audio = document.createElement('audio');
  audio.preload = 'none';
  audio.volume = Number(volume.value) / 100;
  const playback = { audio, station, hls: null, timeout: null };
  active = playback;
  audioHost.append(audio);

  audio.addEventListener('playing', () => {
    if (active !== playback) return;
    clearTimeout(playback.timeout);
    playback.timeout = null;
    setPlaybackState('playing', '正在播放');
  });
  audio.addEventListener('waiting', () => {
    if (active === playback) watchBuffering(playback, '正在缓冲…');
  });
  audio.addEventListener('pause', () => {
    if (active === playback && !audio.ended && !audio.error) stopPlayback();
  });
  audio.addEventListener('ended', () => playbackFailed(playback, '直播已断开，请重试', true));
  audio.addEventListener('error', () => {
    playbackFailed(playback, '直播源暂时无法播放', audio.error?.code === MediaError.MEDIA_ERR_NETWORK);
  });

  watchBuffering(playback, '正在连接…');
  const Hls = window.Hls;
  const isHls = station.format === 'hls';
  const source = station.relay && hlsRelay ? `./hls/${station.id}/index.m3u8` : station.url;
  const nativeHls = isHls && Boolean(audio.canPlayType('application/vnd.apple.mpegurl'));
  // Some Chrome versions advertise native HLS but cannot decode certain audio-only streams.
  const useHlsJs = isHls && Hls?.isSupported() && (!nativeHls || !preferNativeHls);
  if (useHlsJs) {
    const hls = new Hls();
    playback.hls = hls;
    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (data.fatal) {
        playbackFailed(playback, '无法连接直播源，请重试', data.type === Hls.ErrorTypes.NETWORK_ERROR);
      }
    });
    hls.attachMedia(audio);
    hls.loadSource(source);
  } else if (isHls && !nativeHls) {
    playbackFailed(playback, '当前浏览器无法播放该 HLS 电台', false);
    return;
  } else {
    audio.src = source;
  }

  if (active !== playback) return;
  audio.play().catch((error) => {
    if (active !== playback) return;
    if (error.name === 'NotAllowedError') {
      releaseAudio();
      setPlaybackState('paused', '点按播放开始收听');
    } else {
      playbackFailed(playback, '直播源暂时无法播放', false);
    }
  });
}

function startPlayback() {
  clearTimeout(retryTimer);
  retryTimer = null;
  retryCount = 0;
  releaseAudio();
  openAudio(selected);
}

function chooseStation(station) {
  if (selected.id === station.id && (active || retryTimer !== null)) return;
  selected = station;
  renderCurrent();
  saveSettings();
  startPlayback();
}

function stepStation(direction) {
  const visible = visibleStations();
  const queue = visible.length ? visible : stations;
  const current = queue.findIndex((station) => station.id === selected.id);
  if (current === -1) {
    chooseStation(direction > 0 ? queue[0] : queue.at(-1));
    return;
  }
  chooseStation(queue[(current + direction + queue.length) % queue.length]);
}

byId('volume-control').hidden = appleMobile;
volume.value = settings.volume;
volume.addEventListener('input', () => {
  if (active) active.audio.volume = Number(volume.value) / 100;
  saveSettings();
});
search.addEventListener('input', renderDirectory);
const settingsMenu = byId('settings');
const settingsToggle = settingsMenu.querySelector('summary');
document.addEventListener('click', (event) => {
  if (settingsMenu.open && !settingsMenu.contains(event.target)) settingsMenu.open = false;
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && settingsMenu.open) {
    settingsMenu.open = false;
    settingsToggle.focus();
  }
});
byId('about').addEventListener('click', () => {
  settingsMenu.open = false;
  settingsToggle.focus();
  byId('about-dialog').showModal();
});

regionFilter.addEventListener('click', () => {
  regionDialog.showModal();
  regionOptions.querySelector('[aria-pressed="true"]').focus();
});
for (const [id, direction] of [['previous', -1], ['next', 1]]) {
  const button = byId(id);
  button.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    button.classList.add('is-pressed');
  });
  const release = () => button.classList.remove('is-pressed');
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
    button.addEventListener(type, release);
  }
  window.addEventListener('blur', release);
  button.addEventListener('click', () => stepStation(direction));
}
play.addEventListener('click', () => {
  if (active || retryTimer !== null) stopPlayback();
  else startPlayback();
});

if ('mediaSession' in navigator) {
  const actions = {
    play: () => { if (!active && retryTimer === null) startPlayback(); },
    pause: stopPlayback,
    stop: stopPlayback,
    previoustrack: () => stepStation(-1),
    nexttrack: () => stepStation(1),
  };
  for (const [action, handler] of Object.entries(actions)) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Each browser exposes its own set of Media Session actions.
    }
  }
}

renderFilters();
renderRegionOptions();
renderDirectory();
renderCurrent();
