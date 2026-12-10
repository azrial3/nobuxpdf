# NobuXPDF

Alat PDF yang berjalan sepenuhnya di browser, diterbitkan lewat GitHub Pages di
https://azrial3.github.io/nobuxpdf

Berkas yang Anda pilih diproses di browser Anda sendiri dan tidak diunggah ke
server mana pun. Situs ini hanya berisi berkas statis (HTML, CSS, JavaScript)
tanpa backend dan tanpa langkah build.

## Fitur

1. **Gabung PDF**, urutan berkas bisa diatur naik turun.
2. **Pisah PDF**, rentang halaman seperti 1-3,5 atau semua halaman menjadi zip.
3. **Putar PDF** 90, 180, atau 270 derajat, semua atau halaman terpilih.
4. **Gambar ke PDF** dua mode, keduanya tanpa margin: Langsung mempertahankan
   kualitas asli dan halaman mengikuti rasio gambar. Seperti hasil scan
   mendeteksi tepi dokumen dari komponen terang terbesarnya, meluruskan
   perspektif, lalu perataan pencahayaan berskala besar: latar kertas
   menjadi putih rata, bayangan dan gradasi hilang, huruf tetap ramping
   dan tajam seperti hasil alat scanner. Hitam putih memakai ambang
   adaptif lokal, warna mempertahankan rona stempel dan logo,
   memenuhi halaman A4 dari tepi ke tepi. Bila tepi dokumen tidak terdeteksi
   dengan yakin, gambar utuh dipenuhi ke halaman tanpa diluruskan dan
   pengguna diberi tahu apa adanya. Hasil tiap halaman ditampilkan sebagai
   pratinjau sebelum diunduh, dan pratinjau lama hilang otomatis bila berkas
   atau pengaturan diganti.
5. **PDF ke PNG**, semua atau rentang halaman, 100 sampai 300 DPI. Satu
   halaman hasil langsung berupa berkas PNG, banyak halaman berupa zip
   berisi PNG per halaman berurutan.
6. **Word ke PDF** dari dokumen .docx, dirender di browser mendekati tampilan
   Word: ukuran dan margin halaman, font, perataan, jarak baris dan paragraf,
   judul, daftar, tabel, gambar, header, footer, dan catatan kaki
   dipertahankan sebisa mungkin. Ukuran halaman PDF mengikuti dokumen.
7. **Info PDF**, jumlah halaman, ukuran, metadata, ukuran halaman pertama.
8. **Kompres PDF** dasar dengan laporan ukuran jujur, unduhan selalu yang
   terkecil.
9. **Watermark** teks diagonal atau gambar logo transparan di semua
   halaman, dengan pengaturan kekuatan tanda air, ukuran gambar relatif
   terhadap halaman, dan penempatan tengah atau berulang memenuhi
   halaman.

Semua alat yang hasilnya layak dinilai visual menampilkan pratinjau halaman
hasil sebelum diunduh: gabung, pisah, putar, gambar ke PDF, PDF ke PNG, Word
ke PDF, kompres, dan watermark. Pratinjau bisa diketuk untuk melihat lebih
besar, tombol unduh ada di bawahnya, dan pratinjau lama hilang otomatis bila
berkas atau pengaturan diganti. Info PDF hasilnya teks sehingga tanpa
pratinjau gambar.

Semua alat mendukung seret dan letakkan berkas, dan tampilan responsif untuk
ponsel.

## Privasi

Pemrosesan berkas terjadi lokal di browser. Tidak ada berkas yang dikirim ke
server NobuXPDF karena memang tidak ada servernya. Satu satunya lalu lintas
jaringan adalah memuat halaman ini dan pustaka JavaScript dari CDN jsDelivr
saat halaman dibuka.

## Batasan versi Pages

Versi ini tidak setara dengan versi backend lokal NobuXPDF. Perbedaan jujurnya:

- **Word ke PDF** memakai docx-preview dan html2canvas di browser. Tata letak
  dipertahankan mendekati tampilan Word, tetapi tidak identik seratus persen:
  font yang tidak tersedia di perangkat diganti font terdekat, pemotongan
  halaman mengikuti penanda halaman dokumen dan bisa berbeda dari Word untuk
  dokumen tanpa penanda, dan unsur rumit seperti kotak teks melayang atau
  SmartArt bisa bergeser. Teks pada PDF hasil tidak dapat dipilih karena
  halaman dirender sebagai gambar. Format .doc lama tidak didukung, gunakan
  .docx. Versi backend memakai LibreOffice dan hasilnya lebih setia.
- **Mode scan** mendeteksi dokumen yang lebih terang dari latarnya. Dokumen di
  atas latar terang atau foto yang sangat miring bisa gagal terdeteksi; dalam
  hal itu gambar utuh dipenuhi ke halaman, kontras dan ketajaman tulisan tetap
  ditingkatkan, dan pengguna diberi tahu. Kertas yang melengkung tidak bisa
  diratakan sempurna oleh warp perspektif.
- **Kompres** hanya menulis ulang struktur PDF, tidak mengecilkan gambar
  tertanam, jadi sebagian berkas tidak menjadi lebih kecil.
- **PDF berkatasandi** ditolak pada versi ini.
- Berkas yang sangat besar dibatasi memori browser dan bisa gagal diproses.
- Pustaka dimuat dari CDN. Bila CDN tidak terjangkau, halaman menampilkan
  peringatan dan alat yang bergantung padanya tidak berjalan.

## Menjalankan lokal

Tidak perlu build. Jalankan server statis apa pun dari folder ini, contoh:

```bash
python3 -m http.server 8791
```

Lalu buka http://127.0.0.1:8791/ di browser.

## Deploy ke GitHub Pages

Repo ini disiapkan untuk GitHub Pages dengan GitHub Actions:

- Workflow `.github/workflows/pages.yml` berjalan setiap push ke branch `main`
  dan bisa dijalankan manual lewat workflow_dispatch.
- Workflow memakai `actions/configure-pages`, `actions/upload-pages-artifact`,
  dan `actions/deploy-pages` dengan izin `pages: write` dan `id-token: write`.
- Berkas `.nojekyll` memastikan berkas disajikan apa adanya tanpa pemrosesan
  Jekyll.

Langkah sekali saja di GitHub: buat repo publik `azrial3/nobuxpdf`, push branch
`main`, lalu di Settings, Pages, pilih sumber **GitHub Actions**. Sesudah
workflow pertama hijau, situs tersedia di https://azrial3.github.io/nobuxpdf

## Pustaka pihak ketiga

Dimuat dari CDN jsDelivr dengan versi terkunci:

| Pustaka | Versi | Lisensi | Kegunaan |
| --- | --- | --- | --- |
| pdf-lib | 1.17.1 | MIT | Membuat dan mengubah PDF |
| JSZip | 3.10.1 | MIT atau GPLv3 | Membuat berkas zip hasil |
| PDF.js (pdfjs-dist) | 3.11.174 | Apache 2.0 | Merender PDF menjadi PNG |
| docx-preview | 0.3.7 | Apache 2.0 | Merender dokumen .docx mendekati tampilan Word |
| html2canvas | 1.4.1 | MIT | Merender HTML dokumen Word menjadi gambar halaman |
| Fontsource (Tinos, Arimo, Carlito, Caladea, Gelasio, Cousine) | 5.1.0 | Apache 2.0 | Font metrik setara Times New Roman, Arial, Calibri, Cambria, Georgia, dan Courier New untuk Word ke PDF |

Tanda monogram N NobuXPDF pada `assets/logo-nobuxpdf.svg` adalah buatan
sendiri untuk proyek ini.

## Lisensi

MIT. Lihat berkas LICENSE.
