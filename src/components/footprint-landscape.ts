// Both the journal and exported card paint at a logical width of 600.
const light = {
  sky: "#d3ede5",
  horizon: "#fff2cc",
  glow: "#fff7d6",
  sun: "#ffca6c",
  distant: "#b3cebb",
  ridge: "#7eae99",
  shore: "#488674",
  trees: "#195548",
  water: "#8abca9",
};
const palettes = [
  light,
  {
    ...light,
    sky: "#ffe6c4",
    horizon: "#fff5de",
    sun: "#fca56b",
    distant: "#dbc4a1",
    ridge: "#92a888",
    shore: "#577d6f",
    water: "#c9ba98",
  },
  {
    ...light,
    sky: "#c8e5f4",
    horizon: "#f9f5db",
    sun: "#fff9c8",
    distant: "#add2ca",
    ridge: "#77aca7",
    shore: "#398077",
    water: "#78b6b5",
  },
  {
    sky: "#182948",
    horizon: "#947fa4",
    glow: "#fff0cf",
    sun: "#fff3cd",
    distant: "#686891",
    ridge: "#43567a",
    shore: "#23405b",
    trees: "#132e40",
    water: "#314b69",
  },
];

export function paintLandscape(
  ctx: CanvasRenderingContext2D,
  h: number,
  period = 0,
) {
  const c = palettes[period] ?? light;
  const night = period === 3;
  const x = [445, 393, 486, 455][period] ?? 445;
  const y = h * ([0.29, 0.405, 0.21, 0.28][period] ?? 0.29);
  const r = Math.min(53, h * 0.145);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 600, h);
  ctx.clip();
  const fill = (color: string | CanvasGradient, top = 0) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, top, 600, h - top);
  };
  const sky = ctx.createLinearGradient(0, 0, 0, 0.63 * h);
  sky.addColorStop(0, c.sky);
  sky.addColorStop(1, c.horizon);
  fill(sky);
  const glow = ctx.createRadialGradient(x, y, r * 0.4, x, y, r * 3.8);
  glow.addColorStop(0, c.glow + (night ? "77" : "ec"));
  glow.addColorStop(1, c.glow + "00");
  fill(glow);
  function dot(cx: number, cy: number, radius: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  dot(x, y, r * 1.34, c.glow + "39");
  dot(x, y, r, c.sun);
  // Keep the silhouette, ripples and stars stable when switching tabs or exporting.
  let seed = 612;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  if (night) {
    for (let i = 0; i < 52; i++) {
      const sx = random() * 600;
      const sy = random() * h * 0.44;
      if (Math.hypot(sx - x, sy - y) > r + 4)
        dot(sx, sy, 0.35 + random() * 1.1, "#ffefccbf");
    }
  } else {
    for (const [bx, by, w] of [
      [-30, 0.4, 220],
      [330, 0.29, 105],
      [480, 0.33, 180],
      [508, 0.355, 70],
    ]) {
      ctx.fillStyle = "#ffffff76";
      ctx.beginPath();
      ctx.ellipse(bx + w / 2, by * h, w / 2, h * 0.005, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = c.trees + "bc";
    ctx.lineWidth = 1.8;
    for (const [bx, by, s] of [
      [350, 0.3, 8],
      [371, 0.23, 6],
      [385, 0.265, 4],
    ]) {
      const top = by * h;
      ctx.beginPath();
      ctx.moveTo(bx - s, top);
      ctx.quadraticCurveTo(bx - s * 0.38, top, bx, top + s * 0.55);
      ctx.quadraticCurveTo(bx + s * 0.3, top - s * 0.2, bx + s, top - s * 0.25);
      ctx.stroke();
    }
  }

  function ridge(color: string, heights: number[], roughness: number) {
    const n = heights.length - 1;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < 600; i += 2) {
      const k = (i * n) / 600;
      const j = Math.floor(k);
      const slope = heights[j] + (heights[j + 1] - heights[j]) * (k - j);
      const rough = Math.sin(i * 0.11) + Math.sin(i * 0.049) + random() - 0.5;
      ctx.lineTo(i, (slope + rough * roughness) * h);
    }
    ctx.lineTo(600, h * heights[n]);
    ctx.lineTo(600, h);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ridge(
    c.distant,
    [
      0.49, 0.44, 0.51, 0.48, 0.56, 0.49, 0.39, 0.44, 0.36, 0.47, 0.42, 0.34,
      0.4,
    ],
    0.005,
  );
  ridge(
    c.ridge,
    [0.42, 0.52, 0.55, 0.61, 0.59, 0.53, 0.48, 0.55, 0.49, 0.46, 0.52, 0.39],
    0.003,
  );
  ridge(
    c.shore,
    [0.58, 0.54, 0.63, 0.6, 0.66, 0.64, 0.59, 0.62, 0.58, 0.49, 0.45],
    0.004,
  );
  const lake = ctx.createLinearGradient(0, h * 0.67, 0, h);
  lake.addColorStop(0, night ? "#8285a1" : "#d9e7ce");
  lake.addColorStop(1, c.water);
  fill(lake, h * 0.67);
  for (let i = 0; i < 92; i++) {
    const t = random();
    const rx =
      i % 3 === 0 ? random() * 600 : x + (random() - 0.5) * (r * 1.2 + 90 * t);
    ctx.fillStyle = i % 3 === 0 ? c.trees + "21" : c.glow + "a0";
    ctx.fillRect(
      rx,
      (0.68 + 0.3 * t) * h,
      2 + random() * 18,
      Math.max(0.8, h * 0.004),
    );
  }
  function pine(px: number, py: number, size: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(px, py - size);
    for (const side of [1, -1]) {
      for (let k = 1; k <= 7; k++) {
        const t = k / 7;
        const w = (0.036 + 0.165 * t) * size * side;
        const bottom = py - (1 - 0.93 * t) * size;
        ctx.lineTo(px + w, bottom);
        ctx.lineTo(px + w * 0.54, bottom - size * 0.038);
      }
      ctx.lineTo(px, py);
      ctx.moveTo(px, py - size);
    }
    ctx.fill();
    ctx.fillRect(
      px - size * 0.012,
      py - size * 0.85,
      size * 0.024,
      size * 0.86,
    );
  }
  function bank(side: number, depth: number, width: number, color: string) {
    ctx.save();
    if (side < 0) {
      ctx.translate(600, 0);
      ctx.scale(-1, 1);
    }
    for (let k = 0; k < 48; k++) {
      const t = random();
      pine(
        t * width,
        h * (depth - 0.14 + 0.14 * t),
        h * (0.045 + random() * 0.18) * (1 - t),
        color,
      );
    }
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-1, (depth - 0.15) * h);
    ctx.lineTo(width, h * depth);
    ctx.bezierCurveTo(
      width * 0.8,
      h * (depth + 0.025),
      width * 0.55,
      h * depth,
      0,
      h * (depth + 0.043),
    );
    ctx.fill();
    ctx.restore();
  }
  bank(-1, 0.707, 200, c.shore);
  bank(1, 0.765, 312, c.shore);
  bank(-1, 0.866, 157, c.trees);
  ridge(
    c.trees,
    [0.74, 0.82, 0.87, 0.93, 0.95, 0.97, 1.025, 1.055, 1.03, 0.96, 0.84, 0.8],
    0.002,
  );
  pine(13, 0.81 * h, 0.37 * h, c.trees);
  pine(66, 0.86 * h, 0.315 * h, c.trees);
  pine(108, 0.9 * h, 0.19 * h, c.trees);
  pine(570, 0.87 * h, 0.39 * h, c.trees);
  pine(531, 0.912 * h, 0.27 * h, c.trees);
  ctx.restore();
}
