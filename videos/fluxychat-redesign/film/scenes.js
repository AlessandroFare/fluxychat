'use strict';
// FluxyChat Redesign — 30 s vertical social film.
// The four fragments of a modern product collapse into the mark; the mark unfolds into the new room.
// 1080 × 1920 · 120 BPM · BAR = 2 s · 15 bars.

// ── palette ────────────────────────────────────────────────────────────────
const C = {
  ground: '#e8e8e4', panel: '#f3f3f0', ink: '#1b1d1b', mute: '#595b57',
  rule: 'rgba(27,29,27,0.14)', green: '#1e8c4e', orange: '#ff6a1a',
  darkGround: '#101210', darkPanel: '#171a17', darkInk: '#f0f0eb', darkMute: '#a3a59f',
  darkRule: 'rgba(240,240,235,0.16)', darkGreen: '#4fd486', darkOrange: '#ff7a2f',
};

// ── timing (all shared with score.js) ─────────────────────────────────────
const S = {
  hook: 0,
  collapse: 2.0,
  logo: 3.2,
  reveal: 4.0,
  line: 6.0,
  console: 8.0,
  chan2: 10.0,
  chan3: 12.0,
  pull: 13.2,
  dark: 14.0,
  darkLine: 15.0,
  specs: 18.0,
  proof2: 19.0,
  proof3: 20.0,
  proof4: 21.0,
  summary: 22.0,
  end: 24.0,
  endType: 26.0,
};

const QC_AT = [3.3, 6.2, 8.4, 10.4, 14.4, 15.4, 22.7, 28.0];

// ── surfaces ───────────────────────────────────────────────────────────────
function fcLight() {
  studio({ top: '#efefeb', bottom: '#deded9' });
  for (let i = 0; i <= 9; i++) line(0, i * H / 9, W, i * H / 9, rgba(C.ink, 0.032), 1);
  for (let j = 0; j <= 5; j++) line(j * W / 5, 0, j * W / 5, H, rgba(C.ink, 0.022), 1);
  glow(CX, 340 * U, 520 * U, C.orange, 0.018);
  glow(CX, 1540 * U, 560 * U, C.green, 0.020);
}

function fcDark() {
  studio({ top: '#181b18', bottom: '#0a0b0a' });
  for (let i = 0; i <= 12; i++) line(0, i * H / 12, W, i * H / 12, rgba(C.darkInk, 0.032), 1);
  for (let j = 0; j <= 5; j++) line(j * W / 5, 0, j * W / 5, H, rgba(C.darkInk, 0.022), 1);
  glow(CX, 720 * U, 700 * U, C.orange, 0.055);
  glow(CX, 1460 * U, 620 * U, C.darkGreen, 0.030);
}

// ── typography ─────────────────────────────────────────────────────────────
function fcLabel(str, x, y, o = {}) {
  return text(str, x, y, (o.size || 24) * U, {
    font: 'Geist Mono', weight: 400, color: o.color || C.mute,
    align: o.align || 'left', base: o.base || 'alphabetic',
    tracking: o.tracking === undefined ? 0.16 : o.tracking, alpha: o.alpha === undefined ? 1 : o.alpha,
  });
}

function fcDisplay(str, x, y, size, o = {}) {
  return text(str, x, y, size * U, {
    font: 'Instrument Sans', weight: 700, color: o.color || C.ink,
    align: o.align || 'left', base: o.base || 'alphabetic',
    tracking: o.tracking === undefined ? -0.035 : o.tracking, alpha: o.alpha === undefined ? 1 : o.alpha,
    maxW: o.maxW,
  });
}

function fcRule(x, y, w, col = C.rule, lw = 1.2, u = 1) {
  line(x, y, x + w, y, col, lw * U, u);
}

function fcDot(x, y, r, col, alpha = 1) {
  circle(x, y, r * U, col, alpha);
}

// ── the four old tools ────────────────────────────────────────────────────
function fcToolCard(x, y, rot, alpha, label, sub, iconName, accent, index) {
  withT({ x, y, rot, alpha }, () => {
    roundRect(-165 * U, -105 * U, 330 * U, 210 * U, 14 * U, C.darkPanel, rgba(C.darkInk, 0.18), 1.2 * U);
    line(-145 * U, -58 * U, 145 * U, -58 * U, rgba(C.darkInk, 0.12), 1);
    text('TOOL / ' + index, -145 * U, -74 * U, 17 * U, { font: 'Geist Mono', color: C.darkMute, tracking: 0.14 });
    circle(128 * U, -72 * U, 4 * U, accent, 0.9);
    roundRect(-145 * U, -20 * U, 54 * U, 54 * U, 10 * U, rgba(C.darkInk, 0.04), rgba(C.darkInk, 0.12), 1 * U);
    icon(iconName, -118 * U, 7 * U, 28 * U, { color: accent, lw: 1.7 * U });
    text(label, -70 * U, 22 * U, 30 * U, { font: 'Instrument Sans', weight: 700, color: C.darkInk, tracking: -0.02 });
    text(sub, -70 * U, 54 * U, 17 * U, { font: 'Geist Mono', color: C.darkMute, tracking: 0.06 });
    line(-145 * U, 86 * U, 145 * U, 86 * U, rgba(C.darkInk, 0.10), 1);
    for (let i = 0; i < 10; i++) {
      const on = i < (index === 2 ? 4 : 7);
      line(-145 * U + i * 29 * U, 100 * U, -145 * U + i * 29 * U, 108 * U, on ? rgba(accent, 0.75) : rgba(C.darkInk, 0.12), 2 * U);
    }
  });
}

// ── hook: four tools become one mark ──────────────────────────────────────
function sceneHook(t) {
  fcDark();

  fcLabel('FLUXYCHAT / REDESIGN', 90 * U, 272 * U, { size: 21, color: C.darkMute });
  fcLabel('00 / 04', 920 * U, 272 * U, { size: 21, color: C.darkMute, align: 'right' });

  const lineOut = 1 - seg(t, S.collapse, S.collapse + 0.32);
  const roomIn = seg(t, S.collapse, S.collapse + 0.38);
  fcDisplay('FOUR', 90 * U, 410 * U, 160, { color: C.darkInk, alpha: lineOut });
  fcDisplay('TOOLS.', 90 * U, 565 * U, 160, { color: C.darkInk, alpha: lineOut });
  fcDisplay('ONE', 90 * U, 410 * U, 160, { color: C.darkInk, alpha: roomIn });
  fcDisplay('ROOM.', 90 * U, 565 * U, 160, { color: C.darkGreen, alpha: roomIn });

  const cards = [
    { x: 300 * U, y: 790 * U, rot: -0.07, label: 'CHAT', sub: 'threads + presence', icon: 'chat', acc: C.orange, i: 1 },
    { x: 790 * U, y: 730 * U, rot: 0.06, label: 'DOC', sub: 'a second surface', icon: 'code', acc: C.darkGreen, i: 2 },
    { x: 285 * U, y: 1190 * U, rot: 0.05, label: 'AGENT', sub: 'somewhere else', icon: 'spark', acc: C.orange, i: 3 },
    { x: 800 * U, y: 1140 * U, rot: -0.06, label: 'PRESENCE', sub: 'another tab', icon: 'user', acc: C.darkGreen, i: 4 },
  ];

  // faint lines already pulling the four tools toward the centre
  const lineFade = 1 - seg(t, S.logo - 0.08, S.logo + 0.18);
  for (const c of cards) {
    const pull = seg(t, S.collapse + 0.05, S.collapse + 0.9);
    line(c.x, c.y, CX, CY + 80 * U, rgba(c.acc, (0.16 + 0.18 * pull) * lineFade), 1.2 * U, pull * lineFade);
  }

  for (const c of cards) {
    const u = eInCubic(seg(t, S.collapse + c.i * 0.055, S.collapse + 0.78 + c.i * 0.055));
    const px = lerp(c.x, CX, u);
    const py = lerp(c.y, CY + 80 * U, u);
    const rot = c.rot + u * 0.55 * (c.i % 2 ? 1 : -1);
    const alpha = 1 - u;
    fcToolCard(px, py, rot, alpha, c.label, c.sub, c.icon, c.acc, c.i);
  }

  // the mark lands on the edit
  const pop = spring(t - S.logo, 3.1, 0.34);
  if (t >= S.logo - 0.02) {
    glow(CX, CY + 80 * U, 270 * U * pop, C.orange, 0.13 * pop);
    logo('logo', CX, CY + 80 * U, 260 * U * pop, { u: 1, mode: 'fade', alpha: clamp(pop) });
  }

  // small hit ring at the moment of collapse
  const hit = pulse(t, S.logo, 0.34);
  if (hit > 0.01) {
    ringStroke(CX, CY + 80 * U, 100 * U + 220 * U * (1 - hit), rgba(C.orange, 0.35 * hit), 1.4 * U, hit);
  }
}

// ── reveal: the mark unfolds into the landing page ────────────────────────
function sceneReveal(lt) {
  fcLight();

  const grow = eOutExpo(seg(lt, 0, 0.92));
  const cardY = lerp(1040, 1000, grow) * U;
  const cardW = 880 * U;
  const cardH = cardW * (0.56 * 1920) / (0.88 * 1080);
  const sc = lerp(0.40, 1, grow);

  glow(CX, 1000 * U, 320 * U, C.orange, 0.10 * (1 - grow));

  withT({ x: CX, y: cardY, scale: sc, alpha: 1 }, () => {
    const box = crop('screen', { x: 0, y: 0.12, w: 1, h: 0.56 }, 0, 0, cardW, {
      radius: 18 * U, shadow: 0.28,
    });
    roundRect(box.x0, box.y0, box.w, box.h, 18 * U, null, rgba(C.ink, 0.14), 1.2 * U);
  });

  fcLabel('THE NEW FLUXYCHAT / REDESIGN', CX, 300 * U, {
    size: 22, color: C.mute, align: 'center', alpha: clamp(seg(lt, 0.4, 0.85)),
  });

  reveal('The room is the unit.', CX, 432 * U, 76, seg(lt, 0.58, 1.15), {
    font: 'Instrument Sans', weight: 700, color: C.ink, align: 'center',
    tracking: -0.04, mode: 'rise', by: 'word', stagger: 0.55,
  });

  const ruleU = eOutQuint(seg(lt, 2.0, 2.75));
  if (ruleU > 0) {
    const x0 = CX - 300 * U, x1 = CX + 300 * U;
    const xEnd = lerp(x0, x1, ruleU);
    line(x0, 505 * U, xEnd, 505 * U, rgba(C.green, 0.75), 1.8 * U, 1);
    fcDot(xEnd, 505 * U, 3.5, C.green, ruleU);
  }

  // settle: the page keeps a barely perceptible push, no idle wobble
  const settle = 1 + 0.014 * eInOut(seg(lt, 3.1, 4.0));
  if (lt > 3.1) {
    // re-draw the card a hair larger around the same centre
    withT({ x: CX, y: cardY, scale: settle }, () => {
      const box = crop('screen', { x: 0, y: 0.12, w: 1, h: 0.56 }, 0, 0, cardW, { radius: 18 * U, shadow: 0.28 });
      roundRect(box.x0, box.y0, box.w, box.h, 18 * U, null, rgba(C.ink, 0.14), 1.2 * U);
    });
  }
}

// ── product: four live rooms, one console ────────────────────────────────
function sceneConsole(lt) {
  const t = S.console + lt;
  fcLight();

  fcLabel('LIVE ROOMS / 04', 90 * U, 310 * U, { size: 22, color: C.mute, alpha: clamp(seg(lt, 0, 0.4)) });
  fcLabel('02 / 04', 920 * U, 310 * U, { size: 21, color: C.mute, align: 'right', alpha: clamp(seg(lt, 0.2, 0.6)) });

  const states = [
    { a: -1, b: 2.0, head: 'LIVE.', sub: 'Four rooms, one machine.' },
    { a: 2.0, b: 4.0, head: 'TOGETHER.', sub: 'Humans and agents, one timeline.' },
    { a: 4.0, b: 6.0, head: 'ALWAYS ON.', sub: 'History replays after reconnect.' },
  ];
  for (const s of states) {
    let a = 1;
    if (s.a >= 0) a *= seg(lt, s.a, s.a + 0.24);
    if (s.b < 6.0) a *= 1 - seg(lt, s.b - 0.26, s.b);
    if (s.a === 4.0) a *= 1 - seg(lt, 5.35, 5.75);
    if (a > 0.01) {
      fcDisplay(s.head, 90 * U, 462 * U, 106, { color: C.ink, alpha: a, tracking: -0.045 });
      fcLabel(s.sub, 92 * U, 536 * U, { size: 25, color: C.mute, alpha: a, tracking: 0.02 });
    }
  }

  const pan = keys(lt, [
    [0, 648 * U], [0.8, 648 * U], [2.0, 216 * U], [2.8, 216 * U],
    [4.0, -216 * U], [4.8, -216 * U], [5.2, 0], [6.0, 0],
  ], eInOutCubic);

  // one continuous light-console strip, panned across the four channels
  image('screen3', CX + pan, 930 * U, 1728 * U, { h: 430 * U });
  fcRule(90 * U, 692 * U, 900 * U, rgba(C.ink, 0.18), 1.1);
  fcRule(90 * U, 1168 * U, 900 * U, rgba(C.ink, 0.18), 1.1);

  const active = lt < 2.0 ? 0 : lt < 4.0 ? 1 : lt < 5.2 ? 2 : null;
  if (active !== null) {
    // screen3 is 1080 px wide with four uneven card columns; ring the text
    // bounds instead of assuming a uniform 432 U cell.
    const textBounds = [[54, 266], [326, 509], [569, 752], [812, 1023]][active];
    const imgLeft = CX + pan - 864 * U;
    const px = (x) => imgLeft + x * 1.6 * U;
    const ringA = 0.9 * (1 - seg(lt, 5.2, 5.5));
    const x0 = px(textBounds[0] - 28);
    const x1 = px(textBounds[1] + 28);
    roundRect(x0, 930 * U - 215 * U + 14 * U, x1 - x0, 430 * U - 28 * U, 12 * U, null, rgba(C.green, 0.7 * ringA), 2 * U);
    fcDot(x0 + 16 * U, 930 * U - 215 * U + 30 * U, 4, C.green, ringA);
  }

  // editorial rail beneath the console
  fcRule(90 * U, 1250 * U, 900 * U, C.rule, 1.1);
  const roomNames = ['room_7f3a', 'room_k9xq', 'room_p8q1', 'room_m2v8'];
  for (let i = 0; i < 4; i++) {
    const active = (i === 0 && lt < 2.0) || (i === 1 && lt >= 2.0 && lt < 4.0) || (i === 2 && lt >= 4.0 && lt < 5.2);
    fcLabel(roomNames[i], 90 * U + i * 225 * U, 1310 * U, {
      size: 19, color: active ? C.green : C.mute, tracking: 0.02,
      alpha: active ? 1 : 0.55,
    });
    fcDot(90 * U + i * 225 * U + 8 * U, 1338 * U, 2.8, active ? C.green : C.mute, active ? 1 : 0.35);
  }

  // last hit before the theme flip
  const last = pulse(lt, 5.35, 0.35);
  if (last > 0.01) glow(CX, 930 * U, 420 * U, C.green, 0.04 * last);
}

// ── theme: light to dark through the toggle ───────────────────────────────
function fcToggle(x, y, on, alpha = 1, dark = false) {
  const w = 126 * U, h = 50 * U;
  const bg = dark ? 'rgba(240,240,235,0.10)' : 'rgba(243,243,240,0.88)';
  const border = dark ? 'rgba(240,240,235,0.36)' : 'rgba(27,29,27,0.24)';
  const fg = dark ? C.darkInk : C.ink;
  const knob = dark ? C.darkGreen : C.orange;
  withT({ x, y, alpha }, () => {
    roundRect(-w / 2, -h / 2, w, h, h / 2, bg, border, 1.3 * U);
    const kx = lerp(-w / 2 + h / 2, w / 2 - h / 2, on);
    circle(kx, 0, h / 2 - 5 * U, knob, 0.95);
    text(on ? 'DARK' : 'LIGHT', on ? -18 * U : 18 * U, 0, 15 * U, {
      font: 'Geist Mono', weight: 400, color: fg, align: 'center', base: 'middle', tracking: 0.12,
    });
  });
}

function sceneDark(lt) {
  const t = S.dark + lt;
  fcLight();

  // still the light console for the first beat — a full four-channel overview
  image('screen3', CX, 930 * U, 1080 * U, { h: 269 * U });
  fcRule(90 * U, 770 * U, 900 * U, rgba(C.ink, 0.18), 1.1);
  fcRule(90 * U, 1090 * U, 900 * U, rgba(C.ink, 0.18), 1.1);

  fcLabel('THEME / LIGHT', 90 * U, 310 * U, { size: 22, color: C.mute, alpha: clamp(seg(lt, 0, 0.35)) });
  fcLabel('03 / 04', 920 * U, 310 * U, { size: 21, color: C.mute, align: 'right', alpha: clamp(seg(lt, 0.1, 0.45)) });

  const on = seg(lt, 0.18, 0.48);
  const press = pulse(lt, 0.12, 0.18);
  fcToggle(870 * U, 310 * U, on, 1, false);

  const tapU = seg(lt, 0.08, 0.52);
  if (tapU > 0 && tapU < 1) tap(870 * U, 310 * U, tapU, { color: C.green, r: 95 * U });
  pointer(884 * U, 326 * U, {
    scale: 0.9, pressed: press, color: C.ink, stroke: C.ground,
    alpha: clamp(seg(lt, 0, 0.15)) * (1 - seg(lt, 0.42, 0.68)),
  });

  const irisU = eInOutCubic(seg(lt, 0.2, 0.98));
  if (irisU > 0) {
    const r = irisU * 1950 * U;
    ctx.save();
    ctx.beginPath();
    ctx.arc(870 * U, 310 * U, r, 0, TAU);
    ctx.clip();
    fcDark();
    image('screen4', CX, 930 * U, 1080 * U, { h: 269 * U });
    fcRule(90 * U, 770 * U, 900 * U, rgba(C.darkInk, 0.20), 1.1);
    fcRule(90 * U, 1090 * U, 900 * U, rgba(C.darkInk, 0.20), 1.1);
    fcToggle(870 * U, 310 * U, on, 1, true);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(870 * U, 310 * U, r, 0, TAU);
    ctx.strokeStyle = rgba(C.darkGreen, 0.85 * (1 - irisU * 0.7));
    ctx.lineWidth = 2.4 * U;
    ctx.stroke();
  }

  fcLabel('THEME / DARK', 90 * U, 310 * U, { size: 22, color: C.darkMute, alpha: clamp(seg(lt, 0.7, 1.0)) });

  reveal('Same room.', CX, 438 * U, 112, seg(lt, 0.82, 1.35), {
    font: 'Instrument Sans', weight: 700, color: C.darkInk, align: 'center',
    tracking: -0.045, mode: 'mask', by: 'word', stagger: 0.4,
  });
  fcLabel('LIGHT / DARK / ONE INTERFACE', CX, 530 * U, {
    size: 22, color: C.darkMute, align: 'center', alpha: clamp(seg(lt, 1.15, 1.55)),
  });

  fcRule(90 * U, 1250 * U, 900 * U, C.darkRule, 1.1);
  fcLabel('room_7f3a', 90 * U, 1310 * U, { size: 19, color: C.darkGreen, tracking: 0.02 });
  fcLabel('room_k9xq', 315 * U, 1310 * U, { size: 19, color: C.darkMute, tracking: 0.02, alpha: 0.6 });
  fcLabel('room_p8q1', 540 * U, 1310 * U, { size: 19, color: C.darkMute, tracking: 0.02, alpha: 0.6 });
  fcLabel('room_m2v8', 765 * U, 1310 * U, { size: 19, color: C.darkMute, tracking: 0.02, alpha: 0.6 });
}

// ── proof: the stack, in four real lines ──────────────────────────────────
function sceneSpecs(lt) {
  fcDark();

  fcLabel('THE STACK / 04', 90 * U, 300 * U, { size: 22, color: C.darkMute });
  fcLabel('04 / 04', 920 * U, 300 * U, { size: 21, color: C.darkMute, align: 'right' });

  const rows = [
    { idx: '01', label: 'STATE', value: 'Worker + Durable Objects', sub: 'per room, with hibernation when quiet' },
    { idx: '02', label: 'PRESENCE', value: 'Humans + agents', sub: 'one WebSocket, typed events' },
    { idx: '03', label: 'HISTORY', value: 'D1', sub: 'every message kept and queryable' },
    { idx: '04', label: 'LICENCE', value: 'MIT', sub: 'self-host on your account, or hosted beta' },
  ];

  const out = 1 - seg(lt, 3.92, 4.32);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const inU = i === 0 ? 1 : spring(lt - (i * 1.0 + 0.06), 2.8, 0.58);
    const a = (i === 0 ? 1 : clamp(seg(lt, i * 1.0, i * 1.0 + 0.28))) * out;
    const y = 470 * U + i * 215 * U;
    withT({ x: lerp(-36, 0, inU), alpha: a }, () => {
      fcRule(90 * U, y - 42 * U, 900 * U, C.darkRule, 1.1, clamp(inU));
      fcDot(100 * U, y, 4.5, C.darkGreen, 1);
      fcLabel(r.label, 122 * U, y + 7 * U, { size: 23, color: C.darkGreen, tracking: 0.18 });
      fcLabel(r.idx, 920 * U, y + 7 * U, { size: 20, color: C.darkMute, align: 'right', tracking: 0.12 });
      fcDisplay(r.value, 122 * U, y + 78 * U, 50, { color: C.darkInk, tracking: -0.035 });
      text(r.sub, 122 * U, y + 132 * U, 27 * U, {
        font: 'Instrument Sans', weight: 400, color: C.darkMute, tracking: -0.01,
      });
    });
  }

  if (lt >= 4.0) {
    reveal('The room is the unit.', CX, 870 * U, 82, seg(lt, 4.0, 4.65), {
      font: 'Instrument Sans', weight: 700, color: C.darkInk, align: 'center',
      tracking: -0.045, mode: 'mask', by: 'word', stagger: 0.45,
    });
    fcLabel('STATE / PRESENCE / HISTORY', CX, 985 * U, {
      size: 22, color: C.darkMute, align: 'center', alpha: clamp(seg(lt, 4.45, 4.9)),
    });
    fcDot(CX - textW('STATE / PRESENCE / HISTORY', 22 * U, { font: 'Geist Mono', tracking: 0.16 }) / 2 - 22 * U, 985 * U - 6 * U, 3.2, C.darkGreen, clamp(seg(lt, 4.5, 4.9)));
  }
}

// ── end card ──────────────────────────────────────────────────────────────
function sceneEnd(lt) {
  fcDark();

  fcLabel('REDESIGN / 2026', CX, 300 * U, {
    size: 21, color: C.darkMute, align: 'center', tracking: 0.22, alpha: clamp(seg(lt, 0.15, 0.55)),
  });

  const pop = spring(lt, 2.9, 0.42);
  if (pop > 0.001) {
    glow(CX, 562 * U, 260 * U, C.orange, 0.12 * clamp(pop));
    withT({ x: CX, y: 562 * U, scale: lerp(0.72, 1, pop), alpha: clamp(seg(lt, 0, 0.18)) }, () => {
      logo('logo', 0, 0, 210 * U, { u: 1, mode: 'fade' });
    });
  }

  const nameU = seg(lt, 0.42, 0.92);
  reveal('FluxyChat', CX, 810 * U, 104, nameU, {
    font: 'Instrument Sans', weight: 700, color: C.darkInk, align: 'center',
    tracking: -0.045, mode: 'rise', by: 'word', stagger: 0.4,
  });

  const tagU = seg(lt, 0.78, 1.24);
  if (tagU > 0.01) {
    const tag = 'One room, one machine';
    const tw = textW(tag, 62 * U, { font: 'Instrument Sans', weight: 700, tracking: -0.03 });
    text(tag, CX - tw / 2, 930 * U, 62 * U, {
      font: 'Instrument Sans', weight: 700, color: C.darkInk, align: 'left', tracking: -0.03, alpha: tagU,
    });
    fcDot(CX + tw / 2 + 15 * U, 930 * U - 5 * U, 6.5, C.darkGreen, tagU);
  }

  fcLabel('FLUXYCHAT, REDESIGNED.', CX, 1020 * U, {
    size: 22, color: C.darkMute, align: 'center', tracking: 0.18, alpha: clamp(seg(lt, 1.05, 1.45)),
  });

  const ctaU = seg(lt, 1.3, 1.78);
  if (ctaU > 0.01) {
    pill('Start free', CX, 1150 * U, 33, {
      bg: C.darkInk, fg: C.darkGround, u: ctaU, icon: 'arrowRight',
      font: 'Instrument Sans', weight: 700, tracking: -0.01, pad: 0.8,
    });
  }
  fcLabel('fluxychat.com', CX, 1262 * U, {
    size: 24, color: C.darkMute, align: 'center', tracking: 0.14, alpha: clamp(seg(lt, 1.55, 1.9)),
  });

  const railA = clamp(seg(lt, 0.5, 0.9));
  fcRule(160 * U, 420 * U, 760 * U, rgba(C.darkInk, 0.12), 1.0, railA);
  fcRule(160 * U, 1338 * U, 760 * U, rgba(C.darkInk, 0.12), 1.0, railA);
  fcLabel('01 / 01', 920 * U, 420 * U, { size: 18, color: C.darkMute, align: 'right', alpha: railA * 0.7 });
}

// ── frame ─────────────────────────────────────────────────────────────────
function frame(t) {
  const shake =
    7 * U * pulse(t, S.reveal, 0.25) +
    5 * U * pulse(t, S.console, 0.22) +
    8 * U * pulse(t, S.dark, 0.26) +
    6 * U * pulse(t, S.specs, 0.22) +
    9 * U * pulse(t, S.end, 0.3);

  camera({ shake }, () => {
    if (t < S.reveal) sceneHook(t);
    else if (t < S.console) sceneReveal(t - S.reveal);
    else if (t < S.dark) sceneConsole(t - S.console);
    else if (t < S.specs) sceneDark(t - S.dark);
    else if (t < S.end) sceneSpecs(t - S.specs);
    else sceneEnd(t - S.end);
  });

  flash(pulse(t, S.reveal, 0.22) * 0.30, '#ffffff');
  flash(pulse(t, S.console, 0.18) * 0.22, C.ground);
  flash(pulse(t, S.dark, 0.22) * 0.28, C.darkGround);
  flash(pulse(t, S.specs, 0.18) * 0.22, C.darkGround);
  flash(pulse(t, S.end, 0.28) * 0.34, C.orange);

  sweepLight(seg(t, S.reveal + 0.05, S.reveal + 0.95), {
    color: '#ffffff', width: 480 * U, alpha: 0.045, angle: -22,
  });
}
