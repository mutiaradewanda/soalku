import * as THREE from "three";

const TEX_W = 1440;
const TEX_H = 1920;

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  bg: string,
  fg: string
) {
  ctx.font = "800 26px system-ui, -apple-system, sans-serif";
  const tw = ctx.measureText(text).width;
  const pw = tw + 44;
  const ph = 48;
  roundRect(ctx, x, y, pw, ph, 24);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + 22, y + ph / 2 + 1);
  ctx.textBaseline = "top";
  return pw;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(" ");
  let line = "";
  let cy = y;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = words[i];
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, cy);
    cy += lineHeight;
  }
  return cy;
}

function createBaseCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "top";
  return [canvas, ctx];
}

function toTexture(canvas: HTMLCanvasElement, anisotropy: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function drawPaperBase(
  ctx: CanvasRenderingContext2D,
  side: "left" | "right",
  warm = true
) {
  ctx.fillStyle = warm ? "#FEFAF3" : "#FFFFFF";
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // Subtle spine shadow gradient
  const grad =
    side === "right"
      ? ctx.createLinearGradient(0, 0, 90, 0)
      : ctx.createLinearGradient(TEX_W - 90, 0, TEX_W, 0);
  if (side === "right") {
    grad.addColorStop(0, "rgba(36, 62, 41, 0.14)");
    grad.addColorStop(1, "rgba(36, 62, 41, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 90, TEX_H);
  } else {
    grad.addColorStop(0, "rgba(36, 62, 41, 0)");
    grad.addColorStop(1, "rgba(36, 62, 41, 0.14)");
    ctx.fillStyle = grad;
    ctx.fillRect(TEX_W - 90, 0, 90, TEX_H);
  }

  // Thin editorial page border
  ctx.strokeStyle = "#D4E0CF";
  ctx.lineWidth = 4;
  roundRect(ctx, 28, 28, TEX_W - 56, TEX_H - 56, 36);
  ctx.stroke();
}

function drawPageHeader(
  ctx: CanvasRenderingContext2D,
  num: string,
  badge: string,
  badgeBg: string,
  badgeFg: string,
  side: "left" | "right"
) {
  if (side === "left") {
    ctx.font = "800 30px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#94A3B8";
    ctx.fillText(num, 76, 86);

    ctx.font = "800 26px system-ui, -apple-system, sans-serif";
    const bw = ctx.measureText(badge).width + 44;
    drawPill(ctx, badge, TEX_W - 76 - bw, 76, badgeBg, badgeFg);
  } else {
    drawPill(ctx, badge, 76, 76, badgeBg, badgeFg);
    ctx.font = "800 30px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#94A3B8";
    ctx.fillText(num, TEX_W - 116, 86);
  }
}

export function createCoverTexture(
  anisotropy: number,
  logoImg?: HTMLImageElement | null
): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();

  // Deep forest green leather cover
  ctx.fillStyle = "#243E29";
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // Subtle radial highlight
  const glow = ctx.createRadialGradient(TEX_W * 0.85, TEX_H * 0.12, 20, TEX_W * 0.85, TEX_H * 0.12, 420);
  glow.addColorStop(0, "rgba(184, 207, 179, 0.22)");
  glow.addColorStop(1, "rgba(184, 207, 179, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // Spine band on left
  ctx.fillStyle = "#182B1C";
  ctx.fillRect(0, 0, 108, TEX_H);
  ctx.fillStyle = "rgba(184, 207, 179, 0.22)";
  ctx.fillRect(108, 0, 4, TEX_H);

  // Editorial gold/sage inner frame
  ctx.strokeStyle = "rgba(184, 207, 179, 0.45)";
  ctx.lineWidth = 4;
  roundRect(ctx, 148, 48, TEX_W - 196, TEX_H - 96, 36);
  ctx.stroke();

  // Top row: Logo box + Edisi AI pill
  roundRect(ctx, 190, 96, 136, 136, 30);
  ctx.fillStyle = "rgba(254, 250, 243, 0.95)";
  ctx.fill();
  ctx.strokeStyle = "rgba(184, 207, 179, 0.65)";
  ctx.lineWidth = 4;
  ctx.stroke();

  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.drawImage(logoImg, 204, 110, 108, 108);
  }

  drawPill(ctx, "EDISI ADAPTIF", TEX_W - 350, 128, "rgba(255,255,255,0.12)", "#D3E2D0");

  // Main Cover Typography (clean vertical spacing, zero overlap)
  ctx.font = "800 36px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#B8CFB3";
  ctx.fillText("MODUL BELAJAR PINTAR", 190, 390);

  ctx.font = "900 164px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#FEFAF3";
  ctx.fillText("SoalKu", 184, 468);

  ctx.font = "600 50px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#D3E2D0";
  ctx.fillText("Ringkas & Uji Kemampuan", 190, 676);

  // Decorative divider
  ctx.fillStyle = "rgba(184, 207, 179, 0.45)";
  ctx.fillRect(190, 772, 260, 7);

  ctx.font = "500 38px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "rgba(254, 250, 243, 0.9)";
  drawWrappedText(
    ctx,
    "Unggah modul PDF atau DOCX, rangkum materi otomatis, dan latih kemampuan lewat CBT adaptif.",
    190,
    826,
    TEX_W - 280,
    58
  );

  // Footer strip
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.fillRect(190, TEX_H - 186, TEX_W - 280, 3);

  ctx.font = "700 30px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#D3E2D0";
  ctx.fillText("SD • SMP • SMA • GURU", 190, TEX_H - 142);

  drawPill(ctx, "Buka →", TEX_W - 266, TEX_H - 154, "#84A282", "#FFFFFF");

  return toTexture(canvas, anisotropy);
}

export function createPage01Texture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, "left", true);
  drawPageHeader(ctx, "01", "IMPORT & AI", "#E8F0E8", "#4A6B47", "left");

  ctx.font = "900 52px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  const nextY = drawWrappedText(ctx, "Upload PDF / Word, AI Langsung Ringkas!", 76, 180, TEX_W - 168, 66);

  // Dropzone Box
  const dzY = nextY + 34;
  roundRect(ctx, 76, dzY, TEX_W - 168, 300, 34);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.save();
  ctx.setLineDash([16, 12]);
  ctx.strokeStyle = "#84A282";
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Mini PDF icon inside dropzone
  roundRect(ctx, TEX_W / 2 - 58, dzY + 46, 116, 134, 20);
  ctx.fillStyle = "#FEFAF3";
  ctx.fill();
  ctx.strokeStyle = "#84A282";
  ctx.lineWidth = 5;
  ctx.stroke();
  drawPill(ctx, "PDF", TEX_W / 2 - 48, dzY + 104, "#84A282", "#FFFFFF");

  ctx.font = "800 32px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#334155";
  const fLabel = "Materi_Bab3.pdf";
  const fw = ctx.measureText(fLabel).width;
  ctx.fillText(fLabel, TEX_W / 2 - fw / 2, dzY + 214);

  // Bottom Summary Card
  const cardY = dzY + 346;
  roundRect(ctx, 76, cardY, TEX_W - 168, 290, 34);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#B8CFB3";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#4A6B47";
  ctx.fillText("Intisari Gemini AI", 116, cardY + 40);

  ctx.font = "500 30px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#475569";
  drawWrappedText(
    ctx,
    "Membaca isi dokumen asli menjadi ringkasan poin kunci dan butir soal CBT otomatis.",
    116,
    cardY + 102,
    TEX_W - 248,
    46
  );

  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("← Tutup Sampul", 76, TEX_H - 96);

  return toTexture(canvas, anisotropy);
}

export function createPage02Texture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, "right", false);
  drawPageHeader(ctx, "02", "LATIHAN SOAL AI", "#E8F0E8", "#4A6B47", "right");

  ctx.font = "800 44px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  const qEnd = drawWrappedText(ctx, "Berapa hasil dari 3/4 + 1/2?", 76, 184, TEX_W - 168, 60);

  const opts = [
    { label: "A. 4/6", active: false },
    { label: "B. 1 1/4 (Benar)  ✓", active: true },
    { label: "C. 3/8", active: false },
  ];

  let oy = qEnd + 36;
  for (const o of opts) {
    roundRect(ctx, 76, oy, TEX_W - 168, 126, 26);
    ctx.fillStyle = o.active ? "#84A282" : "#FEFAF3";
    ctx.fill();
    ctx.strokeStyle = o.active ? "#60795E" : "#D4E0CF";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.font = o.active ? "800 34px system-ui, -apple-system, sans-serif" : "600 34px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = o.active ? "#FFFFFF" : "#334155";
    ctx.fillText(o.label, 114, oy + 44);
    oy += 154;
  }

  // XP strip
  roundRect(ctx, 76, oy + 30, TEX_W - 168, 112, 26);
  ctx.fillStyle = "#E8F0E8";
  ctx.fill();
  ctx.font = "800 30px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#4A6B47";
  ctx.fillText("+10 XP • Kesulitan Naik!", 114, oy + 68);
  ctx.fillText("SD 10 / SMP 20", TEX_W - 336, oy + 68);

  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("Klik halaman →", TEX_W - 266, TEX_H - 96);

  return toTexture(canvas, anisotropy);
}

export function createPage03Texture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, "left", true);
  drawPageHeader(ctx, "03", "DATASET CLOUD", "#E8F0E8", "#4A6B47", "left");

  ctx.font = "900 52px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  const nextY = drawWrappedText(ctx, "Pelengkap Kurikulum Otomatis", 76, 184, TEX_W - 168, 66);

  ctx.font = "500 34px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#475569";
  const bodyEnd = drawWrappedText(
    ctx,
    "Jika materi yang diunggah singkat, sistem otomatis mengambil soal relevan dari Dataset Kurikulum di Supabase.",
    76,
    nextY + 28,
    TEX_W - 168,
    52
  );

  roundRect(ctx, 76, bodyEnd + 46, TEX_W - 168, 250, 34);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#B8CFB3";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = "800 38px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#4A6B47";
  ctx.fillText("100% Sesuai Topik Modul", 116, bodyEnd + 92);

  ctx.font = "600 30px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#64748B";
  ctx.fillText("Bebas duplikasi • Pembahasan lengkap", 116, bodyEnd + 162);

  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("← Kembali", 76, TEX_H - 96);

  return toTexture(canvas, anisotropy);
}

export function createPage04Texture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, "right", false);
  drawPageHeader(ctx, "04", "ADAPTIF & REMEDIAL", "#F6E2E9", "#9D174D", "right");

  ctx.font = "900 52px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  const nextY = drawWrappedText(ctx, "3 Mode Latihan Cerdas", 76, 184, TEX_W - 168, 66);

  const modes = [
    { name: "Mode Acak", desc: "Uji pemahaman menyeluruh", accent: "#84A282" },
    { name: "Mode Berwaktu", desc: "Simulasi CBT dengan timer", accent: "#60795E" },
    { name: "Fokus Kelemahan", desc: "Remedial otomatis < KKM", accent: "#BE185D" },
  ];

  let my = nextY + 42;
  for (const m of modes) {
    roundRect(ctx, 76, my, TEX_W - 168, 196, 30);
    ctx.fillStyle = "#FEFAF3";
    ctx.fill();
    ctx.strokeStyle = "#D4E0CF";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = m.accent;
    roundRect(ctx, 112, my + 56, 84, 84, 24);
    ctx.fill();
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(154, my + 98, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "800 36px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#1E293B";
    ctx.fillText(m.name, 224, my + 54);

    ctx.font = "500 28px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#64748B";
    ctx.fillText(m.desc, 224, my + 112);
    my += 224;
  }

  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("Klik halaman →", TEX_W - 266, TEX_H - 96);

  return toTexture(canvas, anisotropy);
}

export function createPage05Texture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, "left", false);
  drawPageHeader(ctx, "05", "PORTAL GURU", "#E8F0E8", "#4A6B47", "left");

  ctx.font = "900 52px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  const nextY = drawWrappedText(ctx, "Kendali Kelas & Review AI", 76, 184, TEX_W - 168, 66);

  roundRect(ctx, 76, nextY + 36, TEX_W - 168, 200, 30);
  ctx.fillStyle = "#FEFAF3";
  ctx.fill();
  ctx.strokeStyle = "#B8CFB3";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  ctx.fillText("Kode Tiket: GURU-SMP-2026", 116, nextY + 84);
  ctx.font = "500 28px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#64748B";
  ctx.fillText("Isolasi data terpisah SD, SMP & SMA", 116, nextY + 144);

  const cardY = nextY + 272;
  roundRect(ctx, 76, cardY, TEX_W - 168, 300, 30);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#B8CFB3";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = "800 34px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#4A6B47";
  ctx.fillText("Dropdown Mapel & Review", 116, cardY + 48);

  ctx.font = "500 30px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#475569";
  drawWrappedText(
    ctx,
    "Setujui, edit, atau tolak butir soal hasil ekstraksi AI sebelum masuk ke bank soal aktif siswa.",
    116,
    cardY + 112,
    TEX_W - 248,
    46
  );

  ctx.font = "700 26px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#94A3B8";
  ctx.fillText("← Kembali", 76, TEX_H - 96);

  return toTexture(canvas, anisotropy);
}

export function createPage06Texture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, "right", true);
  drawPageHeader(ctx, "06", "HASIL & EVALUASI", "#E8F0E8", "#60795E", "right");

  ctx.font = "900 52px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#1E293B";
  const nextY = drawWrappedText(ctx, "Pantau Progres & Rapor Kelas", 76, 184, TEX_W - 168, 66);

  const boxY = nextY + 40;
  const bw = (TEX_W - 168 - 32) / 2;

  // Stat 1: 82% Akurasi
  roundRect(ctx, 76, boxY, bw, 240, 32);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.strokeStyle = "#B8CFB3";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = "900 78px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#4A6B47";
  ctx.fillText("82%", 76 + bw / 2 - 86, boxY + 56);
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#64748B";
  ctx.fillText("Akurasi", 76 + bw / 2 - 52, boxY + 168);

  // Stat 2: Tuntas
  roundRect(ctx, 76 + bw + 32, boxY, bw, 240, 32);
  ctx.fillStyle = "#84A282";
  ctx.fill();
  ctx.font = "900 72px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText("✓", 76 + bw + 32 + bw / 2 - 28, boxY + 56);
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("Tuntas", 76 + bw + 32 + bw / 2 - 46, boxY + 168);

  // Note Box
  const noteY = boxY + 276;
  roundRect(ctx, 76, noteY, TEX_W - 168, 200, 30);
  ctx.fillStyle = "#F6E2E9";
  ctx.fill();
  ctx.font = "600 30px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#334155";
  drawWrappedText(
    ctx,
    "Filter per mata pelajaran & catatan bimbingan guru real-time.",
    116,
    noteY + 48,
    TEX_W - 248,
    46
  );

  // CTA Button graphic on page
  roundRect(ctx, 76, TEX_H - 180, TEX_W - 168, 100, 26);
  ctx.fillStyle = "#84A282";
  ctx.fill();
  ctx.font = "800 32px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#FFFFFF";
  const cta = "Klik untuk lanjut →";
  const cw = ctx.measureText(cta).width;
  ctx.fillText(cta, TEX_W / 2 - cw / 2, TEX_H - 146);

  return toTexture(canvas, anisotropy);
}

function createFeaturePageTexture(
  anisotropy: number,
  num: string,
  badge: string,
  badgeBg: string,
  badgeFg: string,
  side: "left" | "right",
  title: string,
  body: string,
  highlightTitle: string,
  highlightSub: string
): THREE.CanvasTexture {
  const [canvas, ctx] = createBaseCanvas();
  drawPaperBase(ctx, side, side === "left");
  drawPageHeader(ctx, num, badge, badgeBg, badgeFg, side);

  ctx.font = "900 62px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#0F172A";
  const nextY = drawWrappedText(ctx, title, 76, 194, TEX_W - 168, 78);

  ctx.font = "600 42px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#334155";
  const bodyEnd = drawWrappedText(ctx, body, 76, nextY + 34, TEX_W - 168, 62);

  roundRect(ctx, 76, bodyEnd + 54, TEX_W - 168, 320, 36);
  ctx.fillStyle = side === "left" ? "#FFFFFF" : "#FEFAF3";
  ctx.fill();
  ctx.strokeStyle = "#84A282";
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.font = "900 44px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#243E29";
  ctx.fillText(highlightTitle, 118, bodyEnd + 112);

  ctx.font = "700 38px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#334155";
  drawWrappedText(ctx, highlightSub, 118, bodyEnd + 186, TEX_W - 252, 54);

  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "#94A3B8";
  if (side === "left") {
    ctx.fillText("← Kembali", 76, TEX_H - 96);
  } else {
    ctx.fillText("Klik halaman →", TEX_W - 280, TEX_H - 96);
  }

  return toTexture(canvas, anisotropy);
}

export const createPage07Texture = (anisotropy: number) =>
  createFeaturePageTexture(
    anisotropy,
    "07",
    "BANK SOAL",
    "#E8F0E8",
    "#4A6B47",
    "left",
    "Kurasi Bank Soal Terstruktur",
    "Seluruh butir soal hasil ekstraksi AI dapat ditinjau, diedit, atau disetujui guru sebelum muncul di latihan siswa.",
    "Kualitas Terjaga",
    "Filter per mata pelajaran SD, SMP, dan SMA"
  );

export const createPage08Texture = (anisotropy: number) =>
  createFeaturePageTexture(
    anisotropy,
    "08",
    "UNDANGAN KELAS",
    "#F6E2E9",
    "#9D174D",
    "right",
    "Kode Tiket Bimbingan Guru",
    "Siswa cukup memasukkan kode undangan untuk terhubung dengan wali kelas atau beberapa guru mata pelajaran sekaligus.",
    "Contoh: GUR-SMA-4082",
    "Mendukung banyak guru & pindah kelas"
  );

export const createPage09Texture = (anisotropy: number) =>
  createFeaturePageTexture(
    anisotropy,
    "09",
    "BIMBINGAN",
    "#E8F0E8",
    "#4A6B47",
    "left",
    "Catatan & Arahan Guru Langsung",
    "Guru dapat mengirim catatan evaluasi per siswa yang langsung tampil di dasbor belajar siswa terkait.",
    "Komunikasi Terarah",
    "Fokus perbaikan pada topik yang belum tuntas"
  );

export const createPage10Texture = (anisotropy: number) =>
  createFeaturePageTexture(
    anisotropy,
    "10",
    "KEAMANAN CBT",
    "#F6E2E9",
    "#9D174D",
    "right",
    "Mode Ujian Layar Penuh Otomatis",
    "Saat sesi soal dimulai, tampilan otomatis terkunci penuh dengan timer langsung dan deteksi pindah tab atau ESC.",
    "Integritas Ujian",
    "Otomatis terbuka kembali setelah jawaban dikirim"
  );

export const createPage11Texture = (anisotropy: number) =>
  createFeaturePageTexture(
    anisotropy,
    "11",
    "ANALITIK",
    "#E8F0E8",
    "#4A6B47",
    "left",
    "Pemetaan Topik Terlemah",
    "Sistem mengurutkan bab dari akurasi terendah agar siswa langsung tahu materi mana yang perlu diulang.",
    "Target KKM ≥ 70",
    "Latihan remedial otomatis untuk topik merah"
  );

export const createPage12Texture = (anisotropy: number) =>
  createFeaturePageTexture(
    anisotropy,
    "12",
    "MULTI PERANGKAT",
    "#E8F0E8",
    "#4A6B47",
    "right",
    "Responsif di HP, Tablet & Desktop",
    "Dapat diakses mulus lewat browser maupun diinstal sebagai aplikasi PWA di perangkat belajar sehari-hari.",
    "Siap Mulai Belajar!",
    "Klik sampul untuk mengulang dari awal"
  );
