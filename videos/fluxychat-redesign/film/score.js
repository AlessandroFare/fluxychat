'use strict';
// FluxyChat Redesign — punchy electronic, A minor, 120 BPM, 15 bars.
// Hook: filtered arp + ticks. True silence before the reveal. Four-on-the-floor drop.
// Dark-mode second hit. Spec breakdown. Warm Am9 resolution on the end card.
function score(A) {
  const D = S.reveal;          // 4.0
  const CON = S.console;       // 8.0
  const DRK = S.dark;          // 14.0
  const SPC = S.specs;         // 18.0
  const END = S.end;           // 24.0
  const BAR = A.bar;           // 2.0
  const Am = A.chord('Am7', 3), F = A.chord('Fmaj7', 3), Cm = A.chord('Cmaj7', 3), G = A.chord('G', 3);
  const Am9 = A.chord('Am9', 3);
  const ROOTS = [Am[0] - 12, F[0] - 12, Cm[0] - 12, G[0] - 12];

  A.reverb(0.22);
  A.level(0, 0.76);
  A.sweep(0, 3.7, 1600, 600);
  A.sweep(3.99, 4.0, 600, 20000);

  // ── hook: four tools, one room ─────────────────────────────────────────
  A.pad(0, Am, BAR, 0.55, { cutoff: 900, attack: 0.15 });
  A.pad(2, F, BAR, 0.52, { cutoff: 1000, attack: 0.15 });
  A.keys(0, Am, BAR, 0.42);
  A.keys(2, F, BAR, 0.38);
  A.sub(0, ROOTS[0] - 12, 1.9, 0.34);
  A.sub(2, ROOTS[1] - 12, 1.9, 0.32);
  A.pattern(0, '..x...x...x...x.', (t) => A.hat(t, 0.34), 2);
  A.kick(0, 0.38, { len: 0.3 });
  A.kick(2, 0.32, { len: 0.3 });
  A.hit(0, 0.28);
  A.tick(0.02, 0.18, 1200, -0.1);
  A.pop(0.02, 0.18, 1);
  A.blip(0.03, 'A3', 0.20, -0.1);
  [[0.00, 'A4'], [0.75, 'C5'], [1.50, 'E5'], [2.50, 'D5']].forEach(([t, n], i) => {
    A.pluck(t, n, 0.36, 0.52, { pan: -0.18 + i * 0.12 });
  });

  // collapse + logo
  A.whoosh(S.collapse, 0.72, 0.5, false);
  A.riser(2.75, 0.95, 0.75);
  A.silence(3.75, 4.0);
  A.hit(S.logo, 0.40);
  A.sparkle(S.logo + 0.03, 0.30);

  // ── reveal: the page unfolds ───────────────────────────────────────────
  A.impact(D, 0.95);
  A.boom(D, 0.62);
  A.crash(D, 0.56);

  A.pattern(D, 'x...x...x...x...', (t) => A.kick(t, 0.95), 5);
  A.pattern(D, '....x.......x...', (t) => A.clap(t, 0.72), 5);
  A.pattern(D, '..x...x...x...x.', (t) => A.hat(t, 0.44), 5);

  for (let b = 0; b < 5; b++) {
    const t = D + b * BAR;
    const ch = [Am, F, Cm, G, Am][b];
    const root = [ROOTS[0], ROOTS[1], ROOTS[2], ROOTS[3], ROOTS[0]][b];
    A.bass(t, root, BAR - 0.04, 0.9, { type: 'saw', cutoff: 620 });
    A.pad(t, ch, BAR, 0.46, { cutoff: 2600 });
    A.sub(t, root - 12, BAR - 0.08, 0.30);
  }

  [[4.00, 'A4'], [4.75, 'C5'], [5.50, 'E5'], [6.25, 'D5']].forEach(([t, n], i) => {
    A.bell(t, n, 0.65, 0.26, -0.15 + i * 0.1);
  });
  A.hit(S.line, 0.34);
  A.bell(S.line, 'E5', 1.2, 0.18, 0.25);
  A.whoosh(7.55, 0.5, 0.30, true);

  // ── console: four rooms, live ─────────────────────────────────────────
  A.impact(CON, 0.55);
  A.pop(CON + 0.02, 0.34, 1);
  A.blip(CON + 0.12, 'A4', 0.24, -0.25);
  A.blip(S.chan2, 'C5', 0.26, 0.0);
  A.blip(S.chan3, 'E5', 0.26, 0.28);
  A.tick(9.0, 0.12, 1500, -0.2);
  A.tick(11.0, 0.12, 1700, 0.2);
  A.whoosh(13.1, 0.5, 0.36, false);
  A.riser(13.05, 0.6, 0.7);
  A.silence(13.65, 14.0);

  // ── dark mode: the same room ───────────────────────────────────────────
  A.impact(DRK, 1.0);
  A.boom(DRK, 0.75);
  A.level(DRK, 0.82);
  A.sweep(13.99, 14.0, 600, 20000);
  A.click(14.12, 0.38);
  A.whoosh(14.20, 0.82, 0.48, true);

  A.pattern(DRK, 'x.......x.......', (t) => A.kick(t, 0.72), 2);
  A.pattern(DRK, '....x.......x...', (t) => A.clap(t, 0.55), 2);
  A.pattern(DRK, '..x...x...x...x.', (t) => A.hat(t, 0.32), 2);
  for (let b = 0; b < 2; b++) {
    const t = DRK + b * BAR;
    const ch = [F, G][b];
    const root = [ROOTS[1], ROOTS[3]][b];
    A.bass(t, root, BAR - 0.04, 0.72, { type: 'square', cutoff: 420 });
    A.pad(t, ch, BAR, 0.42, { cutoff: 1550 });
    A.sub(t, root - 12, BAR - 0.08, 0.28);
  }
  A.bell(S.darkLine, 'A5', 1.6, 0.28, 0.18);
  A.riser(17.0, 0.6, 0.62);
  A.silence(17.6, 18.0);

  // ── specs: four real lines ─────────────────────────────────────────────
  A.impact(SPC, 0.58);
  A.downer(SPC, 0.8, 0.35);
  A.level(SPC, 0.84);
  A.pad(SPC, Am, 2.0, 0.54, { cutoff: 1500, attack: 0.15 });
  A.pad(SPC + 2, F, 2.0, 0.52, { cutoff: 1700, attack: 0.15 });
  A.pad(S.summary, Am9, 2.0, 0.54, { cutoff: 2400, attack: 0.08 });
  A.keys(SPC, Am, 2.0, 0.33);
  A.keys(SPC + 2, F, 2.0, 0.31);
  A.keys(S.summary, Am9, 2.0, 0.33);
  A.sub(SPC, ROOTS[0] - 24, 1.9, 0.32);
  A.sub(SPC + 2, ROOTS[1] - 24, 1.9, 0.30);
  A.sub(S.summary, ROOTS[0] - 24, 1.9, 0.30);
  A.pattern(SPC, '..x...x...x...x.', (t) => A.shaker(t, 0.20), 2);
  A.pattern(SPC, 'x.......x.......', (t) => A.kick(t, 0.40), 2);
  A.kick(S.summary, 0.48);
  [0, 1, 2, 3].forEach((i) => {
    A.pop(SPC + i * 1.0 + 0.04, 0.34, 1 + i * 0.12);
    A.tick(SPC + i * 1.0 + 0.06, 0.10, 1300 + i * 120, -0.2 + i * 0.13);
  });
  A.impact(S.summary, 0.62);
  A.bell(S.summary, 'A4', 1.3, 0.22, 0.2);
  A.riser(23.1, 0.55, 0.55);
  A.silence(23.68, 24.0);

  // ── end card: resolution ───────────────────────────────────────────────
  A.impact(END, 1.0);
  A.crash(END, 0.65);
  A.boom(END, 0.68);
  A.level(END, 0.86);
  A.sweep(23.99, 24.0, 600, 20000);
  A.pad(END, Am9, 6.0, 0.58, { cutoff: 2800, attack: 0.06, width: 1.2 });
  A.bass(END, ROOTS[0], 5.8, 0.65, { type: 'sine', cutoff: 300 });
  A.sub(END, ROOTS[0] - 24, 5.9, 0.32);
  A.kick(END + 0.0, 0.55, { len: 0.4 });
  A.kick(END + 2.0, 0.35, { len: 0.35 });
  A.sparkle(END + 0.08, 0.45);
  [[24.0, 'A4'], [24.5, 'C5'], [25.0, 'E5'], [25.5, 'A5']].forEach(([t, n], i) => {
    A.bell(t, n, 1.6 - i * 0.12, 0.24, -0.15 + i * 0.1);
  });
  A.hit(26.0, 0.24);
  A.bell(26.0, 'E5', 3.6, 0.16, 0.25);
}
