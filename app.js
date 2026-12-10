"use strict";
/* NobuXPDF versi GitHub Pages: semua pemrosesan berjalan di browser pengguna.
   Berkas tidak diunggah ke server mana pun. */

const CDN = {
  PDFLib: "pdf-lib",
  JSZip: "JSZip",
  pdfjsLib: "PDF.js",
  docx: "docx-preview",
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

/* Pratinjau halaman dari byte PDF hasil, dirender PDF.js pada lebar
   secukupnya untuk ponsel. Dipakai semua alat yang hasilnya PDF supaya
   pengguna bisa menilai hasil sebelum mengunduh. Label opsional dipakai
   bila nomor halaman hasil berbeda dari urutannya, misalnya pisah rentang. */
async function pratinjauDariPdf(byte, label) {
  const doc = await pdfjsLib.getDocument({ data: byte.slice() }).promise;
  const pratinjau = [];
  for (let i = 0; i < doc.numPages; i++) {
    const halaman = await doc.getPage(i + 1);
    const dasar = halaman.getViewport({ scale: 1 });
    const viewport = halaman.getViewport({ scale: 760 / dasar.width });
    const kanvas = document.createElement("canvas");
    kanvas.width = Math.ceil(viewport.width);
    kanvas.height = Math.ceil(viewport.height);
    const ctx = kanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, kanvas.width, kanvas.height);
    await halaman.render({ canvasContext: ctx, viewport }).promise;
    pratinjau.push(await buatPratinjau(kanvas, (label && label[i]) || ("Halaman " + (i + 1))));
  }
  return pratinjau;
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
  const byte = await keluar.save();
  return {
    blob: blobPdf(byte),
    filename: "gabungan-nobuxpdf.pdf",
    pratinjau: await pratinjauDariPdf(byte),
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
      pratinjau: await pratinjauDariPdf(new Uint8Array(await berkas[0].arrayBuffer())),
    };
  }
  const indeks = uraiRentang(opsi.rentang, total, true);
  const keluar = await PDFLib.PDFDocument.create();
  const halaman = await keluar.copyPages(doc, indeks);
  halaman.forEach((h) => keluar.addPage(h));
  const byte = await keluar.save();
  return {
    blob: blobPdf(byte),
    filename: namaDasar(berkas[0].name) + "-terpilih.pdf",
    pratinjau: await pratinjauDariPdf(byte, indeks.map((i) => "Halaman " + (i + 1))),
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
  const byte = await doc.save();
  return {
    blob: blobPdf(byte),
    filename: namaDasar(berkas[0].name) + "-diputar.pdf",
    pratinjau: await pratinjauDariPdf(byte),
  };
}

async function alatInfo(berkas) {
  const doc = await bacaPdf(berkas[0]);
  const pertama = doc.getPage(0).getSize();
  return {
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
      ? "Ukuran: " + ukuranTeks(asli.length) + " menjadi " + ukuranTeks(hasil.length) +
        " (hemat " + persen.toFixed(1).replace(".", ",") + " persen)."
      : "Ukuran: " + ukuranTeks(asli.length) + " tidak menjadi lebih kecil, unduhan adalah berkas aslinya.",
    pratinjau: await pratinjauDariPdf(dipilih),
  };
}

async function alatWatermark(berkas, opsi) {
  const doc = await bacaPdf(berkas[0]);
  const transparansi = Math.max(0.03, Math.min(0.9,
    (parseInt(opsi.transparansi, 10) || 25) / 100));
  if (opsi.jenis === "gambar") {
    const berkasGambar = opsi.gambarWatermark;
    if (!berkasGambar) {
      throw galat("Pilih gambar watermark terlebih dahulu, PNG atau JPG.");
    }
    let tertanam;
    try {
      tertanam = (/\.png$/i.test(berkasGambar.name) || berkasGambar.type === "image/png")
        ? await doc.embedPng(await berkasGambar.arrayBuffer())
        : await doc.embedJpg(await berkasGambar.arrayBuffer());
    } catch (e) {
      throw galat("Gambar watermark tidak dapat dibaca. Gunakan PNG atau JPG yang valid.");
    }
    const persenUkuran = Math.max(5, Math.min(95,
      parseInt(opsi.ukuranGambar, 10) || 50)) / 100;
    for (const halaman of doc.getPages()) {
      const { width, height } = halaman.getSize();
      const lebar = width * persenUkuran;
      const tinggi = lebar * tertanam.height / tertanam.width;
      if (opsi.penempatan === "berulang") {
        /* Ubin berulang memenuhi halaman dengan jarak napas antar gambar,
           baris berselang digeser separuh langkah supaya tidak kaku. */
        const langkahX = lebar * 1.45, langkahY = tinggi * 1.45;
        let baris = 0;
        for (let y = -tinggi / 2; y < height; y += langkahY, baris++) {
          const geser = baris % 2 ? langkahX / 2 : 0;
          for (let x = -lebar / 2 + geser - langkahX; x < width; x += langkahX) {
            halaman.drawImage(tertanam, {
              x, y, width: lebar, height: tinggi, opacity: transparansi,
            });
          }
        }
      } else {
        halaman.drawImage(tertanam, {
          x: (width - lebar) / 2, y: (height - tinggi) / 2,
          width: lebar, height: tinggi, opacity: transparansi,
        });
      }
    }
  } else {
    const teks = (opsi.teks || "").trim();
    if (!teks) throw galat("Isi teks watermark terlebih dahulu, contoh DRAFT.");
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
        opacity: transparansi,
        rotate: PDFLib.degrees(45),
      });
    }
  }
  const byte = await doc.save();
  return {
    blob: blobPdf(byte),
    filename: namaDasar(berkas[0].name) + "-watermark.pdf",
    pratinjau: await pratinjauDariPdf(byte),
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
  const hasilPng = [];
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
    hasilPng.push({
      nama: namaDasar(berkas[0].name) + "-halaman-" + String(i + 1).padStart(3, "0") + ".png",
      blob: png,
    });
  }
  /* Satu halaman hasil langsung berupa berkas PNG, tanpa zip. Ini berlaku
     juga bila rentang memilih satu halaman dari PDF banyak halaman. */
  const pratinjau = hasilPng.map((hasil, i) => ({
    label: "Halaman " + (indeks[i] + 1), blob: hasil.blob,
  }));
  if (hasilPng.length === 1) {
    return {
      blob: hasilPng[0].blob,
      filename: hasilPng[0].nama,
      pratinjau,
    };
  }
  const zip = new JSZip();
  for (const hasil of hasilPng) zip.file(hasil.nama, hasil.blob);
  return {
    blob: await zip.generateAsync({ type: "blob" }),
    filename: namaDasar(berkas[0].name) + "-png.zip",
    pratinjau,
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

/* ---------- Deteksi sudut dokumen ----------
   Cara lama mengambil piksel terang paling ekstrem, sehingga mudah tertipu
   latar terang, tepi gambar, dan bayangan. Cara baru mengikuti pemindai
   dokumen pada umumnya: ambang Otsu, penutupan morfologi untuk menjembatani
   tinta dan garis buku, komponen terang terbesar sebagai kertas, selubung
   cembungnya, lalu empat sudut terbaik yang memaksimalkan luas segi empat.
   Hasilnya divalidasi; bila tidak yakin, kembalikan null agar pemanggil
   memakai gambar utuh tanpa warp, bukan warp rusak bertepi hitam. */

function abuDariKanvas(kanvas) {
  const w = kanvas.width, h = kanvas.height;
  const data = kanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const abu = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    abu[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  return abu;
}

/* Blur kotak terpisah dengan jumlah awalan, tepi direplikasi. */
function blurKotak(abu, w, h, r) {
  const tmp = new Float32Array(w * h);
  const keluar = new Float32Array(w * h);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let jumlah = 0;
    for (let x = -r; x <= r; x++) jumlah += abu[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = jumlah / k;
      jumlah -= abu[y * w + Math.min(w - 1, Math.max(0, x - r))];
      jumlah += abu[y * w + Math.min(w - 1, Math.max(0, x + r + 1))];
    }
  }
  for (let x = 0; x < w; x++) {
    let jumlah = 0;
    for (let y = -r; y <= r; y++) jumlah += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      keluar[y * w + x] = jumlah / k;
      jumlah -= tmp[Math.min(h - 1, Math.max(0, y - r)) * w + x];
      jumlah += tmp[Math.min(h - 1, Math.max(0, y + r + 1)) * w + x];
    }
  }
  return keluar;
}

/* Dilasi/erode biner terpisah. Di luar gambar dianggap kosong, sehingga
   komponen yang menyentuh tepi gambar tetap punya batas yang benar. */
function morfologi(masker, w, h, r, dilasi) {
  const tmp = new Uint8Array(w * h);
  const keluar = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let jumlah = 0;
    for (let x = 0; x <= r && x < w; x++) jumlah += masker[y * w + x];
    for (let x = 0; x < w; x++) {
      const dalam = Math.min(w - 1, x + r) - Math.max(0, x - r) + 1;
      tmp[y * w + x] = dilasi ? (jumlah > 0 ? 1 : 0) : (jumlah === dalam && x - r >= 0 && x + r < w ? 1 : 0);
      if (x - r >= 0) jumlah -= masker[y * w + x - r];
      if (x + r + 1 < w) jumlah += masker[y * w + x + r + 1];
    }
  }
  for (let x = 0; x < w; x++) {
    let jumlah = 0;
    for (let y = 0; y <= r && y < h; y++) jumlah += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const dalam = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1;
      keluar[y * w + x] = dilasi ? (jumlah > 0 ? 1 : 0) : (jumlah === dalam && y - r >= 0 && y + r < h ? 1 : 0);
      if (y - r >= 0) jumlah -= tmp[(y - r) * w + x];
      if (y + r + 1 < h) jumlah += tmp[(y + r + 1) * w + x];
    }
  }
  return keluar;
}

/* Komponen terhubung terbesar, union-find dua lintasan. */
function komponenTerbesar(masker, w, h) {
  const label = new Int32Array(w * h).fill(-1);
  const induk = [];
  function cari(a) {
    while (induk[a] !== a) { induk[a] = induk[induk[a]]; a = induk[a]; }
    return a;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!masker[i]) continue;
      const kiri = x > 0 ? label[i - 1] : -1;
      const atas = y > 0 ? label[i - w] : -1;
      if (kiri < 0 && atas < 0) {
        label[i] = induk.length;
        induk.push(induk.length);
      } else if (kiri >= 0 && atas >= 0 && cari(kiri) !== cari(atas)) {
        label[i] = cari(kiri);
        induk[cari(atas)] = cari(kiri);
      } else {
        label[i] = cari(kiri >= 0 ? kiri : atas);
      }
    }
  }
  const ukuran = new Map();
  for (let i = 0; i < w * h; i++) {
    if (label[i] < 0) continue;
    const akar = cari(label[i]);
    label[i] = akar;
    ukuran.set(akar, (ukuran.get(akar) || 0) + 1);
  }
  let terbaik = -1, terbesar = 0;
  for (const [akar, n] of ukuran) if (n > terbesar) { terbesar = n; terbaik = akar; }
  if (terbaik < 0) return null;
  const komponen = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) if (label[i] === terbaik) komponen[i] = 1;
  return { komponen, luas: terbesar };
}

function selubungCembung(titik) {
  const urut = titik.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const silang = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bawah = [], atas = [];
  for (const p of urut) {
    while (bawah.length >= 2 && silang(bawah[bawah.length - 2], bawah[bawah.length - 1], p) <= 0) bawah.pop();
    bawah.push(p);
  }
  for (let i = urut.length - 1; i >= 0; i--) {
    const p = urut[i];
    while (atas.length >= 2 && silang(atas[atas.length - 2], atas[atas.length - 1], p) <= 0) atas.pop();
    atas.push(p);
  }
  return bawah.slice(0, -1).concat(atas.slice(0, -1));
}

function luasPoligon(p) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/* Urutkan empat sudut menjadi kiri atas, kanan atas, kanan bawah, kiri bawah. */
function urutkanSudut(quad) {
  let mulai = 0;
  for (let i = 1; i < 4; i++) if (quad[i][0] + quad[i][1] < quad[mulai][0] + quad[mulai][1]) mulai = i;
  const hasil = quad.slice(mulai).concat(quad.slice(0, mulai));
  if (luasPoligon(hasil) < 0) return [hasil[0], hasil[3], hasil[2], hasil[1]];
  return hasil;
}

function deteksiSudutDokumen(kanvas) {
  /* Deteksi pada salinan kecil demi kecepatan, sudut diskalakan kembali. */
  const skalaDeteksi = Math.min(1, 900 / Math.max(kanvas.width, kanvas.height));
  const kecil = document.createElement("canvas");
  kecil.width = Math.max(1, Math.round(kanvas.width * skalaDeteksi));
  kecil.height = Math.max(1, Math.round(kanvas.height * skalaDeteksi));
  kecil.getContext("2d").drawImage(kanvas, 0, 0, kecil.width, kecil.height);
  const w = kecil.width, h = kecil.height, total = w * h;
  const abu = blurKotak(abuDariKanvas(kecil), w, h, 2);
  const histogram = new Array(256).fill(0);
  for (let i = 0; i < total; i++) histogram[Math.max(0, Math.min(255, Math.round(abu[i])))]++;
  const ambang = ambangOtsu(histogram, total);
  let masker = new Uint8Array(total);
  let terang = 0;
  for (let i = 0; i < total; i++) { masker[i] = abu[i] > ambang ? 1 : 0; terang += masker[i]; }
  const rasioTerang = terang / total;
  if (rasioTerang < 0.12 || rasioTerang > 0.985) return null;
  /* Penutupan: jembatani tinta, garis buku, dan bayangan tipis di kertas. */
  const r = Math.max(3, Math.round(Math.min(w, h) * 0.008));
  masker = morfologi(morfologi(masker, w, h, r, true), w, h, r, false);
  const hasil = komponenTerbesar(masker, w, h);
  if (!hasil) return null;
  const rasioKomponen = hasil.luas / total;
  if (rasioKomponen < 0.15 || rasioKomponen > 0.985) return null;
  /* Titik batas komponen: piksel komponen yang tererosi hilang. */
  const dalam = morfologi(hasil.komponen, w, h, 1, false);
  const batas = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (hasil.komponen[i] && !dalam[i]) batas.push([x, y]);
    }
  }
  if (batas.length < 40) return null;
  let hull = selubungCembung(batas);
  if (hull.length < 4) return null;
  if (hull.length > 48) {
    const contoh = [];
    for (let i = 0; i < 48; i++) contoh.push(hull[Math.round(i * (hull.length - 1) / 47)]);
    hull = contoh.filter((p, i) => i === 0 || p !== contoh[i - 1]);
  }
  /* Empat sudut hull dengan luas segi empat terbesar. */
  let quadTerbaik = null, luasTerbaik = 0;
  const n = hull.length;
  for (let a = 0; a < n - 3; a++) for (let b = a + 1; b < n - 2; b++)
    for (let c = b + 1; c < n - 1; c++) for (let d = c + 1; d < n; d++) {
      const quad = [hull[a], hull[b], hull[c], hull[d]];
      const luas = Math.abs(luasPoligon(quad));
      if (luas > luasTerbaik) { luasTerbaik = luas; quadTerbaik = quad; }
    }
  if (!quadTerbaik) return null;
  const rasioQuad = luasTerbaik / total;
  const pengisian = hasil.luas / luasTerbaik;
  if (rasioQuad < 0.18 || pengisian < 0.78 || pengisian > 1.08) return null;
  const sudutKecil = urutkanSudut(quadTerbaik);
  const sisi = sudutKecil.map((p, i) => {
    const q = sudutKecil[(i + 1) % 4];
    return Math.hypot(q[0] - p[0], q[1] - p[1]);
  });
  if (Math.min.apply(null, sisi) < Math.min(w, h) * 0.22) return null;
  for (let i = 0; i < 4; i++) {
    const p = sudutKecil[i], sebelum = sudutKecil[(i + 3) % 4], sesudah = sudutKecil[(i + 1) % 4];
    const v1 = [sebelum[0] - p[0], sebelum[1] - p[1]];
    const v2 = [sesudah[0] - p[0], sesudah[1] - p[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) /
      (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1);
    const sudut = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
    if (sudut < 50 || sudut > 135) return null;
  }
  /* Skalakan ke kanvas sumber dan tarik sedikit ke dalam supaya tepi hitam
     bayangan kertas tidak ikut terbawa. */
  const pusat = [0, 0];
  for (const p of sudutKecil) { pusat[0] += p[0] / 4; pusat[1] += p[1] / 4; }
  const sudut = sudutKecil.map((p) => [
    (p[0] + (pusat[0] - p[0]) * 0.004) / skalaDeteksi,
    (p[1] + (pusat[1] - p[1]) * 0.004) / skalaDeteksi,
  ]);
  return { sudut };
}

/* Warp perspektif ke rasio A4 tegak, kertas memenuhi seluruh keluaran. */
function luruskanPerspektif(kanvas, deteksi) {
  const [tl, tr, br, bl] = deteksi.sudut;
  /* Keluaran 2200 piksel lebar, sekitar 266 ppi di A4, supaya goresan
     tipis tetap punya piksel cukup untuk ditegaskan. */
  const lebarKeluar = 2200;
  const tinggiKeluar = Math.round(lebarKeluar * A4.tinggi / A4.lebar);
  const w = kanvas.width, h = kanvas.height;
  const sumber = kanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const keluar = document.createElement("canvas");
  keluar.width = lebarKeluar; keluar.height = tinggiKeluar;
  const ctxKeluar = keluar.getContext("2d");
  const hasil = ctxKeluar.createImageData(lebarKeluar, tinggiKeluar);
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

/* Potong tengah ke rasio A4 untuk jalur aman tanpa warp: halaman tetap
   penuh dari tepi ke tepi tanpa mengubah proporsi gambar. */
function potongKeA4(kanvas) {
  const rasio = A4.lebar / A4.tinggi;
  let w = kanvas.width, h = kanvas.height;
  if (w / h > rasio) w = Math.round(h * rasio); else h = Math.round(w / rasio);
  const keluar = document.createElement("canvas");
  keluar.width = 2200;
  keluar.height = Math.round(2200 * A4.tinggi / A4.lebar);
  keluar.getContext("2d").drawImage(kanvas,
    Math.round((kanvas.width - w) / 2), Math.round((kanvas.height - h) / 2), w, h,
    0, 0, keluar.width, keluar.height);
  return keluar;
}

/* Peningkatan scan konservatif ala alat scanner, ditulis ulang sesudah
   uji foto asli Azrial menunjukkan huruf cetak menebal menyatu menjadi
   gumpalan. Akar kegagalan lama: kurva tinta agresif, unsharp kuat, dan
   dilasi penebalan goresan yang dikalibrasi dari gambar terdegradasi,
   lalu diterapkan ke foto sungguhan yang goresannya sudah tebal.
   Hasil alat scanner bersih karena pencahayaan rata dan ambang tepat,
   bukan karena huruf ditebalkan. Rangkaian baru:
   1. Redam derau sangat ringan hanya di area rata, tepi dipertahankan.
   2. Latar kertas diestimasi berskala besar per sel kisi persentil 90,
      dihaluskan, lalu kecerahan dibagi latar itu. Bayangan dan gradasi
      cahaya hilang tanpa mengubah ketebalan huruf.
   3. Hitam putih: ambang adaptif lokal Sauvola berskala besar pada
      kecerahan ternormalisasi, dengan tepi lunak selebar kecil supaya
      huruf ramping dan bersih, stempel tetap terbaca, dan pensil pudar
      tetap muncul. Tanpa dilasi, tanpa kurva penggemuk.
   4. Warna: saluran dinormalisasi terhadap latar, latar didorong lembut
      ke putih rata, kejenuhan dikuatkan sedikit hanya pada piksel
      berwarna. Tanpa unsharp dan tanpa dilasi, jadi tidak ada noda
      abu-abu atau halo di sekitar huruf. */
function bersihkanScan(kanvas, hitamPutih) {
  const w = kanvas.width, h = kanvas.height;
  const ctx = kanvas.getContext("2d");
  const gambar = ctx.getImageData(0, 0, w, h);
  const data = gambar.data;
  let abu = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    abu[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  }
  /* 1. Redam derau area rata: piksel dekat rata-rata tetangga radius 1
     dicampur separuh ke rata-rata itu, tepi huruf tidak disentuh. */
  const rataTetangga = blurKotak(abu, w, h, 1);
  for (let i = 0; i < w * h; i++) {
    if (Math.abs(abu[i] - rataTetangga[i]) < 14) {
      abu[i] = 0.5 * abu[i] + 0.5 * rataTetangga[i];
    }
  }
  /* 2. Estimasi latar berskala besar: sel kisi persentil 90. */
  const sel = Math.max(90, Math.round(Math.min(w, h) / 12));
  const gw = Math.ceil(w / sel), gh = Math.ceil(h / sel);
  let kisi = new Float32Array(gw * gh);
  const histogram = new Int32Array(256);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      histogram.fill(0);
      const xAwal = gx * sel, yAwal = gy * sel;
      const xAkhir = Math.min(w, xAwal + sel), yAkhir = Math.min(h, yAwal + sel);
      for (let y = yAwal; y < yAkhir; y++) {
        for (let x = xAwal; x < xAkhir; x++) {
          histogram[Math.max(0, Math.min(255, Math.round(abu[y * w + x])))]++;
        }
      }
      const target = (xAkhir - xAwal) * (yAkhir - yAwal) * 0.9;
      let kumulatif = 0, nilai = 255;
      for (let v = 0; v < 256; v++) {
        kumulatif += histogram[v];
        if (kumulatif >= target) { nilai = v; break; }
      }
      kisi[gy * gw + gx] = Math.max(70, nilai);
    }
  }
  /* Haluskan kisi dua putaran 3x3 supaya latar tidak berpola kotak. */
  for (let putaran = 0; putaran < 2; putaran++) {
    const lama = kisi;
    kisi = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        let jumlah = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const yy = Math.max(0, Math.min(gh - 1, gy + dy));
            const xx = Math.max(0, Math.min(gw - 1, gx + dx));
            jumlah += lama[yy * gw + xx];
          }
        }
        kisi[gy * gw + gx] = jumlah / 9;
      }
    }
  }
  const petaX = [], petaY = [];
  for (let x = 0; x < w; x++) {
    const posisi = Math.max(0, Math.min(gw - 1, (x + 0.5) / sel - 0.5));
    const x0 = Math.floor(posisi);
    petaX.push([x0, Math.min(gw - 1, x0 + 1), posisi - x0]);
  }
  for (let y = 0; y < h; y++) {
    const posisi = Math.max(0, Math.min(gh - 1, (y + 0.5) / sel - 0.5));
    const y0 = Math.floor(posisi);
    petaY.push([y0, Math.min(gh - 1, y0 + 1), posisi - y0]);
  }
  const latarPiksel = new Float32Array(w * h);
  const norm = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const [gy0, gy1, fy] = petaY[y];
    for (let x = 0; x < w; x++) {
      const [gx0, gx1, fx] = petaX[x];
      const latar =
        (kisi[gy0 * gw + gx0] * (1 - fx) + kisi[gy0 * gw + gx1] * fx) * (1 - fy) +
        (kisi[gy1 * gw + gx0] * (1 - fx) + kisi[gy1 * gw + gx1] * fx) * fy;
      const i = y * w + x;
      latarPiksel[i] = latar;
      norm[i] = abu[i] / Math.max(1, latar);
    }
  }
  if (hitamPutih) {
    /* 3. Ambang Sauvola berskala besar. Jendela sekitar seperempat belas
       lebar halaman, jauh lebih besar dari huruf, jadi ambang mengikuti
       pencahayaan setempat tanpa menggemukkan goresan. Konstanta
       dikalibrasi pada foto dokumen asli dan foto sintetis realistis. */
    const r = Math.max(25, Math.round(w / 28));
    const rata = blurKotak(norm, w, h, r);
    const normKuadrat = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) normKuadrat[i] = norm[i] * norm[i];
    const rataKuadrat = blurKotak(normKuadrat, w, h, r);
    for (let i = 0; i < w * h; i++) {
      const varians = Math.max(0, rataKuadrat[i] - rata[i] * rata[i]);
      const simpangan = Math.sqrt(varians);
      const ambang = rata[i] * (1 + 0.22 * (simpangan / 0.5 - 1)) - 0.035;
      /* Tepi lunak selebar 0,07 menjaga anti-alias huruf tetap ramping. */
      const nilai = Math.max(0, Math.min(1, (norm[i] - (ambang - 0.035)) / 0.07)) * 255;
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(nilai);
      data[i * 4 + 3] = 255;
    }
  } else {
    /* 4. Warna ternormalisasi latar, dorongan putih lembut, gamma sangat
       ringan 1,10 supaya pensil pudar tetap terbaca tanpa menggemukkan
       huruf cetak, kejenuhan ringan hanya untuk piksel berwarna. */
    for (let i = 0; i < w * h; i++) {
      const latar = Math.max(1, latarPiksel[i]);
      let r = Math.min(255, data[i * 4] / latar * 255);
      let g = Math.min(255, data[i * 4 + 1] / latar * 255);
      let b = Math.min(255, data[i * 4 + 2] / latar * 255);
      r = 255 * Math.pow(r / 255, 1.10);
      g = 255 * Math.pow(g / 255, 1.10);
      b = 255 * Math.pow(b / 255, 1.10);
      let t = Math.max(0, Math.min(1, (norm[i] - 0.86) / 0.12));
      t = t * t * (3 - 2 * t);
      r = r * (1 - t) + 255 * t;
      g = g * (1 - t) + 255 * t;
      b = b * (1 - t) + 255 * t;
      const maks = Math.max(r, g, b), min = Math.min(r, g, b);
      const jenuh = maks > 0 ? (maks - min) / maks : 0;
      const faktor = 1 + 0.18 * Math.max(0, Math.min(1, (jenuh - 0.18) / 0.4));
      const rataWarna = (r + g + b) / 3;
      data[i * 4] = Math.round(Math.max(0, Math.min(255, rataWarna + (r - rataWarna) * faktor)));
      data[i * 4 + 1] = Math.round(Math.max(0, Math.min(255, rataWarna + (g - rataWarna) * faktor)));
      data[i * 4 + 2] = Math.round(Math.max(0, Math.min(255, rataWarna + (b - rataWarna) * faktor)));
      data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(gambar, 0, 0);
  return kanvas;
}

async function kanvasKeJpegByte(kanvas, mutu) {
  const blob = await new Promise((selesai) => kanvas.toBlob(selesai, "image/jpeg", mutu || 0.9));
  return new Uint8Array(await blob.arrayBuffer());
}

/* Buang sisa pita gelap di tepi hasil warp. Quad deteksi kadang sedikit
   keluar dari kertas sehingga latar gelap terbawa sebagai garis hitam tipis
   di satu atau beberapa tepi, dan dokumen tampak tidak memenuhi halaman.
   Baris atau kolom tepi yang sebagian besar gelap dipangkas, lalu sisanya
   direntangkan kembali memenuhi kanvas A4 yang sama. Pangkasan dibatasi
   4 persen per sisi supaya isi dokumen tidak pernah ikut terpotong. */
function rapikanTepiScan(kanvas) {
  const w = kanvas.width, h = kanvas.height;
  const data = kanvas.getContext("2d").getImageData(0, 0, w, h).data;
  const gelapBaris = (y) => {
    let n = 0;
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 110) n++;
    }
    return n / Math.ceil(w / 2);
  };
  const gelapKolom = (x) => {
    let n = 0;
    for (let y = 0; y < h; y += 2) {
      const i = (y * w + x) * 4;
      if (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] < 110) n++;
    }
    return n / Math.ceil(h / 2);
  };
  const maksY = Math.round(h * 0.04), maksX = Math.round(w * 0.04);
  let atas = 0, bawah = 0, kiri = 0, kanan = 0;
  while (atas < maksY && gelapBaris(atas) > 0.35) atas++;
  while (bawah < maksY && gelapBaris(h - 1 - bawah) > 0.35) bawah++;
  while (kiri < maksX && gelapKolom(kiri) > 0.35) kiri++;
  while (kanan < maksX && gelapKolom(w - 1 - kanan) > 0.35) kanan++;
  if (!atas && !bawah && !kiri && !kanan) return kanvas;
  const keluar = document.createElement("canvas");
  keluar.width = w; keluar.height = h;
  keluar.getContext("2d").drawImage(kanvas,
    kiri, atas, w - kiri - kanan, h - atas - bawah, 0, 0, w, h);
  return keluar;
}

/* Pratinjau hasil untuk ditampilkan sebelum unduh: salinan kecil yang
   cukup tajam untuk menilai keterbacaan di ponsel. */
async function buatPratinjau(kanvas, label) {
  const skala = Math.min(1, 900 / Math.max(kanvas.width, kanvas.height));
  const kecil = document.createElement("canvas");
  kecil.width = Math.max(1, Math.round(kanvas.width * skala));
  kecil.height = Math.max(1, Math.round(kanvas.height * skala));
  kecil.getContext("2d").drawImage(kanvas, 0, 0, kecil.width, kecil.height);
  const blob = await new Promise((selesai) => kecil.toBlob(selesai, "image/jpeg", 0.88));
  return { label, blob };
}

async function alatGambar(berkas, opsi) {
  const doc = await PDFLib.PDFDocument.create();
  let diluruskan = 0, tidakTerdeteksi = 0;
  const pratinjau = [];
  for (let indeksBerkas = 0; indeksBerkas < berkas.length; indeksBerkas++) {
    const f = berkas[indeksBerkas];
    const img = await muatGambar(f);
    if (opsi.mode === "scan") {
      let kanvas = gambarKeKanvas(img, 3000);
      const deteksi = deteksiSudutDokumen(kanvas);
      const lurus = deteksi ? luruskanPerspektif(kanvas, deteksi) : null;
      if (lurus) { kanvas = lurus; diluruskan++; }
      else { kanvas = potongKeA4(kanvas); tidakTerdeteksi++; }
      kanvas = rapikanTepiScan(bersihkanScan(kanvas, opsi.warna === "hitamputih"));
      pratinjau.push(await buatPratinjau(kanvas, "Halaman " + (indeksBerkas + 1)));
      const tertanam = await doc.embedJpg(await kanvasKeJpegByte(kanvas, 0.95));
      const halaman = doc.addPage([A4.lebar, A4.tinggi]);
      /* Tanpa margin: hasil scan memenuhi halaman dari tepi ke tepi. */
      halaman.drawImage(tertanam, { x: 0, y: 0, width: A4.lebar, height: A4.tinggi });
    } else {
      pratinjau.push(await buatPratinjau(gambarKeKanvas(img, 900), "Halaman " + (indeksBerkas + 1)));
      const tertanam = (/\.png$/i.test(f.name) || f.type === "image/png")
        ? await doc.embedPng(await f.arrayBuffer())
        : await doc.embedJpg(await f.arrayBuffer());
      /* Tanpa margin: ukuran halaman mengikuti rasio gambar, gambar
         memenuhi halaman persis tanpa bingkai kosong dan tanpa distorsi. */
      let lebarHalaman = A4.lebar;
      let tinggiHalaman = lebarHalaman * img.naturalHeight / img.naturalWidth;
      if (tinggiHalaman > A4.tinggi * 1.6) {
        tinggiHalaman = A4.tinggi * 1.6;
        lebarHalaman = tinggiHalaman * img.naturalWidth / img.naturalHeight;
      }
      const halaman = doc.addPage([lebarHalaman, tinggiHalaman]);
      halaman.drawImage(tertanam, { x: 0, y: 0, width: lebarHalaman, height: tinggiHalaman });
    }
  }
  const hasil = {
    blob: blobPdf(await doc.save()), filename: "gambar-nobuxpdf.pdf", pratinjau,
  };
  if (tidakTerdeteksi) {
    hasil.message = tidakTerdeteksi +
      " gambar tepinya tidak terdeteksi dengan yakin, jadi tidak diluruskan; gambar utuh dipenuhi ke halaman dan kontrasnya ditingkatkan.";
  }
  return hasil;
}

/* ---------- Word ke PDF ---------- */

/* docx-preview hanya memecah halaman pada penanda page break dokumen,
   jadi dokumen panjang mengalir menjadi satu section raksasa. Fungsi ini
   membagi blok isi section ke halaman halaman seukuran kertas dokumen,
   mengulang header dan footer di tiap halaman, seperti Word memotong
   halaman. Tabel besar dibagi per baris, paragraf sangat panjang dibagi
   per kata, supaya tidak ada isi yang terpotong di tengah baris. */
function pecahHalamanWord(wadah) {
  const hasil = [];
  wadah.querySelectorAll("section.docx").forEach((sec) => {
    const cs = getComputedStyle(sec);
    const tinggiHalaman = parseFloat(cs.minHeight) || sec.offsetHeight;
    const artikel = sec.querySelector(":scope > article");
    if (!artikel) { hasil.push(sec); return; }
    const header = sec.querySelector(":scope > header");
    const footer = sec.querySelector(":scope > footer");
    /* Header dan footer diposisikan mutlak di area margin. Bentuk aslinya
       memakai margin negatif yang digambar html2canvas menjadi batang
       berwarna menutupi teks header. */
    const padKiri = parseFloat(cs.paddingLeft), padKanan = parseFloat(cs.paddingRight);
    if (header) {
      header.style.cssText += ";position:absolute;left:" + padKiri + "px;right:" + padKanan +
        "px;top:" + Math.max(0, parseFloat(cs.paddingTop) - header.offsetHeight - 8) +
        "px;margin:0;";
    }
    if (footer) {
      footer.style.cssText += ";position:absolute;left:" + padKiri + "px;right:" + padKanan +
        "px;bottom:" + Math.max(0, parseFloat(cs.paddingBottom) * 0.45) + "px;margin:0;";
    }
    if (sec.offsetHeight <= tinggiHalaman + 2) { hasil.push(sec); return; }
    const lain = Array.from(sec.children).filter(
      (el) => el !== artikel && el !== header && el !== footer);
    const tinggiIsiMaks = tinggiHalaman -
      parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const simpul = Array.from(artikel.childNodes).filter(
      (n) => n.nodeType === 1 || (n.textContent || "").trim());
    const halamanBaru = [];
    let art = null;
    function halamanBerikut() {
      const s = sec.cloneNode(false);
      s.style.height = tinggiHalaman + "px";
      s.style.minHeight = tinggiHalaman + "px";
      if (header) s.appendChild(header.cloneNode(true));
      art = artikel.cloneNode(false);
      s.appendChild(art);
      if (footer) s.appendChild(footer.cloneNode(true));
      sec.parentNode.insertBefore(s, sec);
      halamanBaru.push(s);
    }
    function tinggiIsi() {
      if (!art.children.length) return 0;
      const atas = art.getBoundingClientRect().top;
      let maks = 0;
      for (const el of art.children) {
        const bawah = el.getBoundingClientRect().bottom - atas +
          parseFloat(getComputedStyle(el).marginBottom || 0);
        if (bawah > maks) maks = bawah;
      }
      return maks;
    }
    function muat() { return tinggiIsi() <= tinggiIsiMaks + 1; }
    function letakkan(simpulIsi) {
      art.appendChild(simpulIsi);
      if (muat()) return;
      if (art.children.length > 1) {
        art.removeChild(simpulIsi);
        halamanBerikut();
        letakkan(simpulIsi);
        return;
      }
      if (simpulIsi.tagName === "TABLE") { bagiTabel(simpulIsi); return; }
      if (simpulIsi.tagName === "P") { bagiParagraf(simpulIsi); return; }
      /* Blok tunggal yang lebih tinggi dari halaman, misalnya gambar besar:
         biarkan utuh di halamannya, isi berikutnya mulai halaman baru. */
      halamanBerikut();
    }
    function bagiTabel(tabel) {
      const baris = Array.from(tabel.querySelectorAll(":scope > tbody > tr, :scope > tr"));
      if (baris.length < 2) { halamanBerikut(); return; }
      art.removeChild(tabel);
      let sisa = baris.slice();
      while (sisa.length) {
        const salinan = tabel.cloneNode(false);
        const tubuh = document.createElement("tbody");
        salinan.appendChild(tubuh);
        art.appendChild(salinan);
        let terisi = 0;
        while (sisa.length) {
          tubuh.appendChild(sisa[0]);
          if (!muat() && terisi > 0) { tubuh.removeChild(sisa[0]); break; }
          sisa.shift(); terisi++;
          if (!muat()) break;
        }
        if (sisa.length) halamanBerikut();
      }
    }
    function bagiParagraf(paragraf) {
      const potongan = [];
      paragraf.childNodes.forEach((anak) => {
        if (anak.nodeType === 3) {
          anak.textContent.split(/(\s+)/).forEach((kata) => {
            if (kata) potongan.push(document.createTextNode(kata));
          });
        } else if (anak.nodeType === 1 && anak.textContent.trim() &&
                   !anak.querySelector("img, table")) {
          anak.textContent.split(/(\s+)/).forEach((kata) => {
            if (!kata) return;
            const s = anak.cloneNode(false);
            s.textContent = kata;
            potongan.push(s);
          });
        } else {
          potongan.push(anak.cloneNode(true));
        }
      });
      art.removeChild(paragraf);
      let salinan = paragraf.cloneNode(false);
      art.appendChild(salinan);
      for (const potong of potongan) {
        salinan.appendChild(potong);
        if (!muat() && salinan.childNodes.length > 1) {
          salinan.removeChild(potong);
          halamanBerikut();
          salinan = paragraf.cloneNode(false);
          art.appendChild(salinan);
          salinan.appendChild(potong);
        }
      }
    }
    halamanBerikut();
    simpul.forEach(letakkan);
    /* Unsur lain seperti catatan kaki ditaruh di halaman terakhir. */
    if (lain.length && halamanBaru.length) {
      const terakhir = halamanBaru[halamanBaru.length - 1];
      lain.forEach((el) => terakhir.insertBefore(el, terakhir.querySelector(":scope > footer")));
    }
    sec.remove();
    hasil.push.apply(hasil, halamanBaru);
  });
  return hasil;
}

async function alatWord(berkas) {
  const f = berkas[0];
  if (/\.doc$/i.test(f.name) && !/\.docx$/i.test(f.name)) {
    throw galat("Format .doc lama tidak didukung di browser. Simpan ulang dokumen sebagai .docx lalu coba lagi.");
  }
  if (!/\.docx$/i.test(f.name)) {
    throw galat("Berkas \"" + f.name + "\" bukan dokumen Word .docx.");
  }
  if (!window.docx || typeof docx.renderAsync !== "function") {
    throw galat("Pustaka docx-preview gagal dimuat dari CDN. Periksa koneksi internet lalu muat ulang halaman.");
  }
  /* docx-preview merender DOCX mendekati tampilan Word: ukuran dan margin
     halaman, font, perataan, jarak, daftar, tabel, gambar, header, footer,
     dan catatan kaki dipertahankan sebisa mungkin. Tiap section hasil render
     adalah satu halaman dokumen, lalu digambar menjadi gambar tajam dan
     dimasukkan ke PDF dengan ukuran halaman mengikuti dokumen aslinya. */
  const wadah = document.createElement("div");
  wadah.style.cssText = "position:absolute;left:0;top:0;z-index:-9999;pointer-events:none;background:#ffffff;";
  document.body.appendChild(wadah);
  try {
    try {
      await docx.renderAsync(await f.arrayBuffer(), wadah, null, {
        inWrapper: false,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        experimental: true,
        renderHeaders: true,
        renderFooters: true,
        renderFootnotes: true,
        renderEndnotes: true,
      });
    } catch (e) {
      throw galat("Dokumen Word \"" + f.name + "\" tidak dapat dibaca. Berkas mungkin rusak atau bukan .docx yang valid.");
    }
    /* Alias font metrik setara dari CDN: perangkat tanpa Times New Roman,
       Arial, Calibri, Cambria, Georgia, atau Courier New tetap merender
       dokumen dengan lebar huruf yang sama seperti Word. */
    const gayaFont = document.createElement("style");
    const alias = [
      ["Times New Roman", "tinos"], ["Arial", "arimo"], ["Calibri", "carlito"],
      ["Cambria", "caladea"], ["Georgia", "gelasio"], ["Courier New", "cousine"],
    ];
    gayaFont.textContent = alias.map(([nama, berkas]) =>
      [[400, "normal"], [700, "normal"], [400, "italic"], [700, "italic"]]
        .map(([berat, miring]) =>
          "@font-face{font-family:'" + nama + "';font-weight:" + berat +
          ";font-style:" + miring + ";src:url(https://cdn.jsdelivr.net/npm/@fontsource/" +
          berkas + "@5.1.0/files/" + berkas + "-latin-" + berat + "-" + miring +
          ".woff2) format('woff2');}").join("")
    ).join("") +
      ".docx td,.docx th{padding:0 5.4pt;}" +
      ".docx p.nbx-butir::before{content:none !important;}";
    wadah.appendChild(gayaFont);
    /* Butir daftar Word memakai glif daerah privat font Symbol yang tidak
       ada di browser, jadi diganti tanda butir nyata supaya tampil. */
    wadah.querySelectorAll("section.docx p[class*='docx-num']").forEach((p) => {
      const isi = getComputedStyle(p, "::before").content || "";
      const cocok = isi.match(/[\uF000-\uF8FF]/);
      if (!cocok) return;
      const peta = { "\uF0B7": "\u2022", "\uF0A7": "\u25AA", "\uF076": "\u2756",
                     "\uF0D8": "\u27A2", "\uF0FC": "\u2713" };
      const tanda = document.createElement("span");
      tanda.textContent = (peta[cocok[0]] || "\u2022") + "\t";
      p.insertBefore(tanda, p.firstChild);
      p.classList.add("nbx-butir");
    });
    if (!wadah.querySelector("section.docx")) {
      throw galat("Dokumen Word \"" + f.name + "\" tidak menghasilkan halaman. Berkas mungkin kosong atau rusak.");
    }
    /* Tunggu font dan gambar di dalam dokumen selesai dimuat supaya hasil
       gambar halaman tidak kosong atau bergeser. */
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await Promise.all(Array.from(wadah.querySelectorAll("img")).map((img) =>
      img.complete ? Promise.resolve()
        : new Promise((selesai) => { img.onload = selesai; img.onerror = selesai; })));
    const bagian = pecahHalamanWord(wadah);
    const doc = await PDFLib.PDFDocument.create();
    const pratinjau = [];
    for (let i = 0; i < bagian.length; i++) {
      const el = bagian[i];
      /* Ukuran section dalam piksel CSS pada 96 DPI, halaman PDF dalam
         poin pada 72 DPI, jadi ukuran kertas dokumen dipertahankan. */
      const lebarPt = el.offsetWidth * 72 / 96;
      const tinggiPt = el.offsetHeight * 72 / 96;
      /* Render sekitar 200 DPI supaya tajam dibaca dan dicetak. */
      const skala = Math.min(3, Math.max(1.5, 1700 / Math.max(1, el.offsetWidth)));
      const kanvas = await html2canvas(el, {
        scale: skala, backgroundColor: "#ffffff", logging: false,
      });
      pratinjau.push(await buatPratinjau(kanvas, "Halaman " + (i + 1)));
      const tertanam = await doc.embedJpg(await kanvasKeJpegByte(kanvas, 0.92));
      const halaman = doc.addPage([lebarPt, tinggiPt]);
      halaman.drawImage(tertanam, { x: 0, y: 0, width: lebarPt, height: tinggiPt });
    }
    return {
      blob: blobPdf(await doc.save()),
      filename: namaDasar(f.name) + ".pdf",
      pratinjau,
    };
  } finally {
    wadah.remove();
  }
}

/* ---------- Antarmuka ---------- */

const ALAT = [
  { id: "merge", ikon: "🧩", judul: "Gabung PDF", ket: "Satukan beberapa PDF menjadi satu berkas.", multi: true,
    terima: ".pdf,application/pdf", jalan: alatGabung,
    bantuan: "Pilih dua PDF atau lebih. Urutan gabungan mengikuti daftar di bawah, gunakan tombol naik dan turun untuk mengatur. Hasilnya ditampilkan sebagai pratinjau dulu sebelum diunduh." },
  { id: "split", ikon: "✂️", judul: "Pisah PDF", ket: "Ambil rentang halaman atau pisah semua halaman.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatPisah,
    bantuan: "Pilih rentang halaman seperti 1-3,5, atau pisah semua halaman menjadi zip berisi PDF per halaman. Halaman hasil ditampilkan sebagai pratinjau dulu sebelum diunduh.",
    ekstra: `<label class="baris">Cara memisah</label>
      <div class="pilihan">
        <label><input type="radio" name="mode" value="rentang" checked> Rentang halaman<small>Hasil satu PDF berisi halaman terpilih.</small></label>
        <label><input type="radio" name="mode" value="semua"> Semua halaman<small>Hasil zip berisi satu PDF per halaman.</small></label>
      </div>
      <label class="baris" for="f-rentang">Rentang halaman</label>
      <input type="text" id="f-rentang" name="rentang" placeholder="Contoh: 1-3,5">` },
  { id: "rotate", ikon: "🔄", judul: "Putar PDF", ket: "Putar halaman 90, 180, atau 270 derajat.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatPutar,
    bantuan: "Kosongkan rentang untuk memutar semua halaman, atau isi rentang seperti 2,4-6 untuk halaman tertentu saja. Hasilnya ditampilkan sebagai pratinjau dulu sebelum diunduh.",
    ekstra: `<label class="baris" for="f-derajat">Sudut putar</label>
      <select id="f-derajat" name="derajat"><option value="90">90 derajat</option><option value="180">180 derajat</option><option value="270">270 derajat</option></select>
      <label class="baris" for="f-rentang">Halaman yang diputar (kosongkan untuk semua)</label>
      <input type="text" id="f-rentang" name="rentang" placeholder="Contoh: 2,4-6">` },
  { id: "images", ikon: "🖼️", judul: "Gambar ke PDF", ket: "JPG atau PNG menjadi PDF, langsung atau seperti hasil scan.", multi: true,
    terima: ".jpg,.jpeg,.png,image/jpeg,image/png", jalan: alatGambar,
    bantuan: "Mode Langsung mempertahankan kualitas asli gambar dan halaman mengikuti rasio gambar, tanpa margin. Mode Seperti hasil scan mendeteksi tepi dokumen, meluruskannya, dan memenuhinya ke halaman A4 dari tepi ke tepi seperti scan komputer. Bila tepi tidak terdeteksi dengan yakin, gambar tidak diluruskan dan Anda diberi tahu apa adanya. Hasilnya ditampilkan sebagai pratinjau dulu, periksa keterbacaannya sebelum mengunduh.",
    ekstra: `<label class="baris">Mode</label>
      <div class="pilihan">
        <label><input type="radio" name="mode" value="langsung" checked> Langsung<small>Gambar dimasukkan apa adanya tanpa margin, halaman mengikuti rasio gambar, kualitas asli dipertahankan.</small></label>
        <label><input type="radio" name="mode" value="scan"> Seperti hasil scan<small>Dokumen diluruskan dan memenuhi halaman A4 dari tepi ke tepi, seperti scan komputer.</small></label>
      </div>
      <label class="baris">Tampilan hasil scan</label>
      <div class="pilihan">
        <label><input type="radio" name="warna" value="warna" checked> Warna<small>Dokumen berwarna bersih dengan kontras ditingkatkan.</small></label>
        <label><input type="radio" name="warna" value="hitamputih"> Hitam putih<small>Tampilan dokumen hitam putih tegas seperti fotokopi.</small></label>
      </div>` },
  { id: "pdf2png", ikon: "📄", judul: "PDF ke PNG", ket: "Render halaman PDF menjadi gambar PNG.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatPdfKePng,
    bantuan: "Bila hasilnya satu halaman, unduhannya langsung berkas PNG. Bila banyak halaman, hasilnya zip berisi PNG per halaman dengan nama berurutan. Kosongkan rentang untuk semua halaman.",
    ekstra: `<label class="baris" for="f-rentang">Rentang halaman (kosongkan untuk semua)</label>
      <input type="text" id="f-rentang" name="rentang" placeholder="Contoh: 1-3,5">
      <label class="baris" for="f-dpi">Resolusi</label>
      <select id="f-dpi" name="dpi"><option value="100">100 DPI, ringan</option><option value="150" selected>150 DPI, seimbang</option><option value="200">200 DPI, tajam</option><option value="300">300 DPI, cetak</option></select>` },
  { id: "word", ikon: "📝", judul: "Word ke PDF", ket: "Dokumen .docx menjadi PDF.", multi: false,
    terima: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document", jalan: alatWord,
    bantuan: "Pilih dokumen Word .docx. Konversi berjalan di browser dan mempertahankan tata letak dokumen sebisa mungkin: ukuran dan margin halaman, font, perataan, jarak, daftar, tabel, gambar, header, dan footer. Hasilnya ditampilkan sebagai pratinjau dulu, periksa sebelum mengunduh. Teks pada PDF hasil tidak dapat dipilih. Format .doc lama tidak didukung." },
  { id: "info", ikon: "ℹ️", judul: "Info PDF", ket: "Jumlah halaman, ukuran, dan metadata berkas.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatInfo,
    bantuan: "Pilih satu PDF untuk melihat jumlah halaman, ukuran berkas, metadata, dan ukuran halaman pertama." },
  { id: "compress", ikon: "🗜️", judul: "Kompres PDF", ket: "Perkecil ukuran PDF dan lihat hasilnya jujur.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatKompres,
    bantuan: "PDF ditulis ulang dengan kompresi. Ukuran sebelum dan sesudah ditampilkan apa adanya di dekat pratinjau hasil, dan unduhan yang diberikan selalu yang terkecil." },
  { id: "watermark", ikon: "💧", judul: "Watermark", ket: "Cap teks atau gambar transparan di semua halaman.", multi: false,
    terima: ".pdf,application/pdf", jalan: alatWatermark,
    bantuan: "Pilih tanda air berupa teks diagonal seperti DRAFT, atau gambar seperti logo Anda. Atur transparansi, ukuran, dan penempatannya. Hasilnya ditampilkan sebagai pratinjau dulu, periksa sebelum mengunduh.",
    ekstra: `<label class="baris">Jenis tanda air</label>
      <div class="pilihan">
        <label><input type="radio" name="jenis" value="teks" checked> Teks<small>Dicap diagonal di tengah halaman.</small></label>
        <label><input type="radio" name="jenis" value="gambar"> Gambar<small>Logo PNG atau JPG, latar transparan didukung.</small></label>
      </div>
      <div id="wm-teks">
        <label class="baris" for="f-teks">Teks watermark</label>
        <input type="text" id="f-teks" name="teks" placeholder="Contoh: DRAFT" maxlength="60">
      </div>
      <div id="wm-gambar" hidden>
        <label class="baris" for="f-gambar-wm">Gambar watermark (PNG atau JPG)</label>
        <input type="file" id="f-gambar-wm" name="gambarWatermark" accept=".png,.jpg,.jpeg,image/png,image/jpeg">
        <label class="baris" for="f-ukuran-gambar">Ukuran gambar: <span id="nilai-ukuran">50</span> persen lebar halaman</label>
        <input type="range" id="f-ukuran-gambar" name="ukuranGambar" min="10" max="90" value="50">
        <label class="baris">Penempatan</label>
        <div class="pilihan">
          <label><input type="radio" name="penempatan" value="tengah" checked> Tengah halaman<small>Satu gambar besar di tengah.</small></label>
          <label><input type="radio" name="penempatan" value="berulang"> Berulang<small>Gambar diulang memenuhi halaman.</small></label>
        </div>
      </div>
      <label class="baris" for="f-transparansi">Kekuatan tanda air: <span id="nilai-transparansi">25</span> persen</label>
      <input type="range" id="f-transparansi" name="transparansi" min="5" max="80" value="25">` },
];

const grid = document.getElementById("grid");
const panel = document.getElementById("panel");
let alatAktif = null;
let berkasTerpilih = [];
let urlUnduhan = null;
let urlPratinjau = [];

/* Hapus hasil dan pratinjau lama. Dipanggil setiap kali berkas atau
   pengaturan berubah, supaya pengguna tidak mengunduh hasil lama yang
   tidak lagi sesuai dengan pilihan terbarunya. */
function bersihkanHasil() {
  const hasil = document.getElementById("hasil");
  if (hasil) { hasil.className = "hasil"; hasil.innerHTML = ""; }
  if (urlUnduhan) { URL.revokeObjectURL(urlUnduhan); urlUnduhan = null; }
  urlPratinjau.forEach((u) => URL.revokeObjectURL(u));
  urlPratinjau = [];
}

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
  bersihkanHasil();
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
  panel.querySelectorAll("input[name], select[name]").forEach((el) => {
    if (el.id === "input-berkas") return;
    el.addEventListener("change", bersihkanHasil);
    el.addEventListener("input", bersihkanHasil);
  });
  /* Tampilkan kolom sesuai jenis tanda air dan perbarui angka geser. */
  const radioJenis = panel.querySelectorAll("input[name=jenis]");
  if (radioJenis.length) {
    const sesuaikanJenis = () => {
      const gambarDipilih = panel.querySelector("input[name=jenis]:checked").value === "gambar";
      document.getElementById("wm-teks").hidden = gambarDipilih;
      document.getElementById("wm-gambar").hidden = !gambarDipilih;
    };
    radioJenis.forEach((el) => el.addEventListener("change", sesuaikanJenis));
    sesuaikanJenis();
  }
  [["f-ukuran-gambar", "nilai-ukuran"], ["f-transparansi", "nilai-transparansi"]].forEach(([idGeser, idNilai]) => {
    const geser = document.getElementById(idGeser);
    if (geser) geser.addEventListener("input", () => {
      document.getElementById(idNilai).textContent = geser.value;
    });
  });
  document.getElementById("tombol-proses").onclick = proses;
}

function tambahBerkas(baru) {
  if (!alatAktif.multi) berkasTerpilih = baru.slice(0, 1);
  else berkasTerpilih = berkasTerpilih.concat(baru);
  gambarDaftar();
}

function gambarDaftar() {
  bersihkanHasil();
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
    if (el.type === "file") { if (el.files && el.files[0]) opsi[el.name] = el.files[0]; return; }
    opsi[el.name] = el.value;
  });
  tombol.disabled = true; tombol.textContent = "Memproses...";
  try {
    const data = await alatAktif.jalan(berkasTerpilih, opsi);
    hasil.className = "hasil sukses";
    hasil.innerHTML = "";
    if (data.message) {
      const pesan = document.createElement("div");
      pesan.textContent = data.message;
      hasil.appendChild(pesan);
    }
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
    if (data.pratinjau && data.pratinjau.length) {
      const wadah = document.createElement("div");
      wadah.className = "pratinjau";
      data.pratinjau.forEach((p) => {
        const figur = document.createElement("figure");
        const img = document.createElement("img");
        const url = URL.createObjectURL(p.blob);
        urlPratinjau.push(url);
        img.src = url;
        img.alt = "Pratinjau " + p.label;
        img.title = "Ketuk untuk memperbesar atau memperkecil";
        img.onclick = () => img.classList.toggle("perbesar");
        const keterangan = document.createElement("figcaption");
        keterangan.textContent = p.label + ". Ketuk gambar untuk melihat lebih besar.";
        figur.append(img, keterangan);
        wadah.appendChild(figur);
      });
      hasil.appendChild(wadah);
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
