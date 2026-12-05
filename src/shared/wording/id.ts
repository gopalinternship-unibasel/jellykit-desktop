import type { LanguageWording } from './types';

/**
 * The desktop wording of the site's Indonesian pages. The site says Anda; so does the app.
 * Terms: the app is "aplikasi ini" or Jellykit Desktop, the computer is "komputer Anda" or
 * "komputer ini", and the saved copy is "pustaka offline". Where the site says "tanpa koneksi"
 * for offline use, so does the app; the site's own heading "Bisa offline" stays.
 */
export const id: LanguageWording = {
  code: 'id',
  triggers: [
    'browser',
    'perangkat',
    'tab ini',
    'atau tab',
    'iPhone',
    '⌘',
    'Jellykit (',
    'kunjungan pertama',
    'Setelah dimuat',
    'Ketuk',
    'melacak',
    'ke halaman',
    'alat online',
    'tanpa instal.',
  ],
  phrases: [
    // ---- the home page and the interface strings -----------------------------------------
    // The line under the headline: the app itself is installed, the tools need nothing more.
    ['Tanpa daftar, tanpa instal.', 'Tanpa daftar, tanpa perlu menginstal apa pun lagi.'],
    ['Jellykit · berjalan di browser Anda', 'Jellykit · berjalan di komputer Anda'],
    ['Semua diproses langsung di browser Anda', 'Semua diproses langsung di komputer Anda'],
    // The piece after the one above, which already names the computer.
    [', file Anda tidak pernah meninggalkan perangkat ini.', ', dan file Anda tidak pernah meninggalkannya.'],
    ['Tidak ada yang meninggalkan perangkat ini', 'Tidak ada yang meninggalkan komputer ini'],
    ['Tidak ada yang meninggalkan perangkat Anda', 'Tidak ada yang meninggalkan komputer Anda'],
    // Recent files and favourites.
    ['yang disimpan, di browser ini.', 'yang disimpan, di komputer ini.'],
    ['Ketuk bintang di alat mana pun', 'Klik bintang di alat mana pun'],
    ['Favorit disimpan di browser ini.', 'Favorit disimpan di komputer ini.'],
    // The app counts page views for the site unless that is switched off in its settings.
    ['Dipilih manual, kami tidak melacak pemakaian.', 'Dipilih manual.'],
    ['Hanya dibaca tab ini', 'Hanya dibaca aplikasi ini'],
    ['File dibaca oleh tab ini dan diproses dengan API browser.', 'File dibaca oleh aplikasi ini dan diproses di komputer Anda.'],
    ['Setelah dimuat, alat tetap berjalan tanpa koneksi.', 'Setelah pustaka offline diunduh, alat berjalan tanpa koneksi.'],
    // Keys: the Mac key first on the site; on Windows and Linux Ctrl alone.
    // "⌘V / Ctrl+V" is left to the English rules, which change it on Windows and Linux: every
    // language writes it alike, so a phrase for it here would land on all of them.
    ['cari semuanya dengan ⌘K', { win32: 'cari semuanya dengan Ctrl+K', darwin: null, linux: 'cari semuanya dengan Ctrl+K' }],
    // Not shown in the app: the home page's title and description.
    ['alat online gratis', 'alat gratis'],
    // Here the computer is named just before, so it is not named twice.
    [
      'yang berjalan di browser Anda. Gratis, tanpa daftar, dan file tidak pernah meninggalkan perangkat.',
      'yang berjalan di komputer Anda, dan file tidak pernah meninggalkannya. Gratis, tanpa daftar.',
    ],
    // Not shown in the app: the category pages' descriptions.
    ['semuanya berjalan di browser Anda', 'semuanya berjalan di komputer Anda'],

    // ---- what every tool page says ---------------------------------------------------------
    ['File tidak pernah meninggalkan perangkat Anda', 'File tidak pernah meninggalkan komputer Anda'],
    ['Bisa offline setelah kunjungan pertama', 'Bisa dipakai tanpa koneksi setelah pustaka offline diunduh'],
    ['memori perangkat Anda', 'memori komputer Anda'],
    ['Apakah bisa di iPhone, Android, Mac, dan Windows?', 'Apakah ada lagi yang perlu diinstal?'],
    [
      'Bisa. Berjalan di browser modern apa pun seperti Chrome, Safari, Edge, atau Firefox, tanpa perlu menginstal apa pun.',
      'Tidak. Alat ini berjalan di Jellykit Desktop pada komputer ini, tanpa perlu menginstal apa pun lagi.',
    ],
    ['berjalan sepenuhnya di browser perangkat Anda', 'berjalan sepenuhnya di komputer Anda'],
    ['Setelah kunjungan pertama, alat ini bahkan bisa dipakai offline.', 'Setelah pustaka offline diunduh, alat ini bahkan bisa dipakai tanpa koneksi.'],
    ['gratis dan berjalan di browser Anda:', 'gratis dan berjalan di aplikasi ini:'],
    ['diproses di perangkat Anda', 'diproses di komputer Anda'],
    ['ke halaman, atau klik untuk memilih', 'ke jendela, atau klik untuk memilih'],
    ['di Jellykit ({url})', 'di Jellykit Desktop'],
    ['dibuka langsung dari perangkat Anda', 'dibuka langsung dari komputer Anda'],
    // Descriptions for search engines (not shown in the window), worded like the rest.
    ['Gratis, tanpa daftar, berjalan di browser Anda:', 'Gratis, tanpa daftar, berjalan di komputer Anda:'],
    // Here the computer is named just before, so it is not named twice.
    [
      'Gratis, tanpa daftar, berjalan di browser Anda: file Anda tidak pernah meninggalkan perangkat.',
      'Gratis, tanpa daftar, berjalan di komputer Anda: file Anda tidak pernah meninggalkannya.',
    ],

    // ---- the HTTP Client, the one tool that sends what is entered to a server ---------------
    ['request GET, POST, PUT, PATCH, dan DELETE dari browser', 'request GET, POST, PUT, PATCH, dan DELETE dari komputer Anda'],
    [
      'Klien HTTP dari Jellykit gratis dan berjalan di browser Anda: apa pun yang Anda masukkan tidak dikirim ke server.',
      'Klien HTTP dari Jellykit gratis dan berjalan di aplikasi ini: apa yang Anda masukkan hanya dikirim ke alamat yang Anda tentukan.',
    ],
    [
      'Tidak. Klien HTTP berjalan sepenuhnya di browser perangkat Anda, jadi data Anda tidak pernah dikirim. Setelah kunjungan pertama, alat ini bahkan bisa dipakai offline.',
      'Hanya ke alamat yang Anda masukkan. Klien HTTP mengirim setiap request langsung dari komputer ini.',
    ],
    // Its description for search engines.
    [
      'request GET, POST, PUT, PATCH, dan DELETE dari browser. Gratis, tanpa daftar, berjalan di browser Anda: tidak ada yang dikirim ke server.',
      'request GET, POST, PUT, PATCH, dan DELETE dari komputer Anda. Gratis, tanpa daftar, berjalan di aplikasi ini dan mengirim request Anda hanya ke alamat yang Anda masukkan.',
    ],

    // ---- single tools ------------------------------------------------------------------------
    ['sebagai PDF lewat browser', 'sebagai PDF lewat dialog cetak'],
    // The engine of the app is fixed: it encodes WebM, MP4 and WebP.
    [' (jika browser mendukung)', ''],
    [', sesuai dukungan browser', ''],
    // The Browser Info tool reports on the engine the app is built on.
    ['kemampuan browser ini', 'kemampuan engine browser bawaan'],
    // The app records no tab, and the sound of the whole system on Windows only.
    [
      'Rekam layar, jendela, atau tab dengan mikrofon dan audio sistem',
      {
        win32: 'Rekam layar atau jendela dengan mikrofon dan audio sistem',
        darwin: 'Rekam layar atau jendela dengan audio mikrofon',
        linux: 'Rekam layar atau jendela dengan audio mikrofon',
      },
    ],
  ],
  headline: { site: ['Langsung di ', 'browser.'], desktop: ['Langsung di ', 'desktop.'] },
  titleExtras: [' – gratis online, tanpa upload', ' – gratis online, tanpa daftar'],
};
