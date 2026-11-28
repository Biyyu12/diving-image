# Cara Kelola Aset Gambar (Ganti, Hapus, Tambah)

Semua gambar galeri tersimpan di folder **`src/assets/`**, dan judul/deskripsinya diatur di file **`src/data/archiveCatalog.json`**.

Anda **tidak perlu menyentuh kode TypeScript** maupun menghitung ukuran/rasio gambar—ukuran kartu 3D otomatis menyesuaikan bentuk asli poster Anda (portrait, kotak, maupun landscape).

---

## 1. Mengganti Gambar (Paling Mudah)
1. Buka folder `src/assets/`.
2. Hapus gambar lama yang ingin diganti (misalnya `archive-01.webp`).
3. Masukkan poster baru Anda dengan **nama depan yang sama**, misalnya `archive-01.png` atau `archive-01.webp` (format `.webp`, `.png`, `.jpg`, `.jpeg`, atau `.avif` semuanya otomatis dikenali).
4. *(Opsional)* Ubah judul, tahun, dan deskripsinya di `src/data/archiveCatalog.json`.

---

## 2. Menghapus Gambar
Pilih salah satu cara berikut:
- **Cara cepat:** Langsung hapus file gambarnya dari folder `src/assets/`. Kartu tersebut akan otomatis hilang dari galeri 3D tanpa error.
- **Cara rapi:** Hapus file gambarnya di `src/assets/` **dan** hapus blok datanya di `src/data/archiveCatalog.json`.

Nomor katalog (`ARC-01`, `ARC-02`, dst.) dan jumlah artefak di halaman depan akan otomatis diperbarui.

---

## 3. Menambah Poster Baru
- **Cara instan (tanpa edit file apa pun):**
  Cukup salin file gambar baru (misalnya `poster-pameran-2026.png`) ke folder `src/assets/`. Gambar otomatis muncul di ruang 3D dengan judul dari nama file (`Poster Pameran 2026`).
- **Cara lengkap (dengan judul & deskripsi khusus):**
  1. Salin file gambar ke folder `src/assets/` (misalnya `poster-pameran.webp`).
  2. Buka `src/data/archiveCatalog.json` dan tambahkan satu blok di dalam daftar `[ ... ]`:
     ```json
     {
       "image": "poster-pameran.webp",
       "title": "Poster Pameran 2026",
       "year": "2026",
       "category": "Poster",
       "origin": "Jakarta, Indonesia",
       "description": "Deskripsi singkat tentang poster ini."
     }
     ```
  Posisi 3D dan rasio kartu akan diatur otomatis.

---

## Catatan Penting
- **Jangan hapus** file `gold-coin-face.webp` karena dipakai untuk tekstur koin emas rahasia (Easter Egg).
- **Format yang disarankan:** **WebP** (kualitas `80–86`, sisi terpanjang `900–1200 px`) agar website tetap ringan dan cepat dibuka. Format **PNG/JPG** juga tetap bisa langsung dipakai.
