'use strict';
// ── 시간에 따라 움직이는 하늘 ──
const PLACE = { lat: 37.14, lon: 127.15 }; // 경기 남부

// ── 천문 계산 (인터넷 없이 기기 시각만 사용) ──
const RAD = Math.PI / 180, TILT = 23.4393 * RAD;
const days = t => t / 864e5 - 10957.5; // 2000-01-01 12시(세계시)부터 지난 날수
const sinD = a => Math.sin(a * RAD);

// 황도 좌표(도) → 적경·적위(라디안)
function equatorial(lon, lat) {
  const l = lon * RAD, b = lat * RAD;
  return {
    lon,
    ra: Math.atan2(Math.sin(l) * Math.cos(TILT) - Math.tan(b) * Math.sin(TILT), Math.cos(l)),
    dec: Math.asin(Math.sin(b) * Math.cos(TILT) + Math.cos(b) * Math.sin(TILT) * Math.sin(l))
  };
}
function sunAt(d) {
  const M = 357.5291 + .98560028 * d;
  return equatorial(M + 1.9148 * sinD(M) + .02 * sinD(2 * M) + 282.9372 + 4.71e-5 * d, 0); // 마지막 항: 근일점 이동
}
function moonAt(d) { // 주요 섭동까지 반영
  const L = 218.316 + 13.176396 * d, M = 134.963 + 13.064993 * d, F = 93.272 + 13.22935 * d;
  const D = 297.85 + 12.190749 * d, S = 357.5291 + .98560028 * d;
  return equatorial(
    L + 6.289 * sinD(M) + 1.274 * sinD(2 * D - M) + .658 * sinD(2 * D) + .214 * sinD(2 * M) - .186 * sinD(S) - .114 * sinD(2 * F),
    5.128 * sinD(F) + .281 * sinD(M + F) + .278 * sinD(M - F) + .173 * sinD(2 * D - F));
}
// 고도, 방위(남쪽 0, 서쪽이 +), 시간각
function horizon(d, body) {
  const H = (280.4606 + 360.98564737 * d + PLACE.lon) * RAD - body.ra, f = PLACE.lat * RAD;
  return {
    H,
    alt: Math.asin(Math.sin(f) * Math.sin(body.dec) + Math.cos(f) * Math.cos(body.dec) * Math.cos(H)),
    az: Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(f) - Math.tan(body.dec) * Math.cos(f))
  };
}

// 그날의 일출·일몰 시각 (기기 시각의 분 단위)
let sunCache = {};
function sunTimes(date) {
  const key = date.toDateString();
  if (sunCache.key === key) return sunCache;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const above = m => { const d = days(start + m * 6e4); return horizon(d, sunAt(d)).alt + .833 * RAD; };
  const cross = (a, b) => { // 지평선을 지나는 분을 반씩 좁혀 찾음
    const up = above(b) > 0;
    while (b - a > .2) { const c = (a + b) / 2; if ((above(c) > 0) === up) b = c; else a = c; }
    return b;
  };
  return sunCache = { key, rise: cross(0, 720), set: cross(720, 1439) };
}
// 달의 위상: 0 삭, 0.5 보름 (해와 달의 황경 차이)
function moonPhase(t = Date.now()) {
  const d = days(t);
  return (((moonAt(d).lon - sunAt(d).lon) / 360) % 1 + 1) % 1;
}

// 하늘 4색, 산 4겹(먼 곳부터), 안개색, 구름색, 별 밝기, 화면 색(팝업·버튼 밝은 색·어두운 색)
const PAL = {
  night:   { sky: ['#0b1030', '#252a66', '#54478a', '#8a6a9c'], hill: ['#4b4684', '#302f66', '#1c1f48', '#0d1028'], haze: '#6a5a94', cloud: '#7b7fb4', star: 1, ui: ['#252a58', '#a6aeff', '#5a5cc8'] },
  dawn:    { sky: ['#1d2b55', '#4f5a8e', '#c795a8', '#f6d0b8'], hill: ['#8a7ba0', '#5f5a86', '#3d3c66', '#22233f'], haze: '#c89cac', cloud: '#f2c0c0', star: .25, ui: ['#3d3c66', '#eab0c4', '#90699e'] },
  morning: { sky: ['#2f6fb0', '#6fa8d8', '#bcd8e8', '#f5e6c8'], hill: ['#6f93ad', '#4a7590', '#2f586e', '#1a3848'], haze: '#9cbccb', cloud: '#fff8ec', star: 0, ui: ['#28485a', '#8ed4f0', '#3b82b4'] },
  day:     { sky: ['#1a56a8', '#3a84cc', '#8cc4e8', '#cfe8f4'], hill: ['#5a8aa8', '#34708a', '#1f5662', '#103638'], haze: '#8ab6c2', cloud: '#ffffff', star: 0, ui: ['#1f4a58', '#7edde2', '#1f8b9a'] },
  sunset:  { sky: ['#243b66', '#6a5a8e', '#e08a72', '#f6c58a'], hill: ['#a8607a', '#70466e', '#452f58', '#221a38'], haze: '#d08876', cloud: '#ffb08c', star: 0, ui: ['#4a2f55', '#ffb286', '#cc5c66'] },
  evening: { sky: ['#101842', '#2e2e6c', '#7a4c86', '#d08a80'], hill: ['#5e4274', '#40305e', '#281f46', '#14122a'], haze: '#845478', cloud: '#a8729c', star: .5, ui: ['#33244e', '#cf9ae4', '#80509e'] }
};
const mix = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('');
// 지금 시각의 색: 앞뒤 기준 색을 섞음
function palette(m, { rise, set }) {
  const keys = [[0, 'night'], [rise - 80, 'night'], [rise, 'dawn'], [rise + 100, 'morning'], [(rise + set) / 2, 'day'],
    [set - 100, 'day'], [set - 10, 'sunset'], [set + 45, 'evening'], [set + 110, 'night'], [1440, 'night']];
  const i = Math.max(1, keys.findIndex(k => k[0] >= m));
  const [t0, a] = keys[i - 1], [t1, b] = keys[i];
  const t = t1 > t0 ? (m - t0) / (t1 - t0) : 0, A = PAL[a], B = PAL[b];
  const list = k => A[k].map((c, j) => mix(c, B[k][j], t));
  return { sky: list('sky'), hill: list('hill'), haze: mix(A.haze, B.haze, t), cloud: mix(A.cloud, B.cloud, t), ui: list('ui'), star: A.star * (1 - t) + B.star * t };
}

const Sky = (() => {
  const layer = () => document.createElement('canvas');
  const back = layer(), front = layer();
  let cv, g, W = 0, H = 0, on = false, raf = 0, last = 0, stars = [], ridges = [], clouds = [], puffs = [], shown = '';

  const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // 크기가 바뀔 때만 별·산·구름 모양을 새로 만듦 (같은 씨앗이라 모양은 늘 같음)
  function build() {
    const k = Math.min(devicePixelRatio || 1, 2);
    // 창 크기가 아니라 실제 보이는 크기에 맞춤 (어긋나면 해·달이 찌그러짐)
    W = Math.round(cv.clientWidth * k); H = Math.round(cv.clientHeight * k);
    shown = cv.clientWidth + 'x' + cv.clientHeight;
    for (const c of [cv, back, front]) { c.width = W; c.height = H; }
    const rnd = random(7);
    stars = Array.from({ length: 700 }, () => [rnd() * W, rnd() * H * .62, (rnd() * 1.1 + .4) * k, rnd() * .65 + .25]);
    ridges = [[5, .08, .62], [4, .07, .70], [6, .05, .79], [9, .03, .89]].map(([n, amp, base]) => {
      const y = new Float32Array(W).fill(base * H);
      for (let o = 0; o < 6; o++) {
        const count = Math.max(1, Math.round(n * 2 ** o * W / Math.max(W, H)));
        const pts = Array.from({ length: count + 1 }, () => rnd() * 2 - 1);
        for (let x = 0; x < W; x++) {
          const p = x / W * count, i = Math.floor(p);
          y[x] += (pts[i] + (pts[Math.min(i + 1, count)] - pts[i]) * (p - i)) * amp * H / 1.9 ** o;
        }
      }
      return { y, top: (base - amp) * H };
    });
    puffs = Array.from({ length: 3 }, () => {
      const list = Array.from({ length: 14 }, (_, i) => {
        const x = 70 + i / 13 * 260 + (rnd() - .5) * 30, mid = 1 - Math.abs(i - 6.5) / 8;
        return [x, 125 - rnd() * 45 * mid, 28 + mid * 36 + rnd() * 12];
      });
      return { list, c: layer() };
    });
    clouds = Array.from({ length: 7 }, (_, i) => ({
      x: (i / 7 + rnd() * .1) % 1, y: .07 + rnd() * .4, s: .55 + rnd() * .7, a: .3 + rnd() * .25, puff: i % 3
    }));
  }

  function moon(c, x, y, r, phase, night, angle) {
    const k = Math.cos(2 * Math.PI * phase), lit = (1 - k) / 2;
    const halo = c.createRadialGradient(x, y, r, x, y, r * 5);
    halo.addColorStop(0, `rgba(190,200,255,${.35 * lit * night})`);
    halo.addColorStop(1, 'rgba(190,200,255,0)');
    c.fillStyle = halo;
    c.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
    c.save();
    c.translate(x, y);
    c.fillStyle = `rgba(44,50,100,${.92 * night})`; // 그늘진 면: 뒤의 별을 가림
    c.beginPath(); c.arc(0, 0, r, 0, 2 * Math.PI); c.fill();
    c.rotate(angle); // 밝은 쪽이 해를 향함
    c.globalAlpha = .5 + .5 * night; // 낮달은 옅게
    c.fillStyle = '#f4f2e6';
    c.beginPath();
    c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
    c.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
    c.fill();
    c.restore();
  }

  // 남쪽을 바라본 화면: 동쪽이 왼쪽. 낮은 고도는 산에 묻히지 않게 조금 키워서 그림
  const spot = ({ alt, az }) => [
    Math.min(.95, Math.max(.05, .5 + az / (250 * RAD))) * W,
    (.7 - .55 * Math.sign(alt) * Math.sqrt(Math.abs(Math.sin(alt)))) * H
  ];

  // 하늘·해·달·산은 1분에 한 번만 다시 그림
  function paint(now = new Date()) {
    const m = now.getHours() * 60 + now.getMinutes(), p = palette(m, sunTimes(now));
    const size = Math.min(W, H);
    let c = back.getContext('2d');
    const sky = c.createLinearGradient(0, 0, 0, H);
    [0, .38, .62, .85].forEach((s, i) => sky.addColorStop(s, p.sky[i]));
    c.fillStyle = sky; c.fillRect(0, 0, W, H);
    for (const [x, y, r, a] of stars) {
      c.globalAlpha = a * p.star; c.fillStyle = '#fff';
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
    c.globalAlpha = 1;
    const d = days(now.getTime()), sunBody = sunAt(d), moonBody = moonAt(d);
    const sunPos = horizon(d, sunBody), moonPos = horizon(d, moonBody);
    if (sunPos.alt > -4 * RAD) {
      const [x, y] = spot(sunPos), low = 1 - Math.min(1, Math.max(0, Math.sin(sunPos.alt) * 2.5)); // 지평선에 가까울수록 붉게
      const color = mix('#fffbea', '#ffc890', low ** 2);
      const glow = c.createRadialGradient(x, y, 0, x, y, size * (.2 + .25 * low));
      glow.addColorStop(0, color + 'b0'); glow.addColorStop(1, color + '00');
      c.fillStyle = glow; c.fillRect(0, 0, W, H);
      c.fillStyle = color; c.beginPath(); c.arc(x, y, size * .042, 0, 7); c.fill();
    }
    const phase = moonPhase(now.getTime());
    const alt = moonPos.alt - .95 * RAD * Math.cos(moonPos.alt); // 달은 가까워서 보는 위치에 따른 차이를 뺌
    if (alt > -2 * RAD && phase > .02 && phase < .98) {
      // 밝은 테두리의 방향(천정 기준)
      const da = sunBody.ra - moonBody.ra;
      const limb = Math.atan2(Math.cos(sunBody.dec) * Math.sin(da),
        Math.sin(sunBody.dec) * Math.cos(moonBody.dec) - Math.cos(sunBody.dec) * Math.sin(moonBody.dec) * Math.cos(da));
      const q = Math.atan2(Math.sin(moonPos.H), Math.tan(PLACE.lat * RAD) * Math.cos(moonBody.dec) - Math.sin(moonBody.dec) * Math.cos(moonPos.H));
      moon(c, ...spot({ alt, az: moonPos.az }), size * .036, phase, p.star, q - limb - Math.PI / 2);
    }

    c = front.getContext('2d');
    c.clearRect(0, 0, W, H);
    ridges.forEach(({ y, top }, i) => {
      const fill = c.createLinearGradient(0, top, 0, top + H * .2);
      fill.addColorStop(0, p.hill[i]); fill.addColorStop(1, mix(p.hill[i], p.haze, .5));
      c.fillStyle = fill;
      c.beginPath(); c.moveTo(0, H);
      for (let x = 0; x < W; x++) c.lineTo(x, y[x]);
      c.lineTo(W, y[W - 1]); c.lineTo(W, H); c.fill();
    });

    for (const { list, c: s } of puffs) {
      s.width = 400; s.height = 200;
      const sc = s.getContext('2d');
      for (const [x, y, r] of list) {
        const grad = sc.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, p.cloud + 'e6'); grad.addColorStop(.55, p.cloud + '99'); grad.addColorStop(1, p.cloud + '00');
        sc.fillStyle = grad; sc.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    frame();
  }

  // 구름만 움직임
  function frame() {
    g.drawImage(back, 0, 0);
    const unit = Math.max(W, H) / 1366, t = Date.now() / 1000;
    for (const c of clouds) {
      const w = 400 * c.s * unit, span = W + w;
      const x = (c.x * span + t * 6 * c.s * unit) % span - w;
      g.globalAlpha = c.a;
      g.drawImage(puffs[c.puff].c, x, c.y * H, w, w / 2);
    }
    g.globalAlpha = 1;
    g.drawImage(front, 0, 0);
    g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(0, 0, W, H); // 흰 글씨가 잘 보이게
  }

  function loop(time) {
    raf = requestAnimationFrame(loop);
    // 초당 20번이면 충분. 홈이 안 보일 때는 그리지 않음
    if (time - last < 50 || $('home').hidden) return;
    last = time;
    frame();
  }

  function start() {
    cv = $('sky'); g = cv.getContext('2d');
    cv.hidden = false;
    if (!on) { on = true; build(); if (!matchMedia('(prefers-reduced-motion: reduce)').matches) raf = requestAnimationFrame(loop); }
    paint();
  }
  function stop() {
    if (!on) return;
    on = false; cancelAnimationFrame(raf);
    $('sky').hidden = true;
  }
  // 화면 회전처럼 크기가 늦게 바뀌는 경우까지 잡음
  new ResizeObserver(() => {
    if (on && cv.clientWidth && cv.clientHeight && shown !== cv.clientWidth + 'x' + cv.clientHeight) { build(); paint(); }
  }).observe($('sky'));
  return { start, stop };
})();

// 낮·밤 화면 디자인을 고르는 시간대
function timeSlot(now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes(), { rise, set } = sunTimes(now);
  if (m < rise - 60 || m >= set + 100) return 'night';
  if (m < rise + 30) return 'dawn';
  if (m < 660) return 'morning';
  if (m < set - 90) return 'day';
  return m < set + 20 ? 'sunset' : 'evening';
}
