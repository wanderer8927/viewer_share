'use strict';
// ── 숨김 터미널: 검색창에 terminal + Enter → 뷰어의 앱을 폴더·파일처럼 다룸 ──
const loadDirs = async () => (await req(meta('readonly').get('dirs'))) || []; // 터미널에서 다룬 폴더 (비어도 유지)
const saveDirs = list => req(meta('readwrite').put(list, 'dirs'));
// 터미널은 홈의 "Terminal" 폴더(rec.term) 안만 다룸. 그 안의 하위 폴더 목록은 따로 저장
const TERM = 'TERM';
const loadTermDirs = async () => (await req(meta('readonly').get('termdirs'))) || [];
const saveTermDirs = list => req(meta('readwrite').put(list, 'termdirs'));
const shellName = s => s.normalize('NFC').replace(/\//g, '∕');
const TXT_ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#eef0f6"/><path d="M19 12h18l10 10v30H19zM37 12v10h10M25 31h16M25 38h16M25 45h10" fill="none" stroke="#4a5070" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>');
// 겹치는 이름은 "이름 2.html"처럼
function freeName(name, taken) {
  const m = name.match(/^(.*?)(\.html?|\.txt)?$/i);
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
      apps: all.filter(r => at(r.folder) === parent).map(r => ({ id: r.id, name: name(r.name), html: r.html, txt: r.txt })),
      dirs: depth > 20 ? [] : dirs.filter(d => at(d.parent) === parent).map(d => ({ id: d.id, name: name(d.name), ...level(d.id, depth + 1) }))
    };
  };
  const top = level(null, 0);
  return { root: top.apps, dirs: top.dirs };
}
const allDirs = list => list.flatMap(d => [d, ...allDirs(d.dirs || [])]);
const allApps = tree => [...tree.root, ...allDirs(tree.dirs).flatMap(d => d.apps)];

// 터미널이 보낸 "바뀐 뒤의 모습"을 저장. 빠진 앱은 삭제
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
    ...all.filter(r => !shown.has(r.id) && !r.txt).map(r => r.name),
    ...kept.filter(([a]) => a.name === shown.get(a.id) && !byId.get(a.id).txt).map(([a]) => byId.get(a.id).name)
  ]);
  const notes = [];
  // txt 파일은 같은 폴더 안에서만 이름이 겹치지 않으면 됨
  const inDir = new Map();
  const dirNames = d => {
    const key = d ? d.id : '';
    if (!inDir.has(key)) inDir.set(key, new Set(kept
      .filter(([a, at]) => (at ? at.id : '') === key && a.name === shown.get(a.id)).map(([a]) => byId.get(a.id).name)));
    return inDir.get(key);
  };
  const rename = (name, set = taken) => {
    const out = freeName(name, set); set.add(out);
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
    const moved = rec.txt && (rec.folder || '') !== (d ? d.id : '');
    if (a.name !== shown.get(a.id) || (moved && dirNames(d).has(rec.name))) {
      rec.name = rename(a.name, rec.txt ? dirNames(d) : taken);
    } else if (moved) dirNames(d).add(rec.name);
    place(rec, d);
    const edited = rec.txt && typeof a.text === 'string' && a.text !== rec.html;
    if (edited) rec.html = a.text;
    if (edited || JSON.stringify([rec.name, rec.folder, rec.folderName]) !== was) await save(rec);
    if (edited) closeTab(rec.id); // 열려 있던 옛 내용은 닫음
  }
  for (const [a, d] of items) {
    if (!a.id && !a.src && typeof a.text === 'string' && /\.txt$/i.test(a.name)) { // 새 txt 파일
      const rec = { name: rename(a.name, dirNames(d)), html: a.text, txt: true, source: false, icon: TXT_ICON, store: {} };
      place(rec, d);
      await save(rec);
      continue;
    }
    if (byId.has(a.id) || !byId.has(a.src)) continue;
    const src = byId.get(a.src);
    const rec = { ...src, name: rename(a.name, src.txt ? dirNames(d) : taken), store: { ...src.store }, fav: false };
    if (src.txt && typeof a.text === 'string') rec.html = a.text;
    delete rec.id; delete rec.trashed;
    place(rec, d);
    const id = await save(rec);
    const s = appFiles('readonly'), k = s.getAllKeys(filesOf(src.id)), v = s.getAll(filesOf(src.id));
    await new Promise((ok, no) => { s.transaction.oncomplete = ok; s.transaction.onabort = () => no(s.transaction.error); });
    for (let i = 0; i < k.result.length; i++) await req(appFiles('readwrite').put(v.result[i], [id, k.result[i][1]]));
  }
  const still = new Set(kept.map(([a]) => a.id));
  for (const id of byId.keys()) {
    if (still.has(id)) continue;
    closeTab(id);
    await req(files('readwrite').delete(id));
    await dropFiles(id);
  }
  await saveTermDirs(dirs);
  await render();
  return { notes };
}

addEventListener('message', async e => {
  const m = e.data;
  const tab = [...tabs.values()].find(t => e.source === t.frame.contentWindow);
  if (!tab || !tab.rec.terminal || !m || m.viewerShell !== 1) return; // 숨김 터미널로 지정한 앱만
  const win = e.source;
  if (m.op === 'value') { $('proxy').value = String(m.value); return; }
  if (m.op === 'cwd') return;
  const reply = data => win.postMessage({ viewerShell: 1, req: m.req, ...data }, '*');
  if (m.op === 'tree' && $('proxy').value) typed();
  try {
    if (m.op === 'tree') reply({ ok: true, result: await snapshot() });
    else if (m.op === 'apply') reply({ ok: true, result: await applyTree(m.tree) });
    else reply({ ok: false, error: 'unknown op' });
  } catch (err) { reply({ ok: false, error: String(err && err.message || err) }); }
});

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
  } else if (rec.name !== 'Terminal') { rec.name = 'Terminal'; await save(rec); }
  if (html && rec.html !== html) {
    closeTab(rec.id);
    rec.html = html;
    await save(rec);
  }
  await render();
  run(rec);
}
$('search').addEventListener('keydown', async e => {
  if (e.key !== 'Enter' || e.isComposing || searched() !== 'terminal') return;
  e.preventDefault();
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
const typed = () => toTerm({ value: $('proxy').value, caret: $('proxy').selectionStart, end: $('proxy').selectionEnd });
$('proxy').addEventListener('input', typed);
$('proxy').addEventListener('keyup', e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || $('proxy').selectionStart !== $('proxy').selectionEnd) typed(); });
$('proxy').addEventListener('keydown', e => {
  // 한글 자판의 Shift 대문자: Terminal.html 의 입력칸과 같은 처리
  const k = /^Key([A-Z])$/.exec(e.code);
  if (k && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !/^[A-Za-z]$/.test(e.key)) {
    e.preventDefault();
    const el = $('proxy');
    el.setRangeText(k[1], el.selectionStart, el.selectionEnd, 'end');
    typed();
    return;
  }
  if (e.isComposing || !['Enter', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.key)) return;
  if (e.shiftKey && e.key.startsWith('Arrow')) return; // Shift+↑↓는 지난 명령이 아니라 선택
  e.preventDefault();
  typed();
  toTerm({ key: e.key });
  if (e.key === 'Enter') $('proxy').value = '';
});
