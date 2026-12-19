// Penyimpan surat untuk yukmain.id/surat-untuk-ibu (Cloudflare Worker + D1).
// Mahasiswa hanya bisa menulis suratnya sendiri; membaca semua surat butuh kunci pembawa acara.
const AWALAN = '/surat-untuk-ibu/api/';
const HURUF = 'BCDFGHJKMNPQRTVWXY346789';      // tanpa huruf yang mudah tertukar
const SUSULAN = 10 * 60e3;                     // kiriman terlambat (sinyal lemah) masih diterima
const JEDA_DRAF = 5e3;                         // beri waktu kiriman terakhir masuk sebelum draf ikut tampil
const MAKS_SURAT = 400, MAKS_RUANG_HARIAN = 200, SIMPAN_HARI = 30;

class Galat extends Error { constructor(status, pesan) { super(pesan); this.status = status; } }
const jawab = (isi, status = 200) => new Response(JSON.stringify(isi), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sidik = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const acak = n => crypto.getRandomValues(new Uint8Array(n));
const fase = (r, kini) => !r.selesai ? 'tunggu' : kini < r.selesai ? 'tulis' : 'selesai';
const keadaan = (r, kini) => ({ kode: r.kode, fase: fase(r, kini), selesai: r.selesai, durasi: r.durasi, kini });

async function badan(req) {
  const t = await req.text();
  if (t.length > 20000) throw new Galat(413, 'Kiriman terlalu besar.');
  try { const o = JSON.parse(t || '{}'); if (o && typeof o === 'object') return o; } catch {}
  throw new Galat(400, 'Kiriman tidak terbaca.');
}
const teks = (v, maks) => { if (typeof v !== 'string' || v.length > maks) throw new Galat(400, 'Isi kiriman tidak sesuai.'); return v.trim(); };
const angka = (v, a, z) => { if (!Number.isInteger(v) || v < a || v > z) throw new Galat(400, 'Isi kiriman tidak sesuai.'); return v; };
const idPenulis = v => { if (typeof v !== 'string' || !/^[0-9a-f]{32}$/.test(v)) throw new Galat(400, 'Isi kiriman tidak sesuai.'); return v; };

async function tangani(req, db) {
  const url = new URL(req.url), kini = Date.now();
  if (!url.pathname.startsWith(AWALAN)) throw new Galat(404, 'Tidak ada.');
  const [bagian, kodeMentah, aksi] = url.pathname.slice(AWALAN.length).split('/'), cara = req.method;
  if (bagian !== 'ruang') throw new Galat(404, 'Tidak ada.');

  if (!kodeMentah) {                                                    // buat ruang baru
    if (cara !== 'POST') throw new Galat(405, 'Tidak bisa.');
    const durasi = angka((await badan(req)).durasi, 60, 3600);
    const { n } = await db.prepare('SELECT COUNT(*) n FROM ruang WHERE dibuat > ?').bind(kini - 864e5).first();
    if (n >= MAKS_RUANG_HARIAN) throw new Galat(429, 'Terlalu banyak ruang dibuat hari ini. Coba lagi besok.');
    const kunci = hex(acak(16)), tanda = await sidik(kunci);
    for (let i = 0; i < 5; i++) {
      const kode = [...acak(5)].map(b => HURUF[b % HURUF.length]).join('');
      const h = await db.prepare('INSERT OR IGNORE INTO ruang (kode,kunci,durasi,dibuat) VALUES (?,?,?,?)').bind(kode, tanda, durasi, kini).run();
      if (h.meta.changes) return jawab({ kode, kunci }, 201);
    }
    throw new Galat(503, 'Ruang belum bisa dibuat. Coba lagi.');
  }

  const kode = kodeMentah.toUpperCase();
  const r = await db.prepare('SELECT * FROM ruang WHERE kode = ?').bind(kode).first();
  if (!r) throw new Galat(404, 'Ruang tidak ditemukan. Periksa lagi kodenya.');

  // ---- mahasiswa
  if (!aksi && cara === 'GET') return jawab(keadaan(r, kini));
  if (aksi === 'masuk' && cara === 'POST') {
    const p = idPenulis((await badan(req)).penulis);
    await db.prepare('INSERT OR IGNORE INTO hadir (ruang,penulis) SELECT ?1,?2 WHERE (SELECT COUNT(*) FROM hadir WHERE ruang = ?1) < ?3').bind(kode, p, MAKS_SURAT).run();
    return jawab(keadaan(r, kini));
  }
  if (aksi === 'surat' && cara === 'PUT') {
    const b = await badan(req), p = idPenulis(b.penulis), final = b.final === true ? 1 : 0;
    const ibu = teks(b.ibu, 60), dari = teks(b.dari, 60), isi = teks(b.isi, 2400), kertas = angka(b.kertas, 0, 3), hari = angka(b.hari, 0, 65535);
    if (!r.selesai) throw new Galat(409, 'Waktu menulis belum dimulai.');
    if (kini > r.selesai + SUSULAN) throw new Galat(410, 'Waktu mengirim surat sudah ditutup.');
    if (!isi) { if (!final) await db.prepare('DELETE FROM surat WHERE ruang = ? AND penulis = ? AND final = 0').bind(kode, p).run(); return jawab(keadaan(r, kini)); }
    const h = await db.prepare(`INSERT INTO surat (ruang,penulis,ibu,dari,isi,kertas,hari,final,ubah)
      SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9 WHERE (SELECT COUNT(*) FROM surat WHERE ruang = ?1 AND penulis <> ?2) < ?10
      ON CONFLICT (ruang,penulis) DO UPDATE SET ibu=excluded.ibu,dari=excluded.dari,isi=excluded.isi,kertas=excluded.kertas,hari=excluded.hari,final=MAX(final,excluded.final),ubah=excluded.ubah`)
      .bind(kode, p, ibu, dari, isi, kertas, hari, final, kini, MAKS_SURAT).run();
    if (!h.meta.changes) throw new Galat(409, 'Ruang ini sudah penuh.');
    return jawab(keadaan(r, kini));
  }

  // ---- pembawa acara
  const kunci = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
  if (!kunci || await sidik(kunci) !== r.kunci) throw new Galat(403, 'Hanya pembawa acara yang bisa membuka ini.');
  if (aksi === 'panggung' && cara === 'GET') {
    const tampilDraf = r.selesai && kini > r.selesai + JEDA_DRAF ? 1 : 0;
    const a = await db.prepare(`SELECT (SELECT COUNT(*) FROM hadir WHERE ruang = ?1) hadir, COUNT(*) jumlah, COALESCE(MAX(ubah),0) ubah
      FROM surat WHERE ruang = ?1 AND (final = 1 OR ?2 = 1)`).bind(kode, tampilDraf).first();
    const versi = `${a.jumlah}.${a.ubah}.${tampilDraf}`, o = { ...keadaan(r, kini), hadir: a.hadir, jumlah: a.jumlah, versi };
    if (o.fase === 'selesai' && url.searchParams.get('versi') !== versi)
      o.surat = (await db.prepare('SELECT id,ibu,dari,isi,kertas,hari FROM surat WHERE ruang = ? AND (final = 1 OR ? = 1) ORDER BY id').bind(kode, tampilDraf).all()).results;
    else if (o.fase === 'selesai') o.tetap = true;
    return jawab(o);
  }
  if (aksi === 'atur' && cara === 'POST') {
    const b = await badan(req); let s = r.selesai;
    if (b.aksi === 'mulai') s = s || kini + r.durasi * 1e3;
    else if (b.aksi === 'tambah' && s) s = Math.max(kini, s) + 60e3;
    else if (b.aksi === 'tutup' && s) s = Math.min(s, kini);
    else throw new Galat(400, 'Perintah tidak dikenal.');
    await db.prepare('UPDATE ruang SET selesai = ? WHERE kode = ?').bind(s, kode).run();
    return jawab(keadaan({ ...r, selesai: s }, kini));
  }
  if (!aksi && cara === 'DELETE') { await hapus(db, 'kode = ?', kode); return jawab({ terhapus: true }); }
  throw new Galat(404, 'Tidak ada.');
}

const hapus = (db, syarat, nilai) => db.batch([
  db.prepare(`DELETE FROM surat WHERE ruang IN (SELECT kode FROM ruang WHERE ${syarat})`).bind(nilai),
  db.prepare(`DELETE FROM hadir WHERE ruang IN (SELECT kode FROM ruang WHERE ${syarat})`).bind(nilai),
  db.prepare(`DELETE FROM ruang WHERE ${syarat}`).bind(nilai)
]);

export default {
  async fetch(req, env) {
    try { return await tangani(req, env.DB); }
    catch (e) {
      if (e instanceof Galat) return jawab({ galat: e.message }, e.status);
      console.error(e); return jawab({ galat: 'Server sedang bermasalah. Coba lagi sebentar.' }, 500);
    }
  },
  async scheduled(_, env) { await hapus(env.DB, 'dibuat < ?', Date.now() - SIMPAN_HARI * 864e5); }
};
