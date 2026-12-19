# Surat untuk Ibu

https://yukmain.id/surat-untuk-ibu/

Satu barcode di layar depan. Semua orang men-scan, menulis surat untuk ibunya selama 5 menit, lalu amplopnya dibuka satu per satu dengan iringan lagu Bunda.

- `index.html`: seluruh tampilan (HP mahasiswa, layar depan, dan surat pribadi lewat barcode).
- `server/`: penyimpan surat, Cloudflare Worker + D1 di `yukmain.id/surat-untuk-ibu/api/`. Pasang dengan `cd server && wrangler deploy`.

Halaman diterbitkan oleh repo `tretanjamal/yukmain` (workflow "Terbitkan Yuk Main"). Surat di server terhapus otomatis setelah 30 hari.

**Penting:** barcode surat pribadi menyimpan isi surat di dalamnya. Setelah dibagikan, jangan ubah teks `LATIH`, tabel `STR`, atau fungsi `model()` di `index.html`, dan jangan pindahkan alamat aplikasinya.
