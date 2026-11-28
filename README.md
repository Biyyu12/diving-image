# Spatial Archive Explorer

![React](https://img.shields.io/badge/React-19.0-181715?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-181715?style=flat-square&logo=typescript)
![Three.js](https://img.shields.io/badge/Three.js-0.174-181715?style=flat-square&logo=threedotjs)
![MediaPipe](https://img.shields.io/badge/MediaPipe-Hand_Landmarker-181715?style=flat-square)
![Vite](https://img.shields.io/badge/Vite-6.2-181715?style=flat-square&logo=vite)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.0-181715?style=flat-square&logo=tailwindcss)

Galeri arsip visual 3D interaktif yang memungkinkan pengguna menyelam (*diving*) menyusuri koleksi poster dalam ruang spasial menggunakan kontrol gestur tangan berbasis webcam (100% lokal di browser) maupun mouse dan keyboard.

---

## Demo

> **[Live Demo — Coming Soon](#)** · **[Video Preview — Placeholder](#)**

![Demo Preview Placeholder](https://placehold.co/1200x630/F6F4EF/181715?text=Spatial+Archive+Explorer+%E2%80%94+Demo+Preview)

---

## Fitur Utama

- **Navigasi Gestur Tangan Real-Time (MediaPipe)**:
  - **Open Palm Dive & Steer**: Dekatkan telapak tangan terbuka untuk menyelam lebih dalam, tarik ke belakang untuk *zoom out*, dan miringkan posisi tangan untuk berbelok halus.
  - **Fist Grab & Move**: Kepalkan tangan untuk menggeser kamera (*pan*) secara presisi dengan akselerasi adaptif dan inersia lembut.
  - **Pinch & Hold to Read**: Tempelkan ibu jari dan telunjuk selama `420ms` pada poster untuk membuka detail arsip.
  - **1€ Filter & Grace Period**: Kursor stabil tanpa *jitter*, area kerja aktif terkalibrasi, dan tahan terhadap kehilangan deteksi singkat.
- **Mode Mouse & Keyboard**: Klik-seret untuk *pan*, gulir (*scroll*) untuk *diving* sumbu Z, klik kartu untuk membaca detail, serta navigasi `W/A/S/D` atau tombol panah.
- **Manajemen Aset Otomatis**: Menambah, mengganti format (`.webp`, `.png`, `.jpg`, `.jpeg`, `.avif`), atau menghapus gambar di `src/assets/` otomatis memperbarui galeri dan rasio kartu 3D.
- **Privasi Lokal**: Pemrosesan webcam dan inferensi MediaPipe berjalan sepenuhnya di sisi klien tanpa mengunggah video ke server.

---

## Tech Stack

| Kategori | Teknologi |
| :--- | :--- |
| **Framework & UI** | React 19, TypeScript 5.7, Tailwind CSS v4, Lucide React |
| **3D & Spatial Rendering** | Three.js, `@react-three/fiber`, `@react-three/drei` |
| **Hand Tracking** | `@mediapipe/tasks-vision` (HandLandmarker GPU/CPU delegate) |
| **Build & Testing** | Vite 6, `node --test` |

---

## Prasyarat & Instalasi

### Prasyarat
- **Node.js** v20+ (disarankan v22+ / v24+ untuk dukungan `node --test` TypeScript native)
- **npm** v10+
- Browser modern dengan dukungan **WebGL** dan **Webcam API (`getUserMedia`)** untuk mode gestur tangan

### Instalasi
```bash
git clone <repository-url>
cd diving-image
npm install
```

---

## Konfigurasi & Penggunaan

### Menjalankan Project
```bash
# Development server
npm run dev

# Menjalankan unit test
npm test

# Type-check & build produksi
npm run build

# Preview hasil build produksi
npm run preview
```

### Mengelola Koleksi Poster
1. Letakkan file gambar (`.webp`, `.png`, `.jpg`, `.jpeg`, atau `.avif`) ke dalam folder [`src/assets/`](src/assets).
2. *(Opsional)* Atur judul, tahun, kategori, asal, dan deskripsi pada [`src/data/archiveCatalog.json`](src/data/archiveCatalog.json).
3. Panduan lengkap pengelolaan aset tersedia di [`CARA-KELOLA-ASET.md`](CARA-KELOLA-ASET.md).

### Kontrol Navigasi Singkat

| Aksi | Mode Tangan | Mode Mouse / Keyboard |
| :--- | :--- | :--- |
| **Menyelam / Zoom** | Telapak tangan terbuka (maju/mundur) | Scroll roda mouse / `W`, `S`, `↑`, `↓` |
| **Geser Kamera (Pan)** | Kepalkan tangan (*Fist*) lalu geser | Klik kiri + seret / `A`, `D`, `←`, `→` |
| **Buka Detail Poster** | Arahkan kursor lalu *Pinch & Hold* | Klik poster |

---

## Kontribusi

1. *Fork* repositori ini dan buat *branch* baru (`git checkout -b feat/nama-fitur`).
2. Pastikan perubahan lolos pengecekan tipe dan unit test:
   ```bash
   npx tsc --noEmit -p tsconfig.app.json && npm test
   ```
3. *Commit* perubahan dengan pesan yang jelas lalu ajukan *Pull Request*.
