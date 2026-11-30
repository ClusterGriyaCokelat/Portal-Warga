/* =====================================================================
 * common.js — Utilitas bersama untuk semua halaman
 *  - Inisialisasi Supabase client
 *  - Fungsi tanggal/waktu WIB (Asia/Jakarta)
 *  - Format Rupiah, escape HTML, normalisasi nomor rumah, toast
 * ===================================================================== */

const CFG = window.APP_CONFIG;

// Supabase client global (library dimuat dari CDN sebagai window.supabase)
const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

const TZ = "Asia/Jakarta";
const NAMA_HARI = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

/* ---------------------------------------------------------------------
 * TANGGAL & WAKTU (semua dihitung di WIB, bukan zona waktu perangkat)
 * Catatan: jangan pakai new Date().toISOString() untuk "hari ini" —
 * hasilnya tanggal UTC dan salah antara pukul 00:00–07:00 WIB.
 * ------------------------------------------------------------------- */

/** "YYYY-MM-DD" hari ini di WIB */
function todayWIB() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

/** Jam & menit sekarang di WIB → { jam, menit, teks: "HH:MM:SS" } */
function nowWIB() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t).value;
  return {
    jam: Number(get("hour")),
    menit: Number(get("minute")),
    teks: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

/** "HH:MM" → jumlah menit sejak 00:00 */
function keMenit(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** Status gerbang saat ini berdasarkan aturan jam buka/tutup */
function statusGerbang() {
  const { jam, menit } = nowWIB();
  const sekarang = jam * 60 + menit;
  const buka = sekarang >= keMenit(CFG.JAM_BUKA) && sekarang < keMenit(CFG.JAM_TUTUP);
  return { buka };
}

/** Tambah n hari ke string "YYYY-MM-DD" (aman dari pergeseran zona waktu) */
function tambahHari(tanggal, n) {
  const [y, m, d] = tanggal.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Indeks hari dengan Senin = 0 ... Minggu = 6 */
function indeksHariSenin(tanggal) {
  const [y, m, d] = tanggal.split("-").map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** Senin dari pekan yang memuat tanggal tsb */
function seninPekanIni(tanggal = todayWIB()) {
  return tambahHari(tanggal, -indeksHariSenin(tanggal));
}

/** Jumlah hari dalam bulan "YYYY-MM" */
function jumlahHariBulan(bulan) {
  const [y, m] = bulan.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "2026-11" → "November 2026" */
function namaBulan(bulan) {
  const [y, m] = bulan.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Geser bulan "YYYY-MM" sebanyak n bulan (boleh negatif) */
function geserBulan(bulan, n) {
  const [y, m] = bulan.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** "2026-10-27" → "Selasa, 27 Oktober 2026" */
function formatTanggal(tanggal, opsi = { weekday: "long", day: "numeric", month: "long", year: "numeric" }) {
  if (!tanggal) return "-";
  const [y, m, d] = String(tanggal).slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", { ...opsi, timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

/** Format timestamp lengkap ke WIB, mis. untuk pengumuman */
function formatWaktu(ts) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(ts)) + " WIB";
}

/* ---------------------------------------------------------------------
 * FORMAT & SANITASI
 * ------------------------------------------------------------------- */

const _rupiah = new Intl.NumberFormat("id-ID", {
  style: "currency", currency: "IDR", maximumFractionDigits: 0,
});
function formatRupiah(n) {
  return _rupiah.format(Number(n) || 0);
}

/** Cegah XSS: selalu escape data dari database sebelum masuk innerHTML */
function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

/**
 * Normalisasi nomor rumah agar konsisten di DB, tag OneSignal, & nama file.
 * " a 12 " → "A12", "b/07" → "B07", "C-3" → "C-3"
 */
function normalisasiNomorRumah(input) {
  return String(input || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12);
}

/**
 * Ambil SEMUA baris dengan paging (API Supabase membatasi ~1000 baris per query).
 * buatQuery: fungsi yang mengembalikan query builder baru, mis.
 *   () => sb.from("uang_kas").select("tipe, jumlah").order("id")
 */
async function ambilSemua(buatQuery, ukuran = 1000) {
  const hasil = [];
  for (let dari = 0; ; dari += ukuran) {
    const { data, error } = await buatQuery().range(dari, dari + ukuran - 1);
    if (error) return { data: null, error };
    hasil.push(...data);
    if (data.length < ukuran) return { data: hasil, error: null };
  }
}

/** Hitung ringkasan kas dari array transaksi */
function hitungRingkasanKas(rows) {
  let masuk = 0, keluar = 0;
  for (const r of rows) {
    if (r.tipe === "masuk") masuk += Number(r.jumlah);
    else keluar += Number(r.jumlah);
  }
  return { masuk, keluar, saldo: masuk - keluar };
}

/* ---------------------------------------------------------------------
 * BUKU KAS (format mengikuti buku kas kertas cluster):
 *  1. Iuran warga: NO | Nama | Januari..Desember | Total
 *  2. Pengeluaran uang kas per bulan
 * ------------------------------------------------------------------- */
const NAMA_BULAN = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

const _angka = new Intl.NumberFormat("id-ID");
function formatAngka(n) { return _angka.format(Number(n) || 0); }

/**
 * Bulan iuran (1–12) dari sebuah transaksi pada tahun tertentu; null bila
 * bukan iuran. Iuran = pemasukan yang punya nomor_rumah. Bulannya diambil
 * dari periode_iuran (bulan yang dibayar), atau tanggal bila periode kosong.
 */
function bulanIuran(r, tahun) {
  if (r.tipe !== "masuk" || !r.nomor_rumah) return null;
  const p = String(r.periode_iuran || r.tanggal).slice(0, 7); // "YYYY-MM"
  return p.slice(0, 4) === String(tahun) ? Number(p.slice(5, 7)) : null;
}

/** Isi <select> tahun dari data transaksi (+ tahun berjalan), pertahankan pilihan */
function isiPilihanTahun(selectId, transaksi) {
  const sel = document.getElementById(selectId);
  const sekarang = Number(todayWIB().slice(0, 4));
  const daftar = new Set([sekarang]);
  transaksi.forEach((r) => daftar.add(Number(String(r.periode_iuran || r.tanggal).slice(0, 4))));
  const dipilih = Number(sel.value) || sekarang;
  sel.innerHTML = [...daftar].sort((a, b) => b - a)
    .map((t) => `<option value="${t}" ${t === dipilih ? "selected" : ""}>${t}</option>`).join("");
}

/**
 * Data iuran satu tahun → { peta, daftar }
 *  peta[rumah][bulan] = total dibayar
 *  daftar = warga aktif + warga nonaktif/tak terdaftar yang punya pembayaran di tahun ini
 */
function dataIuran(warga, transaksi, tahun) {
  const peta = {};
  for (const r of transaksi) {
    const b = bulanIuran(r, tahun);
    if (!b) continue;
    const baris = (peta[r.nomor_rumah] ||= {});
    baris[b] = (baris[b] || 0) + Number(r.jumlah);
  }
  const daftar = warga.filter((w) => w.aktif || peta[w.nomor_rumah]);
  const dikenal = new Set(warga.map((w) => w.nomor_rumah));
  Object.keys(peta).filter((k) => !dikenal.has(k)).sort()
    .forEach((k) => daftar.push({ nomor_rumah: k, nama: "(tidak terdaftar)" }));
  return { peta, daftar };
}

/** Bulan bawaan tampilan per bulan: bulan ini (tahun berjalan), Desember (tahun lalu), Januari (tahun depan) */
function bulanIuranBawaan(tahun) {
  const [th, bln] = todayWIB().split("-").map(Number);
  return tahun === th ? bln : tahun < th ? 12 : 1;
}

/**
 * HTML tabel iuran warga, TANPA geser ke samping:
 *  - layar lebar (lg ke atas): tabel 12 bulan (nama bulan disingkat agar muat)
 *  - HP & tablet: tampilan per bulan (satu baris per rumah) + tombol ‹ › ganti bulan
 * warga: [{nomor_rumah, nama, aktif}] (urutan = kolom NO)
 * bulan: bulan yang tampil di tampilan per bulan (1–12)
 * opsi.admin: sel/baris bisa diklik (atribut data-sel="RUMAH|BULAN") & bulan lewat
 *             yang belum bayar diberi warna merah muda.
 * Tombol ganti bulan memakai atribut data-geser-bulan="-1|1" (ditangani halaman).
 */
function htmlTabelIuran(warga, transaksi, tahun, bulan, opsi = {}) {
  const data = dataIuran(warga, transaksi, tahun);
  return `
    <div class="hidden lg:block overflow-x-auto">${htmlMatriksIuran(data, tahun, opsi)}</div>
    <div class="lg:hidden">${htmlIuranBulanan(data, tahun, bulan, opsi)}</div>`;
}

/** Tabel 12 bulan (layar lebar) */
function htmlMatriksIuran({ peta, daftar }, tahun, opsi = {}) {
  const [thIni, blnIni] = todayWIB().split("-").map(Number);
  const totalBulan = Array(13).fill(0);
  let totalSemua = 0;

  const kepala = `
    <thead class="bg-brand-800 text-white text-xs">
      <tr>
        <th class="w-10 px-2 py-2 font-medium">No</th>
        <th class="px-3 py-2 font-medium text-left">Nama</th>
        ${NAMA_BULAN.map((b, i) => `<th class="px-1 py-2 font-medium ${tahun === thIni && i + 1 === blnIni ? "bg-brand-600" : ""}" title="${b}">${b.slice(0, 3)}</th>`).join("")}
        <th class="px-3 py-2 font-medium text-right">Total</th>
      </tr>
    </thead>`;

  const isi = daftar.map((w, idx) => {
    let totalRumah = 0;
    const sel = NAMA_BULAN.map((namaBln, i) => {
      const b = i + 1;
      const v = peta[w.nomor_rumah]?.[b] || 0;
      totalRumah += v;
      totalBulan[b] += v;
      const lewat = tahun < thIni || (tahun === thIni && b < blnIni);
      const warna = v ? "bg-emerald-50 text-emerald-800 font-medium" : (opsi.admin && lewat ? "bg-rose-50" : "");
      const klik = opsi.admin
        ? `data-sel="${escapeHtml(w.nomor_rumah)}|${b}" title="${namaBln}: klik untuk input/ubah" `
        : "";
      const gayaKlik = opsi.admin ? "cursor-pointer hover:ring-2 hover:ring-inset hover:ring-brand-400" : "";
      const teks = v ? formatAngka(v) : (opsi.admin ? `<span class="text-stone-300">+</span>` : "");
      return `<td ${klik}class="px-1 py-2 text-center text-xs whitespace-nowrap border-l border-stone-100 ${warna} ${gayaKlik}">${teks}</td>`;
    }).join("");
    totalSemua += totalRumah;
    return `
      <tr class="border-t border-stone-100">
        <td class="px-2 py-2 text-center text-stone-500">${idx + 1}</td>
        <td class="px-3 py-2 whitespace-nowrap"
            ${opsi.admin ? `data-pilih-rumah="${escapeHtml(w.nomor_rumah)}" title="Klik untuk bayar iuran sekaligus"` : ""}>
          <span class="font-medium ${opsi.admin ? "cursor-pointer hover:text-brand-700 hover:underline" : ""}">${escapeHtml(w.nama)}</span>
          <span class="ml-1 text-xs font-semibold text-brand-600">${escapeHtml(w.nomor_rumah)}</span>
        </td>
        ${sel}
        <td class="px-3 py-2 text-right font-semibold whitespace-nowrap border-l border-stone-200">${formatAngka(totalRumah)}</td>
      </tr>`;
  }).join("");

  const kaki = `
    <tfoot class="bg-stone-100 font-semibold text-xs">
      <tr class="border-t-2 border-stone-300">
        <td></td>
        <td class="px-3 py-2 whitespace-nowrap">Total per bulan</td>
        ${NAMA_BULAN.map((_, i) => `<td class="px-1 py-2 text-center whitespace-nowrap">${totalBulan[i + 1] ? formatAngka(totalBulan[i + 1]) : "-"}</td>`).join("")}
        <td class="px-3 py-2 text-right whitespace-nowrap text-emerald-700">${formatRupiah(totalSemua)}</td>
      </tr>
    </tfoot>`;

  const kosong = `<tr><td colspan="15" class="px-4 py-6 text-center text-stone-500">Belum ada data warga.</td></tr>`;
  return `<table class="w-full text-sm">${kepala}<tbody>${daftar.length ? isi : kosong}</tbody>${daftar.length ? kaki : ""}</table>`;
}

/** Tampilan per bulan (HP & tablet): satu baris per rumah, tanpa geser ke samping */
function htmlIuranBulanan({ peta, daftar }, tahun, bulan, opsi = {}) {
  const iuran = CFG.IURAN_BULANAN || 25000;
  const [thIni, blnIni] = todayWIB().split("-").map(Number);
  const lewat = tahun < thIni || (tahun === thIni && bulan < blnIni);
  const akanDatang = tahun > thIni || (tahun === thIni && bulan > blnIni);

  let total = 0, lunas = 0;
  const baris = daftar.map((w) => {
    const v = peta[w.nomor_rumah]?.[bulan] || 0;
    total += v;
    if (v >= iuran) lunas++;
    let status;
    if (v >= iuran) {
      status = `<span class="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-semibold whitespace-nowrap"><i class="fa-solid fa-circle-check mr-1"></i>${formatAngka(v)}</span>`;
    } else if (v > 0) {
      status = `<span class="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-semibold whitespace-nowrap">${formatAngka(v)} <span class="font-normal">(kurang ${formatAngka(iuran - v)})</span></span>`;
    } else if (akanDatang) {
      status = `<span class="text-stone-400">—</span>`;
    } else if (opsi.admin && lewat) {
      status = `<span class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 font-medium whitespace-nowrap">Belum bayar</span>`;
    } else {
      status = `<span class="text-stone-500 whitespace-nowrap">Belum bayar</span>`;
    }
    const klik = opsi.admin
      ? `data-sel="${escapeHtml(w.nomor_rumah)}|${bulan}" role="button" tabindex="0" title="Ketuk untuk input/ubah"`
      : "";
    return `
      <li ${klik} class="flex items-center gap-3 px-4 py-3 ${opsi.admin ? "cursor-pointer active:bg-brand-50 hover:bg-stone-50" : ""}">
        <span class="flex-1 min-w-0 truncate"><span class="font-medium">${escapeHtml(w.nama)}</span>
          <span class="ml-1 text-sm font-semibold text-brand-600">${escapeHtml(w.nomor_rumah)}</span></span>
        <span class="text-sm text-right">${status}</span>
        ${opsi.admin ? `<i class="fa-solid fa-chevron-right text-stone-300"></i>` : ""}
      </li>`;
  }).join("");

  const tombol = (arah, ikon, aktif, label) => `
    <button type="button" data-geser-bulan="${arah}" ${aktif ? "" : "disabled"} aria-label="${label}"
      class="w-11 h-11 shrink-0 grid place-items-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-50 disabled:opacity-30 disabled:cursor-not-allowed">
      <i class="fa-solid ${ikon}"></i></button>`;

  return `
    <div class="flex items-center justify-between gap-2 px-4 py-3 bg-stone-50 border-y border-stone-100">
      ${tombol(-1, "fa-chevron-left", bulan > 1, "Bulan sebelumnya")}
      <div class="text-center min-w-0">
        <p class="font-bold text-lg leading-tight">${NAMA_BULAN[bulan - 1]} ${tahun}</p>
        <p class="text-sm text-stone-600">${akanDatang ? "Belum jatuh tempo" : `Lunas <b>${lunas}</b> dari ${daftar.length} rumah`}</p>
      </div>
      ${tombol(1, "fa-chevron-right", bulan < 12, "Bulan berikutnya")}
    </div>
    ${daftar.length
      ? `<ul class="divide-y divide-stone-100">${baris}</ul>
         <div class="px-4 py-3 bg-stone-100 border-t-2 border-stone-300 font-semibold flex justify-between gap-3">
           <span>Total ${NAMA_BULAN[bulan - 1]}</span><span class="text-emerald-700">${formatRupiah(total)}</span>
         </div>`
      : `<p class="px-4 py-6 text-center text-stone-500">Belum ada data warga.</p>`}`;
}

/**
 * HTML tabel pengeluaran uang kas per bulan. Hanya bulan yang ADA
 * pengeluarannya yang ditampilkan (bulan kosong tidak memanjangkan tabel).
 * opsi.admin: tampilkan tombol hapus (data-hapus-kas) per item.
 */
function htmlPengeluaran(transaksi, tahun, opsi = {}) {
  const perBulan = NAMA_BULAN.map(() => []);
  transaksi
    .filter((r) => r.tipe === "keluar" && String(r.tanggal).startsWith(`${tahun}-`))
    .sort((a, b) => (a.tanggal < b.tanggal ? -1 : 1))
    .forEach((r) => perBulan[Number(r.tanggal.slice(5, 7)) - 1].push(r));

  const bulanAda = NAMA_BULAN.map((nama, i) => ({ nama, item: perBulan[i] })).filter((b) => b.item.length);
  if (!bulanAda.length) {
    return `<p class="px-5 py-6 text-stone-500">Belum ada pengeluaran di tahun ${tahun}.</p>`;
  }

  let total = 0;
  const isi = bulanAda.map(({ nama, item }, i) => {
    const sub = item.reduce((s, r) => s + Number(r.jumlah), 0);
    total += sub;
    const ket = item.map((r) => `
      <div class="flex items-start justify-between gap-3 py-0.5">
        <span class="min-w-0">${escapeHtml(r.keterangan)} <span class="text-sm text-stone-500 whitespace-nowrap">(${formatTanggal(r.tanggal, { day: "numeric", month: "short" })})</span></span>
        <span class="shrink-0 flex items-center whitespace-nowrap text-stone-700">${formatRupiah(r.jumlah)}${opsi.admin
          ? ` <button data-hapus-kas="${r.id}" class="ml-1 w-9 h-9 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50" title="Hapus"><i class="fa-solid fa-trash"></i></button>` : ""}</span>
      </div>`).join("");
    // HP: kolom Bulan disembunyikan; nama bulan jadi judul di atas rinciannya
    // agar keterangan memakai lebar penuh (tidak terjepit satu kata per baris).
    return `
      <tr class="border-t border-stone-100 align-top">
        <td class="hidden sm:table-cell px-3 py-3 text-center text-stone-500">${i + 1}</td>
        <td class="hidden sm:table-cell px-3 py-3 font-semibold whitespace-nowrap">${nama}</td>
        <td class="px-4 sm:px-3 py-3"><p class="sm:hidden font-semibold text-stone-800 mb-1">${nama}</p>${ket}</td>
        <td class="hidden sm:table-cell px-3 py-3 text-right font-semibold whitespace-nowrap text-rose-700">${formatRupiah(sub)}</td>
      </tr>`;
  }).join("");

  return `
    <table class="w-full text-sm">
      <thead class="hidden sm:table-header-group bg-stone-50 text-stone-600 text-left">
        <tr>
          <th class="hidden sm:table-cell px-3 py-2 font-medium w-12 text-center">No</th>
          <th class="hidden sm:table-cell px-3 py-2 font-medium w-28">Bulan</th>
          <th class="px-3 py-2 font-medium">Keterangan</th>
          <th class="hidden sm:table-cell px-3 py-2 font-medium text-right w-36">Jumlah</th>
        </tr>
      </thead>
      <tbody>${isi}</tbody>
      <tfoot class="bg-stone-100 font-semibold">
        <tr class="border-t-2 border-stone-300">
          <td colspan="4" class="px-3 py-3 text-right">Total pengeluaran ${tahun}: <span class="whitespace-nowrap text-rose-700">${formatRupiah(total)}</span></td>
        </tr>
      </tfoot>
    </table>`;
}

/* ---------------------------------------------------------------------
 * UI HELPER
 * ------------------------------------------------------------------- */

/** Notifikasi kecil di pojok layar. tipe: "sukses" | "error" | "info" */
function toast(pesan, tipe = "info") {
  let wadah = document.getElementById("toast-wadah");
  if (!wadah) {
    wadah = document.createElement("div");
    wadah.id = "toast-wadah";
    wadah.className = "fixed top-4 inset-x-4 sm:left-auto sm:right-4 sm:w-96 z-[60] space-y-2";
    document.body.appendChild(wadah);
  }
  const gaya = {
    sukses: ["bg-emerald-600", "fa-circle-check"],
    error: ["bg-rose-600", "fa-circle-exclamation"],
    info: ["bg-stone-800", "fa-circle-info"],
  }[tipe] || ["bg-stone-800", "fa-circle-info"];

  const el = document.createElement("div");
  el.className = `${gaya[0]} text-white px-4 py-3 rounded-xl shadow-lg flex items-start gap-3 text-sm transition-opacity duration-300`;
  el.innerHTML = `<i class="fa-solid ${gaya[1]} mt-0.5"></i><span class="flex-1"></span>`;
  el.querySelector("span").textContent = pesan;
  wadah.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 300); }, 4000);
}

/** Tampilkan / sembunyikan elemen berdasarkan id */
function tampil(id, ya = true) {
  document.getElementById(id)?.classList.toggle("hidden", !ya);
}

/** Set teks tombol jadi loading & nonaktifkan; kembalikan fungsi untuk memulihkan */
function tombolLoading(btn, teks = "Memproses...") {
  const asli = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i>${teks}`;
  return () => { btn.disabled = false; btn.innerHTML = asli; };
}

/** Isi nama cluster di elemen ber-atribut data-nama-cluster */
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll("[data-nama-cluster]").forEach((el) => (el.textContent = CFG.NAMA_CLUSTER));
  document.querySelectorAll("[data-tahun]").forEach((el) => (el.textContent = todayWIB().slice(0, 4)));
});
