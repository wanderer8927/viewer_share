'use strict';
// ── 홈 화면: 폴더, 메뉴, 배경화면, 되돌리기, 열고 닫는 효과 ──

// ── 팝업 ──
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
// 브라우저 기본 창 대신 쓰는 묻는 창. 취소하면 null(입력) / false(확인)
let asking = Promise.resolve();
function ask(text, { input, cancel = true, ok = '확인', warn = false } = {}) {
  const open = () => new Promise(done => {
    const box = $('ask'), field = $('askInput');
    $('askText').textContent = text;
    field.hidden = input === undefined;
    field.value = input ?? '';
    $('askNo').hidden = !cancel;
    $('askYes').textContent = ok;
    $('askYes').className = warn ? 'warn' : '';
    $('askNo').onclick = () => box.close();
    box.returnValue = '';
    box.onclose = () => done(box.returnValue === 'ok' ? (input === undefined ? true : field.value) : input === undefined ? false : null);
    box.showModal();
    if (input !== undefined) field.select();
  });
  return asking = asking.then(open, open);
}
const say = text => ask(text, { cancel: false });
// 팝업 바깥 여백을 누르면 닫힘
for (const box of document.querySelectorAll('dialog')) {
  let outside = false;
  const isOut = e => e.target === box;
  box.addEventListener('pointerdown', e => { outside = isOut(e); });
  box.addEventListener('click', e => { if (outside && isOut(e)) box.close(); outside = false; });
}

// 검색창 옆 + 버튼: 누르면 펼치고, 다른 곳이나 항목을 누르면 접음
document.addEventListener('click', e => {
  const open = !!e.target.closest('#more') && !$('dock').classList.contains('open');
  $('dock').classList.toggle('open', open);
  $('more').setAttribute('aria-expanded', open);
});

$('home').addEventListener('click', e => {
  if (!$('panel').hidden && !e.target.closest('#homeNotes')) $('panel').hidden = true;
});

// ── 길게 눌러 뜨는 메뉴 (단계별) ──
const LINE = {
  '즐겨찾기': 'M12 4l2.4 5 5.4.7-4 3.800 1 5.4-4.800-2.700-4.800 2.700 1-5.400-4-3.800 5.400-.7z',
  '즐겨찾기 해제': 'M12 4l2.4 5 5.4.7-4 3.800 1 5.4-4.800-2.700-4.800 2.700 1-5.400-4-3.800 5.400-.7zM4 4l16 16',
  '설정': 'M4 8h9M19 8h1M4 16h1M11 16h9M16 5v6M8 13v6',
  '폴더에서 빼기': 'M3 7h6l2 2h10v10H3zM12 17v-5M9.5 14.5L12 12l2.5 2.5',
  '삭제': 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  '이름 변경': 'M5 19h4L19 9l-4-4L5 15zM13 7l4 4',
  '파일 교체 (입력 내용 유지)': 'M5 9a7 7 0 0112-3l2 2M19 4v4h-4M19 15a7 7 0 01-12 3l-2-2M5 20v-4h4',
  '아이콘': 'M4 5h16v14H4zM4 17l5-5 4 4 3-3 4 4',
  'GitHub에서 가져오기': 'M12 4v11M8 11l4 4 4-4M5 20h14',
  '자동 업데이트': 'M5 9a7 7 0 0112-3l2 2M19 4v4h-4M19 15a7 7 0 01-12 3l-2-2M5 20v-4h4',
  '사진에서 고르기': 'M4 5h16v14H4zM4 17l5-5 4 4 3-3 4 4',
  '이모지 입력': 'M12 3a9 9 0 100 18 9 9 0 000-18zM8.5 14q3.500 3 7 0M9 9.500v.5M15 9.500v.5'
};
const lineIcon = d => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
};
// 앱 파일 안에 적힌 버전 찾기 (meta, VERSION 상수, id="ver", 버전만 적힌 태그 순)
function appVersion(html = '') {
  const found = [
    /<meta\s+name=["']version["']\s+content=["']([^"']{1,20})["']/i,
    /\b(?:APP_)?VERSION\s*=\s*["'](v?\d+(?:\.\d+)*)["']/,
    /\bid=["']ver["'][^>]*>\s*(v\d+(?:\.\d+)*)\s*</,
    />\s*(v\d+(?:\.\d+)*)\s*<\//,
  ].map(re => html.match(re)).find(Boolean);
  return found ? found[1].replace(/^(?=\d)/, 'v') : '';
}
function menu(rec) {
  const box = $('menu');
  const done = async () => { await save(rec); drawTabs(); await render(); };
  const run = fn => async () => { box.close(); await fn(); };
  const page = (title, rows, back) => {
    $('menuTitle').textContent = title;
    $('menuApp').replaceChildren(...(back ? [] : [iconEl(rec)]));
    $('menuVer').textContent = back ? '' : appVersion(rec.html);
    $('menuBack').hidden = !back;
    $('menuBack').onclick = back || null;
    $('menuItems').replaceChildren(...rows.map(([text, fn, more, cls]) => {
      const b = el('button', cls || 'row-btn', text);
      if (LINE[text]) b.prepend(lineIcon(LINE[text]));
      if (more) b.append(el('span', 'chev', '›'));
      b.onclick = more ? fn : run(fn);
      return b;
    }));
  };
  const rename = async () => {
    const name = (await ask('새 이름', { input: rec.name }) || '').trim();
    if (name) { rec.name = name; renameNotes(rec); return done(); }
  };
  const replace = () => pick($('replacePicker'), async f => {
    rec.html = decode(await f.arrayBuffer());
    if (!rec.customIcon) rec.icon = await findIcon(rec.html);
    await done();
    if (tabs.has(rec.id)) mount(tabs.get(rec.id));
    await say('파일을 교체했습니다.');
  });
  const icons = () => page('아이콘', [
    ['GitHub에서 가져오기', async () => {
      const input = await ask('저장소 (아이디/저장소)', { input: rec.repo || '' });
      if (!input) return;
      try {
        await githubIcon(rec, input);
        rec.emoji = ''; rec.customIcon = true; await done();
      } catch (err) {
        await say(err instanceof TypeError ? '인터넷 연결을 확인해 주세요.' : err.message);
      }
    }],
    ['사진에서 고르기', () => pick($('iconPicker'), async f => {
      rec.icon = await shrink(f); rec.emoji = ''; rec.customIcon = true; await done();
    })],
    ['이모지 입력', async () => {
      const v = await ask('이모지 한 글자 (비우면 원래 아이콘)', { input: rec.emoji || '' });
      if (v === null) return;
      rec.emoji = [...new Intl.Segmenter().segment(v.trim())][0]?.segment || '';
      if (!rec.emoji) { rec.customIcon = false; rec.icon = undefined; }
      return done();
    }]
  ], settings);
  const settings = () => page('설정', [
    ['이름 변경', rename],
    ['파일 교체 (입력 내용 유지)', replace],
    ['아이콘', icons, true],
    ['자동 업데이트', sources, true]
  ], main);
  // 어느 GitHub 파일을 따라갈지 고름
  const sources = async () => {
    let list;
    try { list = await catalog(); }
    catch { return say('인터넷 연결을 확인해 주세요.'); }
    const row = (text, value) => [(rec.source === value ? '✓ ' : '') + text, async () => {
      rec.source = value;
      await done();
      await updating;
      await updateApps(true);
    }];
    page('자동 업데이트', [...list.map(a => row(a.file, a.file)), row('끄기', false)], settings);
  };
  const main = () => page(label(rec), [
    [rec.fav ? '즐겨찾기 해제' : '즐겨찾기', () => { rec.fav = !rec.fav; return done(); }],
    ['설정', settings, true],
    ...(rec.folder || rec.term ? [['폴더에서 빼기', () => leaveFolder('a' + rec.id)]] : []),
    ['삭제', () => removeApp(rec), false, 'row-btn del']
  ]);
  main();
  box.showModal();
}

// ── 삭제와 되돌리기 ──
async function removeApp(rec) {
  const noteIds = groups.filter(g => g.fileId === rec.id).map(g => g.id);
  closeTab(rec.id);
  await req(files('readwrite').delete(rec.id));
  await detachNotes(rec.id);
  await render();
  await drawFolder();
  const toast = el('div', 'toast', `"${label(rec)}" 삭제`);
  const undo = el('button', '', '되돌리기');
  toast.append(undo);
  $('toasts').append(toast);
  const timer = setTimeout(() => { toast.remove(); dropFiles(rec.id).catch(() => {}); }, 8000);
  undo.onclick = async () => {
    clearTimeout(timer); toast.remove();
    await save(rec);
    for (const g of groups) if (noteIds.includes(g.id)) g.fileId = rec.id;
    await saveNotes();
    await render();
    await drawFolder();
  };
}

// ── 폴더 (폴더 안 폴더 가능) ──
// 폴더 목록은 dirs(홈) / termdirs(Terminal 안)에 { id, name, parent, order, auto } 로 저장.
// 앱은 rec.folder 로 소속을 가리킴. auto(끌어서 만든 폴더)는 비면 숨김
const byOrder = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name, 'ko');
let opened = null; // 열린 창: { term, id } (id 가 null 이면 Terminal 맨 위)

const dirsOf = term => term ? loadTermDirs() : loadDirs();
const saveDirsOf = (term, list) => term ? saveTermDirs(list) : saveDirs(list);

function folderTree(all, dirs, term) {
  const ids = new Set(dirs.map(d => d.id));
  const at = id => id && ids.has(id) ? id : null;
  const apps = parent => all.filter(r => !r.terminal && !!r.term === term && at(r.folder) === parent);
  const subs = (parent, seen = new Set()) => dirs.filter(d => at(d.parent) === parent && !seen.has(d.id)
    && (!d.auto || apps(d.id).length || subs(d.id, new Set([...seen, d.id])).length));
  const items = parent => [...subs(parent).map(dir => ({ dir, name: dir.name, order: dir.order })),
    ...apps(parent).map(rec => ({ rec, name: rec.name, order: rec.order }))].sort(byOrder);
  return { apps, subs, items };
}

// 목록에 없는 폴더(예전 방식)를 등록. 홈에서 앱 하나뿐이던 것은 원래처럼 앱으로 둠
async function migrateFolders() {
  const all = await load();
  for (const term of [false, true]) {
    const dirs = await dirsOf(term);
    const groups = new Map();
    for (const r of all) if (r.folder && !!r.term === term && !dirs.some(d => d.id === r.folder)) {
      groups.set(r.folder, [...(groups.get(r.folder) || []), r]);
    }
    if (!groups.size) continue;
    for (const [id, list] of groups) {
      if (list.length > 1 || term) {
        dirs.push({ id, name: list[0].folderName || '폴더', auto: !term, order: Math.floor(Math.min(...list.map(r => r.order ?? 1e9))) });
      } else {
        delete list[0].folder; delete list[0].folderName;
        await save(list[0]);
      }
    }
    await saveDirsOf(term, dirs);
  }
}

// 폴더 아이콘: 안의 하위 폴더와 앱을 작게 보여 줌
function folderIcon(items) {
  const box = el('span', 'ico folder');
  box.append(...items.slice(0, 6).map(i => i.rec ? iconEl(i.rec) : el('span', 'ico folder')));
  return box;
}

function appTile(rec, extra) {
  const li = el('li');
  li.dataset.id = rec.id;
  li.dataset.key = 'a' + rec.id;
  const open = el('button', 'open');
  open.append(iconEl(rec), el('span', 'name', (rec.fav ? '★ ' : '') + label(rec)));
  open.onclick = () => { const from = open.firstChild.getBoundingClientRect(); extra?.(); run(rec, from); };
  li.append(open);
  return li;
}
function dirTile(key, name, items, action) {
  const li = el('li');
  li.dataset.key = key;
  const open = el('button', 'open');
  open.append(folderIcon(items), el('span', 'name', name));
  open.onclick = action;
  li.append(open);
  return li;
}

async function drawFolder() {
  if (!opened) return;
  const { term, id } = opened;
  const all = (await load()).filter(r => !r.terminal);
  const dirs = await dirsOf(term);
  const tree = folderTree(all, dirs, term);
  const dir = dirs.find(d => d.id === id);
  if (id && !dir) return term ? openFolder(TERM) : closeFolder();
  const parent = dirs.find(d => d.id === dir?.parent);
  const path = [];
  for (let d = dir; d && path.length < 20; d = dirs.find(x => x.id === d.parent)) path.unshift(d.name);
  const tiles = tree.items(id).map(i => i.rec ? appTile(i.rec, closeFolder)
    : dirTile('f' + i.dir.id, i.dir.name, tree.items(i.dir.id), () => { opened = { term, id: i.dir.id }; drawFolder(); }));
  if (dir && (parent || term)) {
    tiles.unshift(dirTile('back', '‹ ' + (parent?.name || 'Terminal'), [], () => { opened = { term, id: parent?.id ?? null }; drawFolder(); }));
  }
  $('folderName').value = !dir ? 'Terminal' : term ? ['Terminal', ...path].join(' / ') : path.join(' / ');
  $('folderName').readOnly = !dir;
  $('folderDelete').hidden = !dir || tree.items(id).length > 0;
  $('folderList').replaceChildren(...tiles);
}
async function openFolder(key) {
  const term = key === TERM || (await loadTermDirs()).some(d => d.id === key);
  opened = { term, id: key === TERM ? null : key };
  await drawFolder();
  if (!opened) return;
  $('folder').hidden = false;
  $('folderPanel').animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function closeFolder() { opened = null; $('folder').hidden = true; }

// 홈에 놓인 순서대로 번호를 다시 매김
async function saveHomeOrder(keys) {
  const dirs = await loadDirs();
  for (const d of dirs) { const i = keys.indexOf('f' + d.id); if (i >= 0) d.order = i; }
  await saveDirs(dirs);
  if (keys.includes('f' + TERM)) await req(meta('readwrite').put(keys.indexOf('f' + TERM), 'termorder'));
  for (const rec of await load()) {
    const i = keys.indexOf('a' + rec.id);
    if (i >= 0) { rec.order = i; await save(rec); }
  }
}

// 끌어서 만든 폴더가 비면 목록에서 지움
async function pruneFolder(term, id) {
  const all = await load();
  let dirs = await dirsOf(term);
  for (let d = dirs.find(x => x.id === id); d?.auto; d = dirs.find(x => x.id === d.parent)) {
    if (all.some(r => !!r.term === term && r.folder === d.id) || dirs.some(x => x.parent === d.id)) break;
    dirs = dirs.filter(x => x !== d);
  }
  await saveDirsOf(term, dirs);
}

// 앱이나 폴더를 (홈 또는 Terminal의) parent 폴더로 옮김. parent 가 null 이면 맨 위
async function moveTo(key, term, parent, order) {
  const all = await load();
  const dirs = await dirsOf(term);
  const end = () => Math.max(-1, ...folderTree(all, dirs, term).items(parent).map(i => i.order ?? 0).filter(n => n < 1e9)) + 1;
  if (key[0] === 'a') {
    const rec = all.find(r => 'a' + r.id === key);
    if (!rec || (rec.terminal && (term || parent))) return; // 터미널 자신은 홈에 둠
    const from = { term: !!rec.term, id: rec.folder };
    rec.order = order ?? end();
    if (term) rec.term = true; else delete rec.term;
    if (parent) { rec.folder = parent; rec.folderName = dirs.find(d => d.id === parent)?.name; }
    else { delete rec.folder; delete rec.folderName; }
    await save(rec);
    if (from.id && from.id !== parent) await pruneFolder(from.term, from.id);
    return;
  }
  const id = key.slice(1);
  const fromTerm = (await loadTermDirs()).some(d => d.id === id);
  let source = await dirsOf(fromTerm);
  const dir = source.find(d => d.id === id);
  if (!dir) return;
  const inside = new Set([id]); // 옮기는 폴더와 그 하위 폴더
  for (let n = 0; n !== inside.size;) { n = inside.size; for (const d of source) if (inside.has(d.parent)) inside.add(d.id); }
  if (inside.has(parent)) return; // 자기 안으로는 못 옮김
  const from = dir.parent;
  dir.order = order ?? end();
  if (parent) dir.parent = parent; else delete dir.parent;
  if (fromTerm === term) await saveDirsOf(term, source);
  else {
    await saveDirsOf(fromTerm, source.filter(d => !inside.has(d.id)));
    await saveDirsOf(term, [...await dirsOf(term), ...source.filter(d => inside.has(d.id))]);
    for (const rec of all) if (!!rec.term === fromTerm && inside.has(rec.folder)) {
      if (term) rec.term = true; else delete rec.term;
      await save(rec);
    }
  }
  if (from && from !== parent) await pruneFolder(fromTerm, from);
}

// 끌어서 다른 아이콘 위에 놓음: 폴더면 넣고, 앱이면 둘을 묶어 새 폴더
async function addToFolder(dragKey, targetKey) {
  const here = opened || { term: false, id: null };
  if (targetKey === 'back') {
    const dirs = await dirsOf(here.term);
    return moveTo(dragKey, here.term, dirs.find(d => d.id === here.id)?.parent ?? null);
  }
  if (targetKey === 'f' + TERM) return moveTo(dragKey, true, null);
  if (targetKey[0] === 'f') {
    const id = targetKey.slice(1);
    return moveTo(dragKey, (await loadTermDirs()).some(d => d.id === id), id);
  }
  const target = (await load()).find(r => 'a' + r.id === targetKey);
  if (!target || target.terminal || dragKey[0] !== 'a') return;
  const name = (await ask('폴더 이름', { input: '폴더' }) || '').trim();
  if (!name) return;
  const term = !!target.term;
  const id = uid();
  await saveDirsOf(term, [...await dirsOf(term), { id, name, parent: target.folder, auto: true, order: target.order }]);
  await moveTo(targetKey, term, id, 0);
  await moveTo(dragKey, term, id, 1);
}

// 한 단계 밖으로
async function leaveFolder(key) {
  const rec = (await load()).find(r => 'a' + r.id === key);
  const term = rec ? !!rec.term : (await loadTermDirs()).some(d => 'f' + d.id === key);
  const dirs = await dirsOf(term);
  const holder = dirs.find(d => d.id === (rec ? rec.folder : dirs.find(x => 'f' + x.id === key)?.parent));
  if (holder) await moveTo(key, term, holder.parent ?? null, holder.order === undefined ? undefined : holder.order + .5);
  else if (term) await moveTo(key, false, null);
  await render();
  await drawFolder();
}

$('folderName').onchange = async () => {
  if (!opened?.id) return;
  const { term, id } = opened;
  // 경로 끝의 이름만 새 이름으로
  const name = $('folderName').value.split(' / ').pop().trim() || '폴더';
  await saveDirsOf(term, (await dirsOf(term)).map(d => d.id === id ? { ...d, name } : d));
  for (const rec of await load()) if (rec.folder === id) { rec.folderName = name; await save(rec); }
  await render();
  await drawFolder();
};
$('folderNew').onclick = async () => {
  const { term, id } = opened;
  const name = (await ask('새 폴더 이름', { input: '' }) || '').trim();
  if (!name) return;
  const dirs = await dirsOf(term);
  const order = folderTree(await load(), dirs, term).items(id).length;
  await saveDirsOf(term, [...dirs, { id: uid(), name, parent: id ?? undefined, order }]);
  await render();
  await drawFolder();
};
$('folderDelete').onclick = async () => {
  const { term, id } = opened;
  const dirs = await dirsOf(term);
  const parent = dirs.find(d => d.id === id)?.parent;
  await saveDirsOf(term, dirs.filter(d => d.id !== id));
  if (parent || term) { opened = { term, id: parent ?? null }; await drawFolder(); } else closeFolder();
  await render();
};
$('folder').onclick = e => { if (e.target === $('folder')) closeFolder(); };

const appMenu = async li => {
  const rec = (await load()).find(r => r.id === Number(li.dataset.id));
  if (rec) menu(rec);
};
// 앱은 어디에나, 폴더는 폴더 위에만 놓아 넣을 수 있음
const canMerge = (drag, target) => {
  const from = drag.dataset.key, to = target.dataset.key;
  if (from === 'f' + TERM || from === 'back') return false;
  return from[0] === 'a' || to[0] === 'f' || to === 'back';
};
const onHold = li => li.dataset.id ? appMenu(li) : li.dataset.key !== 'back' && openFolder(li.dataset.key.slice(1));
sortable($('list'), 'li', {
  canDrag: () => !$('search').value.trim(),
  scroller: $('home'),
  canMerge,
  onHold,
  onDrop: async (els, { el: held, merge, cancelled }) => {
    if (cancelled) return render();
    if (merge) await addToFolder(held.dataset.key, merge.dataset.key);
    else {
      await saveHomeOrder(els.map(li => li.dataset.key));
    }
    await render();
  }
});
sortable($('folderList'), 'li', {
  canDrag: () => true,
  bounds: () => $('folderPanel').getBoundingClientRect(),
  canMerge,
  onHold,
  onDrop: async (els, { el: held, merge, outside, cancelled }) => {
    const key = held.dataset.key;
    if (cancelled || key === 'back') return drawFolder();
    if (outside) return leaveFolder(key);
    if (merge) await addToFolder(key, merge.dataset.key);
    else {
      const keys = els.map(li => li.dataset.key).filter(k => k !== 'back');
      const { term } = opened;
      await saveDirsOf(term, (await dirsOf(term)).map(d => keys.includes('f' + d.id) ? { ...d, order: keys.indexOf('f' + d.id) } : d));
      for (const rec of await load()) {
        const i = keys.indexOf('a' + rec.id);
        if (i >= 0) { rec.order = i; await save(rec); }
      }
    }
    await render();
    await drawFolder();
  }
});

// ── 배경화면 ──
const WALLS = [ // [이름, 배경, 팝업 색, 아이콘 밝은 색, 어두운 색]
  ['보랏빛', 'linear-gradient(160deg,#202e78,#51309e 55%,#14121f)', '#2e2558', '#a58bff', '#6a48d8'],
  ['바다', 'linear-gradient(160deg,#084a7d,#048a9e 55%,#05233a)', '#0e4152', '#45d0da', '#12889c'],
  ['숲', 'linear-gradient(160deg,#11482a,#248a4c 55%,#0b1f13)', '#1f4630', '#74d494', '#2e8a54'],
  ['노을', 'linear-gradient(160deg,#76205a,#de5836 55%,#2e1028)', '#5c2b3d', '#ffa274', '#d85f45'],
  ['분홍', 'linear-gradient(160deg,#a8307a,#ee6595 55%,#4d1945)', '#713555', '#ff9fc2', '#d35c8b'],
  ['검정', 'linear-gradient(#000,#000)', '#2c2c2e', '#77777d', '#3a3a3f'],
  // 마지막 값 true: 밝은 배경(낮 디자인)
  ['구름', 'linear-gradient(170deg,#bcd6ff,#e3d8fb 52%,#ffe2ec)', '#8f86d8', '#b7a6f5', '#8a78dc', true],
  ['새벽 안개', 'linear-gradient(170deg,#ffe5d4,#f1dbf3 50%,#cbe2ff)', '#b886c4', '#f4b0c6', '#c585bd', true]
];
let wall = { preset: 0 };
// 화면 테마: auto(배경에 맞춤) / light / dark
let theme = 'auto';
try { theme = localStorage.getItem('vs-theme') || 'auto'; } catch {}

// 사진의 평균 색에서 색상은 살리고 밝기를 맞춤 (무채색 사진은 회색 유지)
function photoIcons(tint) {
  const [r, g, b] = tint.match(/\d+/g).map(v => v / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  const s = d && d / max > .12 ? 60 : 5;
  return [`hsl(${h} ${s}% 68%)`, `hsl(${h} ${s}% 45%)`];
}
// 폴더 색: 배경의 아이콘 색에 흰색을 섞어 은은하게
function folderArt(light, dark, pale) {
  const soft = (c, n) => `color-mix(in srgb, ${c} ${n}%, white)`;
  const [top, bottom, back] = pale ? [soft(light, 45), soft(light, 80), light] : [soft(light, 62), light, soft(dark, 85)];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 72 72'><defs><linearGradient id='f' x1='0' y1='0' x2='0' y2='1'><stop offset='0' style='stop-color:${top}'/><stop offset='1' style='stop-color:${bottom}'/></linearGradient></defs><path style='fill:${back}' d='M3 15q0-6 6-6h17q3 0 5 2l3 3q2 2 5 2h24q6 0 6 6v30H3z'/><rect x='3' y='20' width='66' height='44' rx='9' fill='url(#f)'/><path stroke='white' stroke-opacity='.6' d='M11 20.500h50'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27')}")`;
}
function applyWall() {
  let [, css, tint, light, dark, pale = false] = WALLS[wall.preset] || WALLS[0];
  const live = wall.auto && !wall.photo;
  if (live) { // 1분마다 하늘 색과 함께 조금씩 바뀜
    const now = new Date();
    [tint, light, dark] = palette(now.getHours() * 60 + now.getMinutes(), sunTimes(now)).ui;
  }
  if (live) Sky.start();
  else Sky.stop();
  $('home').classList.toggle('live', live);
  if (live) pale = false; // 움직이는 하늘 위의 글자는 늘 흰색
  else if (wall.photo) { // 저장된 색은 평균의 45%
    const [r, g, b] = wall.tint.match(/\d+/g).map(v => v / .45 / 255);
    pale = .299 * r + .587 * g + .114 * b > .65;
  }
  $('home').classList.toggle('pale', pale);
  const autoDay = live ? ['morning', 'day'].includes(timeSlot()) : pale;
  document.documentElement.dataset.sky = (theme === 'auto' ? autoDay : theme === 'light') ? 'day' : 'night';
  // 시간 배경에서는 버튼·아이콘 강조색도 하늘을 따라감 (다른 배경은 기본색)
  const style = document.documentElement.style, bright = document.documentElement.dataset.sky === 'day';
  if (live) {
    style.setProperty('--accent', bright ? `color-mix(in srgb, ${dark} 85%, #000)` : `color-mix(in srgb, ${light} 75%, #fff)`);
    style.setProperty('--accent-ink', bright ? '#fff' : '#1d1a38');
  } else { style.removeProperty('--accent'); style.removeProperty('--accent-ink'); }
  // 밝은 배경은 바탕을 뒤에 깔고 그 위에 구름을 흘려보냄
  const cloudy = pale && !wall.photo && !live;
  $('clouds').hidden = !cloudy;
  $('clouds').style.background = cloudy ? css : '';
  $('home').style.background = wall.photo
    ? `linear-gradient(#0001,#0001), url("${wall.photo}") center / cover` : live || cloudy ? 'transparent' : css;
  document.documentElement.style.setProperty('--tint', wall.photo ? wall.tint : tint);
  const [a, b] = wall.photo ? photoIcons(wall.tint) : [light, dark];
  document.documentElement.style.setProperty('--icon-a', a);
  document.documentElement.style.setProperty('--icon-b', b);
  document.documentElement.style.setProperty('--folder', folderArt(a, b, pale));
}
async function setWall(next) {
  wall = next;
  applyWall();
  try { await req(meta('readwrite').put(wall, 'wallpaper')); }
  catch { say('배경화면을 저장하지 못했습니다. 저장 공간을 확인해 주세요.'); }
}
// 사진은 화면에 필요한 크기로 줄이고, 평균 색을 어둡게 해서 팝업 색으로 씀
async function photoWall(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2732 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const photo = c.toDataURL('image/jpeg', .92);
  const one = document.createElement('canvas');
  one.width = one.height = 1;
  const g = one.getContext('2d');
  g.drawImage(c, 0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  return { preset: wall.preset, photo, tint: `rgb(${[r, gr, b].map(v => Math.round(v * .45)).join(',')})` };
}
async function loadWall() {
  wall = (await req(meta('readonly').get('wallpaper'))) || wall;
  applyWall();
}

$('wall').onclick = () => {
  $('wallGrid').replaceChildren(...WALLS.map(([name, css], i) => {
    const b = el('button', !wall.photo && wall.preset === i ? 'swatch on' : 'swatch');
    if (wall.auto) b.className = 'swatch';
    b.style.background = css;
    b.setAttribute('aria-label', name);
    b.onclick = async () => { $('wallBox').close(); await setWall({ preset: i }); };
    return b;
  }));
  $('wallAuto').textContent = wall.auto ? '시간에 따라 바뀌기 ✓' : '시간에 따라 바뀌기';
  drawTheme();
  showPane('wallPane');
  $('wallBox').showModal();
};
// 위의 '배경 / 테마' 가운데 고른 쪽만 보여 줌
function showPane(id) {
  for (const b of $('wallTabs').children) {
    const on = b.dataset.pane === id;
    b.className = on ? 'on' : '';
    b.setAttribute('aria-selected', on);
    $(b.dataset.pane).hidden = !on;
  }
}
for (const b of $('wallTabs').children) b.onclick = () => showPane(b.dataset.pane);
function drawTheme() {
  for (const b of $('themeRow').children) {
    // 아직 고르지 않았으면 지금 화면에 쓰이는 쪽을 표시
    const on = b.dataset.theme === (document.documentElement.dataset.sky === 'day' ? 'light' : 'dark');
    b.className = on ? 'on' : '';
    b.setAttribute('aria-pressed', on);
  }
}
for (const b of $('themeRow').children) b.onclick = () => {
  theme = b.dataset.theme;
  try { localStorage.setItem('vs-theme', theme); } catch {}
  applyWall();
  drawTheme();
};
$('wallAuto').onclick = async () => { $('wallBox').close(); await setWall({ preset: wall.preset, auto: true }); };
// 켜 둔 채로 시간이 지나거나 앱으로 돌아오면 다시 확인
const refreshWall = () => { if (wall.auto) applyWall(); };
setInterval(refreshWall, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshWall(); });
$('wallPhoto').onclick = () => {
  $('wallBox').close();
  pick($('wallPicker'), async f => setWall(await photoWall(f)));
};

// ── 앱 열고 닫는 효과 ──
let zoom = null;
function zoomView(rect, opening) {
  zoom?.cancel();
  if (!rect?.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
  const small = {
    transform: `translate(${rect.left}px,${rect.top}px) scale(${rect.width / innerWidth},${rect.height / innerHeight})`,
    opacity: 0, borderRadius: '80px'
  };
  const full = { transform: 'none', opacity: 1, borderRadius: '0px' };
  zoom = $('view').animate(opening ? [small, full] : [full, small],
    { duration: opening ? 320 : 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  return zoom.finished.then(() => true, () => false);
}
const homeIcon = rec => rec && $('list')
  .querySelector(rec.folder && !$('list').querySelector(`[data-key="a${rec.id}"]`)
    ? `[data-key="f${rec.folder}"] .ico` : `[data-key="a${rec.id}"] .ico`)?.getBoundingClientRect();

init().then(async () => { noticeViewer((await load()).length > 0); await updateApps(true); }).catch(err => alert('앱을 시작하지 못했습니다: ' + err.message));
