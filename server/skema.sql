CREATE TABLE IF NOT EXISTS ruang (
  kode TEXT PRIMARY KEY,
  kunci TEXT NOT NULL,              -- SHA-256 dari kunci pembawa acara
  durasi INTEGER NOT NULL,          -- detik
  selesai INTEGER,                  -- waktu habis (ms); NULL = belum dimulai
  dibuat INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hadir (
  ruang TEXT NOT NULL, penulis TEXT NOT NULL,
  PRIMARY KEY (ruang, penulis)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS surat (
  id INTEGER PRIMARY KEY,
  ruang TEXT NOT NULL, penulis TEXT NOT NULL,
  ibu TEXT NOT NULL, dari TEXT NOT NULL, isi TEXT NOT NULL,
  kertas INTEGER NOT NULL, hari INTEGER NOT NULL,
  final INTEGER NOT NULL,           -- 0 = simpanan otomatis, 1 = sudah ditekan kirim
  ubah INTEGER NOT NULL,
  UNIQUE (ruang, penulis)
);
CREATE INDEX IF NOT EXISTS ruang_dibuat ON ruang (dibuat);
