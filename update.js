'use strict';
// ── 앱 자동 업데이트 ──
// 뷰어와 같은 저장소(apps.json에 적힌 파일)를 받아 앱 내용만 교체. 입력 내용·저장 파일·폴더는 그대로.
// apps.json 에 "add": true 인 앱은 뷰어에 없으면 한 번만 자동으로 추가함.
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
    const linked = all.filter(r => !r.terminal && (r.source === app.file || (r.source === undefined &&
      (r.fileName === app.file || r.name === app.file || (app.title && titleOf(r.html) === app.title)))));
    for (const rec of linked) {
      const was = bare(appVersion(rec.html)), now = bare(appVersion(app.html));
      const renumbered = rec.numbering !== NUMBERING;
      const change = !same(rec.html, app.html) && (renumbered || !older(now, was));
      if (!change && rec.source === app.file && !renumbered) continue;
      rec.numbering = NUMBERING;
      rec.source = app.file;
      if (change) {
        rec.html = app.html;
        if (!rec.customIcon) rec.icon = app.icon;
        news.push(`${label(rec)} ${was && now && was !== now ? `${was} → ${now}` : '업데이트'}`);
      }
      await save(rec);
    }
    if (app.add && !added.includes(app.file)) {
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
