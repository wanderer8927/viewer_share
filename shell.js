'use strict';
// ── 숨김 터미널: 검색창에 terminal → 분할 화면, 뷰어의 앱을 폴더·파일처럼 다룸 ──
const loadDirs = async () => (await req(meta('readonly').get('dirs'))) || []; // 터미널에서 다룬 폴더 (비어도 유지)
const saveDirs = list => req(meta('readwrite').put(list, 'dirs'));
// 터미널은 홈의 "Terminal" 폴더(rec.term) 안만 다룸. 그 안의 하위 폴더 목록은 따로 저장
const TERM = 'TERM';
const loadTermDirs = async () => (await req(meta('readonly').get('termdirs'))) || [];
const saveTermDirs = list => req(meta('readwrite').put(list, 'termdirs'));
const shellName = s => s.normalize('NFC').replace(/\//g, '∕');
// 겹치는 이름은 "이름 2.html"처럼
function freeName(name, taken) {
  const m = name.match(/^(.*?)(\.html?)?$/i);
  let out = name;
  for (let n = 2; taken.has(out); n++) out = `${m[1]} ${n}${m[2] || ''}`;
  return out;
}

async function snapshot() {
  const all = (await load()).filter(r => r.term && !r.terminal).sort(byOrder);
  const dirs = (await loadTermDirs()).sort(byOrder);
  const known = new Set(dirs.map(d => d.id));
  const at = id => id && known.has(id) ? id : null;
  const level = (parent, depth) => {
    const taken = new Set();
    const name = s => { const out = freeName(shellName(s), taken); taken.add(out); return out; };
    return {
      apps: all.filter(r => at(r.folder) === parent).map(r => ({ id: r.id, name: name(r.name), html: r.html })),
      dirs: depth > 20 ? [] : dirs.filter(d => at(d.parent) === parent).map(d => ({ id: d.id, name: name(d.name), ...level(d.id, depth + 1) }))
    };
  };
  const top = level(null, 0);
  return { root: top.apps, dirs: top.dirs };
}
const allDirs = list => list.flatMap(d => [d, ...allDirs(d.dirs || [])]);
const allApps = tree => [...tree.root, ...allDirs(tree.dirs).flatMap(d => d.apps)];

// 터미널이 보낸 "바뀐 뒤의 모습"을 저장. 빠진 앱은 지우지 않고 휴지통으로
async function applyTree(want) {
  const before = await snapshot();
  const shown = new Map(allApps(before).map(a => [a.id, a.name]));
  const all = await load();
  const byId = new Map(all.filter(r => shown.has(r.id)).map(r => [r.id, r]));
  const oldDirs = await loadTermDirs();
  const had = new Set(allDirs(before.dirs).map(d => d.id));
  const used = new Set();
  const dirs = [];
  const items = want.root.map(a => [a, null]);
  const walk = (list, parent) => list.forEach(w => {
    const id = had.has(w.id) && !used.has(w.id) ? w.id : uid(); // 복사한 폴더는 새 id
    used.add(id);
    const d = { id, name: String(w.name), parent, order: oldDirs.find(x => x.id === id)?.order };
    dirs.push(d);
    items.push(...w.apps.map(a => [a, d]));
    walk(w.dirs || [], id);
  });
  walk(want.dirs, undefined);
  const kept = items.filter(([a]) => byId.has(a.id));
  const taken = new Set([ // Terminal 밖의 앱 이름과도 겹치지 않게
    ...all.filter(r => !shown.has(r.id)).map(r => r.name),
    ...kept.filter(([a]) => a.name === shown.get(a.id)).map(([a]) => byId.get(a.id).name)
  ]);
  const notes = [];
  const rename = name => {
    const out = freeName(name, taken); taken.add(out);
    if (out !== name) notes.push(`이름이 겹쳐서 "${out}"(으)로 저장했어`);
    return out;
  };
  const place = (rec, d) => {
    rec.term = true;
    if (d) { rec.folder = d.id; rec.folderName = d.name; }
    else { delete rec.folder; delete rec.folderName; }
  };
  for (const [a, d] of kept) {
    const rec = byId.get(a.id);
    const was = JSON.stringify([rec.name, rec.folder, rec.folderName]);
    if (a.name !== shown.get(a.id)) { rec.name = rename(a.name); renameNotes(rec); }
    place(rec, d);
    if (JSON.stringify([rec.name, rec.folder, rec.folderName]) !== was) await save(rec);
  }
  for (const [a, d] of items) {
    if (byId.has(a.id) || !byId.has(a.src)) continue;
    const src = byId.get(a.src);
    const rec = { ...src, name: rename(a.name), store: { ...src.store }, fav: false };
    delete rec.id; delete rec.trashed;
    place(rec, d);
    const id = await save(rec);
    const s = appFiles('readonly'), k = s.getAllKeys(filesOf(src.id)), v = s.getAll(filesOf(src.id));
    await new Promise((ok, no) => { s.transaction.oncomplete = ok; s.transaction.onabort = () => no(s.transaction.error); });
    for (let i = 0; i < k.result.length; i++) await req(appFiles('readwrite').put(v.result[i], [id, k.result[i][1]]));
  }
  const still = new Set(kept.map(([a]) => a.id));
  for (const [id, rec] of byId) {
    if (still.has(id)) continue;
    rec.trashed = Date.now();
    await save(rec);
    closeTab(id);
  }
  await saveTermDirs(dirs);
  await render();
  await drawLive();
  return { notes };
}

addEventListener('message', async e => {
  const m = e.data;
  const tab = [...tabs.values()].find(t => e.source === t.frame.contentWindow);
  if (!tab || !tab.rec.terminal || !m || m.viewerShell !== 1) return; // 숨김 터미널로 지정한 앱만
  const win = e.source;
  if (m.op === 'value') { $('proxy').value = String(m.value); return; }
  if (m.op === 'cwd') { liveAt = Array.isArray(m.path) ? m.path.map(String) : []; return drawLive(); }
  const reply = data => win.postMessage({ viewerShell: 1, req: m.req, ...data }, '*');
  if (m.op === 'tree' && $('proxy').value) typed();
  try {
    if (m.op === 'tree') reply({ ok: true, result: await snapshot() });
    else if (m.op === 'apply') reply({ ok: true, result: await applyTree(m.tree) });
    else reply({ ok: false, error: 'unknown op' });
  } catch (err) { reply({ ok: false, error: String(err && err.message || err) }); }
});

// ── 분할 화면의 미리보기 ──
let seen = null;
let full = false; // 터미널 전체화면 여부 (마지막 선택 기억)
try { full = localStorage.getItem('vs-full') === '1'; } catch {}
let liveAt = []; // 터미널이 지금 들어가 있는 폴더 이름 경로
let liveShown = '';
async function drawLive() {
  const on = !!tabs.get(current)?.rec.terminal;
  $('split').hidden = !on;
  $('split').textContent = full ? '분할 화면' : '전체 화면';
  $('live').hidden = !on || full;
  if (!on || full) { seen = null; return; }
  const snap = await snapshot();
  // 터미널이 들어간 폴더를 찾아 그 안만 보여 줌
  let here = { apps: snap.root, dirs: snap.dirs }, hereId = '';
  const path = [];
  for (const name of liveAt) {
    const next = here.dirs.find(d => d.name === name);
    if (!next) break;
    here = next; hereId = next.id; path.push(name);
  }
  if (hereId !== liveShown) { seen = null; liveShown = hereId; } // 폴더를 옮긴 것은 '바뀜'으로 표시하지 않음
  $('livePath').textContent = ['내 뷰어', ...path].join(' / ');
  const trash = (await loadAll()).filter(r => r.trashed);
  const recs = new Map((await load()).map(r => [r.id, r]));
  const now = new Map();
  const mark = (node, key, value) => {
    now.set(key, value);
    if (seen && seen.get(key) !== value) node.classList.add('changed');
    return node;
  };
  const tile = (a, where) => {
    const li = el('li');
    li.append(iconEl(recs.get(a.id)), el('span', 'name', a.name));
    return mark(li, 'a' + a.id, where + '/' + a.name);
  };
  const boxOf = d => {
    const box = el('div', 'livedir');
    const ul = el('ul');
    ul.append(...d.apps.map(a => tile(a, d.id)));
    const title = el('b', '', d.name);
    title.prepend(el('i', 'fico'));
    box.append(title, ...d.dirs.map(boxOf), ul);
    return mark(box, 'f' + d.id, d.name);
  };
  const boxes = here.dirs.map(boxOf);
  const rootList = el('ul');
  rootList.append(...here.apps.map(a => tile(a, hereId)));
  $('liveList').replaceChildren(...boxes, rootList);
  $('liveTrash').textContent = `휴지통 ${trash.length}`;
  seen = now;
}

function trashBox() {
  const box = $('menu');
  const draw = async () => {
    const gone = (await loadAll()).filter(r => r.trashed);
    $('menuTitle').textContent = '휴지통';
    $('menuApp').replaceChildren();
  $('menuVer').textContent = '';
    $('menuBack').hidden = true;
    const rows = gone.map(rec => {
      const b = el('button', 'row-btn', '복구: ' + label(rec));
      b.onclick = async () => {
        const live = await load();
        rec.name = freeName(rec.name, new Set(live.map(r => r.name)));
        delete rec.trashed;
        const dir = (await (rec.term ? loadTermDirs() : loadDirs())).find(d => d.id === rec.folder);
        if (dir) rec.folderName = dir.name;
        else if (!live.some(r => r.folder === rec.folder)) { delete rec.folder; delete rec.folderName; }
        await save(rec); await render(); await drawLive(); await draw();
      };
      return b;
    });
    if (gone.length) {
      const empty = el('button', 'row-btn del', '휴지통 비우기');
      empty.onclick = async () => {
        if (!await ask(`앱 ${gone.length}개를 완전히 지울까요?\n되돌릴 수 없습니다.`, { ok: '비우기', warn: true })) return;
        for (const rec of gone) { await req(files('readwrite').delete(rec.id)); await dropFiles(rec.id); await detachNotes(rec.id); }
        await drawLive(); await draw();
      };
      rows.push(empty);
    } else rows.push(el('p', 'hint', '☾  휴지통이 비어 있어요'));
    $('menuItems').replaceChildren(...rows);
  };
  draw();
  box.showModal();
}

// ── 열기: 터미널은 뷰어에 내장. 저장소의 Terminal.html을 그대로 씀 ──
async function openTerminal() {
  let html = '';
  try {
    const res = await fetch('Terminal.html');
    if (res.ok) html = await res.text();
  } catch {}
  // 예전에 직접 올려 숨긴 터미널이 있으면 그 자리를 써서 진행 기록을 이어감
  let rec = (await load()).find(r => r.terminal);
  if (!rec) {
    if (!html) return say('터미널을 불러오지 못했습니다. 인터넷에 연결한 뒤 다시 해 주세요.');
    rec = { name: 'Terminal', html, store: {}, terminal: true };
    rec.id = await save(rec);
  } else if (rec.name !== 'Terminal') { rec.name = 'Terminal'; await save(rec); renameNotes(rec); }
  if (html && rec.html !== html) {
    closeTab(rec.id);
    rec.html = html;
    await save(rec);
  }
  await render();
  run(rec);
}
$('liveTrash').onclick = trashBox;
$('split').onclick = () => {
  full = !full;
  try { localStorage.setItem('vs-full', full ? '1' : '0'); } catch {}
  drawLive();
};
$('search').addEventListener('input', async () => {
  if ($('search').value.trim().toLowerCase() !== 'terminal') return;
  $('search').value = '';
  $('proxy').value = '';
  $('proxy').focus(); // 누른 직후에 옮겨야 아이패드에서도 입력이 이어짐
  await openTerminal();
});

// ── 누르지 않아도 바로 입력: 뷰어의 숨은 입력란에 친 글자를 터미널로 전달 ──
// 터미널 화면을 누르면 커서가 터미널 안으로 옮겨가고 이 입력란은 쓰이지 않음
const toTerm = data => {
  const tab = tabs.get(current);
  if (!tab?.rec.terminal || $('view').hidden) return $('proxy').blur();
  tab.frame.contentWindow.postMessage({ viewerShell: 1, op: 'key', ...data }, '*');
};
const typed = () => toTerm({ value: $('proxy').value, caret: $('proxy').selectionStart });
$('proxy').addEventListener('input', typed);
$('proxy').addEventListener('keyup', e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) typed(); });
$('proxy').addEventListener('keydown', e => {
  if (e.isComposing || !['Enter', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.key)) return;
  e.preventDefault();
  typed();
  toTerm({ key: e.key });
  if (e.key === 'Enter') $('proxy').value = '';
});
