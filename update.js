'use strict';
// ── 앱 자동 업데이트 ──
// 뷰어와 같은 저장소(apps.json에 적힌 파일)를 받아 앱 내용만 교체. 입력 내용·저장 파일·폴더는 그대로.
// apps.json 에 "add": true 인 앱은 뷰어에 없으면 한 번만 자동으로 추가함.
// "was": 파일 이름을 바꾼 앱의 예전 파일 이름. 연결된 앱을 새 파일로 옮김(저장한 곡·기록은 그대로)
// "names": 예전 기본 이름(파일 이름과 다를 때). 그 이름 그대로면 새 이름으로 바꿈
// rec.source: 연결된 파일 이름 / false = 자동 업데이트 끔 / 없음 = 이름·제목으로 찾아 연결
const fresh = file => fetch(`${file}?t=${Date.now()}`, { cache: 'no-store' }).then(r => {
  if (!r.ok) throw new Error(file);
  return r.text();
});
const catalog = async () => JSON.parse(await fresh('apps.json')).filter(a => /^[\w-]+\.html$/.test(a.file));
const same = (a, b) => a.replace(/^\uFEFF|\r/g, '') === b.replace(/^\uFEFF|\r/g, '');
// 뷰어 버전 표기: 소수점 뒤는 두 자리 (예전 표기 v1.9 = v1.09)
const pad = v => v && v.replace(/\.(\d)(?!\d)/, '.0$1');
// 앱 버전: 잠깐 썼던 v6.00 같은 표기는 v6과 같은 버전으로 본다
const bare = v => v && v.replace(/\.00$/, '');
// 앱 번호를 1.00부터 다시 매김(2026-12-30). 그 전에 저장된 앱은 번호가 낮아져도 한 번 새로 받음
const NUMBERING = 3;
const older = (next, now) => next && now && next.localeCompare(now, 'en', { numeric: true }) < 0;

let updating = null, checkedAt = 0;
function updateApps(force) {
  if (updating) return updating;
  if (!navigator.onLine || (!force && Date.now() - checkedAt < 60000)) return Promise.resolve();
  return updating = checkApps().catch(() => {}).finally(() => { updating = null; }); // 실패하면 다음에 다시
}
async function checkApps() {
  const found = [];
  for (const app of await catalog()) { // 받기를 모두 끝낸 뒤에 저장된 앱을 읽음
    try {
      const html = await fresh(app.file);
      found.push({ ...app, html, title: titleOf(html), icon: await findIcon(html) });
    } catch { /* 이 파일만 건너뜀 */ }
  }
  const all = await load();
  const added = (await req(meta('readonly').get('autoadded'))) || [];
  const news = [];
  for (const app of found) {
    const files = [app.file, ...(app.was || [])];
    const linked = all.filter(r => !r.terminal && (files.includes(r.source) || (r.source === undefined &&
      (files.includes(r.fileName) || files.includes(r.name) || (app.title && titleOf(r.html) === app.title)))));
    for (const rec of linked) {
      const was = bare(appVersion(rec.html)), now = bare(appVersion(app.html));
      const renumbered = rec.numbering !== NUMBERING, linkedAs = rec.source;
      const change = !same(rec.html, app.html) && (renumbered || !older(now, was));
      const moved = (app.was || []).some(f => f === rec.source || (rec.source === undefined && f === rec.fileName));
      // 이름을 직접 바꾼 앱은 그대로 두고, 예전 기본 이름만 새 이름으로
      const key = n => n.toLowerCase().replace(/[ _-]|\.html/g, '');
      const renamed = (moved || (app.names && linkedAs === app.file)) &&
        [...(app.was || []), ...(app.names || [])].map(key).includes(key(rec.name));
      if (!change && !moved && !renamed && linkedAs === app.file && !renumbered) continue;
      rec.numbering = NUMBERING;
      rec.source = app.file;
      if (moved && rec.fileName) rec.fileName = app.file;
      if (renamed) {
        rec.name = unique(app.title || app.file, all);
        if (typeof renameNotes === 'function') renameNotes(rec);
      }
      if (change) {
        rec.html = app.html;
        if (!rec.customIcon) rec.icon = app.icon;
        news.push(`${label(rec)} ${was && now && was !== now ? `${was} → ${now}` : '업데이트'}`);
      }
      await save(rec);
    }
    if ((app.add || app.install) && !files.some(f => added.includes(f))) {
      if (!linked.length && !all.some(r => r.source === app.file)) {
        const name = unique(app.title || app.file, all);
        const rec = { name, fileName: app.file, source: app.file, numbering: NUMBERING, html: app.html, icon: app.icon, store: {} };
        await save(rec);
        all.push(rec);
        news.push(`${name} 추가`);
      }
      added.push(app.file);
      await req(meta('readwrite').put(added, 'autoadded'));
    }
  }
  checkedAt = Date.now();
  if (!news.length) return;
  drawTabs();
  await render();
  news.forEach(notice);
}
// 업데이트 알림: 한 줄씩 세로로 쌓이고, 3초 뒤에 서서히 사라짐
function notice(text) {
  const toast = el('div', 'toast notice', text);
  $('toasts').append(toast);
  setTimeout(() => toast.classList.add('fade'), 3000);
  setTimeout(() => toast.remove(), 4500);
}
// 뷰어가 새 버전으로 바뀌었으면 처음 켤 때 한 번 알려 줌. used: 전부터 쓰던 뷰어인지
function noticeViewer(used) {
  const now = $('viewerVer').textContent;
  let was = null;
  try { was = pad(localStorage.getItem('vs-version')); localStorage.setItem('vs-version', now); } catch { return; }
  if (was && was !== now) notice(`Viewer ${was} → ${now}`);
  else if (!was && used) notice(`Viewer ${now} 업데이트`); // 이전 버전을 적어 두기 전에서 올라온 경우
}
addEventListener('online', () => updateApps(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden && db) updateApps(); });
