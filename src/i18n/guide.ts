import type { Locale } from ".";

type GuideSection = {
  title: string;
  paragraphs: string[];
  points: { lead: string; text: string }[];
  after: string[];
};
type SetupStepText = { title: string; text: string; action: string };

export type Guide = {
  title: string;
  description: string;
  onThisPage: string;
  gettingStarted: {
    title: string;
    intro: string;
    steps: Record<"settings" | "account" | "categories" | "assign" | "transaction", SetupStepText>;
    showAgain: string;
    outro: string;
    importLink: string;
  };
  envelopes: GuideSection;
  cycles: GuideSection;
  available: GuideSection;
  leftovers: GuideSection;
  transactions: GuideSection;
  forecast: GuideSection;
  utang: GuideSection;
  backups: GuideSection;
  glossary: {
    title: string;
    intro: string;
    terms: Record<"envelope" | "assigned" | "availableToBudget" | "payCycle" | "onBudget" | "rollover" | "fundingGoal"
      | "cleared" | "reconcile" | "payee" | "transfer" | "split" | "utang" | "minorUnits", { term: string; definition: string }>;
  };
};

const en: Guide = {
  title: "Guide",
  description: "How Saku works, from your first paycheck to your next payday. Written for people new to envelope budgeting.",
  onThisPage: "On this page",
  gettingStarted: {
    title: "Getting started",
    intro: "A new budget takes five short steps. The setup checklist on the Budget page tracks them for you, and you can do them in order here too.",
    steps: {
      settings: { title: "Check your pay cycle and currency", text: "Choose your payday, time zone, holiday calendar, and currency. Saku starts with the 25th, Asia/Tokyo, and whole yen, so most people need to change something. Set decimal places before you enter any money, because they lock afterwards.", action: "Open settings" },
      account: { title: "Add your accounts", text: "Add the bank accounts, wallets, and cash you use, each with its current balance as the opening balance. Accounts you budget from are \"on budget\". Savings you want to keep separate can be \"off budget\".", action: "Add accounts" },
      categories: { title: "Create categories", text: "Make a group such as \"Living\" and add a category for each thing you spend on, like Rent, Food, or Transport. Each category becomes an envelope.", action: "Open the budget" },
      assign: { title: "Give your money a job", text: "On the Budget page, assign money to your envelopes until Available to budget reaches zero. Rent and bills first, then everything else.", action: "Assign money" },
      transaction: { title: "Record a transaction", text: "Add what you spend or receive. Each expense reduces its envelope, so you can always see what is left. Press N for a quick add.", action: "Open transactions" },
    },
    showAgain: "Show setup checklist again",
    outro: "Already budgeting in Actual Budget? Set your payday and decimal places in Settings first, then import your accounts, categories, and history instead of starting from scratch. If you already imported, change your payday with Apply payday to → All cycles.",
    importLink: "Import from Actual Budget",
  },
  envelopes: {
    title: "How envelope budgeting works",
    paragraphs: [
      "Think of your money as cash divided into labeled envelopes: Rent, Food, Transport, Fun. You can only spend what is in the envelope. When it is empty, you either wait, move money in from another envelope, or accept that you overspent.",
      "In Saku, the money itself stays in your accounts. Envelopes are a plan for it. Assigning money to a category does not move it anywhere. It just reserves it.",
      "The golden rule is to give every unit of money a job before you spend it. Then a surprise bill does not wreck your month, because you already set aside money for irregular costs.",
    ],
    points: [
      { lead: "Budgeted", text: "the amount you assigned to a category in this pay cycle." },
      { lead: "Activity", text: "what you spent or received in that category. Select the amount to see each transaction." },
      { lead: "Balance", text: "what is left in the envelope: leftover from before, plus what you assigned, plus activity." },
      { lead: "Funding goals", text: "optional targets, such as a fixed amount each cycle, a total by a date (which can repeat every year for annual bills like subscriptions), or a cap. Saku shows a suggested amount, and Budget shortcuts can apply those suggestions or copy last cycle's assignments." },
    ],
    after: [],
  },
  cycles: {
    title: "Pay cycles",
    paragraphs: [
      "Many budgets are organized by calendar month, but your money is organized by payday. A pay cycle runs from one payday to the day before the next one. Every assignment, leftover, and report in Saku belongs to a pay cycle, so \"this month's money\" always means \"the money from this paycheck until the next\".",
      "If your payday is the 25th, one cycle runs from the 25th to the 24th of the next month. If you choose a day a short month does not have, such as the 31st, Saku uses the month's last day.",
      "Paydays often move. Saku applies your weekend rule first (keep the date, or move to the previous Friday or next Monday), then your holiday rule (keep it, or move to the previous or next business day). Choose the Japan or Indonesia holiday calendar, or add your own closing days in Settings.",
      "When you change your payday, Saku updates the current cycle's end and the cycles after it. Choose \"All cycles, including past cycles\" only if you want to rebuild history too.",
      "Saku supports one payday per month. If you are paid twice a month, pick the payday that matters most and record the other paycheck as income inside the cycle.",
    ],
    points: [],
    after: [
      "Calendar-month views exist on the Budget page, but they are read-only comparisons built from your cycle data. You assign money in pay cycles.",
    ],
  },
  available: {
    title: "Available to budget",
    paragraphs: [
      "Available to budget is the money in your on-budget accounts that no envelope has claimed yet. It is the balance of your on-budget accounts at the end of the period, minus what is sitting in your envelopes.",
      "When a paycheck arrives, this number goes up. As you assign money to categories, it goes down. The goal is to bring it to zero, meaning every unit has a job.",
    ],
    points: [
      { lead: "Positive", text: "you have unassigned money. Assign it to categories." },
      { lead: "Zero", text: "everything is assigned." },
      { lead: "Negative", text: "you assigned more than you actually have, or spent from an envelope that was empty. Take money back from another envelope until it is zero again." },
    ],
    after: [
      "Cycle and calendar views can show different values because they cover different dates. Money in off-budget accounts is not counted here.",
    ],
  },
  leftovers: {
    title: "Leftovers at payday",
    paragraphs: [
      "When a cycle ends, each envelope can have money left over, or be overspent. Every category has a rollover rule that decides what happens next. You can change it from the category's rules in the Budget table.",
    ],
    points: [
      { lead: "Carry over", text: "the balance moves into the next cycle. Savings envelopes work this way. Overspending carries over too, so you start the next cycle already in the red." },
      { lead: "Reset to zero", text: "the envelope starts empty again, and the leftover (or overspending) returns to Available to budget. Good for things like groceries, where an unspent amount can be reassigned." },
      { lead: "Sweep", text: "a positive remainder moves into another category you choose, for example leftover Food money into Savings. Overspending stays in the category." },
    ],
    after: [
      "Rule changes apply from the current pay cycle onward and do not rewrite past cycles.",
    ],
  },
  transactions: {
    title: "Transactions and reconciling",
    paragraphs: [
      "The Transactions page is your ledger. Record expenses, income, transfers between accounts, and one receipt that covers several categories: press Split next to the category, enter the amounts you know, and Saku gives the rest to the empty line. When you type a payee you have used before, Saku can fill in the category for you, and you can save payee rules in Settings.",
      "Each transaction has a status. Uncleared means you entered it but the bank has not shown it yet. Cleared means it appears at the bank. Reconciled means you have checked it against a statement.",
      "You can also import a bank statement (CSV, OFX, or QFX) one account at a time. Saku shows a preview that matches rows against existing entries, so you do not enter things twice.",
      "Some payment apps take money from a linked bank account when their own balance is too low. In Settings, Accounts, edit the app's account and choose where the rest comes from. Saku then adds that transfer whenever you record a payment the balance can't cover.",
    ],
    points: [
      { lead: "Open the account", text: "pick the account in the sidebar, then choose Reconcile." },
      { lead: "Enter the statement", text: "type the statement date and the ending balance from your bank." },
      { lead: "Tick what cleared", text: "check each transaction that appears on the statement. The difference should reach zero." },
      { lead: "Finish", text: "Saku marks those transactions as reconciled and protects them from changes that would break the reconciliation." },
    ],
    after: [],
  },
  forecast: {
    title: "Forecast",
    paragraphs: [
      "The Forecast page answers one question: will I have enough money until payday? Pick an account and Saku projects its balance to the end of the cycle.",
      "Ledger balance counts everything you have recorded. Cleared balance counts only what the bank has processed, so it is the one to compare with your banking app. Projected cycle end is where the balance lands after upcoming entries. Safe to spend is the lowest projected balance before payday, which is the amount you can spend today without ever running short.",
      "Future-dated transactions and scheduled items count toward the projection. Use planned items for one-off bills and recurring schedules for rent, subscriptions, or salary, repeating weekly, monthly, every 2 months, yearly, or each payday. A scheduled entry keeps affecting the forecast until you record it in your ledger or skip it. For bills like electricity and gas, turn on “Amount changes by month” and fill the amounts from what you paid before. Budget then shows how much to set aside each payday, so cheaper months help pay for expensive ones. The Add button next to it puts the missing amount in the envelope.",
      "The Bills page shows the same payments on a calendar, across all accounts. Tick a bill to record it, or select its name to edit it. Payments you haven't recorded by their due date stay on the list as overdue.",
      "Some bills arrive on a variable day. Give them a due window, such as the 4th to the 9th, and Saku protects your balance through the end of the window. The what-if field tests an extra expense today and tells you the date of any shortfall.",
    ],
    points: [],
    after: [],
  },
  utang: {
    title: "Utang (loans)",
    paragraphs: [
      "Utang is the Indonesian word for debt. The Loans page tracks money you lent to someone and money you borrowed, kept separate from your budget categories.",
      "Create a loan with the person, direction, amount, and optional due date. Log partial or full repayments as they happen, and Saku shows who owes what and your net position. If money moves through one of your accounts, link that account so the ledger and the loan stay in sync. Use Edit on a loan, or the pencil beside a repayment, to correct or delete it; its ledger transaction changes with it.",
      "If you keep an account for a single debt, such as a loan account at a bank or a card you are paying off, use Settings, Accounts, Track as Utang. Saku then derives the debt and its repayment history from that account's transactions, so you do not enter things twice.",
    ],
    points: [],
    after: [],
  },
  backups: {
    title: "Backups and moving your data",
    paragraphs: [
      "Saku keeps your whole budget in one SQLite file called budget.db. In the Windows desktop app that file lives in %AppData%\\saku-desktop. A self-hosted copy keeps it wherever you set it up, ./data/budget.db by default.",
      "To make a backup, open Settings, then Backup and restore, and choose Download Saku backup. This saves a portable JSON file with your history and settings. Store it somewhere private, because it contains your financial data. Make one before updating or reinstalling, and every so often afterwards.",
      "To restore or move your budget, open the same page on the new copy of Saku, choose the file, preview it, and confirm. Restoring replaces everything on that copy.",
      "Coming from Actual Budget? Use Import Actual backup in Settings. The migration guide in the project documentation explains how to verify the numbers.",
    ],
    points: [],
    after: [],
  },
  glossary: {
    title: "Glossary",
    intro: "Quick definitions of the words Saku uses.",
    terms: {
      envelope: { term: "Envelope", definition: "A category with money assigned to it. You spend from the envelope, and its balance shows what is left." },
      assigned: { term: "Assigned / Budgeted", definition: "Money you reserved for a category in a pay cycle." },
      availableToBudget: { term: "Available to budget", definition: "On-budget money not yet assigned to any envelope." },
      payCycle: { term: "Pay cycle", definition: "The stretch of time from one payday to the day before the next." },
      onBudget: { term: "On budget / off budget", definition: "On-budget accounts fund your envelopes. Off-budget accounts, such as long-term investments, are tracked but not budgeted." },
      rollover: { term: "Rollover", definition: "What happens to an envelope's leftover at payday: carry over, reset to zero, or sweep to another category." },
      fundingGoal: { term: "Funding goal", definition: "An optional target for a category that Saku uses to suggest how much to assign." },
      cleared: { term: "Cleared", definition: "A transaction that has appeared at your bank." },
      reconcile: { term: "Reconcile", definition: "Confirming that your records match a bank statement for a date and balance." },
      payee: { term: "Payee", definition: "Who you paid or who paid you." },
      transfer: { term: "Transfer", definition: "Money moved between two of your own accounts." },
      split: { term: "Split", definition: "One transaction divided across several categories." },
      utang: { term: "Utang", definition: "Money you lent or borrowed. The Loans page tracks it." },
      minorUnits: { term: "Minor units", definition: "The smallest piece of your currency, like cents. Saku stores money as exact whole numbers of these so totals never drift." },
    },
  },
};

const id: Guide = {
  title: "Panduan",
  description: "Cara kerja Saku, dari gajian pertama sampai gajian berikutnya. Simpel dan gampang diikuti.",
  onThisPage: "Di halaman ini",
  gettingStarted: {
    title: "Mulai di sini",
    intro: "Bikin budget baru cuma butuh lima langkah singkat. Checklist di halaman Budget mencatat progresmu, atau kamu bisa ikuti urutannya di sini.",
    steps: {
      settings: { title: "Cek siklus gajian & mata uang", text: "Pilih tanggal gajian, zona waktu, kalender libur, dan mata uangmu. Default Saku itu tanggal 25, Asia/Tokyo, dan yen tanpa desimal. Atur jumlah desimal sebelum input uang, karena setelah itu nggak bisa diubah.", action: "Buka pengaturan" },
      account: { title: "Tambah akunmu", text: "Masukkan rekening bank, e-wallet, dan uang tunai yang kamu pakai beserta saldo awalnya. Akun yang dipakai buat budget sehari-hari statusnya \"dalam budget\". Tabungan terpisah bisa dibuat \"di luar budget\".", action: "Tambah akun" },
      categories: { title: "Buat kategori", text: "Bikin grup seperti \"Kebutuhan\" lalu tambah kategori pengeluaran, misalnya Sewa, Makan, atau Transport. Tiap kategori jadi satu amplop.", action: "Buka budget" },
      assign: { title: "Bagi-bagi uangmu", text: "Di halaman Budget, isi tiap kategori sampai \"Belum dibagi\" jadi nol. Dahulukan sewa dan tagihan, baru sisanya.", action: "Isi budget" },
      transaction: { title: "Catat transaksi", text: "Masukkan pengeluaran atau pemasukanmu. Tiap pengeluaran langsung mengurangi sisa amplopnya. Tekan N untuk catat cepat.", action: "Buka transaksi" },
    },
    showAgain: "Tampilkan lagi checklist persiapan",
    outro: "Sudah pakai Actual Budget? Atur tanggal gajian dan desimal di Pengaturan dulu, lalu impor akun, kategori, dan riwayatmu. Kalau sudah terlanjur impor, ubah tanggal gajian dengan Terapkan ke → Semua siklus.",
    importLink: "Impor dari Actual Budget",
  },
  envelopes: {
    title: "Cara kerja budget amplop",
    paragraphs: [
      "Bayangkan uangmu dibagi ke dalam amplop: Sewa, Makan, Transport, Hiburan. Kamu cuma boleh belanja sesuai isi amplopnya. Kalau kosong, tinggal tunggu gajian, geser dari amplop lain, atau catat sebagai kelebihan belanja.",
      "Di Saku, uangnya tetap ada di akunmu. Amplop cuma rencana pemakaiannya. Mengisi kategori nggak memindahkan uang ke mana-mana, cuma menandai jatahnya.",
      "Aturan utamanya: kasih tugas ke tiap rupiah (atau yen) sebelum dibelanjakan. Jadi tagihan tahunan atau mendadak nggak bikin kaget, karena dananya sudah disisihkan.",
    ],
    points: [
      { lead: "Dianggarkan", text: "jumlah yang kamu jatahkan ke kategori di siklus gajian ini." },
      { lead: "Aktivitas", text: "total belanja atau pemasukan di kategori itu. Klik angkanya untuk lihat detail transaksi." },
      { lead: "Sisa / Saldo", text: "sisa isi amplop: sisa siklus lalu + jatah sekarang + aktivitas." },
      { lead: "Target dana", text: "target opsional, seperti jumlah tetap per siklus, target sampai tanggal tertentu (bisa diulang tiap tahun untuk langganan), atau batas maksimal. Saku kasih saran nominalnya, dan Pintasan budget bisa langsung mengisinya." },
    ],
    after: [],
  },
  cycles: {
    title: "Siklus gajian",
    paragraphs: [
      "Kebanyakan aplikasi budget pakai bulan kalender, padahal uangmu masuk per gajian. Satu siklus gajian berjalan dari hari gajian sampai sehari sebelum gajian berikutnya. Semua jatah, sisa amplop, dan laporan di Saku ikut siklus gajian.",
      "Kalau gajianmu tanggal 25, satu siklus berjalan dari tanggal 25 sampai tanggal 24 bulan berikutnya. Kalau tanggalnya nggak ada di bulan pendek (misalnya 31), Saku pakai hari terakhir bulan itu.",
      "Tanggal gajian sering geser karena libur. Saku cek aturan akhir pekan dulu (tetap, maju ke Jumat, atau mundur ke Senin), lalu aturan hari libur. Kamu bisa pilih kalender libur Jepang atau Indonesia, atau tambah tanggal libur sendiri di Pengaturan.",
      "Waktu kamu ganti tanggal gajian, Saku otomatis ubah akhir siklus sekarang dan siklus berikutnya. Pilih \"Semua siklus, termasuk siklus lalu\" kalau mau riwayat lama ikut disusun ulang.",
      "Saku pakai satu tanggal gajian per bulan. Kalau kamu gajian dua kali sebulan, pakai tanggal gajian utama dan catat gaji satunya sebagai pemasukan biasa di dalam siklus itu.",
    ],
    points: [],
    after: [
      "Tampilan bulan kalender ada di halaman Budget khusus untuk perbandingan, dan dihitung dari data siklus. Jatah tetap diatur per siklus gajian.",
    ],
  },
  available: {
    title: "Belum dibagi (Available to budget)",
    paragraphs: [
      "Ini adalah uang di akun dalam budget yang belum masuk ke amplop mana pun. Hitungannya: total saldo akun dalam budget dikurangi total isi semua amplop.",
      "Waktu gaji masuk, angkanya naik. Waktu kamu isi kategori, angkanya turun. Targetnya bikin jadi nol, artinya semua uangmu sudah punya tugas.",
    ],
    points: [
      { lead: "Positif", text: "masih ada uang yang belum dijatahkan. Bagi ke kategori." },
      { lead: "Nol", text: "semua uang sudah punya tugas." },
      { lead: "Negatif", text: "Kamu menjatahkan lebih dari uang yang ada, atau belanja melebihi isi amplop. Geser dari amplop lain sampai balik ke nol." },
    ],
    after: [
      "Tampilan siklus dan bulan kalender bisa menunjukkan angka berbeda karena cakupan tanggalnya berbeda. Uang di akun luar anggaran tidak dihitung di sini.",
    ],
  },
  leftovers: {
    title: "Sisa saat gajian",
    paragraphs: [
      "Saat siklus berakhir, tiap amplop bisa bersisa atau kelebihan belanja. Setiap kategori punya aturan rollover yang menentukan kelanjutannya. Aturan ini bisa diubah lewat pengaturan kategori di tabel Anggaran.",
    ],
    points: [
      { lead: "Bawa ke siklus berikutnya", text: "saldo pindah ke siklus berikutnya. Cocok untuk amplop tabungan. Kelebihan belanja juga ikut terbawa, jadi siklus baru dimulai dengan saldo minus." },
      { lead: "Reset ke nol", text: "amplop mulai kosong lagi, dan sisanya (atau kelebihan belanjanya) kembali ke Tersedia untuk dianggarkan. Cocok untuk belanja harian, karena yang tak terpakai bisa dialokasikan ulang." },
      { lead: "Pindahkan (sweep)", text: "sisa positif dipindahkan ke kategori lain pilihan kamu, misalnya sisa uang Makan ke Tabungan. Kelebihan belanja tetap di kategorinya." },
    ],
    after: [
      "Perubahan aturan berlaku mulai siklus gaji berjalan dan tidak mengubah siklus yang sudah lewat.",
    ],
  },
  transactions: {
    title: "Transaksi dan rekonsiliasi",
    paragraphs: [
      "Halaman Transaksi adalah buku besar kamu. Catat pengeluaran, pemasukan, transfer antarakun, dan satu struk yang mencakup beberapa kategori: tekan Bagi di sebelah kategori, isi jumlah yang kamu tahu, dan Saku memberikan sisanya ke baris yang kosong. Kalau kamu mengetik penerima yang pernah dipakai, Saku bisa mengisi kategorinya, dan aturan penerima bisa disimpan di Pengaturan.",
      "Setiap transaksi punya status. Belum cair berarti kamu sudah mencatatnya tetapi belum muncul di bank. Cair berarti sudah tampil di bank. Terekonsiliasi berarti sudah dicocokkan dengan laporan rekening.",
      "Kamu juga bisa mengimpor laporan rekening (CSV, OFX, atau QFX), satu akun sekali impor. Saku menampilkan pratinjau yang mencocokkan baris dengan catatan yang ada, supaya tidak tercatat dua kali.",
      "Beberapa aplikasi pembayaran mengambil uang dari rekening bank yang tertaut kalau saldonya kurang. Di Pengaturan, Akun, edit akun aplikasi itu lalu pilih dari mana sisanya diambil. Saku akan menambahkan transfernya setiap kali kamu mencatat pembayaran yang melebihi saldo.",
    ],
    points: [
      { lead: "Buka akunnya", text: "pilih akun di sidebar, lalu pilih Rekonsiliasi." },
      { lead: "Masukkan data laporan", text: "ketik tanggal laporan dan saldo akhir dari bank kamu." },
      { lead: "Centang yang sudah cair", text: "centang tiap transaksi yang muncul di laporan. Selisihnya harus menjadi nol." },
      { lead: "Selesai", text: "Saku menandai transaksi itu sebagai terekonsiliasi dan melindunginya dari perubahan yang akan merusak rekonsiliasi." },
    ],
    after: [],
  },
  forecast: {
    title: "Proyeksi",
    paragraphs: [
      "Halaman Proyeksi menjawab satu pertanyaan: apakah uang saya cukup sampai gajian? Pilih akun dan Saku memproyeksikan saldonya sampai akhir siklus.",
      "Saldo buku besar menghitung semua yang sudah kamu catat. Saldo cair hanya menghitung yang sudah diproses bank, jadi inilah yang dibandingkan dengan aplikasi bank kamu. Proyeksi akhir siklus adalah saldo setelah semua entri mendatang. Aman dibelanjakan adalah saldo terendah yang diproyeksikan sebelum gajian, yaitu jumlah yang bisa kamu pakai hari ini tanpa pernah kekurangan.",
      "Transaksi bertanggal masa depan dan entri terjadwal ikut dihitung. Gunakan item terencana untuk tagihan sekali bayar dan jadwal berulang untuk sewa, langganan, atau gaji, yang berulang tiap minggu, bulan, 2 bulan, tahun, atau gajian. Entri terjadwal terus memengaruhi proyeksi sampai kamu mencatatnya di buku besar atau melewatinya. Untuk tagihan seperti listrik dan gas, aktifkan “Jumlah berubah tiap bulan” lalu isi jumlahnya dari pembayaran sebelumnya. Budget lalu menampilkan berapa yang perlu disisihkan tiap gajian, sehingga bulan yang murah membantu bulan yang mahal. Tombol Tambah di sebelahnya langsung mengisi kekurangannya ke amplop.",
      "Halaman Tagihan menampilkan pembayaran yang sama di kalender, dari semua akun. Centang tagihan untuk mencatatnya, atau pilih namanya untuk mengedit. Pembayaran yang belum dicatat sampai jatuh tempo tetap ada di daftar sebagai terlambat.",
      "Sebagian tagihan datang di tanggal yang tidak pasti. Beri jendela jatuh tempo, misalnya tanggal 4 sampai 9, dan Saku menjaga saldo kamu sampai jendela itu berakhir. Kolom bagaimana-jika menguji pengeluaran tambahan hari ini dan menunjukkan tanggal terjadinya kekurangan.",
    ],
    points: [],
    after: [],
  },
  utang: {
    title: "Utang",
    paragraphs: [
      "Halaman Utang mencatat uang yang kamu pinjamkan kepada orang lain dan uang yang kamu pinjam, terpisah dari kategori anggaran.",
      "Buat catatan utang dengan nama orangnya, arah, jumlah, dan tanggal jatuh tempo (opsional). Catat pembayaran sebagian maupun lunas saat terjadi, dan Saku menampilkan siapa berutang berapa serta posisi bersih kamu. Jika uangnya lewat salah satu akun kamu, tautkan akun itu agar buku besar dan catatan utang tetap sinkron. Pakai Edit di catatan utang, atau ikon pensil di samping pembayaran, untuk memperbaiki atau menghapusnya; transaksinya ikut berubah.",
      "Jika kamu punya akun khusus untuk satu utang, seperti rekening pinjaman atau kartu yang sedang dilunasi, pakai Pengaturan, Akun, Lacak sebagai Utang. Saku lalu menurunkan utang dan riwayat pembayarannya dari transaksi akun itu, jadi tidak perlu mencatat dua kali.",
    ],
    points: [],
    after: [],
  },
  backups: {
    title: "Cadangan dan memindahkan data",
    paragraphs: [
      "Saku menyimpan seluruh anggaran kamu dalam satu berkas SQLite bernama budget.db. Di aplikasi desktop Windows, berkas itu ada di %AppData%\\saku-desktop. Salinan yang kamu host sendiri menyimpannya di tempat yang kamu atur, secara bawaan ./data/budget.db.",
      "Untuk membuat cadangan, buka Pengaturan, lalu Cadangan dan pemulihan, dan pilih Unduh cadangan Saku. Hasilnya berkas JSON portabel berisi riwayat dan pengaturan kamu. Simpan di tempat yang aman, karena isinya data keuangan pribadi. Buat cadangan sebelum memperbarui atau memasang ulang, dan sesekali setelahnya.",
      "Untuk memulihkan atau memindahkan anggaran, buka halaman yang sama di Saku yang baru, pilih berkasnya, lihat pratinjau, lalu konfirmasi. Pemulihan menggantikan seluruh isi Saku tersebut.",
      "Pindahan dari Actual Budget? Gunakan Impor dari Actual Budget di Pengaturan. Panduan migrasi di dokumentasi proyek menjelaskan cara memeriksa angkanya.",
    ],
    points: [],
    after: [],
  },
  glossary: {
    title: "Daftar istilah",
    intro: "Penjelasan singkat untuk istilah yang dipakai Saku.",
    terms: {
      envelope: { term: "Amplop", definition: "Kategori yang sudah diberi uang. Kamu berbelanja dari amplop, dan saldonya menunjukkan sisanya." },
      assigned: { term: "Dialokasikan / Dianggarkan", definition: "Uang yang kamu sisihkan untuk suatu kategori dalam satu siklus gaji." },
      availableToBudget: { term: "Tersedia untuk dianggarkan", definition: "Uang dalam anggaran yang belum masuk ke amplop mana pun." },
      payCycle: { term: "Siklus gaji", definition: "Rentang waktu dari satu gajian sampai sehari sebelum gajian berikutnya." },
      onBudget: { term: "Dalam / luar anggaran", definition: "Akun dalam anggaran mendanai amplop kamu. Akun luar anggaran, seperti investasi jangka panjang, dicatat tetapi tidak dianggarkan." },
      rollover: { term: "Rollover", definition: "Nasib sisa amplop saat gajian: dibawa ke siklus berikutnya, direset ke nol, atau dipindahkan ke kategori lain." },
      fundingGoal: { term: "Target pendanaan", definition: "Target opsional untuk kategori yang dipakai Saku untuk menyarankan jumlah alokasi." },
      cleared: { term: "Sudah masuk / Pending", definition: "Sudah masuk berarti transaksi sudah muncul di mutasi bank. Pending berarti baru dicatat dan masih menunggu diproses bank." },
      reconcile: { term: "Rekonsiliasi", definition: "Memastikan catatan kamu cocok dengan laporan rekening pada tanggal dan saldo tertentu." },
      payee: { term: "Penerima (payee)", definition: "Kepada siapa kamu membayar atau dari siapa kamu menerima." },
      transfer: { term: "Transfer", definition: "Uang yang dipindahkan antara dua akun milik kamu sendiri." },
      split: { term: "Split", definition: "Satu transaksi yang dibagi ke beberapa kategori." },
      utang: { term: "Utang", definition: "Uang yang kamu pinjamkan atau pinjam. Dicatat di halaman Utang." },
      minorUnits: { term: "Satuan terkecil", definition: "Pecahan terkecil mata uang kamu, seperti sen. Saku menyimpan uang sebagai bilangan bulat dari satuan ini agar total tidak pernah meleset." },
    },
  },
};

export const guide: Record<Locale, Guide> = { en, id };
export type GuideAnchor = "getting-started" | "envelope-budgeting" | "pay-cycles" | "available-to-budget" | "leftovers"
  | "transactions-and-reconciling" | "forecast" | "utang" | "backups" | "glossary";
