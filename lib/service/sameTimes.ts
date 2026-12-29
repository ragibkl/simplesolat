import { addDays } from "date-fns";

import { readZoneFromCountry } from "@/lib/data/countryStore";
import { OfficialZone } from "@/lib/domain/zone";
import { PrayerTimeEntry } from "@/lib/remote/simplesolat";

// Reminders and widgets are set a few days ahead.
const DAYS = 7;

const pad = (n: number) => String(n).padStart(2, "0");

// The days from the whole-country file on the phone. Never downloads.
async function comingDays(
  zone: OfficialZone,
  date: Date,
): Promise<PrayerTimeEntry[] | null> {
  const months = new Map<string, PrayerTimeEntry[]>();
  const result: PrayerTimeEntry[] = [];
  for (let i = 0; i < DAYS; i++) {
    const day = addDays(date, i);
    const month = `${day.getFullYear()}-${pad(day.getMonth() + 1)}`;
    if (!months.has(month)) {
      const text = await readZoneFromCountry(zone.country, zone.zone, month);
      if (!text) return null;
      months.set(month, JSON.parse(text) as PrayerTimeEntry[]);
    }
    const key = `${month}-${pad(day.getDate())}`;
    const entry = months.get(month)!.find((e) => e.date === key);
    if (!entry) return null;
    result.push(entry);
  }
  return result;
}

// Whether two zones have the same times for the coming days. False when the
// phone doesn't have both.
export async function sameTimes(
  a: OfficialZone,
  b: OfficialZone,
  date: Date,
): Promise<boolean> {
  if (a.country !== b.country || a.timezone !== b.timezone) return false;
  try {
    const [x, y] = [await comingDays(a, date), await comingDays(b, date)];
    return x !== null && y !== null && JSON.stringify(x) === JSON.stringify(y);
  } catch {
    return false;
  }
}
