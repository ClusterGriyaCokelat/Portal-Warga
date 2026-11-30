/* =====================================================================
 * index.js — Logika halaman warga (publik, tanpa login)
 *  0. Nomor rumah perangkat ini (popup saat pertama kali dibuka)
 *  1. Dashboard: pengumuman realtime + pengumuman otomatis "piket hari ini"
 *  2. Jadwal piket bulanan (kalender di layar lebar, daftar di HP)
 *  3. Pengingat OneSignal + tag "nomor_rumah"
 *  5. Iuran rumah sendiri, ringkasan & buku kas (realtime)
 * ===================================================================== */

const KUNCI_RUMAH_LOKAL = "portal_nomor_rumah";   // nomor rumah perangkat ini (permanen)
const KUNCI_LEWATI_RUMAH = "portal_lewati_rumah"; // popup dilewati (hanya sesi ini)
const NOTIF_AKTIF = CFG.NOTIF_AKTIF === true;      // fitur pengingat (config.js)
const FOTO_AKTIF = CFG.FOTO_AKTIF === true;        // fitur foto bukti gerbang (config.js)
let bulanTampil = todayWIB().slice(0, 7);          // bulan jadwal yang sedang ditampilkan ("YYYY-MM")
let jadwalLengkapHp = false;                       // HP: false = 7 hari ke depan, true = sebulan

/* ---------------------------------------------------------------------
 * 0. NOMOR RUMAH PERANGKAT INI
 * Disimpan di localStorage dan dipakai untuk tag notifikasi, sorotan
 * "giliran Anda" di jadwal, kartu iuran, dan isian otomatis upload.html.
 * Sengaja tidak ada tombol ubah: untuk mengganti, data situs harus dihapus.
 * ------------------------------------------------------------------- */
function rumahSaya() {
  try { return localStorage.getItem(KUNCI_RUMAH_LOKAL) || ""; } catch { return ""; }
}

function langkahModalRumah(id) {
  ["rumah-langkah-isi", "rumah-langkah-konfirmasi", "rumah-langkah-notif"].forEach((x) => tampil(x, x === id));
}

function bukaModalRumah() {
  const input = document.getElementById("input-rumah-awal");
  input.value = "";
  tampil("rumah-error", false);
  langkahModalRumah("rumah-langkah-isi");
  tampil("modal-rumah", true);
  document.body.classList.add("overflow-hidden");
  setTimeout(() => input.focus(), 50);
}

function tutupModalRumah() {
  tampil("modal-rumah", false);
  document.body.classList.remove("overflow-hidden");
}

function errorRumah(pesan) {
  const el = document.getElementById("rumah-error");
  el.textContent = pesan;
  tampil("rumah-error", true);
}

let calonRumah = null; // { nomor_rumah, nama } yang menunggu konfirmasi

// Langkah 1 → cek nomor rumah ke daftar warga, tampilkan nama untuk konfirmasi
document.getElementById("form-rumah").addEventListener("submit", async (e) => {
  e.preventDefault();
  const nomor = normalisasiNomorRumah(document.getElementById("input-rumah-awal").value);
  if (!nomor) return errorRumah("Ketik nomor rumah Anda terlebih dahulu.");

  tampil("rumah-error", false);
  const pulihkan = tombolLoading(document.getElementById("btn-cek-rumah"), "Memeriksa...");
  try {
    const { data, error } = await sb.rpc("daftar_warga_publik");
    if (error) throw error;
    const warga = (data || []).find((w) => w.nomor_rumah === nomor && w.aktif !== false);
    if (!warga) return errorRumah(`Rumah ${nomor} tidak terdaftar. Periksa kembali, atau hubungi pengurus.`);

    calonRumah = warga;
    document.getElementById("konfirmasi-nomor").textContent = warga.nomor_rumah;
    document.getElementById("konfirmasi-nama").textContent = warga.nama;
    langkahModalRumah("rumah-langkah-konfirmasi");
  } catch {
    errorRumah("Gagal memeriksa nomor rumah. Periksa koneksi internet, lalu coba lagi.");
  } finally {
    pulihkan();
  }
});

// Langkah 2 → simpan permanen, lalu tawarkan pengingat
document.getElementById("btn-simpan-rumah").addEventListener("click", () => {
  if (!calonRumah) return;
  try {
    localStorage.setItem(KUNCI_RUMAH_LOKAL, calonRumah.nomor_rumah);
  } catch {
    toast("HP ini tidak bisa menyimpan nomor rumah (mode penyamaran?). Buka portal di jendela biasa.", "error");
    return;
  }
  perbaruiTampilanRumah();

  if (bisaMintaIzinNotif()) {
    document.querySelectorAll(".label-rumah-saya").forEach((el) => (el.textContent = calonRumah.nomor_rumah));
    langkahModalRumah("rumah-langkah-notif");
  } else {
    tutupModalRumah();
    toast(`Tersimpan: Rumah ${calonRumah.nomor_rumah}.`, "sukses");
  }
});

document.getElementById("btn-ulang-rumah").addEventListener("click", () => {
  langkahModalRumah("rumah-langkah-isi");
  document.getElementById("input-rumah-awal").select();
});

document.getElementById("btn-lewati-rumah").addEventListener("click", () => {
  try { sessionStorage.setItem(KUNCI_LEWATI_RUMAH, "1"); } catch { /* abaikan */ }
  tutupModalRumah();
});

// Langkah 3 → aktifkan pengingat atau tutup
document.getElementById("btn-notif-modal").addEventListener("click", () => aktifkanNotif(tutupModalRumah));
document.getElementById("btn-tutup-modal").addEventListener("click", tutupModalRumah);

// Tombol "Isi Nomor Rumah" di mana pun (kartu pengingat & kartu iuran)
document.addEventListener("click", (e) => {
  if (e.target.closest("#btn-isi-rumah, [data-buka-modal-rumah]")) bukaModalRumah();
});

/** Segarkan semua bagian yang bergantung pada nomor rumah perangkat ini */
function perbaruiTampilanRumah() {
  const rumah = rumahSaya();
  const hero = document.getElementById("hero-rumah");
  hero.querySelector("span").textContent = `Rumah Anda: ${rumah}`;
  tampil("hero-rumah", !!rumah);
  perbaruiKartuNotif();
  pasangTagRumah();
  muatJadwal();
  if (kasTransaksi.length || kasWarga.length) renderBukuKas();
}

/* ---------------------------------------------------------------------
 * 1. DASHBOARD
 * ------------------------------------------------------------------- */
function isiInfoStatis() {
  document.getElementById("alamat-cluster").textContent = CFG.ALAMAT_CLUSTER;
  document.getElementById("hari-ini").textContent = formatTanggal(todayWIB());
}

const GAYA_KATEGORI = {
  umum:     "bg-sky-50 text-sky-700",
  keamanan: "bg-amber-50 text-amber-700",
  penting:  "bg-rose-50 text-rose-700",
};
// Label status keamanan (opsional) pada pengumuman kategori "keamanan"
const GAYA_KEAMANAN = {
  aman:    "bg-emerald-100 text-emerald-700",
  waspada: "bg-amber-100 text-amber-800",
  siaga:   "bg-rose-100 text-rose-700",
};

/** Ambil pengumuman aktif dari pengurus */
async function muatPengumuman() {
  const { data, error } = await sb
    .from("tabel_pengumuman")
    .select("*")
    .eq("aktif", true)
    .order("created_at", { ascending: false })
    .limit(30);

  const wadah = document.getElementById("daftar-pengumuman");
  if (error) {
    wadah.innerHTML = `<p class="text-sm text-rose-600">Gagal memuat pengumuman: ${escapeHtml(error.message)}</p>`;
    return;
  }

  if (data.length === 0) {
    wadah.innerHTML = `<p class="md:col-span-2 bg-white rounded-2xl border border-stone-200 p-5 text-stone-500">Belum ada pengumuman.</p>`;
    return;
  }
  wadah.innerHTML = data.map((p) => `
    <article class="bg-white rounded-2xl border border-stone-200 p-5 ${data.length === 1 ? "md:col-span-2" : ""}">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span class="px-2 py-0.5 rounded-full font-medium capitalize ${GAYA_KATEGORI[p.kategori] || ""}">${escapeHtml(p.kategori)}</span>
        ${p.status_keamanan ? `<span class="px-2 py-0.5 rounded-full font-medium capitalize ${GAYA_KEAMANAN[p.status_keamanan] || ""}">${escapeHtml(p.status_keamanan)}</span>` : ""}
        <span class="text-stone-500">${formatWaktu(p.created_at)}</span>
      </div>
      <h3 class="font-semibold text-lg mt-2">${escapeHtml(p.judul)}</h3>
      <p class="text-stone-700 mt-1 whitespace-pre-line">${escapeHtml(p.isi)}</p>
    </article>`).join("");
}

/* ---------------------------------------------------------------------
 * 2. JADWAL PIKET
 * Foto bukti TIDAK WAJIB: hari tanpa foto tidak diberi tanda apa pun;
 * yang ditandai hanya hari yang ada fotonya (petugas sendiri / pengganti).
 * ------------------------------------------------------------------- */
async function muatJadwal() {
  const hariIni = todayWIB();
  const bulanIni = hariIni.slice(0, 7);
  const awal = `${bulanTampil}-01`;
  const akhir = `${bulanTampil}-${String(jumlahHariBulan(bulanTampil)).padStart(2, "0")}`;
  // Bulan berjalan: ambil juga 6 hari ke depan (daftar "7 hari ke depan" bisa melewati akhir bulan)
  const akhirAmbil = bulanTampil === bulanIni && tambahHari(hariIni, 6) > akhir ? tambahHari(hariIni, 6) : akhir;
  document.getElementById("label-bulan").textContent = namaBulan(bulanTampil);
  tampil("btn-bulan-ini", bulanTampil !== bulanIni);

  // Jadwal + status foto (status lewat RPC publik, tanpa foto; gagal → jadwal saja).
  // Bila fitur foto dimatikan, status foto tidak diambil sama sekali.
  const [{ data, error }, { data: status }] = await Promise.all([
    sb.from("jadwal_piket")
      .select("tanggal, hari, nomor_rumah, nama_warga")
      .gte("tanggal", awal).lte("tanggal", akhirAmbil)
      .order("tanggal"),
    FOTO_AKTIF ? sb.rpc("status_piket", { p_dari: awal, p_sampai: akhirAmbil }) : Promise.resolve({ data: [] }),
  ]);

  const grid = document.getElementById("grid-jadwal");
  const daftarHp = document.getElementById("daftar-jadwal-hp");
  if (error) {
    const pesan = `<p class="col-span-7 text-sm text-rose-600">Gagal memuat jadwal: ${escapeHtml(error.message)}</p>`;
    grid.innerHTML = pesan;
    daftarHp.innerHTML = `<li class="px-4 py-4">${pesan}</li>`;
    return;
  }

  const rumah = rumahSaya();
  const peta = Object.fromEntries(data.map((j) => [j.tanggal, j]));
  const petaStatus = Object.fromEntries((status || []).map((s) => [s.tanggal, s]));

  // ---- Kalender (tablet/desktop) ----
  const kepala = NAMA_HARI.map((h, i) =>
    `<div class="text-center text-sm font-semibold py-1 ${i >= 5 ? "text-rose-600" : "text-stone-600"}">${h.slice(0, 3)}</div>`).join("");
  const offset = `<div></div>`.repeat(indeksHariSenin(awal));

  let sel = "";
  for (let d = 1; d <= jumlahHariBulan(bulanTampil); d++) {
    const tgl = `${bulanTampil}-${String(d).padStart(2, "0")}`;
    const j = peta[tgl];
    const aktif = tgl === hariIni;
    const milik = j && rumah && j.nomor_rumah === rumah;
    const foto = j ? infoFoto(j, petaStatus[tgl]) : null;
    sel += `
      <div class="min-w-0 rounded-xl border p-2 min-h-[5.5rem] ${
        aktif ? "border-brand-500 bg-brand-50 ring-2 ring-brand-200" : milik ? "border-amber-400 bg-amber-50" : j ? "border-stone-200" : "border-stone-100 bg-stone-50"}"
        ${j ? `title="${escapeHtml(`${formatTanggal(tgl)} — Rumah ${j.nomor_rumah} · ${j.nama_warga}${foto ? ` — ${foto.teks}` : ""}`)}"` : ""}>
        <div class="flex items-start justify-between gap-1">
          <span class="text-sm ${aktif ? "font-bold text-brand-700" : "text-stone-500"}">${d}</span>
          ${foto ? `<span class="text-sm ${foto.warna}"><i class="fa-solid ${foto.ikon}"></i></span>` : ""}
        </div>
        ${j ? `
          <p class="mt-1 text-base font-bold text-brand-800 truncate">${escapeHtml(j.nomor_rumah)}</p>
          <p class="text-xs text-stone-700 truncate">${escapeHtml(j.nama_warga)}</p>` : ""}
        ${aktif ? `<p class="text-xs font-semibold text-brand-700 mt-0.5">Hari ini</p>`
          : milik ? `<p class="text-xs font-semibold text-amber-800 mt-0.5">Giliran Anda</p>` : ""}
      </div>`;
  }
  const dataBulan = data.filter((j) => j.tanggal <= akhir);
  grid.innerHTML = kepala + offset + sel + (dataBulan.length ? ""
    : `<p class="col-span-7 mt-2 text-sm text-stone-500 italic">Jadwal bulan ${namaBulan(bulanTampil)} belum diterbitkan.</p>`);

  // ---- Daftar (HP): 7 hari ke depan, atau sebulan penuh ----
  const tujuhHari = bulanTampil === bulanIni && !jadwalLengkapHp;
  const daftar = tujuhHari ? data.filter((j) => j.tanggal >= hariIni).slice(0, 7) : dataBulan;
  document.getElementById("judul-daftar-hp").textContent = tujuhHari ? "7 hari ke depan" : `Jadwal ${namaBulan(bulanTampil)}`;
  const btnLengkap = document.getElementById("btn-jadwal-lengkap");
  btnLengkap.textContent = jadwalLengkapHp ? "Tampilkan 7 hari ke depan saja" : "Lihat jadwal sebulan penuh";
  tampil("btn-jadwal-lengkap", bulanTampil === bulanIni);

  daftarHp.innerHTML = daftar.length ? daftar.map((j) => {
    const aktif = j.tanggal === hariIni;
    const milik = rumah && j.nomor_rumah === rumah;
    const foto = infoFoto(j, petaStatus[j.tanggal]);
    const bulanLain = j.tanggal.slice(0, 7) !== bulanTampil; // hari dari bulan berikutnya
    return `
      <li class="flex items-center gap-3 px-4 py-3 ${aktif ? "bg-brand-50" : milik ? "bg-amber-50" : ""}">
        <span class="w-12 shrink-0 text-center leading-tight ${aktif ? "text-brand-700" : "text-stone-600"}">
          <span class="block text-xs font-semibold uppercase">${escapeHtml(j.hari.slice(0, 3))}</span>
          <span class="block text-xl font-bold">${Number(j.tanggal.slice(8))}</span>
          ${bulanLain ? `<span class="block text-xs">${NAMA_BULAN[Number(j.tanggal.slice(5, 7)) - 1].slice(0, 3)}</span>` : ""}
        </span>
        <span class="min-w-0 flex-1">
          <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="font-bold text-brand-800">Rumah ${escapeHtml(j.nomor_rumah)}</span>
            ${aktif ? `<span class="px-2 rounded-full bg-brand-700 text-white text-xs font-semibold">Hari ini</span>` : ""}
            ${milik ? `<span class="px-2 rounded-full bg-amber-200 text-amber-900 text-xs font-semibold">Giliran Anda</span>` : ""}
          </span>
          <span class="block text-sm text-stone-700 truncate">${escapeHtml(j.nama_warga)}</span>
          ${foto ? `<span class="block text-sm font-medium ${foto.warna}"><i class="fa-solid ${foto.ikon} mr-1"></i>${escapeHtml(foto.teks)}</span>` : ""}
        </span>
      </li>`;
  }).join("") : `<li class="px-4 py-4 text-sm text-stone-500">Jadwal belum diterbitkan.</li>`;

  // Pengumuman otomatis "piket hari ini" (selalu berdasarkan hari ini)
  muatPiketHariIni();
}

/** "22:05" dari timestamp, dalam WIB */
function jamWIB(ts) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(ts));
}

/**
 * Info foto bukti satu hari jadwal, atau null bila belum ada foto
 * (foto tidak wajib, jadi "tanpa foto" tidak ditandai).
 */
function infoFoto(jadwal, status) {
  if (!status) return null;
  const jam = jamWIB(status.waktu_upload);
  if (status.diunggah_oleh && status.diunggah_oleh !== jadwal.nomor_rumah) {
    return { ikon: "fa-people-arrows", warna: "text-amber-700", lencana: "bg-amber-100 text-amber-800",
      teks: `Dikunci Rumah ${status.diunggah_oleh} (pengganti) · ${jam}` };
  }
  return { ikon: "fa-lock", warna: "text-emerald-700", lencana: "bg-emerald-100 text-emerald-800",
    teks: `Ada foto bukti · ${jam}` };
}

/**
 * Kartu "Piket Kunci Gerbang Hari Ini" tepat di bawah sambutan. Isinya
 * selalu dihitung dari jadwal_piket tanggal hari ini (WIB) + status foto,
 * jadi tidak perlu diketik pengurus.
 */
async function muatPiketHariIni() {
  const hariIni = todayWIB();
  const [{ data: piket }, { data: status }] = await Promise.all([
    sb.from("jadwal_piket").select("nomor_rumah, nama_warga").eq("tanggal", hariIni).maybeSingle(),
    FOTO_AKTIF ? sb.rpc("status_piket", { p_dari: hariIni, p_sampai: hariIni }) : Promise.resolve({ data: [] }),
  ]);
  const wadah = document.getElementById("pengumuman-piket");

  const judul = `<p class="text-sm font-semibold uppercase tracking-wide text-brand-700"><i class="fa-solid fa-key mr-1.5"></i>Piket Kunci Gerbang Hari Ini</p>`;
  if (!piket) {
    wadah.innerHTML = `
      <article class="h-full bg-white rounded-2xl border border-stone-200 p-5">
        ${judul}
        <p class="text-stone-600 mt-3">Belum ada jadwal piket untuk hari ini.</p>
      </article>`;
    return;
  }

  const milik = rumahSaya() === piket.nomor_rumah;
  const foto = infoFoto(piket, status?.[0]);
  wadah.innerHTML = `
    <article class="h-full rounded-2xl border-2 p-5 flex flex-col ${milik ? "border-amber-400 bg-amber-50" : "border-brand-300 bg-white"}">
      ${judul}
      ${milik ? `<p class="mt-3 rounded-xl bg-amber-200/70 text-amber-950 font-bold px-3 py-2"><i class="fa-solid fa-bell mr-1.5"></i>Hari ini giliran rumah Anda!</p>` : ""}
      <p class="mt-3 text-3xl font-extrabold text-brand-900 leading-tight">Rumah ${escapeHtml(piket.nomor_rumah)}</p>
      <p class="text-lg text-stone-700">${escapeHtml(piket.nama_warga)}</p>
      <p class="mt-2 text-stone-700"><i class="fa-solid fa-lock text-stone-500 mr-1.5"></i>Gerbang dikunci pukul <b>${escapeHtml(CFG.JAM_TUTUP)} WIB</b></p>
      ${FOTO_AKTIF ? `
      <div class="mt-auto">
        ${foto
          ? `<p class="mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium ${foto.lencana}"><i class="fa-solid ${foto.ikon}"></i>${escapeHtml(foto.teks)}</p>`
          : `<div class="mt-4 pt-4 border-t ${milik ? "border-amber-200" : "border-stone-100"} flex flex-col sm:flex-row sm:items-center gap-3">
               <p class="text-sm text-stone-600 sm:flex-1">Foto bukti boleh diunggah, tidak wajib.</p>
               <a href="upload.html" class="inline-flex justify-center items-center gap-2 px-4 py-3 rounded-xl border border-brand-300 bg-white text-brand-700 font-semibold hover:bg-brand-50"><i class="fa-solid fa-camera"></i>Upload Foto (opsional)</a>
             </div>`}
      </div>` : ""}
    </article>`;
}

/* ---------------------------------------------------------------------
 * 5. UANG KAS (rekap dihitung otomatis di JavaScript)
 * ------------------------------------------------------------------- */
let kasWarga = [];     // [{nomor_rumah, nama, aktif}] dari RPC publik
let bulanIuranHp = null; // bulan di tampilan per bulan (HP/tablet); null = bawaan
let kasTransaksi = []; // semua baris uang_kas

async function muatKas() {
  // Semua transaksi (paging agar tidak terpotong 1000 baris) + daftar warga untuk kolom Nama
  const [{ data: semua, error }, { data: warga }] = await Promise.all([
    ambilSemua(() => sb.from("uang_kas").select("*").order("id")),
    sb.rpc("daftar_warga_publik"),
  ]);
  if (error) {
    const pesan = `Gagal memuat kas: ${escapeHtml(error.message)}`;
    document.getElementById("tabel-kas").innerHTML =
      `<tr><td colspan="4" class="px-5 py-6 text-center text-rose-600">${pesan}</td></tr>`;
    document.getElementById("matriks-iuran").innerHTML = `<p class="px-5 py-6 text-sm text-rose-600">${pesan}</p>`;
    document.getElementById("iuran-saya").innerHTML = `<p class="text-sm text-rose-600">${pesan}</p>`;
    return;
  }
  kasTransaksi = semua;
  kasWarga = warga || [];

  // Ringkasan sepanjang waktu (saldo kas bersifat kumulatif)
  const { masuk, keluar, saldo } = hitungRingkasanKas(semua);
  document.getElementById("kas-masuk").textContent = formatRupiah(masuk);
  document.getElementById("kas-keluar").textContent = formatRupiah(keluar);
  document.getElementById("kas-saldo").textContent = formatRupiah(saldo);

  isiPilihanTahun("kas-tahun", semua);
  renderBukuKas();

  // Riwayat terkini: 20 transaksi terbaru
  const riwayat = [...semua]
    .sort((a, b) => (a.tanggal === b.tanggal ? b.id - a.id : a.tanggal < b.tanggal ? 1 : -1))
    .slice(0, 20);

  const tbody = document.getElementById("tabel-kas");
  if (!riwayat?.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="px-5 py-6 text-center text-stone-500">Belum ada transaksi.</td></tr>`;
    return;
  }
  tbody.innerHTML = riwayat.map((r) => {
    const masukTx = r.tipe === "masuk";
    return `
      <tr class="hover:bg-stone-50">
        <td class="px-4 sm:px-5 py-3 whitespace-nowrap text-stone-600">${formatTanggal(r.tanggal, { day: "numeric", month: "short", year: "numeric" })}</td>
        <td class="px-4 sm:px-5 py-3 font-semibold text-brand-800">${r.nomor_rumah ? escapeHtml(r.nomor_rumah) : `<span class="text-stone-400">—</span>`}</td>
        <td class="px-4 sm:px-5 py-3">${escapeHtml(r.keterangan)}</td>
        <td class="px-4 sm:px-5 py-3 text-right font-semibold whitespace-nowrap ${masukTx ? "text-emerald-700" : "text-rose-700"}">
          ${masukTx ? "+" : "−"} ${formatRupiah(r.jumlah)}
        </td>
      </tr>`;
  }).join("");
}

/** Gambar kartu iuran rumah sendiri, tabel iuran & pengeluaran untuk tahun yang dipilih */
function renderBukuKas() {
  const tahun = Number(document.getElementById("kas-tahun").value) || Number(todayWIB().slice(0, 4));
  document.querySelectorAll(".label-tahun").forEach((el) => (el.textContent = tahun));
  document.querySelectorAll(".label-iuran").forEach((el) => (el.textContent = formatRupiah(CFG.IURAN_BULANAN || 25000)));
  renderIuranSaya(tahun);
  // Tanpa geser ke samping: tabel 12 bulan di layar lebar, per bulan di HP/tablet
  bulanIuranHp ??= bulanIuranBawaan(tahun);
  document.getElementById("matriks-iuran").innerHTML = htmlTabelIuran(kasWarga, kasTransaksi, tahun, bulanIuranHp);
  document.getElementById("tabel-pengeluaran").innerHTML = htmlPengeluaran(kasTransaksi, tahun);
}

// Tombol ‹ › di tampilan per bulan (HP/tablet)
document.getElementById("matriks-iuran").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-geser-bulan]");
  if (!btn || btn.disabled) return;
  bulanIuranHp = Math.min(12, Math.max(1, bulanIuranHp + Number(btn.dataset.geserBulan)));
  renderBukuKas();
});

/**
 * Kartu "Iuran Rumah Anda": 12 bulan dengan status Lunas / Kurang / Belum,
 * supaya warga tidak perlu mencari barisnya di tabel yang digeser ke samping.
 */
function renderIuranSaya(tahun) {
  const wadah = document.getElementById("iuran-saya");
  const rumah = rumahSaya();
  if (!rumah) {
    wadah.innerHTML = `
      <h3 class="font-semibold text-lg"><i class="fa-solid fa-house text-brand-600 mr-2"></i>Iuran Rumah Anda</h3>
      <p class="text-stone-600 mt-1">Isi nomor rumah untuk melihat bulan yang sudah dan belum dibayar.</p>
      <button data-buka-modal-rumah class="mt-3 px-5 py-3 rounded-xl bg-brand-700 text-white font-semibold hover:bg-brand-800"><i class="fa-solid fa-house mr-2"></i>Isi Nomor Rumah</button>`;
    return;
  }

  const iuran = CFG.IURAN_BULANAN || 25000;
  const nama = kasWarga.find((w) => w.nomor_rumah === rumah)?.nama;
  const perBulan = Array(13).fill(0);
  for (const r of kasTransaksi) {
    if (r.nomor_rumah !== rumah) continue;
    const b = bulanIuran(r, tahun);
    if (b) perBulan[b] += Number(r.jumlah);
  }
  const [thIni, blnIni] = todayWIB().split("-").map(Number);
  const jatuhTempo = tahun < thIni ? 12 : tahun === thIni ? blnIni : 0; // jumlah bulan yang sudah berjalan

  let lunas = 0, totalBayar = 0;
  const sel = NAMA_BULAN.map((namaBln, i) => {
    const b = i + 1;
    const v = perBulan[b];
    totalBayar += v;
    let gaya, isi;
    if (v >= iuran) {
      if (b <= jatuhTempo) lunas++;
      gaya = "bg-emerald-50 border-emerald-200 text-emerald-800";
      isi = `<i class="fa-solid fa-circle-check mr-1"></i>Lunas`;
    } else if (v > 0) {
      gaya = "bg-amber-50 border-amber-300 text-amber-900";
      isi = `Kurang<br>${formatRupiah(iuran - v)}`;
    } else if (b <= jatuhTempo) {
      gaya = "bg-rose-50 border-rose-200 text-rose-800";
      isi = `<i class="fa-solid fa-circle-xmark mr-1"></i>Belum`;
    } else {
      gaya = "bg-stone-50 border-stone-200 text-stone-500";
      isi = "—";
    }
    return `
      <div class="rounded-xl border ${gaya} px-1 py-2 text-center">
        <p class="text-sm font-semibold text-stone-700">${namaBln.slice(0, 3)}</p>
        <p class="text-sm font-semibold mt-0.5 leading-tight">${isi}</p>
      </div>`;
  }).join("");

  wadah.innerHTML = `
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 class="font-bold text-lg"><i class="fa-solid fa-house text-brand-600 mr-2"></i>Iuran Rumah ${escapeHtml(rumah)}${nama ? ` · ${escapeHtml(nama)}` : ""}</h3>
      <span class="text-sm text-stone-600">Tahun ${tahun} · ${formatRupiah(iuran)}/bulan</span>
    </div>
    ${jatuhTempo ? `<p class="mt-2 text-stone-700">Sudah lunas <b>${lunas} dari ${jatuhTempo} bulan</b>${
      tahun === thIni ? ` (sampai ${NAMA_BULAN[blnIni - 1]})` : ""}. Total dibayar: <b>${formatRupiah(totalBayar)}</b></p>` : ""}
    <div class="mt-3 grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2">${sel}</div>`;
}

document.getElementById("kas-tahun").addEventListener("change", () => {
  bulanIuranHp = null; // tahun baru → kembali ke bulan bawaan tahun itu
  renderBukuKas();
});

/* ---------------------------------------------------------------------
 * REALTIME: dengarkan perubahan tabel & muat ulang bagian terkait
 * (tabel harus terdaftar di publication supabase_realtime — lihat schema.sql)
 * ------------------------------------------------------------------- */
function langgananRealtime() {
  sb.channel("portal-warga")
    .on("postgres_changes", { event: "*", schema: "public", table: "tabel_pengumuman" }, muatPengumuman)
    .on("postgres_changes", { event: "*", schema: "public", table: "jadwal_piket" }, muatJadwal)
    .on("postgres_changes", { event: "*", schema: "public", table: "uang_kas" }, muatKas)
    .subscribe();
}

/* ---------------------------------------------------------------------
 * 3. PENGINGAT / WEB PUSH (OneSignal Web SDK v16)
 *
 * Alur: nomor rumah tersimpan (popup) → "Aktifkan Pengingat" → izin browser
 * "Izinkan" → tag nomor_rumah dipasang otomatis. Bila satu rumah memakai
 * 2+ HP, setiap HP memasang tag dengan nilai yang SAMA, sehingga filter
 * tag nomor_rumah=87 menjangkau semua HP rumah tersebut.
 *
 * Bila NOTIF_AKTIF = false (config.js): kartu pengingat & langkah
 * "Aktifkan pengingat?" di popup disembunyikan, dan SDK tidak dimuat sama sekali.
 * ------------------------------------------------------------------- */
window.OneSignalDeferred = window.OneSignalDeferred || [];

// Path dasar situs. Di GitHub Pages project site: "/nama-repo/"
const BASE_PATH = location.pathname.replace(/[^/]*$/, "");

if (NOTIF_AKTIF) {
  const sdk = document.createElement("script");
  sdk.src = "https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js";
  sdk.defer = true;
  document.head.appendChild(sdk);
}

if (NOTIF_AKTIF) OneSignalDeferred.push(async (OneSignal) => {
  try {
    await OneSignal.init({
      appId: CFG.ONESIGNAL_APP_ID,
      // Service worker berada di root repo; path & scope disesuaikan agar
      // berjalan baik di user.github.io/nama-repo/ maupun domain sendiri.
      serviceWorkerPath: BASE_PATH.replace(/^\//, "") + "OneSignalSDKWorker.js",
      serviceWorkerParam: { scope: BASE_PATH },
      allowLocalhostAsSecureOrigin: true, // untuk uji coba di localhost
    });
    window._oneSignalSiap = true;

    // Bila izin berubah (mis. user klik Izinkan dari prompt browser)
    OneSignal.Notifications.addEventListener("permissionChange", () => {
      pasangTagRumah();
      perbaruiKartuNotif();
    });
    pasangTagRumah();
  } catch (e) {
    console.error("OneSignal init gagal:", e);
    window._oneSignalGalat = true;
  }
  perbaruiKartuNotif();
});

const PESAN_NOTIF_GALAT = "Pengingat sedang bermasalah. Silakan hubungi pengurus.";

/** Pesan pengganti tombol (teks tetap buatan kode, bukan data pengguna) */
function pesanNotif(html) {
  document.getElementById("notif-tidak-didukung").innerHTML = html;
  ["notif-isi-rumah", "notif-langkah-izin", "notif-terdaftar"].forEach((id) => tampil(id, false));
  tampil("notif-tidak-didukung", true);
}

function pesanTidakDidukung() {
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
    return `<p class="font-semibold">Di iPhone, pengingat hanya bisa aktif jika portal dibuka dari Layar Utama:</p>
      <ol class="list-decimal ml-5 mt-1 space-y-0.5">
        <li>Buka portal ini di <b>Safari</b></li>
        <li>Ketuk tombol <b>Bagikan</b> <i class="fa-solid fa-arrow-up-from-bracket"></i></li>
        <li>Pilih <b>"Tambah ke Layar Utama"</b></li>
        <li>Buka portal dari ikon baru di layar utama, lalu aktifkan pengingat</li>
      </ol>`;
  }
  return "Browser ini tidak mendukung pengingat. Silakan buka portal dengan <b>Google Chrome</b>.";
}

/** Tentukan isi kartu pengingat berdasarkan nomor rumah & izin browser */
function perbaruiKartuNotif() {
  if (!NOTIF_AKTIF) return;
  const rumah = rumahSaya();
  const tampilkan = (id) => ["notif-isi-rumah", "notif-langkah-izin", "notif-terdaftar", "notif-tidak-didukung"]
    .forEach((x) => tampil(x, x === id));
  document.getElementById("label-rumah-terdaftar").textContent = rumah;
  tampil("notif-catatan-rumah", !!rumah);

  if (!rumah) return tampilkan("notif-isi-rumah");
  if (window._oneSignalGalat) return pesanNotif(PESAN_NOTIF_GALAT);
  if (!window._oneSignalSiap) return tampilkan("notif-langkah-izin"); // SDK masih dimuat

  OneSignalDeferred.push((OneSignal) => {
    if (!OneSignal.Notifications.isPushSupported()) return pesanNotif(pesanTidakDidukung());
    if (Notification.permission === "denied") {
      return pesanNotif(`<p class="font-semibold">Pengingat diblokir di browser ini.</p>
        <p class="mt-1">Cara membuka: ketuk ikon <i class="fa-solid fa-lock"></i> di samping alamat situs → <b>Izin</b> → <b>Notifikasi</b> → <b>Izinkan</b>, lalu muat ulang halaman.</p>`);
    }
    tampilkan(OneSignal.Notifications.permission ? "notif-terdaftar" : "notif-langkah-izin");
  });
}

/** Bisakah dialog izin browser dimunculkan sekarang? (untuk langkah 3 popup) */
function bisaMintaIzinNotif() {
  return NOTIF_AKTIF
    && !!window._oneSignalSiap
    && window.OneSignal?.Notifications?.isPushSupported?.()
    && typeof Notification !== "undefined"
    && Notification.permission === "default";
}

/**
 * Pasang tag nomor_rumah pada perangkat ini (hanya bila izin sudah diberikan).
 * Catatan versi SDK: di SDK v15 namanya OneSignal.sendTag("nomor_rumah", x);
 * di SDK v16 (yang dipakai di sini) padanannya OneSignal.User.addTag(...).
 */
function pasangTagRumah() {
  const rumah = rumahSaya();
  if (!NOTIF_AKTIF || !rumah || !window._oneSignalSiap) return;
  OneSignalDeferred.push(async (OneSignal) => {
    if (!OneSignal.Notifications.permission) return;
    if (typeof OneSignal.User?.addTag === "function") {
      OneSignal.User.addTag("nomor_rumah", rumah);   // v16
    } else {
      await OneSignal.sendTag("nomor_rumah", rumah); // v15 (fallback)
    }
  });
}

/** Minta izin notifikasi; setelah = fungsi opsional yang dijalankan sesudahnya */
function aktifkanNotif(setelah) {
  if (!window._oneSignalSiap) {
    toast(window._oneSignalGalat ? PESAN_NOTIF_GALAT : "Layanan pengingat masih dimuat, coba sesaat lagi.", "info");
    return;
  }
  OneSignalDeferred.push(async (OneSignal) => {
    await OneSignal.Notifications.requestPermission(); // memunculkan dialog "Izinkan"
    pasangTagRumah();
    perbaruiKartuNotif();
    if (OneSignal.Notifications.permission) toast(`Pengingat aktif untuk Rumah ${rumahSaya()}.`, "sukses");
    setelah?.();
  });
}

document.getElementById("btn-aktifkan-notif").addEventListener("click", () => aktifkanNotif());

/* ---------------------------------------------------------------------
 * INISIALISASI
 * ------------------------------------------------------------------- */
document.getElementById("btn-bulan-sebelum").addEventListener("click", () => {
  bulanTampil = geserBulan(bulanTampil, -1);
  muatJadwal();
});
document.getElementById("btn-bulan-sesudah").addEventListener("click", () => {
  bulanTampil = geserBulan(bulanTampil, 1);
  muatJadwal();
});
document.getElementById("btn-bulan-ini").addEventListener("click", () => {
  bulanTampil = todayWIB().slice(0, 7);
  muatJadwal();
});
document.getElementById("btn-jadwal-lengkap").addEventListener("click", () => {
  jadwalLengkapHp = !jadwalLengkapHp;
  muatJadwal();
});

// Kartu pengingat: tampil di samping kartu piket bila fitur aktif;
// bila tidak, kartu piket hari ini memakai lebar penuh.
if (NOTIF_AKTIF) {
  tampil("notifikasi", true);
} else {
  document.getElementById("grid-piket")?.classList.remove("lg:grid-cols-5");
  document.getElementById("pengumuman-piket")?.classList.remove("lg:col-span-3");
}

// Menu & keterangan foto gerbang: hanya bila fitur foto aktif
if (FOTO_AKTIF) {
  document.querySelectorAll("[data-fitur-foto]").forEach((el) => el.classList.remove("hidden"));
  document.getElementById("nav-bawah")?.classList.replace("grid-cols-3", "grid-cols-4");
}

// Tabel iuran semua warga: terbuka di layar lebar, dilipat di HP
if (window.matchMedia("(min-width: 640px)").matches) document.getElementById("detail-matriks").open = true;

isiInfoStatis();
perbaruiTampilanRumah(); // ikut memanggil muatJadwal()
// Muat ulang pengumuman piket saat tanggal berganti (halaman dibiarkan terbuka lewat tengah malam)
let tanggalTampil = todayWIB();
setInterval(() => {
  if (todayWIB() !== tanggalTampil) {
    tanggalTampil = todayWIB();
    isiInfoStatis();
    muatJadwal(); // ikut memanggil muatPiketHariIni()
  }
}, 60 * 1000);
muatPengumuman();
muatKas();
langgananRealtime();

// Popup nomor rumah saat pertama kali membuka portal (kecuali dilewati di sesi ini)
let sudahLewati = false;
try { sudahLewati = sessionStorage.getItem(KUNCI_LEWATI_RUMAH) === "1"; } catch { /* abaikan */ }
if (!rumahSaya() && !sudahLewati) bukaModalRumah();
