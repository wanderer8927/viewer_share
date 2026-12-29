'use strict';
// ── 수정 노트와 백업 ──
let groups = []; // { id, name, fileId, items: [{ id, text, done, at }] }
let groupId = null;
const ALL = 'all', SUM = 'sum'; // 전체 수정사항 / 모든 노트 모아보기(저장되는 노트가 아님)
const drafts = {};
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const meta = mode => db.transaction('meta', mode).objectStore('meta');
const saveNotes = () => req(meta('readwrite').put(groups, 'notes'))
  .then(() => { drawSync(); queueSync(); })
  .catch(() => say('노트를 저장하지 못했습니다. 저장 공간을 확인해 주세요.'));
async function loadNotes() {
  groups = (await req(meta('readonly').get('notes'))) || [];
  sync = (await req(meta('readonly').get('sync'))) || null;
  // 예전 파일 이름으로 만들어진 노트는 Terminal로 바꿈
  const old = groups.filter(g => /^(terminal[._ ]?dojo(\.html)?|터미널)$/i.test(g.name));
  for (const g of old) g.name = 'Terminal';
  if (old.length) await saveNotes();
  drawSync(); queueSync();
}
function renameNotes(rec) {
  const g = groups.find(x => x.fileId === rec.id);
  if (g) { g.name = rec.name; saveNotes(); }
}
async function detachNotes(fileId) {
  for (const g of groups) if (g.fileId === fileId) g.fileId = null;
  groups = groups.filter(g => g.fileId || g.items.length);
  await saveNotes();
}
const group = () => groups.find(g => g.id === groupId);

// fileId를 주면 그 앱의 노트를 엶 (없으면 만듦)
async function openNotes(fileId) {
  // 앱에 속하지 않는 전체 수정사항
  if (!groups.some(g => g.id === ALL)) groups.push({ id: ALL, name: '전체', fileId: null, items: [] });
  const all = (await load()).filter(r => !r.terminal || r.id === fileId);
  for (const rec of all) {
    let g = groups.find(x => x.fileId === rec.id);
    if (!g) { // 같은 이름의 연결 안 된 노트가 있으면 이어 붙임
      g = groups.find(x => !x.fileId && x.id !== ALL && x.name === rec.name);
      if (g) g.fileId = rec.id;
      else groups.push({ id: uid(), name: rec.name, fileId: rec.id, items: [] });
    }
  }
  const wanted = fileId && groups.find(g => g.fileId === fileId);
  if (wanted) groupId = wanted.id;
  else if (!fileId || !group()) groupId = ALL;
  $('panel').hidden = false;
  drawNotes();
}

const inOrder = () => [...groups].sort((a, b) => (b.id === ALL) - (a.id === ALL) || a.name.localeCompare(b.name, 'ko'));
const shownItems = g => g.items;

function itemRow(g, it) {
  const li = document.createElement('li');
  li.classList.toggle('seen', !!it.seen);
  li.classList.toggle('editing', editing?.id === it.id);
  // 항목을 누르면 '확인함' 표시 (다시 누르면 해제). 스크롤하다 닿은 것은 빼고 셈
  li.onpointerdown = e => { press = { x: e.clientX, y: e.clientY, sliding: Date.now() - scrolledAt < 200 }; };
  // click 대신 pointerup: 빠르게 두 번 누를 때 확대 방지 코드가 두 번째 click 을 막아도 바로 바뀜
  li.onpointerup = e => {
    if (e.button || e.target.closest('button')) return;
    if (!press || press.sliding || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) return;
    it.seen = !it.seen;
    li.classList.toggle('seen', it.seen);
    saveNotes();
  };
  const body = document.createElement('div');
  body.className = it.done ? 'body done' : 'body';
  body.textContent = it.text;
  const btn = (text, fn) => {
    const b = document.createElement('button');
    b.className = 'sub'; b.textContent = text; b.onclick = fn; return b;
  };
  li.append(body,
    btn('수정', () => editItem(it)),
    btn('완료', () => completeItem(g, it)));
  return li;
}

// 완료: 바로 지우고, 그 자리에 5초 동안 '되돌리기' 줄을 남김
let undone = []; // { groupId, at: 되돌릴 위치, item, g }
function completeItem(g, it) {
  const at = g.items.indexOf(it);
  if (at < 0) return;
  g.items.splice(at, 1);
  for (const q of undone) if (q.groupId === g.id && q.at > at) q.at--;
  const entry = { groupId: g.id, at, item: it, g };
  undone.push(entry);
  setTimeout(() => dropUndo(entry), 5000);
  saveNotes(); drawNotes();
}
// 시간이 지나면 그 줄만 없앰 (목록을 다시 그리면 입력 중인 한글이 끊길 수 있음)
function dropUndo(entry) {
  if (!undone.includes(entry)) return;
  undone = undone.filter(q => q !== entry);
  const row = [...$('noteList').children].find(li => li.dataset.undo === entry.item.id);
  if (!row) return;
  const head = row.previousElementSibling, next = row.nextElementSibling;
  if (head?.classList.contains('head') && (!next || next.classList.contains('head'))) head.remove();
  row.remove();
}
function undoDone(entry) {
  const k = undone.indexOf(entry);
  if (k < 0) return;
  // 뒤에 있던 다른 '되돌리기' 줄의 위치를 한 칸 밀어 순서를 지킴
  undone.forEach((q, i) => {
    if (i !== k && q.groupId === entry.groupId && (q.at > entry.at || (q.at === entry.at && i > k))) q.at++;
  });
  undone.splice(k, 1);
  // 그 사이에 노트 묶음이 지워졌거나 백업을 불러왔을 수 있어 id로 다시 찾음
  let now = groups.find(x => x.id === entry.groupId);
  if (!now) groups.push(now = { ...entry.g, items: [] });
  if (!now.items.some(x => x.id === entry.item.id)) now.items.splice(entry.at, 0, entry.item);
  saveNotes(); drawNotes();
}
function undoRow(entry) {
  const li = document.createElement('li');
  li.className = 'undo';
  li.dataset.undo = entry.item.id;
  const body = document.createElement('div');
  body.className = 'body';
  body.textContent = '완료했어요';
  const b = document.createElement('button');
  b.className = 'sub'; b.textContent = '되돌리기';
  b.setAttribute('aria-label', '되돌리기: ' + entry.item.text);
  b.onclick = () => undoDone(entry);
  li.append(body, b);
  return li;
}
function rowsFor(g) {
  const rows = shownItems(g).map(it => itemRow(g, it));
  // 나중에 지운 것부터 끼워 넣어야 원래 순서가 됨
  for (const q of [...undone].reverse()) if (q.groupId === g.id) rows.splice(q.at, 0, undoRow(q));
  return rows;
}

function drawNotes() {
  const count = list => list.filter(i => !i.done).length;
  const option = (name, id, n) => new Option(name + (n ? ` (${n})` : ''), id, false, id === groupId);
  const options = inOrder().map(g => option(g.name, g.id, count(g.items)));
  options.unshift(option('모아보기', SUM, count(groups.flatMap(g => g.items))));
  $('noteApp').replaceChildren(...options);
  if (editing && (editing.groupId !== groupId || !findItem(editing.id))) editing = null;
  const g = group(), sum = groupId === SUM, plain = sum && !editing; // 모아보기에서는 고칠 때만 입력칸이 보임
  for (const id of ['noteText', 'noteSave']) { $(id).hidden = plain; $(id).disabled = !g && !editing; }
  $('noteSave').textContent = editing ? '수정 저장' : '저장';
  $('noteCopy').disabled = !g && !sum;
  $('noteDelApp').hidden = !g || !!g.fileId || g.id === ALL;
  $('noteOpen').hidden = !g?.fileId; // 앱에 연결된 노트에서만
  $('noteText').value = editing ? editing.text : drafts[groupId] || '';
  const rows = g ? rowsFor(g)
    : sum ? inOrder().flatMap(x => {
      const list = rowsFor(x);
      if (!list.length) return [];
      const head = document.createElement('li');
      head.className = 'head'; head.textContent = x.name;
      return [head, ...list];
    }) : [];
  $('noteList').replaceChildren(...rows);
  drawSync();
}

// 항목 수정: 위의 입력칸에 내용을 불러와 고친 뒤 저장
let editing = null; // { id, groupId: 입력칸을 띄운 노트 }
let press = null, scrolledAt = 0;
$('panel').addEventListener('scroll', () => { scrolledAt = Date.now(); }, true);
const findItem = id => groups.flatMap(g => g.items).find(i => i.id === id);
function editItem(it) {
  if (editing?.id === it.id) { editing = null; return drawNotes(); } // 다시 누르면 취소
  editing = { id: it.id, text: it.text, groupId };
  drawNotes();
  const field = $('noteText');
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
}
// Alt(Option)·Command·Ctrl + Enter 로 저장. (겸용 키보드의 alt 키는 아이패드에서 Command) 한글 조합이 끝난 뒤에 저장하도록 한 박자 늦춤
for (const [field, button] of [['noteText', 'noteSave']]) {
  $(field).addEventListener('keydown', e => {
    if (e.key !== 'Enter' || !(e.altKey || e.metaKey || e.ctrlKey) || e.repeat) return;
    e.preventDefault();
    setTimeout(() => $(button).click());
  });
}

$('note').onclick = () => { if ($('panel').hidden) openNotes(current); else $('panel').hidden = true; };
$('homeNotes').onclick = () => openNotes(null);
$('noteClose').onclick = () => { $('panel').hidden = true; };
$('noteApp').onchange = () => { groupId = $('noteApp').value; editing = null; drawNotes(); };
$('noteText').oninput = () => {
  if (editing) editing.text = $('noteText').value;
  else drafts[groupId] = $('noteText').value;
};
$('noteSave').onclick = () => {
  $('noteText').focus(); // 저장한 뒤 바로 다음 노트를 쓸 수 있게
  const text = $('noteText').value.trim();
  if (!text) return;
  if (editing) {
    const it = findItem(editing.id);
    if (it) { it.text = text; it.seen = false; } // 내용이 바뀌면 확인 표시도 풂
    editing = null;
    saveNotes(); return drawNotes();
  }
  group().items.unshift({ id: uid(), text, done: false, at: Date.now() });
  delete drafts[groupId];
  saveNotes(); drawNotes();
};
// 고른 노트의 앱을 뷰어의 탭으로 열기 (이미 열려 있으면 그 탭으로 이동)
$('noteOpen').onclick = async () => {
  const rec = (await load()).find(r => r.id === group()?.fileId);
  if (!rec) return say('앱을 찾지 못했습니다. 휴지통에 있는지 확인해 주세요.');
  closeFolder();
  if (rec.terminal) { $('proxy').value = ''; $('proxy').focus(); await openTerminal(); } // 누른 직후에 옮겨야 바로 입력됨
  else run(rec);
  await openNotes(rec.id); // 앱으로 옮겨가도 노트는 열린 채로
};
$('noteAddApp').onclick = async () => {
  const name = (await ask('노트를 만들 앱 이름', { input: '' }) || '').trim();
  if (!name) return;
  const g = { id: uid(), name, fileId: null, items: [] };
  groups.push(g); groupId = g.id; saveNotes(); drawNotes();
};
$('noteDelApp').onclick = async () => {
  const g = group();
  if (!await ask(`"${g.name}" 노트 ${g.items.length}개를 삭제할까요?`, { ok: '삭제', warn: true })) return;
  groups = groups.filter(x => x !== g); groupId = ALL; saveNotes(); drawNotes();
};
$('noteCopy').onclick = async () => {
  const text = (groupId === SUM ? inOrder() : [group()]).map(g => {
    const open = g.items.filter(i => !i.done);
    return open.length ? `[${g.name}] 고칠 점\n` + open.map((i, n) => `${n + 1}. ${i.text}`).join('\n') : '';
  }).filter(Boolean).join('\n\n');
  if (!text) return say('남은 항목이 없습니다.');
  try { await navigator.clipboard.writeText(text); say('복사했습니다.'); }
  catch { prompt('아래 내용을 복사해 주세요', text); }
};

// ── GitHub로 올리기 ──
// 노트는 이 기기가 원본. 인터넷이 될 때 비공개 저장소의 notes.md 로 한 방향으로만 올림
let sync = null; // { owner, repo, token, sent: { 항목 id: 내용 }, at } — 백업에는 넣지 않음
let syncing = false, syncTimer = 0, syncError = '';
const saveSync = () => req(meta('readwrite').put(sync, 'sync'));
const signatures = () => Object.fromEntries(groups.flatMap(g => g.items.map(i => [i.id, JSON.stringify([g.name, i.text, i.done])])));
function pending() {
  const now = signatures(), sent = sync?.sent || {};
  return Object.keys({ ...sent, ...now }).filter(k => now[k] !== sent[k]).length;
}
function drawSync() {
  const n = pending();
  $('noteSync').textContent = !sync ? 'GitHub 연결'
    : syncing ? '올리는 중…'
    : n ? `안 올라간 항목 ${n}개` + (!navigator.onLine ? ' · 오프라인' : syncError ? ' · 실패' : '')
    : 'GitHub에 모두 올림';
  $('syncState').textContent = syncError
    || (sync?.at ? '마지막으로 올린 때: ' + new Date(sync.at).toLocaleString('ko') : '');
}
function queueSync(delay = 3000) {
  clearTimeout(syncTimer);
  if (sync) syncTimer = setTimeout(upload, delay);
}
async function github(c, path, opt = {}) {
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}${path}`, {
      ...opt, cache: 'no-store', headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json' },
    });
  } catch { throw new Error('GitHub에 연결하지 못했습니다. 인터넷을 확인해 주세요.'); }
  if (res.ok || (res.status === 404 && opt.may404)) return res;
  const why = { 401: '접근 키가 틀렸거나 만료되었습니다.', 403: '권한이 없습니다. 접근 키의 Contents 쓰기 권한을 확인해 주세요.', 404: '저장소를 찾지 못했습니다. 이름과 접근 키의 저장소 선택을 확인해 주세요.' };
  throw new Error(why[res.status] || `올리지 못했습니다. (GitHub ${res.status})`);
}
async function requirePrivate(c) {
  if (!(await (await github(c, '')).json()).private) throw new Error('공개 저장소에는 올리지 않습니다. 저장소를 Private으로 바꿔 주세요.');
}
function markdown() {
  const body = inOrder().filter(g => g.items.length).map(g => `## ${g.name}\n\n` +
    g.items.map(i => `- [${i.done ? 'x' : ' '}] ${i.text.replace(/\n/g, '\n      ')}`).join('\n'));
  return `# 수정 노트\n\n올린 때: ${new Date().toLocaleString('sv')}\n\n${body.join('\n\n')}\n`;
}
const base64 = text => btoa(Array.from(new TextEncoder().encode(text), b => String.fromCharCode(b)).join(''));
async function upload() {
  if (!sync || syncing || !navigator.onLine || !pending()) return drawSync();
  const c = sync, snapshot = signatures(), text = markdown();
  syncing = true; syncError = ''; drawSync();
  try {
    await requirePrivate(c);
    const old = await github(c, '/contents/notes.md', { may404: true });
    const sha = old.ok ? (await old.json()).sha : undefined;
    await github(c, '/contents/notes.md', { method: 'PUT', body: JSON.stringify({ message: '수정 노트 올림', content: base64(text), sha }) });
    if (sync === c) { c.sent = snapshot; c.at = Date.now(); await saveSync(); }
  } catch (err) { syncError = err.message; }
  syncing = false; drawSync();
  if (!syncError && pending()) queueSync(); // 올리는 동안 바뀐 것
}
addEventListener('online', () => queueSync(500));
addEventListener('offline', drawSync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) queueSync(500); });
$('noteSync').onclick = () => {
  $('syncOwner').value = sync?.owner || '';
  $('syncRepo').value = sync?.repo || '';
  $('syncToken').value = '';
  $('syncToken').placeholder = sync ? '저장되어 있음 (바꿀 때만 입력)' : '접근 키';
  $('syncOff').hidden = !sync;
  drawSync();
  $('syncBox').showModal();
};
$('syncSave').onclick = async () => {
  const owner = $('syncOwner').value.trim(), repo = $('syncRepo').value.trim();
  const same = sync && sync.owner === owner && sync.repo === repo;
  const c = { owner, repo, token: $('syncToken').value.trim() || sync?.token, sent: same ? sync.sent : {}, at: same ? sync.at : 0 };
  if (!c.owner || !c.repo || !c.token) return $('syncState').textContent = '세 칸을 모두 입력해 주세요.';
  $('syncState').textContent = '확인 중…';
  try { await requirePrivate(c); }
  catch (err) { return $('syncState').textContent = err.message; }
  sync = c; syncError = ''; await saveSync();
  $('syncBox').close(); drawSync();
  say('연결했습니다.');
  upload();
};
$('syncOff').onclick = async () => {
  sync = null; syncError = ''; clearTimeout(syncTimer);
  await req(meta('readwrite').delete('sync'));
  $('syncBox').close(); drawSync();
};
$('syncClose').onclick = () => $('syncBox').close();

// ── 백업 ──
$('backup').onclick = () => $('backupBox').showModal();
$('export').onclick = async () => {
  $('backupBox').close();
  const data = { app: 'html-viewer', version: 1, files: await loadAll(), notes: groups, wallpaper: wall, dirs: await loadDirs(), termDirs: await loadTermDirs() };
  const name = `html-viewer-backup-${new Date().toLocaleDateString('sv')}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  // 아이패드에서는 공유 창의 "파일에 저장"을 사용
  if (/iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('import').onclick = () => { $('backupBox').close(); pick($('importPicker'), restore); };

// 수정노트(fix_note) 백업과 뷰어 백업을 모두 읽음. 지금 있는 내용은 지우지 않고 합침
function mergeNotes(list) {
  for (const src of list) {
    let g = groups.find(x => x.name === src.name);
    if (!g) groups.push(g = { id: uid(), name: src.name, fileId: null, items: [] });
    for (const it of src.items) {
      if (!g.items.some(x => x.id === it.id)) g.items.push({ id: String(it.id), text: String(it.text), done: !!it.done, at: Number(it.at) || Date.now() });
    }
  }
}
async function restore(f) {
  let data;
  try { data = JSON.parse(await f.text()); } catch { data = null; }
  const isNotes = list => Array.isArray(list) && list.every(g => g && typeof g.name === 'string' && Array.isArray(g.items));
  if (data && isNotes(data.apps)) { // 수정노트 백업
    mergeNotes(data.apps);
    await saveNotes();
    return say('수정노트의 메모를 가져왔습니다.');
  }
  const okFile = r => r && typeof r.name === 'string' && typeof r.html === 'string';
  if (!data || data.app !== 'html-viewer' || !Array.isArray(data.files) || !data.files.every(okFile) || !isNotes(data.notes)) {
    return say('백업 파일이 아닙니다.');
  }
  if (!await ask(`앱 ${data.files.length}개를 불러올까요?\n이름이 같은 앱은 백업 내용으로 바뀝니다.`)) return;
  for (const id of [...tabs.keys()]) closeTab(id);
  const have = await loadAll();
  for (const src of data.files) {
    const old = have.find(r => r.name === src.name);
    const rec = { ...src, store: src.store || {} };
    if (old) rec.id = old.id; else delete rec.id;
    // 터미널은 열 때마다 내장 파일로 덮어쓰므로, 백업의 내용이 터미널 권한으로 실행되지 않음
    if (old?.terminal || src.terminal) rec.terminal = true; else delete rec.terminal;
    await save(rec);
  }
  mergeNotes(data.notes);
  await saveNotes();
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
  say('불러왔습니다.');
}
