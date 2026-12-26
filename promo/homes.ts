/** The made-up households in Saku's screenshots and videos. Every name and amount is invented. */
type Bill = { title: string; day: number; categoryId: string; amount: number | number[]; every?: 2; monthly?: boolean };

export type Home = {
  settings: { currencySymbol?: string; timeZone?: string; dateFormat?: "dd/MM/yyyy"; country?: "ID" };
  salary: number;
  opening: number;
  /** Still out on loan in December. The opening balance covers it, so all the money left has an envelope. */
  lent: number;
  /** Prices end in a multiple of this. */
  step: number;
  /** [id, name, [id, name, amount each payday][]][] */
  groups: [string, string, [string, string, number][]][];
  income: [group: string, category: string, payee: string];
  /** Left empty at payday, for the video to fill. Together they are what is still to budget. */
  fillOnCamera: string[];
  accounts: { bank: string; savings: string; wallet: string; cash: string };
  rules: { categoryId: string; type: "fixed_per_cycle" | "cap_max"; amount: number; dueDay?: number }[];
  /** The first payee has no usual category, so the split scene can choose one. */
  payees: [string, string][];
  topUps: ["savings" | "wallet" | "cash", number][];
  /** Days after payday. Two payees take turns: the first on even days, the second on odd ones. */
  spending: { days: number[]; from: number; to: number; payees: [string, string?]; categoryId: string; accountId?: "wallet" | "cash" }[];
  /** Once a year, in the pay cycle that starts in this month. */
  yearly: { month: string; day: number; amount: number; payee: string; categoryId: string; notNow?: boolean }[];
  /** Finished pay cycles budget what these groups or categories really spent. The rest goes to spareTo. */
  spareTo: string;
  spareFrom: string[];
  /** An envelope that only fills in some months. The rest of the year its money goes to spareTo. */
  pauses?: { categoryId: string; months: string[] };
  /** One amount for every month, or one for each month of the year. */
  bills: Bill[];
  plans: { title: string; day: number; amount: number; categoryId: string; inDays?: boolean }[];
  loans: { lentTo: string; lentFor: string; lent: number; repaid: number; borrowedFrom: string; borrowedFor: string; borrowed: number };
};

const japan: Home = {
  settings: {}, salary: 282_000, opening: 60_000, lent: 8_000, step: 10,
  groups: [
    ["home", "Home", [["rent", "Rent", 85_000], ["electricity", "Electricity", 10_500], ["gas", "Gas", 6_000], ["water", "Water", 3_200], ["internet", "Internet & phone", 8_000]]],
    ["everyday", "Everyday", [["groceries", "Groceries", 52_000], ["household", "Household items", 9_000], ["dining", "Eating out", 16_000], ["transport", "Transport", 9_000]]],
    ["fun", "Fun", [["treats", "Fun money", 14_000], ["subscriptions", "Subscriptions", 4_300]]],
    ["future", "Future", [["emergency", "Emergency fund", 25_000], ["travel", "Travel", 30_000], ["newyear", "New Year", 10_000]]],
  ],
  income: ["Income", "Salary", "Employer"],
  fillOnCamera: ["groceries", "dining"],
  accounts: { bank: "Main bank", savings: "Savings", wallet: "E-wallet", cash: "Cash" },
  rules: [{ categoryId: "rent", type: "fixed_per_cycle", amount: 85_000, dueDay: 27 }, { categoryId: "emergency", type: "cap_max", amount: 800_000 }],
  payees: [
    ["Supermarket", "groceries"], ["Green grocer", "groceries"], ["Drugstore", "household"], ["Ramen shop", "dining"],
    ["Coffee shop", "dining"], ["Train card", "transport"], ["Bookshop", "treats"], ["Cinema", "treats"],
  ],
  topUps: [["savings", 45_000], ["wallet", 21_000], ["cash", 12_000]],
  spending: [
    { days: [2, 6, 9, 13, 16, 20, 23, 27], from: 5_000, to: 7_300, payees: ["Supermarket", "Green grocer"], categoryId: "groceries" },
    { days: [5, 18], from: 2_400, to: 4_100, payees: ["Drugstore"], categoryId: "household", accountId: "wallet" },
    { days: [3, 11, 17, 24], from: 1_800, to: 4_000, payees: ["Coffee shop", "Ramen shop"], categoryId: "dining", accountId: "cash" },
    { days: [4, 15], from: 4_000, to: 4_000, payees: ["Train card"], categoryId: "transport", accountId: "wallet" },
    { days: [8], from: 2_600, to: 4_200, payees: ["Bookshop"], categoryId: "treats", accountId: "wallet" },
    { days: [21], from: 2_400, to: 3_400, payees: ["Cinema"], categoryId: "treats", accountId: "wallet" },
  ],
  yearly: [
    { month: "02", day: 12, amount: 128_000, payee: "Washing machine", categoryId: "emergency" },
    { month: "04", day: 10, amount: 96_000, payee: "Spring trip", categoryId: "travel" },
    { month: "08", day: 14, amount: 186_000, payee: "Summer trip", categoryId: "travel" },
    { month: "12", day: 5, amount: 24_000, payee: "New Year visit", categoryId: "newyear", notNow: true },
  ],
  spareTo: "emergency", spareFrom: ["everyday", "fun"],
  bills: [
    { title: "Rent", day: 27, categoryId: "rent", amount: 85_000 },
    { title: "Electricity", day: 28, categoryId: "electricity", amount: [14_180, 13_860, 11_740, 8_630, 6_910, 7_240, 10_370, 13_120, 11_050, 7_580, 7_930, 11_890] },
    { title: "Gas", day: 5, categoryId: "gas", amount: [9_820, 9_640, 8_210, 6_580, 5_120, 4_030, 3_390, 3_010, 3_180, 4_090, 5_610, 8_040], monthly: true },
    { title: "Water", day: 10, categoryId: "water", amount: 6_240, every: 2 },
    { title: "Internet", day: 15, categoryId: "internet", amount: 4_950 },
    { title: "Phone", day: 23, categoryId: "internet", amount: 2_980 },
    { title: "Music plan", day: 18, categoryId: "subscriptions", amount: 1_080 },
    { title: "Film streaming", day: 2, categoryId: "subscriptions", amount: 1_590 },
    { title: "Cloud storage", day: 6, categoryId: "subscriptions", amount: 400 },
    { title: "Gym", day: 1, categoryId: "treats", amount: 4_400 },
  ],
  plans: [{ title: "Dentist", day: 7, inDays: true, amount: 4_500, categoryId: "emergency" }, { title: "New Year trains", day: 29, amount: 38_000, categoryId: "newyear" }],
  loans: { lentTo: "Mia", lentFor: "Concert tickets", lent: 12_000, repaid: 4_000, borrowedFrom: "Rafi", borrowedFor: "Dinner", borrowed: 5_500 },
};

/** A couple with one child in Jakarta, saving for the trip home at Lebaran. */
const indonesia: Home = {
  settings: { currencySymbol: "Rp", timeZone: "Asia/Jakarta", dateFormat: "dd/MM/yyyy", country: "ID" },
  salary: 12_000_000, opening: 3_000_000, lent: 400_000, step: 500,
  groups: [
    ["home", "Rumah", [["rent", "Kontrakan", 2_500_000], ["electricity", "Listrik", 650_000], ["water", "Air", 150_000], ["internet", "Internet & pulsa", 500_000]]],
    ["everyday", "Harian", [["groceries", "Belanja dapur", 2_400_000], ["household", "Kebutuhan rumah", 450_000], ["dining", "Makan di luar", 700_000], ["transport", "Transportasi", 700_000]]],
    ["family", "Keluarga", [["school", "Sekolah anak", 750_000], ["parents", "Kiriman orang tua", 800_000], ["treats", "Jajan & hiburan", 400_000]]],
    ["future", "Masa depan", [["emergency", "Dana darurat", 900_000], ["mudik", "Mudik Lebaran", 900_000], ["kurban", "Kurban", 200_000]]],
  ],
  income: ["Pemasukan", "Gaji", "Kantor"],
  fillOnCamera: ["groceries", "dining"],
  accounts: { bank: "Bank utama", savings: "Tabungan", wallet: "E-wallet", cash: "Tunai" },
  rules: [{ categoryId: "rent", type: "fixed_per_cycle", amount: 2_500_000, dueDay: 27 }],
  payees: [
    ["Minimarket", "groceries"], ["Pasar", "groceries"], ["Toko kelontong", "household"], ["Warung makan", "dining"],
    ["Kedai kopi", "dining"], ["Isi bensin", "transport"], ["Toko buku", "treats"], ["Bioskop", "treats"],
  ],
  topUps: [["savings", 1_200_000], ["wallet", 1_250_000], ["cash", 620_000]],
  spending: [
    { days: [2, 6, 9, 13, 16, 20, 23, 27], from: 240_000, to: 325_000, payees: ["Minimarket", "Pasar"], categoryId: "groceries" },
    { days: [5, 18], from: 150_000, to: 220_000, payees: ["Toko kelontong"], categoryId: "household", accountId: "wallet" },
    { days: [3, 11, 17, 24], from: 90_000, to: 190_000, payees: ["Kedai kopi", "Warung makan"], categoryId: "dining", accountId: "cash" },
    { days: [4, 15], from: 300_000, to: 300_000, payees: ["Isi bensin"], categoryId: "transport", accountId: "wallet" },
    { days: [8], from: 80_000, to: 140_000, payees: ["Toko buku"], categoryId: "treats", accountId: "wallet" },
    { days: [21], from: 100_000, to: 140_000, payees: ["Bioskop"], categoryId: "treats", accountId: "wallet" },
  ],
  yearly: [
    { month: "01", day: 12, amount: 3_200_000, payee: "Mesin cuci", categoryId: "emergency" },
    { month: "02", day: 16, amount: 5_400_000, payee: "Mudik Lebaran", categoryId: "mudik" },
    { month: "04", day: 24, amount: 1_600_000, payee: "Patungan kurban", categoryId: "kurban" },
    { month: "06", day: 15, amount: 950_000, payee: "Buku & seragam", categoryId: "school" },
  ],
  spareTo: "emergency", spareFrom: ["everyday", "electricity", "water", "internet", "treats"],
  pauses: { categoryId: "mudik", months: ["03", "04", "05", "06", "07", "08"] },
  bills: [
    { title: "Kontrakan", day: 27, categoryId: "rent", amount: 2_500_000 },
    { title: "Listrik", day: 20, categoryId: "electricity", amount: [523_400, 508_700, 561_200, 594_800, 617_300, 602_900, 588_600, 641_500, 722_800, 758_100, 691_400, 572_300] },
    { title: "Air PDAM", day: 15, categoryId: "water", amount: 136_500 },
    { title: "Internet rumah", day: 12, categoryId: "internet", amount: 350_000 },
    { title: "Pulsa", day: 5, categoryId: "internet", amount: 100_000 },
    { title: "SPP sekolah", day: 10, categoryId: "school", amount: 650_000 },
    { title: "Orang tua", day: 28, categoryId: "parents", amount: 800_000 },
    { title: "Musik", day: 18, categoryId: "treats", amount: 55_000 },
    { title: "Film streaming", day: 2, categoryId: "treats", amount: 65_000 },
  ],
  plans: [{ title: "Dokter gigi", day: 7, inDays: true, amount: 350_000, categoryId: "emergency" }, { title: "Servis motor", day: 29, amount: 250_000, categoryId: "emergency" }],
  loans: { lentTo: "Sari", lentFor: "Tiket konser", lent: 600_000, repaid: 200_000, borrowedFrom: "Tono", borrowedFor: "Makan siang", borrowed: 150_000 },
};

/**
 * `payday` stops when the salary lands, before the last envelopes are filled. `mudik` is that day too, with only the trip home left to fill.
 * `shots` is for the screenshots: a little money is still to budget and a bill's envelope is short, so Budget offers to add it.
 */
export const households: Record<string, { home: Home; payday?: boolean; leaveEmpty?: string[]; unbudgeted?: [categoryId: string, amount: number] }> = {
  december: { home: japan },
  shots: { home: japan, unbudgeted: ["emergency", 5_000] },
  payday: { home: japan, payday: true, leaveEmpty: japan.fillOnCamera },
  "id-december": { home: indonesia },
  // The tour turns on monthly amounts for this bill on camera. Here they are already on.
  "id-shots": {
    home: { ...indonesia, bills: indonesia.bills.map((bill) => (bill.categoryId === "electricity" ? { ...bill, monthly: true } : bill)) },
    unbudgeted: ["electricity", 100_000],
  },
  "id-payday": { home: indonesia, payday: true, leaveEmpty: indonesia.fillOnCamera },
  "id-mudik": { home: indonesia, payday: true, leaveEmpty: ["mudik"] },
};
