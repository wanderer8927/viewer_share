'use strict';
const $ = id => document.getElementById(id);
let db, current = null;
const tabs = new Map(); // id → { rec, frame, nonce }

const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const files = mode => db.transaction('files', mode).objectStore('files');
const save = rec => req(files('readwrite').put(rec));
// 탭에 열린 파일은 같은 객체를 써야 입력 내용이 옛것으로 덮이지 않음
const loadAll = async () => (await req(files('readonly').getAll())).map(r => tabs.has(r.id) ? tabs.get(r.id).rec : r);
const load = async () => (await loadAll()).filter(r => !r.trashed); // 휴지통 제외

async function init() {
  const open = indexedDB.open('viewer-share', 3);
  open.onupgradeneeded = () => {
    const d = open.result;
    if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
    if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    if (!d.objectStoreNames.contains('appfiles')) d.createObjectStore('appfiles'); // 키: [앱 id, name]
  };
  open.onblocked = () => alert('다른 탭에 열린 뷰어를 닫고 다시 열어 주세요.');
  db = await req(open);
  db.onversionchange = () => db.close();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  await dropOrphanFiles();
  await renameIndexFiles();
  await loadNotes();
  await loadWall();
  await render();
}

// ── 아이콘 ──
// html 안의 파비콘(data: 또는 https 주소)을 찾아 저장. 상대 경로는 파일 하나로는 읽을 수 없음
async function findIcon(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const links = [...doc.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i]')];
  const href = links.map(l => (l.getAttribute('href') || '').trim()).find(h => /^(data:image\/|https:\/\/)/i.test(h));
  if (!href) return '';
  if (href.startsWith('data:')) return href;
  try { // 온라인이면 받아서 오프라인에서도 보이게 함
    const res = await fetch(href, { signal: AbortSignal.timeout(4000) });
    const blob = await res.blob();
    if (!res.ok || !blob.type.startsWith('image/')) return href;
    return await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  } catch { return href; }
}

function iconEl(rec) {
  const el = document.createElement('span');
  el.className = 'ico';
  const letter = () => {
    el.textContent = rec.emoji || [...rec.name.trim()][0] || '?';
    let h = 0; for (const c of rec.name) h = (h * 31 + c.codePointAt(0)) % 360;
    el.style.background = rec.emoji ? 'var(--bg)' : `hsl(${h} 55% 48%)`;
  };
  if (rec.icon && !rec.emoji) {
    const img = document.createElement('img');
    img.alt = ''; img.src = rec.icon;
    img.onerror = () => { img.remove(); letter(); };
    el.append(img);
  } else letter();
  return el;
}

// 파비콘이 별도 파일인 경우: html에 적힌 경로들
function iconPaths(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i]')]
    .map(l => (l.getAttribute('href') || '').trim().split(/[?#]/)[0])
    .filter(h => h && !/^([a-z]+:|\/\/)/i.test(h));
}

async function imageData(blob) {
  try { return await shrink(blob); }
  catch { // svg처럼 줄일 수 없는 그림은 그대로 저장
    return await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  }
}

// GitHub 저장소에 있는 파비콘 가져오기 (인터넷 필요)
async function githubIcon(rec, input) {
  const m = input.trim().match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i)
    || input.trim().match(/^https?:\/\/([\w-]+)\.github\.io\/([\w.-]+)/i);
  if (!m) throw new Error('"아이디/저장소" 형식으로 입력해 주세요.');
  const base = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/HEAD/`;
  for (const path of [...iconPaths(rec.html), 'apple-touch-icon.png', 'icon.png', 'favicon.png', 'favicon.ico']) {
    const url = new URL(path.replace(/^\//, ''), base);
    if (!url.href.startsWith(base)) continue;
    const res = await fetch(url);
    if (!res.ok) continue;
    let blob = await res.blob();
    if (/\.svg$/i.test(url.pathname)) blob = new Blob([blob], { type: 'image/svg+xml' });
    rec.icon = await imageData(blob);
    rec.repo = `${m[1]}/${m[2]}`;
    return;
  }
  throw new Error('저장소에서 파비콘을 찾지 못했습니다.');
}

// ── 홈 화면 ──
// 화면에는 확장자 없이 표시
const label = rec => rec.name.replace(/\.html?$/i, '') || rec.name;
async function render() {
  await migrateFolders();
  const all = (await load()).filter(r => !r.terminal); // 숨김 터미널은 홈에 없음
  for (const r of all) if (r.icon === undefined) { r.icon = await findIcon(r.html); await save(r); }
  const q = $('search').value.trim().toLowerCase();
  const tree = folderTree(all, await loadDirs(), false);
  const appOf = r => ({ rec: r, name: r.name, fav: r.fav, opened: r.opened, order: r.order });
  // 폴더 안 모든 앱 (최근 사용·즐겨찾기 정렬에 씀)
  const deep = id => [...tree.apps(id), ...tree.subs(id).flatMap(d => deep(d.id))];
  // 검색 중에는 폴더를 풀어서 앱만 보여 줌
  const tiles = q ? all.filter(r => r.name.toLowerCase().includes(q)).map(appOf) : tree.apps(null).map(appOf);
  if (!q) for (const d of tree.subs(null)) {
    const inside = deep(d.id);
    tiles.push({ id: d.id, items: tree.items(d.id), name: d.name, fav: inside.some(r => r.fav),
      opened: Math.max(0, ...inside.map(r => r.opened || 0)), order: d.order ?? 1e9 });
  }
  // 터미널을 한 번이라도 열었으면 Terminal 폴더를 둠
  if (!q && (await load()).some(r => r.terminal || r.term)) {
    const term = folderTree(all, await loadTermDirs(), true);
    tiles.push({ id: TERM, items: term.items(null), name: 'Terminal', opened: Math.max(0, ...all.filter(r => r.term).map(r => r.opened || 0)),
      order: (await req(meta('readonly').get('termorder'))) ?? 1e9 });
  }
  tiles.sort(byOrder);
  $('empty').hidden = tiles.length > 0;
  $('empty').textContent = all.length ? '검색 결과가 없습니다.' : '검색창 옆 + 버튼에서 "파일 열기"를 눌러 .html 파일을 추가하세요.';
  $('list').replaceChildren(...tiles.map(t => t.rec ? appTile(t.rec) : dirTile('f' + t.id, t.name, t.items, () => openFolder(t.id))));
}

function pick(input, fn) {
  input.value = '';
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    try { await fn(f); } catch (err) { say('처리하지 못했습니다: ' + err.message); }
  };
  input.click();
}

async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const side = Math.min(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 128, 128);
  return c.toDataURL('image/png');
}

// 한글 옛 파일(EUC-KR)도 깨지지 않게 읽기
function decode(buf) {
  const head = new TextDecoder('latin1').decode(buf.slice(0, 2048));
  const m = head.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i);
  try { return new TextDecoder(m ? m[1] : 'utf-8').decode(buf); }
  catch { return new TextDecoder().decode(buf); }
}

// GitHub 등에서 받은 index.html은 파일 이름 대신 <title>로 구분
const isIndex = n => /^index([ _-]*\(?\d+\)?)?\.html?$/i.test(n);
const titleOf = html => new DOMParser().parseFromString(html, 'text/html').title.trim();
function unique(name, all) {
  let out = name;
  for (let n = 2; all.some(r => r.name === out); n++) out = `${name} ${n}`;
  return out;
}

// 이미 index.html로 저장된 항목의 이름 바꾸기 (입력 내용은 그대로)
async function renameIndexFiles() {
  const all = await load();
  for (const rec of all) {
    const title = isIndex(rec.name) && titleOf(rec.html);
    if (!title) continue;
    rec.fileName = rec.name;
    rec.name = unique(title, all);
    await save(rec);
  }
}

$('add').onclick = () => $('picker').click();
$('picker').onchange = async e => {
  try {
    const picked = [...e.target.files];
    const images = picked.filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|svg|ico|webp|gif)$/i.test(f.name));
    const pages = picked.filter(f => !images.includes(f));
    const iconFor = async html => {
      const wanted = iconPaths(html).map(p => p.split('/').pop().toLowerCase());
      const match = images.find(i => wanted.includes(i.name.toLowerCase()))
        || (pages.length === 1 && images.length === 1 ? images[0] : null);
      return match ? imageData(match) : '';
    };
    if (images.length && !pages.length) say('아이콘 그림은 html 파일과 함께 골라 주세요.');
    for (const f of pages) {
      const html = decode(await f.arrayBuffer());
      const all = await load();
      const index = isIndex(f.name);
      const title = index ? titleOf(html) : '';
      const old = all.find(index
        ? r => r.html === html || (title && isIndex(r.fileName || 'index.html') && titleOf(r.html) === title)
        : r => (r.fileName || r.name) === f.name);
      if (old && await ask(`"${old.name}"이(가) 이미 있습니다.\n내용만 새로 바꿀까요? (저장된 입력은 유지)\n취소하면 따로 추가합니다.`)) {
        old.html = html;
        const own = await iconFor(html);
        if (own) { old.icon = own; old.emoji = ''; old.customIcon = true; }
        else if (!old.customIcon) old.icon = await findIcon(html);
        await save(old);
        if (tabs.has(old.id)) mount(tabs.get(old.id));
      } else {
        let name = f.name;
        if (index) name = title || (await ask('제목이 없는 index.html입니다. 목록에 표시할 이름:', { input: '' }) || '').trim() || f.name;
        const rec = { name: unique(name, all), fileName: f.name, html, store: {} };
        const own = await iconFor(html);
        rec.icon = own || await findIcon(html);
        if (own) rec.customIcon = true;
        await save(rec);
      }
    }
  } catch (err) {
    say('파일을 저장하지 못했습니다: ' + err.message);
  }
  e.target.value = '';
  render();
};

// 아이패드는 touch-action 만으로는 두 번 터치에 화면이 움직일 수 있어, 두 번째 터치의 기본 동작을 막음.
// 버튼·입력칸은 그대로 두고, 손가락이 움직인 경우(스크롤)도 그대로 둠. pointer 이벤트에는 영향 없음.
// 앱 화면에도 문자열로 넣으므로 바깥 변수를 쓰지 않음
function guardDoubleTap() {
  let last = -1e9, x = 0, y = 0;
  addEventListener('touchstart', e => { const t = e.changedTouches[0]; x = t.clientX; y = t.clientY; }, { passive: true });
  addEventListener('touchend', e => {
    const t = e.changedTouches[0];
    if (Math.hypot(t.clientX - x, t.clientY - y) > 10) { last = -1e9; return; }
    const twice = e.timeStamp - last < 400;
    last = e.timeStamp;
    const el = e.target.closest ? e.target : e.target.parentElement;
    if (twice && e.cancelable && !el?.closest('button,a,input,textarea,select,label,summary,[contenteditable]')) e.preventDefault();
  }, { passive: false });
}
guardDoubleTap();

// 열린 파일 안에서 실행되는 코드: 파일별 저장 공간을 흉내 냄
function shim(initial, key) {
  const post = data => parent.postMessage({ key, data }, '*');
  const make = (start, persist) => {
    const data = Object.assign(Object.create(null), start);
    const changed = () => { if (persist) post(Object.assign({}, data)); };
    const api = {
      getItem: k => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = String(v); changed(); },
      removeItem: k => { delete data[k]; changed(); },
      clear: () => { for (const k in data) delete data[k]; changed(); },
      key: i => { const k = Object.keys(data)[i]; return k === undefined ? null : k; }
    };
    return new Proxy(api, {
      get: (t, p) => p === 'length' ? Object.keys(data).length : p in t ? t[p] : data[p],
      set: (t, p, v) => { t.setItem(p, v); return true; },
      has: (t, p) => p in t || p in data,
      deleteProperty: (t, p) => { t.removeItem(p); return true; },
      ownKeys: () => Object.keys(data),
      getOwnPropertyDescriptor: (t, p) => p in data
        ? { value: data[p], writable: true, enumerable: true, configurable: true } : undefined
    });
  };
  Object.defineProperty(window, 'localStorage', { value: make(initial, true), configurable: true });
  Object.defineProperty(window, 'sessionStorage', { value: make({}, false), configurable: true });
  // 페이지 안 이동(#) 링크
  addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    const id = decodeURIComponent(a.getAttribute('href').slice(1));
    const el = id && (document.getElementById(id) || document.getElementsByName(id)[0]);
    if (el) el.scrollIntoView(); else scrollTo(0, 0);
  });
}

function build(rec, nonce) {
  const json = v => JSON.stringify(v).replace(/</g, '\\u003c');
  const script = `<script>(${shim})(${json(rec.store)},${json(nonce)});(${guardDoubleTap})()<\/script>`;
  const doctype = rec.html.match(/^\s*(<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i);
  const at = doctype ? doctype[0].length : 0;
  // 앱 화면에서도 두 번 눌러 확대되지 않게. 앱이 정한 touch-action 이 있으면 그쪽이 우선
  const style = '<style>:where(html,body,body *){touch-action:manipulation}</style>';
  return rec.html.slice(0, at) + script + style + rec.html.slice(at);
}

// 탭의 화면을 (다시) 만들기
function mount(tab) {
  tab.nonce = Math.random().toString(36).slice(2);
  const frame = document.createElement('iframe');
  // allow-same-origin을 주지 않아, 연 파일이 뷰어의 목록에 접근할 수 없음
  frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups allow-downloads');
  frame.setAttribute('allow', 'clipboard-write'); // 앱 안의 복사 버튼
  frame.srcdoc = build(tab.rec, tab.nonce);
  if (tab.frame) tab.frame.replaceWith(frame); else $('stage').append(frame);
  tab.frame = frame;
  show();
}

function show() {
  for (const [id, t] of tabs) t.frame.classList.toggle('on', id === current);
  drawTabs();
  drawLive();
  if (!$('panel').hidden) openNotes(current);
}

function drawTabs() {
  $('tabs').replaceChildren(...[...tabs].map(([id, t]) => {
    const el = document.createElement('div');
    el.className = id === current ? 'tab on' : 'tab';
    el.dataset.id = id;
    const name = document.createElement('button');
    name.append(iconEl(t.rec), label(t.rec));
    name.onclick = () => {
      current = id; show();
      if (t.rec.terminal) $('proxy').focus(); // 터미널 탭으로 오면 바로 입력
    };
    const x = document.createElement('button');
    x.textContent = '×';
    x.setAttribute('aria-label', t.rec.name + ' 탭 닫기');
    x.onclick = () => { closeTab(id); if (!tabs.size) home(true); };
    el.append(name, x);
    return el;
  }));
  const on = $('tabs').querySelector('.on');
  if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function closeTab(id) {
  const tab = tabs.get(id);
  if (!tab) return;
  const ids = [...tabs.keys()];
  const at = ids.indexOf(id);
  tab.frame.remove();
  tabs.delete(id);
  if (current === id) current = ids[at + 1] ?? ids[at - 1] ?? null;
  show();
}

async function home(yes) {
  $('panel').hidden = true;
  if (!yes) { $('view').hidden = false; $('home').hidden = true; return; }
  const rec = tabs.get(current)?.rec;
  $('home').hidden = false;
  $('proxy').blur();
  for (const [id, t] of [...tabs]) if (t.rec.terminal) closeTab(id); // 홈에 오면 터미널은 닫힘
  await render();
  if (await zoomView(homeIcon(rec), false) === false) return; // 닫는 중에 다시 열었으면 유지
  if (!$('home').hidden) $('view').hidden = true;
}

function run(rec, from) {
  if (rec.terminal) $('proxy').focus(); // 누른 직후에 옮겨야 아이패드에서도 바로 입력됨
  zoom?.cancel();
  home(false);
  zoomView(from, true);
  rec.opened = Date.now();
  save(rec);
  current = rec.id;
  if (tabs.has(rec.id)) return show();
  const tab = { rec };
  tabs.set(rec.id, tab);
  mount(tab);
}

addEventListener('message', e => {
  const tab = [...tabs.values()].find(t => e.source === t.frame.contentWindow);
  if (!tab || !e.data || e.data.key !== tab.nonce) return;
  tab.rec.store = e.data.data;
  save(tab.rec).catch(() => say('입력 내용을 저장하지 못했습니다. 저장 공간을 확인해 주세요.'));
});

// ── 앱이 맡기는 파일 (Blob) ── 백업에는 넣지 않음
const filesOf = id => IDBKeyRange.bound([id], [id, []]);
const appFiles = mode => db.transaction('appfiles', mode).objectStore('appfiles');
const dropFiles = id => req(appFiles('readwrite').delete(filesOf(id)));
// 삭제한 뒤 되돌리기 시간이 끝나기 전에 뷰어가 닫히면 남는 파일을 정리
async function dropOrphanFiles() {
  const alive = new Set(await req(files('readonly').getAllKeys()));
  const gone = new Set((await req(appFiles('readonly').getAllKeys())).map(k => k[0]).filter(id => !alive.has(id)));
  for (const id of gone) await dropFiles(id);
}

addEventListener('message', async e => {
  const m = e.data;
  const tab = [...tabs.values()].find(t => e.source === t.frame.contentWindow);
  if (!tab || !m || m.viewerFiles !== 1) return;
  const win = e.source, id = tab.rec.id;
  const reply = data => win.postMessage({ viewerFiles: 1, req: m.req, ...data }, '*');
  try {
    let result = true;
    const done = s => new Promise((res, rej) => {
      s.transaction.oncomplete = res;
      s.transaction.onabort = () => rej(s.transaction.error);
    });
    if (m.op === 'put' || m.op === 'delete') {
      const s = appFiles('readwrite'), end = done(s);
      if (m.op === 'put') s.put(m.value, [id, String(m.name)]);
      else s.delete([id, String(m.name)]);
      await end;
    } else if (m.op === 'all') {
      const s = appFiles('readonly'), k = s.getAllKeys(filesOf(id)), v = s.getAll(filesOf(id));
      await done(s);
      result = k.result.map((key, i) => ({ name: key[1], value: v.result[i] }));
    } else if (m.op !== 'ping') throw new Error('unknown op');
    reply({ ok: true, result });
  } catch (err) {
    reply({ ok: false, error: String(err && err.message || err) });
  }
});

$('back').onclick = () => home(true);
$('reload').onclick = () => { if (tabs.has(current)) mount(tabs.get(current)); };

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .catch(() => { $('status').textContent = '오프라인 준비 실패: 인터넷 연결 후 다시 열어 주세요.'; });
}
sortable($('tabs'), '.tab', {
  canDrag: () => tabs.size > 1,
  onDrop: els => {
    const next = els.map(t => Number(t.dataset.id)).map(id => [id, tabs.get(id)]);
    tabs.clear(); // 화면(iframe)은 옮기지 않으므로 보던 상태가 유지됨
    for (const [id, t] of next) tabs.set(id, t);
    drawTabs();
  }
});

$('search').oninput = () => render();
