export type PrayerTime = {
  imsak: number;
  fajr: number;
  syuruk: number;
  // Only where the authority publishes it (JAKIM, KHEU, Kemenag).
  dhuha?: number;
  dhuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
};

// Syuruk is sunrise: Subuh ends and prayer is forbidden until Dhuha starts.
// Where the authority publishes Dhuha (JAKIM, KHEU, Kemenag: 22 to 34
// minutes later) Syuruk ends there; elsewhere after a default of our own.
const SYURUK_DEFAULT_SECONDS = 15 * 60;

export function getSyurukEnd(prayerTime: PrayerTime): number {
  return prayerTime.dhuha ?? prayerTime.syuruk + SYURUK_DEFAULT_SECONDS;
}

export type WaktuSolat = {
  year: number;
  month: number;
  date: number;
  zone: string;
  prayerTime: PrayerTime;
};

// am/pm by default, or 24-hour from Settings. Formatted by hand, not with
// the phone's locale: a phone in English (UK) showed 24-hour times while its
// own clock showed 4:41 pm (user report, 2026-12-07).
export type TimeFormat = "12h" | "24h";

// Set from the stored settings whenever they're read (loadSettings,
// useSettings), so every caller, including widget and background runs, uses
// the chosen format.
let currentTimeFormat: TimeFormat = "12h";

export function getTimeFormat(): TimeFormat {
  return currentTimeFormat;
}

export function setTimeFormat(format: TimeFormat | undefined) {
  currentTimeFormat = format ?? "12h";
}

// "5:44 am" / "05:44" (12-hour without the leading zero, as phones showed it
// before: with it, am/pm no longer fit the Android widget columns).
export function formatClock(
  date: Date,
  options: { padHour?: boolean; format?: TimeFormat } = {},
): string {
  const { padHour = false, format = currentTimeFormat } = options;
  const h = date.getHours();
  const m = String(date.getMinutes()).padStart(2, "0");
  if (format === "24h") return `${String(h).padStart(2, "0")}:${m}`;
  const h12 = h % 12 || 12;
  // A narrow no-break space before am/pm, as Android itself formats times:
  // a full space made the Android widget's columns too wide (2026-12-08).
  return `${padHour ? String(h12).padStart(2, "0") : h12}:${m}\u202F${h < 12 ? "am" : "pm"}`;
}

export function getTimeText(epochSeconds: number): string {
  return formatClock(new Date(epochSeconds * 1000));
}

// Without am/pm, for the pinned notification's five columns: "5:55" (12-hour)
// or "13:08" (24-hour).
export function getShortTimeText(epochSeconds: number): string {
  return getTimeText(epochSeconds).replace(/\s[ap]m$/, "");
}
