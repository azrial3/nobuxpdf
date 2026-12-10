"use strict";
/* NobuXPDF versi GitHub Pages: semua pemrosesan berjalan di browser pengguna.
   Berkas tidak diunggah ke server mana pun. */

const CDN = {
  PDFLib: "pdf-lib",
  JSZip: "JSZip",
  pdfjsLib: "PDF.js",
  mammoth: "Mammoth",
  html2canvas: "html2canvas",
};

function pustakaHilang() {
  return Object.keys(CDN).filter((k) => typeof window[k] === "undefined").map((k) => CDN[k]);
}

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/legacy/build/pdf.worker.min.js";
}

const A4 = { lebar: 595.28, tinggi: 841.89 };

function galat(pesan) {
  const e = new Error(pesan);
  e.pesanPengguna = true;
  return e;
}

function namaDasar(nama) {
  return nama.replace(/\.[^.]+$/, "") || "berkas";
}

function ukuranTeks(byte) {
  if (byte < 1024) return byte + " byte";
  if (byte < 1024 * 1024) return (byte / 1024).toFixed(1).replace(".", ",") + " KB";
  return (byte / (1024 * 1024)).toFixed(2).replace(".", ",") + " MB";
}

async function bacaPdf(berkas) {
  const buf = await berkas.arrayBuffer();
  const kepala = new Uint8Array(buf.slice(0, 5));
  const teksKepala = String.fromCharCode.apply(null, kepala);
  if (!teksKepala.startsWith("%PDF-")) {
    throw galat("Berkas \"" + berkas.name + "\" bukan PDF yang valid.");
  }
  try {
    return await PDFLib.PDFDocument.load(buf, { ignoreEncryption: false });
  } catch (e) {
    if (e && /encrypt/i.test(e.message || "")) {
      throw galat("PDF \"" + berkas.name + "\" berkatasandi. NobuXPDF belum mendukung PDF berkatasandi.");
    }
    throw galat("PDF \"" + berkas.name + "\" tidak dapat dibaca. Berkas mungkin rusak.");
  }
}

function uraiRentang(teks, total, wajib) {
  const bersih = (teks || "").trim();
  if (!bersih) {
    if (wajib) throw galat("Isi rentang halaman terlebih dahulu, contoh 1-3,5.");
    return Array.from({ length: total }, (_, i) => i);
  }
  const hasil = [];
  const terlihat = new Set();
  for (const bagian of bersih.split(",")) {
    const b = bagian.trim();
    if (!b) continue;
    const cocok = b.match(/^(\d+)\s*-\s*(\d+)$/) || b.match(/^(\d+)$/);
    if (!cocok) throw galat("Format rentang tidak dikenal: \"" + b + "\". Contoh yang benar: 1-3,5.");
    const awal = parseInt(cocok[1], 10);
    const akhir = cocok[2] ? parseInt(cocok[2], 10) : awal;
    if (awal < 1 || akhir > total || awal > akhir) {
      throw galat("Rentang " + b + " di luar jangkauan. PDF ini punya " + total + " halaman.");
    }
    for (let h = awal; h <= akhir; h++) {
      if (!terlihat.has(h)) { terlihat.add(h); hasil.push(h - 1); }
    }
  }
  if (!hasil.length) throw galat("Rentang halaman kosong.");
  return hasil;
}

function blobPdf(byte) {
  return new Blob([byte], { type: "application/pdf" });
}

/* ---------- Alat PDF dasar ---------- */

async function alatGabung(berkas) {
  if (berkas.length < 2) throw galat("Pilih minimal dua PDF untuk digabung.");
  const keluar = await PDFLib.PDFDocument.create();
  let total = 0;
  for (const f of berkas) {
    const doc = await bacaPdf(f);
    const halaman = await keluar.copyPages(doc, doc.getPageIndices());
    halaman.forEach((h) => keluar.addPage(h));
    total += doc.getPageCount();
  }
  return {
    blob: blobPdf(await keluar.save()),
    filename: "gabungan-nobuxpdf.pdf",
    message: berkas.length + " PDF berhasil digabung menjadi " + total + " halaman.",
  };
}

async function alatPisah(berkas, opsi) {
  const doc = await bacaPdf(berkas[0]);
  const total = doc.getPageCount();
  if (opsi.mode === "semua") {
    const zip = new JSZip();
    for (let i = 0; i < total; i++) {
      const satu = await PDFLib.PDFDocument.create();
      const [halaman] = await satu.copyPages(doc, [i]);
      satu.addPage(halaman);
      zip.file(namaDasar(berkas[0].name) + "-halaman-" + String(i + 1).padStart(3, "0") + ".pdf",
        await satu.save());
    }
    return {
      blob: await zip.generateAsync({ type: "blob" }),
      filename: namaDasar(berkas[0].name) + "-per-halaman.zip",
      message: "PDF dipisah menjadi " + total + " berkas, satu PDF per halaman, di dalam zip.",
    };
  }
  const indeks = uraiRentang(opsi.rentang, total, true);
  const keluar = await PDFLib.PDFDocument.create();
  const halaman = await keluar.copyPages(doc, indeks);
  halaman.forEach((h) => keluar.addPage(h));
  return {
    blob: blobPdf(await keluar.save()),
    filename: namaDasar(berkas[0].name) + "-terpilih.pdf",
    message: indeks.length + " halaman terpilih berhasil diambil menjadi PDF baru.",
  };
}

async function alatPutar(berkas, opsi) {
  const doc = await bacaPdf(berkas[0]);
  const derajat = parseInt(opsi.derajat, 10);
  const indeks = uraiRentang(opsi.rentang, doc.getPageCount(), false);
  for (const i of indeks) {
    const halaman = doc.getPage(i);
    const kini = halaman.getRotation().angle || 0;
    halaman.setRotation(PDFLib.degrees(((kini + derajat) % 360 + 360) % 360));
  }
  return {
    blob: blobPdf(await doc.save()),
    filename: namaDasar(berkas[0].name) + "-diputar.pdf",
    message: indeks.length + " halaman diputar " + derajat + " derajat.",
  };
}

async function alatInfo(berkas) {
  const doc = await bacaPdf(berkas[0]);
  const pertama = doc.getPage(0).getSize();
  return {
    message: "Info PDF berhasil dibaca.",
    info: {
      nama: berkas[0].name,
      halaman: doc.getPageCount(),
      ukuran_teks: ukuranTeks(berkas[0].size),
      lebar_pt: Math.round(pertama.width * 10) / 10,
      tinggi_pt: Math.round(pertama.height * 10) / 10,
      judul: doc.getTitle() || "-",
      penulis: doc.getAuthor() || "-",
      pembuat: doc.getCreator() || "-",
      produsen: doc.getProducer() || "-",
    },
  };
}

async function alatKompres(berkas) {
  const asli = new Uint8Array(await berkas[0].arrayBuffer());
  const doc = await bacaPdf(berkas[0]);
  const hasil = await doc.save({ useObjectStreams: true });
  const lebihKecil = hasil.length < asli.length;
  const dipilih = lebihKecil ? hasil : asli;
  const persen = asli.length ? Math.abs((1 - hasil.length / asli.length) * 100) : 0;
  return {
    blob: blobPdf(dipilih),
    filename: namaDasar(berkas[0].name) + "-kompres.pdf",
    message: lebihKecil
      ? "Ukuran turun dari " + ukuranTeks(asli.length) + " menjadi " + ukuranTeks(hasil.length) +
        " (hemat " + persen.toFixed(1).replace(".", ",") + " persen)."
      : "Kompresi dasar tidak membuat berkas ini lebih kecil (" + ukuranTeks(asli.length) +
        " menjadi " + ukuranTeks(hasil.length) + "), jadi unduhan yang diberikan adalah berkas aslinya. " +
        "Kompres dasar tidak mengecilkan gambar tertanam.",
  };
}

async function alatWatermark(berkas, opsi) {
  const teks = (opsi.teks || "").trim();
  if (!teks) throw galat("Isi teks watermark terlebih dahulu, contoh DRAFT.");
  const doc = await bacaPdf(berkas[0]);
  const font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  for (const halaman of doc.getPages()) {
    const { width, height } = halaman.getSize();
    let ukuran = 72;
    while (ukuran > 12 && font.widthOfTextAtSize(teks, ukuran) > width * 0.92) ukuran -= 4;
    const lebarTeks = font.widthOfTextAtSize(teks, ukuran);
    halaman.drawText(teks, {
      x: width / 2 - (lebarTeks / 2) * Math.cos(Math.PI / 4),
      y: height / 2 - (lebarTeks / 2) * Math.sin(Math.PI / 4),
      size: ukuran,
      font,
      color: PDFLib.rgb(0.07, 0.36, 0.2),
      opacity: 0.18,
      rotate: PDFLib.degrees(45),
    });
  }
  return {
    blob: blobPdf(await doc.save()),
    filename: namaDasar(berkas[0].name) + "-watermark.pdf",
    message: "Watermark \"" + teks + "\" dicap diagonal di " + doc.getPageCount() + " halaman.",
  };
}

/* ---------- PDF ke PNG ---------- */

async function alatPdfKePng(berkas, opsi) {
  const buf = await berkas[0].arrayBuffer();
  const kepala = String.fromCharCode.apply(null, new Uint8Array(buf.slice(0, 5)));
  if (!kepala.startsWith("%PDF-")) throw galat("Berkas \"" + berkas[0].name + "\" bukan PDF yang valid.");
  let doc;
  try {
    doc = await pdfjsLib.getDocument({ data: buf }).promise;
  } catch (e) {
    if (e && e.name === "PasswordException") {
      throw galat("PDF \"" + berkas[0].name + "\" berkatasandi. NobuXPDF belum mendukung PDF berkatasandi.");
    }
    throw galat("PDF \"" + berkas[0].name + "\" tidak dapat dibaca. Berkas mungkin rusak.");
  }
  const dpi = parseInt(opsi.dpi, 10) || 150;
  const indeks = uraiRentang(opsi.rentang, doc.numPages, false);
  const zip = new JSZip();
  for (const i of indeks) {
    const halaman = await doc.getPage(i + 1);
    const viewport = halaman.getViewport({ scale: dpi / 72 });
    const kanvas = document.createElement("canvas");
    kanvas.width = Math.ceil(viewport.width);
    kanvas.height = Math.ceil(viewport.height);
    const ctx = kanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, kanvas.width, kanvas.height);
    await halaman.render({ canvasContext: ctx, viewport }).promise;
    const png = await new Promise((selesai) => kanvas.toBlob(selesai, "image/png"));
    zip.file(namaDasar(berkas[0].name) + "-halaman-" + String(i + 1).padStart(3, "0") + ".png", png);
  }
  return {
    blob: await zip.generateAsync({ type: "blob" }),
    filename: namaDasar(berkas[0].name) + "-png.zip",
    message: indeks.length + " halaman dirender menjadi PNG " + dpi + " DPI di dalam zip.",
  };
}

/* ---------- Gambar ke PDF ---------- */

function muatGambar(berkas) {
  return new Promise((selesai, gagal) => {
    const url = URL.createObjectURL(berkas);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); selesai(img); };
    img.onerror = () => { URL.revokeObjectURL(url); gagal(galat("Gambar \"" + berkas.name + "\" tidak dapat dibaca. Gunakan JPG atau PNG.")); };
    img.src = url;
  });
}

function gambarKeKanvas(img, maksSisi) {
  const skala = Math.min(1, maksSisi / Math.max(img.naturalWidth, img.naturalHeight));
  const kanvas = document.createElement("canvas");
  kanvas.width = Math.max(1, Math.round(img.naturalWidth * skala));
  kanvas.height = Math.max(1, Math.round(img.naturalHeight * skala));
  kanvas.getContext("2d").drawImage(img, 0, 0, kanvas.width, kanvas.height);
  return kanvas;
}

function ambangOtsu(histogram, total) {
  let jumlah = 0;
  for (let i = 0; i < 256; i++) jumlah += i * histogram[i];
  let jumlahLatar = 0, bobotLatar = 0, maks = 0, ambang = 127;
  for (let i = 0; i < 256; i++) {
    bobotLatar += histogram[i];
    if (!bobotLatar) continue;
    const bobotDepan = total - bobotLatar;
    if (!bobotDepan) break;
    jumlahLatar += i * histogram[i];
    const rataLatar = jumlahLatar / bobotLatar;
    const rataDepan = (jumlah - jumlahLatar) / bobotDepan;
    const antar = bobotLatar * bobotDepan * (rataLatar - rataDepan) * (rataLatar - rataDepan);
    if (antar > maks) { maks = antar; ambang = i; }
  }
  return ambang;
}

/* Cari empat sudut dokumen terang di atas latar lebih gelap.
   Mengembalikan null bila tidak yakin, supaya pemanggil jujur ke pengguna. */
function deteksiSudutDokumen(kanvas) {
  const w = kanvas.width, h = kanvas.height;
  const data = kanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const abu = new Uint8Array(w * h);
  const histogram = new Array(256).fill(0);
  for (let i = 0; i < w * h; i++) {
    const g = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
    abu[i] = g; histogram[g]++;
  }
  const ambang = ambangOtsu(histogram, w * h);
  let terang = 0;
  for (let i = 0; i < w * h; i++) if (abu[i] > ambang) terang++;
  const rasio = terang / (w * h);
  if (rasio < 0.15 || rasio > 0.97) return null;
  /* Sudut ekstrem dari piksel terang, dengan langkah sampling demi kecepatan. */
  let tl = null, tr = null, br = null, bl = null;
  let minJumlah = Infinity, maksJumlah = -Infinity, minSelisih = Infinity, maksSelisih = -Infinity;
  const langkah = Math.max(1, Math.floor(Math.min(w, h) / 400));
  for (let y = 0; y < h; y += langkah) {
    for (let x = 0; x < w; x += langkah) {
      if (abu[y * w + x] <= ambang) continue;
      const jumlah = x + y, selisih = x - y;
      if (jumlah < minJumlah) { minJumlah = jumlah; tl = [x, y]; }
      if (jumlah > maksJumlah) { maksJumlah = jumlah; br = [x, y]; }
      if (selisih > maksSelisih) { maksSelisih = selisih; tr = [x, y]; }
      if (selisih < minSelisih) { minSelisih = selisih; bl = [x, y]; }
    }
  }
  if (!tl || !tr || !br || !bl) return null;
  const lebarAtas = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]);
  const lebarBawah = Math.hypot(br[0] - bl[0], br[1] - bl[1]);
  const tinggiKiri = Math.hypot(bl[0] - tl[0], bl[1] - tl[1]);
  const tinggiKanan = Math.hypot(br[0] - tr[0], br[1] - tr[1]);
  if (Math.min(lebarAtas, lebarBawah, tinggiKiri, tinggiKanan) < Math.min(w, h) * 0.25) return null;
  return { sudut: [tl, tr, br, bl], lebar: Math.round((lebarAtas + lebarBawah) / 2),
           tinggi: Math.round((tinggiKiri + tinggiKanan) / 2) };
}

/* Warp perspektif dengan pemetaan invers dan sampling bilinear. */
function luruskanPerspektif(kanvas, deteksi) {
  const [tl, tr, br, bl] = deteksi.sudut;
  const lebarKeluar = Math.min(1600, Math.max(200, deteksi.lebar));
  const tinggiKeluar = Math.min(2200, Math.max(200, Math.round(deteksi.tinggi * lebarKeluar / deteksi.lebar)));
  const w = kanvas.width, h = kanvas.height;
  const sumber = kanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const keluar = document.createElement("canvas");
  keluar.width = lebarKeluar; keluar.height = tinggiKeluar;
  const ctxKeluar = keluar.getContext("2d");
  const hasil = ctxKeluar.createImageData(lebarKeluar, tinggiKeluar);
  /* Selesaikan homografi dari persegi satuan ke empat sudut sumber. */
  const H = hitungHomografi(tl, tr, br, bl);
  if (!H) return null;
  for (let y = 0; y < tinggiKeluar; y++) {
    const v = y / (tinggiKeluar - 1);
    for (let x = 0; x < lebarKeluar; x++) {
      const u = x / (lebarKeluar - 1);
      const penyebut = H[6] * u + H[7] * v + 1;
      const sx = (H[0] * u + H[1] * v + H[2]) / penyebut;
      const sy = (H[3] * u + H[4] * v + H[5]) / penyebut;
      const tujuan = (y * lebarKeluar + x) * 4;
      if (sx < 0 || sy < 0 || sx > w - 1 || sy > h - 1) {
        hasil.data[tujuan] = hasil.data[tujuan + 1] = hasil.data[tujuan + 2] = 255;
        hasil.data[tujuan + 3] = 255;
        continue;
      }
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      const fx = sx - x0, fy = sy - y0;
      for (let c = 0; c < 3; c++) {
        const atas = sumber[(y0 * w + x0) * 4 + c] * (1 - fx) + sumber[(y0 * w + x1) * 4 + c] * fx;
        const bawah = sumber[(y1 * w + x0) * 4 + c] * (1 - fx) + sumber[(y1 * w + x1) * 4 + c] * fx;
        hasil.data[tujuan + c] = Math.round(atas * (1 - fy) + bawah * fy);
      }
      hasil.data[tujuan + 3] = 255;
    }
  }
  ctxKeluar.putImageData(hasil, 0, 0);
  return keluar;
}

function hitungHomografi(tl, tr, br, bl) {
  /* Petakan (0,0)->tl, (1,0)->tr, (1,1)->br, (0,1)->bl. */
  const dx1 = tr[0] - br[0], dx2 = bl[0] - br[0], dx3 = tl[0] - tr[0] + br[0] - bl[0];
  const dy1 = tr[1] - br[1], dy2 = bl[1] - br[1], dy3 = tl[1] - tr[1] + br[1] - bl[1];
  const penyebut = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(penyebut) < 1e-9) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / penyebut;
  const hh = (dx1 * dy3 - dx3 * dy1) / penyebut;
  return [
    tr[0] - tl[0] + g * tr[0], bl[0] - tl[0] + hh * bl[0], tl[0],
    tr[1] - tl[1] + g * tr[1], bl[1] - tl[1] + hh * bl[1], tl[1],
    g, hh,
  ];
}

/* Peningkatan ala scan: regangkan kontras, putihkan latar, opsional hitam putih. */
function bersihkanScan(kanvas, hitamPutih) {
  const w = kanvas.width, h = kanvas.height;
  const ctx = kanvas.getContext("2d");
  const gambar = ctx.getImageData(0, 0, w, h);
  const data = gambar.data;
  const histogram = new Array(256).fill(0);
  const abu = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const g = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
    abu[i] = g; histogram[g]++;
  }
  let kumulatif = 0, bawah = 0, atas = 255;
  for (let i = 0; i < 256; i++) { kumulatif += histogram[i]; if (kumulatif >= w * h * 0.01) { bawah = i; break; } }
  kumulatif = 0;
  for (let i = 255; i >= 0; i--) { kumulatif += histogram[i]; if (kumulatif >= w * h * 0.05) { atas = i; break; } }
  if (atas - bawah < 40) { bawah = Math.max(0, atas - 120); }
  const ambang = ambangOtsu(histogram, w * h);
  for (let i = 0; i < w * h; i++) {
    if (hitamPutih) {
      const nilai = abu[i] > ambang ? 255 : 0;
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = nilai;
    } else {
      for (let c = 0; c < 3; c++) {
        const regang = (data[i * 4 + c] - bawah) * 255 / (atas - bawah);
        data[i * 4 + c] = Math.max(0, Math.min(255, Math.round(regang)));
      }
    }
    data[i * 4 + 3] = 255;
  }
  ctx.putImageData(gambar, 0, 0);
  return kanvas;
}

async function kanvasKeJpegByte(kanvas, mutu) {
  const blob = await new Promise((selesai) => kanvas.toBlob(selesai, "image/jpeg", mutu || 0.9));
  return new Uint8Array(await blob.arrayBuffer());
}

async function alatGambar(berkas, opsi) {
  const doc = await PDFLib.PDFDocument.create();
  let diluruskan = 0, tidakTerdeteksi = 0;
  for (const f of berkas) {
    const img = await muatGambar(f);
    const halaman = doc.addPage([A4.lebar, A4.tinggi]);
    let tertanam, lebarGambar, tinggiGambar;
    if (opsi.mode === "scan") {
      let kanvas = gambarKeKanvas(img, 1800);
      const deteksi = deteksiSudutDokumen(kanvas);
      if (deteksi) {
        const lurus = luruskanPerspektif(kanvas, deteksi);
        if (lurus) { kanvas = lurus; diluruskan++; } else tidakTerdeteksi++;
      } else {
        tidakTerdeteksi++;
      }
      kanvas = bersihkanScan(kanvas, opsi.warna === "hitamputih");
      tertanam = await doc.embedJpg(await kanvasKeJpegByte(kanvas, 0.9));
      lebarGambar = kanvas.width; tinggiGambar = kanvas.height;
    } else if (/\.png$/i.test(f.name) || f.type === "image/png") {
      tertanam = await doc.embedPng(await f.arrayBuffer());
      lebarGambar = img.naturalWidth; tinggiGambar = img.naturalHeight;
    } else {
      /* JPG disematkan apa adanya tanpa kompresi ulang. */
      tertanam = await doc.embedJpg(await f.arrayBuffer());
      lebarGambar = img.naturalWidth; tinggiGambar = img.naturalHeight;
    }
    const margin = opsi.mode === "scan" ? 36 : 0;
    const ruangLebar = A4.lebar - margin * 2, ruangTinggi = A4.tinggi - margin * 2;
    const skala = Math.min(ruangLebar / lebarGambar, ruangTinggi / tinggiGambar);
    const lebar = lebarGambar * skala, tinggi = tinggiGambar * skala;
    halaman.drawImage(tertanam, {
      x: (A4.lebar - lebar) / 2, y: (A4.tinggi - tinggi) / 2, width: lebar, height: tinggi,
    });
  }
  let message = berkas.length + " gambar menjadi PDF " + berkas.length + " halaman A4.";
  if (opsi.mode === "scan") {
    if (diluruskan) message += " " + diluruskan + " dokumen terdeteksi tepinya dan diluruskan.";
    if (tidakTerdeteksi) {
      message += " " + tidakTerdeteksi + " gambar tepinya tidak terdeteksi dengan yakin, jadi tidak diluruskan; hanya kontrasnya yang ditingkatkan.";
    }
  }
  return { blob: blobPdf(await doc.save()), filename: "gambar-nobuxpdf.pdf", message };
}

/* ---------- Word ke PDF ---------- */

async function alatWord(berkas) {
  const f = berkas[0];
  if (/\.doc$/i.test(f.name) && !/\.docx$/i.test(f.name)) {
    throw galat("Format .doc lama tidak didukung di browser. Simpan ulang dokumen sebagai .docx lalu coba lagi.");
  }
  if (!/\.docx$/i.test(f.name)) {
    throw galat("Berkas \"" + f.name + "\" bukan dokumen Word .docx.");
  }
  let hasilMammoth;
  try {
    hasilMammoth = await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
  } catch (e) {
    throw galat("Dokumen Word \"" + f.name + "\" tidak dapat dibaca. Berkas mungkin rusak atau bukan .docx yang valid.");
  }
  const wadah = document.createElement("div");
  wadah.style.cssText =
    "position:fixed;left:-10000px;top:0;width:794px;padding:56px;background:#ffffff;color:#111111;" +
    "font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.55;";
  wadah.innerHTML = hasilMammoth.value || "<p></p>";
  const gaya = document.createElement("style");
  gaya.textContent =
    "table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;text-align:left}" +
    "img{max-width:100%}h1{font-size:26px}h2{font-size:21px}h3{font-size:18px}";
  wadah.prepend(gaya);
  document.body.appendChild(wadah);
  try {
    const kanvas = await html2canvas(wadah, { scale: 2, backgroundColor: "#ffffff", logging: false });
    const doc = await PDFLib.PDFDocument.create();
    /* Potong kanvas panjang menjadi halaman A4 pada 150 DPI. */
    const lebarHalamanPx = Math.round(A4.lebar / 72 * 150);
    const tinggiHalamanPx = Math.round(A4.tinggi / 72 * 150);
    const skala = lebarHalamanPx / kanvas.width;
    const tinggiTotalPx = Math.round(kanvas.height * skala);
    const jumlahHalaman = Math.max(1, Math.ceil(tinggiTotalPx / tinggiHalamanPx));
    for (let i = 0; i < jumlahHalaman; i++) {
      const potong = document.createElement("canvas");
      potong.width = lebarHalamanPx;
      potong.height = tinggiHalamanPx;
      const ctx = potong.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, potong.width, potong.height);
      const sumberY = (i * tinggiHalamanPx) / skala;
      const sumberTinggi = Math.min(kanvas.height - sumberY, tinggiHalamanPx / skala);
      ctx.drawImage(kanvas, 0, sumberY, kanvas.width, sumberTinggi,
        0, 0, lebarHalamanPx, Math.round(sumberTinggi * skala));
      const tertanam = await doc.embedJpg(await kanvasKeJpegByte(potong, 0.92));
      const halaman = doc.addPage([A4.lebar, A4.tinggi]);
      halaman.drawImage(tertanam, { x: 0, y: 0, width: A4.lebar, height: A4.tinggi });
    }
    return {
      blob: blobPdf(await doc.save()),
      filename: namaDasar(f.name) + ".pdf",
      message: "Dokumen Word menjadi PDF " + jumlahHalaman + " halaman. " +
        "Catatan: konversi browser menyederhanakan tata letak dan teks hasil tidak dapat dipilih, " +
        "jadi periksa hasilnya sebelum dipakai resmi.",
    };
  } finally {
    wadah.remove();
  }
}

/* ---------- Antarmuka ---------- */

const ALAT = [
  { id: "merge", ikon: "🧩", judul: "Gabung PDF", ket: "Satukan beberapa PDF menjadi satu berkas.", multi: true,
    terima: ".pdf,application/pdf", jalan: alatGabung,
    bantuan: "Pilih dua PDF atau lebih. Urutan gabungan mengikuti daftar di bawah, gunakan tombol naik dan turun untuk mengatur." },
  { id: "split", ikon: "✂️", judul: "Pisah PDF", ket: "Ambil rentang halaman atau pisah semua halaman.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatPisah,
    bantuan: "Pilih rentang halaman seperti 1-3,5, atau pisah semua halaman menjadi zip berisi PDF per halaman.",
    ekstra: `<label class="baris">Cara memisah</label>
      <div class="pilihan">
        <label><input type="radio" name="mode" value="rentang" checked> Rentang halaman<small>Hasil satu PDF berisi halaman terpilih.</small></label>
        <label><input type="radio" name="mode" value="semua"> Semua halaman<small>Hasil zip berisi satu PDF per halaman.</small></label>
      </div>
      <label class="baris" for="f-rentang">Rentang halaman</label>
      <input type="text" id="f-rentang" name="rentang" placeholder="Contoh: 1-3,5">` },
  { id: "rotate", ikon: "🔄", judul: "Putar PDF", ket: "Putar halaman 90, 180, atau 270 derajat.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatPutar,
    bantuan: "Kosongkan rentang untuk memutar semua halaman, atau isi rentang seperti 2,4-6 untuk halaman tertentu saja.",
    ekstra: `<label class="baris" for="f-derajat">Sudut putar</label>
      <select id="f-derajat" name="derajat"><option value="90">90 derajat</option><option value="180">180 derajat</option><option value="270">270 derajat</option></select>
      <label class="baris" for="f-rentang">Halaman yang diputar (kosongkan untuk semua)</label>
      <input type="text" id="f-rentang" name="rentang" placeholder="Contoh: 2,4-6">` },
  { id: "images", ikon: "🖼️", judul: "Gambar ke PDF", ket: "JPG atau PNG menjadi PDF, langsung atau seperti hasil scan.", multi: true,
    terima: ".jpg,.jpeg,.png,image/jpeg,image/png", jalan: alatGambar,
    bantuan: "Mode Langsung mempertahankan kualitas asli gambar. Mode Seperti hasil scan berusaha mendeteksi tepi dokumen dan meluruskannya, lalu menaikkan kontras ala pindaian. Bila tepi tidak terdeteksi dengan yakin, gambar tidak diluruskan dan Anda diberi tahu apa adanya.",
    ekstra: `<label class="baris">Mode</label>
      <div class="pilihan">
        <label><input type="radio" name="mode" value="langsung" checked> Langsung<small>Gambar dimasukkan apa adanya, proporsional di halaman A4, kualitas asli dipertahankan.</small></label>
        <label><input type="radio" name="mode" value="scan"> Seperti hasil scan<small>Dokumen diluruskan bila tepinya terdeteksi dan dibersihkan menyerupai hasil pindai, tersusun di A4 dengan margin.</small></label>
      </div>
      <label class="baris">Tampilan hasil scan</label>
      <div class="pilihan">
        <label><input type="radio" name="warna" value="warna" checked> Warna<small>Dokumen berwarna bersih dengan kontras ditingkatkan.</small></label>
        <label><input type="radio" name="warna" value="hitamputih"> Hitam putih<small>Tampilan dokumen hitam putih tegas seperti fotokopi.</small></label>
      </div>` },
  { id: "pdf2png", ikon: "📄", judul: "PDF ke PNG", ket: "Render halaman PDF menjadi gambar PNG.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatPdfKePng,
    bantuan: "Hasil selalu berupa zip berisi PNG per halaman dengan nama berurutan, termasuk bila hanya satu halaman. Kosongkan rentang untuk semua halaman.",
    ekstra: `<label class="baris" for="f-rentang">Rentang halaman (kosongkan untuk semua)</label>
      <input type="text" id="f-rentang" name="rentang" placeholder="Contoh: 1-3,5">
      <label class="baris" for="f-dpi">Resolusi</label>
      <select id="f-dpi" name="dpi"><option value="100">100 DPI, ringan</option><option value="150" selected>150 DPI, seimbang</option><option value="200">200 DPI, tajam</option><option value="300">300 DPI, cetak</option></select>` },
  { id: "word", ikon: "📝", judul: "Word ke PDF", ket: "Dokumen .docx menjadi PDF.", multi: false,
    terima: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document", jalan: alatWord,
    bantuan: "Pilih dokumen Word .docx. Konversi berjalan di browser dan menyederhanakan tata letak: font, spasi, dan pemotongan halaman bisa berbeda dari aslinya, dan teks hasil tidak dapat dipilih. Format .doc lama tidak didukung." },
  { id: "info", ikon: "ℹ️", judul: "Info PDF", ket: "Jumlah halaman, ukuran, dan metadata berkas.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatInfo,
    bantuan: "Pilih satu PDF untuk melihat jumlah halaman, ukuran berkas, metadata, dan ukuran halaman pertama." },
  { id: "compress", ikon: "🗜️", judul: "Kompres PDF", ket: "Perkecil ukuran PDF dan lihat hasilnya jujur.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatKompres,
    bantuan: "PDF ditulis ulang dengan kompresi. Ukuran sebelum dan sesudah ditampilkan apa adanya, dan unduhan yang diberikan selalu yang terkecil." },
  { id: "watermark", ikon: "💧", judul: "Watermark Teks", ket: "Cap teks diagonal transparan di semua halaman.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatWatermark,
    bantuan: "Teks bebas seperti DRAFT, RAHASIA, atau nama Anda, dicap diagonal di tengah setiap halaman.",
    ekstra: `<label class="baris" for="f-teks">Teks watermark</label>
      <input type="text" id="f-teks" name="teks" placeholder="Contoh: DRAFT" maxlength="60">` },
];

const grid = document.getElementById("grid");
const panel = document.getElementById("panel");
let alatAktif = null;
let berkasTerpilih = [];
let urlUnduhan = null;

const hilang = pustakaHilang();
if (hilang.length) {
  const kotak = document.getElementById("peringatan-lib");
  kotak.style.display = "block";
  kotak.textContent = "Sebagian pustaka gagal dimuat dari CDN (" + hilang.join(", ") +
    "). Periksa koneksi internet lalu muat ulang halaman. Alat yang membutuhkan pustaka itu tidak akan berjalan.";
}

ALAT.forEach((a) => {
  const b = document.createElement("button");
  b.className = "kartu"; b.id = "kartu-" + a.id;
  b.innerHTML = `<div class="ikon">${a.ikon}</div><h3>${a.judul}</h3><p>${a.ket}</p>`;
  b.onclick = () => bukaAlat(a);
  grid.appendChild(b);
});

function bukaAlat(a) {
  alatAktif = a; berkasTerpilih = [];
  document.querySelectorAll(".kartu").forEach((k) => k.classList.remove("aktif"));
  document.getElementById("kartu-" + a.id).classList.add("aktif");
  panel.className = "panel tampil";
  panel.innerHTML = `
    <h2>${a.ikon} ${a.judul}</h2>
    <p class="ket">${a.bantuan}</p>
    <div class="drop" id="drop">
      <b>Klik untuk memilih berkas</b> atau seret dan letakkan di sini
      <small>${a.multi ? "Boleh memilih beberapa berkas sekaligus." : "Satu berkas saja."} Diproses di browser Anda, tidak diunggah ke server.</small>
    </div>
    <input type="file" id="input-berkas" accept="${a.terima}" ${a.multi ? "multiple" : ""} hidden>
    <ul class="daftar" id="daftar"></ul>
    ${a.ekstra || ""}
    <button class="proses" id="tombol-proses">${a.id === "info" ? "Lihat Info" : "Proses Sekarang"}</button>
    <div class="hasil" id="hasil"></div>`;
  const drop = document.getElementById("drop");
  const input = document.getElementById("input-berkas");
  drop.onclick = () => input.click();
  input.onchange = () => { tambahBerkas([...input.files]); input.value = ""; };
  ["dragover", "dragenter"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("seret"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("seret"); }));
  drop.addEventListener("drop", (e) => tambahBerkas([...e.dataTransfer.files]));
  document.getElementById("tombol-proses").onclick = proses;
}

function tambahBerkas(baru) {
  if (!alatAktif.multi) berkasTerpilih = baru.slice(0, 1);
  else berkasTerpilih = berkasTerpilih.concat(baru);
  gambarDaftar();
}

function gambarDaftar() {
  const ul = document.getElementById("daftar");
  ul.innerHTML = "";
  berkasTerpilih.forEach((f, i) => {
    const li = document.createElement("li");
    const nama = document.createElement("span");
    nama.className = "nama";
    nama.textContent = (i + 1) + ". " + f.name + " (" + ukuranTeks(f.size) + ")";
    li.appendChild(nama);
    if (alatAktif.multi) {
      const naik = document.createElement("button"); naik.textContent = "↑"; naik.title = "Naikkan urutan";
      naik.onclick = () => { if (i > 0) { [berkasTerpilih[i - 1], berkasTerpilih[i]] = [berkasTerpilih[i], berkasTerpilih[i - 1]]; gambarDaftar(); } };
      const turun = document.createElement("button"); turun.textContent = "↓"; turun.title = "Turunkan urutan";
      turun.onclick = () => { if (i < berkasTerpilih.length - 1) { [berkasTerpilih[i + 1], berkasTerpilih[i]] = [berkasTerpilih[i], berkasTerpilih[i + 1]]; gambarDaftar(); } };
      li.append(naik, turun);
    }
    const hapus = document.createElement("button"); hapus.textContent = "Hapus";
    hapus.onclick = () => { berkasTerpilih.splice(i, 1); gambarDaftar(); };
    li.appendChild(hapus);
    ul.appendChild(li);
  });
}

async function proses() {
  const hasil = document.getElementById("hasil");
  const tombol = document.getElementById("tombol-proses");
  hasil.className = "hasil"; hasil.innerHTML = "";
  if (!berkasTerpilih.length) {
    hasil.className = "hasil gagal"; hasil.textContent = "Pilih berkas terlebih dahulu."; return;
  }
  const opsi = {};
  panel.querySelectorAll("input[name], select[name]").forEach((el) => {
    if (el.type === "radio" && !el.checked) return;
    if (el.type === "file") return;
    opsi[el.name] = el.value;
  });
  tombol.disabled = true; tombol.textContent = "Memproses...";
  try {
    const data = await alatAktif.jalan(berkasTerpilih, opsi);
    hasil.className = "hasil sukses";
    let isi = "<div></div>";
    hasil.innerHTML = isi;
    hasil.firstChild.textContent = data.message;
    if (data.info) {
      const i = data.info;
      const tabel = document.createElement("table");
      [["Nama berkas", i.nama], ["Jumlah halaman", i.halaman], ["Ukuran berkas", i.ukuran_teks],
       ["Halaman pertama", i.lebar_pt + " x " + i.tinggi_pt + " pt"], ["Judul", i.judul],
       ["Penulis", i.penulis], ["Pembuat", i.pembuat], ["Produsen", i.produsen]
      ].forEach(([k, v]) => {
        const tr = document.createElement("tr");
        const tdK = document.createElement("td"); tdK.textContent = k;
        const tdV = document.createElement("td"); tdV.textContent = v;
        tr.append(tdK, tdV); tabel.appendChild(tr);
      });
      hasil.appendChild(tabel);
    }
    if (data.blob) {
      if (urlUnduhan) URL.revokeObjectURL(urlUnduhan);
      urlUnduhan = URL.createObjectURL(data.blob);
      const tautan = document.createElement("a");
      tautan.className = "unduh";
      tautan.href = urlUnduhan;
      tautan.download = data.filename;
      tautan.textContent = "Unduh " + data.filename;
      hasil.appendChild(tautan);
    }
  } catch (e) {
    hasil.className = "hasil gagal";
    hasil.textContent = e.pesanPengguna ? e.message
      : "Proses gagal: " + (e.message || e) + ". Berkas mungkin rusak atau terlalu besar untuk memori browser.";
  } finally {
    tombol.disabled = false;
    tombol.textContent = alatAktif.id === "info" ? "Lihat Info" : "Proses Sekarang";
  }
}

bukaAlat(ALAT[0]);

/* Diekspos untuk pengujian otomatis di browser. */
window.NobuXPDF = {
  gabung: alatGabung, pisah: alatPisah, putar: alatPutar, info: alatInfo,
  kompres: alatKompres, watermark: alatWatermark, pdfKePng: alatPdfKePng,
  gambar: alatGambar, word: alatWord, pustakaHilang,
};
