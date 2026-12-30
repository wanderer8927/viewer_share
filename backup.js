'use strict';
// ── 백업과 정보 ──
const meta = mode => db.transaction('meta', mode).objectStore('meta');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

$('backup').onclick = () => $('backupBox').showModal();
// ── 백업 파일 ── 'HVBK2\n' + 목록(JSON) 바이트 수 + '\n' + 목록 + 앱이 맡긴 파일(사진·음악 등)의 내용
// 파일 내용은 글자로 바꾸거나 한꺼번에 읽지 않고 그대로 이어 붙임
const MAGIC = 'HVBK2\n';
// Blob 이 섞인 값을 JSON 에 담을 수 있게 바꿈. 내용은 parts 에 따로 모음
function pack(v, parts) {
  const go = x => pack(x, parts);
  if (v === undefined) return { $hv: 'none' };
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Blob) return { $hv: 'blob', i: parts.push(v) - 1, type: v.type, name: v.name, at: v.lastModified };
  if (v instanceof ArrayBuffer) return { $hv: 'buffer', i: parts.push(new Blob([v])) - 1 };
  if (ArrayBuffer.isView(v)) return { $hv: 'view', i: parts.push(new Blob([v])) - 1, kind: v.constructor.name };
  if (v instanceof Date) return { $hv: 'date', at: v.getTime() };
  if (v instanceof Map) return { $hv: 'map', list: [...v].map(([k, x]) => [go(k), go(x)]) };
  if (v instanceof Set) return { $hv: 'set', list: [...v].map(go) };
  if (Array.isArray(v)) return v.map(go);
  const list = Object.entries(v).map(([k, x]) => [k, go(x)]);
  return '$hv' in v ? { $hv: 'object', list } : Object.fromEntries(list);
}
async function unpack(v, parts) {
  const go = x => unpack(x, parts);
  const each = async list => { const out = []; for (const x of list) out.push(await go(x)); return out; };
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return each(v);
  const entries = async list => { const out = []; for (const [k, x] of list) out.push([k, await go(x)]); return out; };
  switch (v.$hv) {
    case undefined: return Object.fromEntries(await entries(Object.entries(v)));
    case 'object': return Object.fromEntries(await entries(v.list));
    case 'none': return undefined;
    case 'blob': {
      const b = parts[v.i];
      const type = String(v.type || '');
      return typeof v.name === 'string' ? new File([b], v.name, { type, lastModified: v.at }) : b.slice(0, b.size, type);
    }
    case 'buffer': return parts[v.i].arrayBuffer();
    case 'view': {
      const buf = await parts[v.i].arrayBuffer();
      return new (v.kind === 'DataView' ? DataView : globalThis[v.kind])(buf);
    }
    case 'date': return new Date(v.at);
    case 'map': return new Map(await each(v.list));
    case 'set': return new Set(await each(v.list));
    default: throw new Error('알 수 없는 백업 내용');
  }
}
async function makeBackup() {
  const apps = await loadAll();
  const s = appFiles('readonly'), k = s.getAllKeys(), v = s.getAll();
  await new Promise((ok, no) => { s.transaction.oncomplete = ok; s.transaction.onabort = () => no(s.transaction.error); });
  const ids = new Set(apps.map(r => r.id)), parts = [], appfiles = [];
  k.result.forEach(([id, name], i) => {
    const value = v.result[i];
    // 앱에 저장해 둔 GitHub 토큰(파일함의 연결 설정)은 백업에 넣지 않음
    if (!ids.has(id) || typeof value?.token === 'string') return;
    appfiles.push([id, name, pack(value, parts)]);
  });
  const head = new Blob([JSON.stringify({ app: 'html-viewer', version: 2, files: apps, notes: (await req(meta('readonly').get('notes'))) || [], wallpaper: wall,
    dirs: await loadDirs(), termDirs: await loadTermDirs(), appfiles, sizes: parts.map(p => p.size) })]);
  const name = `html-viewer-backup-${new Date().toLocaleDateString('sv')}.json`;
  return new File([MAGIC, `${head.size}\n`, head, ...parts], name, { type: 'application/json' });
}
// 새 형식과 예전 형식(JSON 하나)을 모두 읽음. 읽을 수 없으면 null
async function readBackup(f) {
  try {
    const start = await f.slice(0, 32).text();
    if (!start.startsWith(MAGIC)) return { data: JSON.parse(await f.text()), parts: [] };
    const length = start.slice(MAGIC.length).split('\n')[0];
    let at = MAGIC.length + length.length + 1;
    const data = JSON.parse(await f.slice(at, at += Number(length)).text());
    const parts = data.sizes.map(n => f.slice(at, at += n));
    return at === f.size ? { data, parts } : null; // 덜 저장된 파일
  } catch { return null; }
}
$('export').onclick = async () => {
  $('backupBox').close();
  let file;
  try { file = await makeBackup(); }
  catch (err) { return say('백업 파일을 만들지 못했습니다: ' + err.message); }
  // 아이패드에서는 공유 창의 "파일에 저장"을 사용
  if (/iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (err) {
      if (err.name === 'AbortError') return;
      // 파일이 커서 만드는 데 오래 걸리면 공유 창이 거절되므로 한 번 더 눌러 달라고 함
      if (err.name === 'NotAllowedError' && await ask('백업 파일을 만들었습니다.', { ok: '저장' })) {
        try { await navigator.share({ files: [file] }); return; }
        catch (again) { if (again.name === 'AbortError') return; }
      }
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
// ── 정보 ── 검색창에 info 나 information 을 치고 Enter: 저장 공간과 앱별 크기
const sizeText = n => {
  let i = 0;
  while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return `${i && n < 10 ? n.toFixed(1) : Math.round(n)}${['B', 'KB', 'MB', 'GB'][i]}`;
};
async function appSizes() {
  const s = appFiles('readonly'), k = s.getAllKeys(), v = s.getAll();
  await new Promise((ok, no) => { s.transaction.oncomplete = ok; s.transaction.onabort = () => no(s.transaction.error); });
  const kept = new Map();
  k.result.forEach(([id], i) => {
    const parts = [], text = new Blob([JSON.stringify(pack(v.result[i], parts))]);
    kept.set(id, (kept.get(id) || 0) + parts.reduce((sum, p) => sum + p.size, text.size));
  });
  const sizes = new Map();
  for (const r of await loadAll()) {
    // 숨긴 앱(터미널, 사진 보관함)은 이름을 드러내지 않고 합쳐서 보여 줌
    const name = r.hidden || r.terminal || r.trashed ? '기타' : r.name;
    const size = new Blob([r.html, JSON.stringify(r.store || {})]).size + (kept.get(r.id) || 0);
    sizes.set(name, (sizes.get(name) || 0) + size);
  }
  return [...sizes].sort((a, b) => b[1] - a[1]);
}
async function openInfo() {
  const list = $('infoList');
  const row = (label, value) => {
    const line = el('div', 'history-row');
    line.append(el('span', '', label), el('span', 'history-when', value));
    return line;
  };
  list.replaceChildren(el('p', 'hint', '계산하는 중'));
  $('infoBox').showModal();
  const space = await navigator.storage?.estimate?.().catch(() => null);
  const sizes = await appSizes();
  list.replaceChildren(
    row('뷰어 버전', $('viewerVer').textContent),
    row('사용 중', space ? sizeText(space.usage) : '알 수 없음'),
    row('한도 (약)', space ? sizeText(space.quota) : '알 수 없음'),
    el('p', 'hint', '앱별 크기'),
    ...sizes.map(([name, size]) => row(name, sizeText(size))));
}
$('search').addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.isComposing || !['info', 'information'].includes(searched())) return;
  e.preventDefault();
  $('search').value = '';
  $('search').blur();
  render();
  openInfo().catch(() => say('정보를 불러오지 못했습니다.'));
});

$('import').onclick = () => { $('backupBox').close(); pick($('importPicker'), restore); };

async function restore(f) {
  const { data, parts } = await readBackup(f) || {};
  const okFile = r => r && typeof r.name === 'string' && typeof r.html === 'string';
  if (!data || data.app !== 'html-viewer' || !Array.isArray(data.files) || !data.files.every(okFile)) {
    return say('백업 파일이 아닙니다.');
  }
  const kept = Array.isArray(data.appfiles) ? data.appfiles : [];
  const count = kept.length ? `\n앱에 저장한 파일 ${kept.length}개도 함께 불러옵니다.` : '';
  if (!await ask(`앱 ${data.files.length}개를 불러올까요?\n이름이 같은 앱은 백업 내용으로 바뀝니다.${count}`)) return;
  for (const id of [...tabs.keys()]) closeTab(id);
  const have = await loadAll();
  const newIds = new Map(); // 백업 속 앱 id → 지금 앱 id
  for (const src of data.files) {
    // txt 파일은 폴더가 다르면 이름이 같아도 다른 파일
    const old = have.find(r => r.name === src.name && !!r.txt === !!src.txt && (!src.txt || r.folder === src.folder));
    const rec = { ...src, store: src.store || {} };
    if (old) rec.id = old.id; else if (src.id !== 'gallery') delete rec.id;
    // 터미널은 열 때마다 내장 파일로 덮어쓰므로, 백업의 내용이 터미널 권한으로 실행되지 않음
    if (old?.terminal || src.terminal) rec.terminal = true; else delete rec.terminal;
    if (old?.hidden || src.hidden) rec.hidden = true; else delete rec.hidden;
    newIds.set(src.id, await save(rec));
  }
  // 앱이 맡긴 파일. 지금 있는 것은 지우지 않고, 이름이 같은 것만 백업 내용으로 바꿈
  let failed = 0;
  for (const [from, name, packed] of kept) {
    if (!newIds.has(from)) continue;
    try {
      const value = await unpack(packed, parts);
      const s = appFiles('readwrite');
      const end = new Promise((ok, no) => { s.transaction.oncomplete = ok; s.transaction.onabort = () => no(s.transaction.error); });
      s.put(value, [newIds.get(from), name]);
      await end;
    } catch { failed++; }
  }
  // 예전 버전에서 적어 둔 노트는 화면에는 없지만 백업에 담아 옮김
  if (Array.isArray(data.notes) && data.notes.length && !(await req(meta('readonly').get('notes')))?.length) {
    await req(meta('readwrite').put(data.notes, 'notes'));
  }
  if (Array.isArray(data.dirs)) {
    const dirs = await loadDirs();
    await saveDirs([...dirs, ...data.dirs.filter(d => d && d.id && d.name && !dirs.some(x => x.id === d.id))]);
  }
  if (Array.isArray(data.termDirs)) {
    const dirs = await loadTermDirs();
    await saveTermDirs([...dirs, ...data.termDirs.filter(d => d && d.id && d.name && !dirs.some(x => x.id === d.id))]);
  }
  if (data.wallpaper) await setWall(data.wallpaper);
  await render();
  say(failed ? `불러왔습니다. 저장한 파일 ${failed}개는 저장 공간이 부족하거나 읽을 수 없어 빠졌습니다.` : '불러왔습니다.');
}
