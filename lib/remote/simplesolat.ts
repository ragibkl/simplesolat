export type CountryConfig = {
  code: string;
  name: string;
  source: string;
  // The zone codes are the authority's own (JAKIM's SWK02), so they can be
  // shown. Other countries' codes are made up by simplesolat-data.
  official_codes?: boolean;
  geojson: string;
  mapping: string;
  shape_property: string;
};

// What to show for a zone: the authority's own name for it (if it has one)
// and whose times they are, from a date on.
export type OfficialLabel = { from?: string; zone?: string; source: string };

export type ZoneConfig = {
  code: string;
  country: string;
  state: string;
  location: string;
  timezone: string;
  shapes: string[];
  // The zone's own authority when it differs from the country's (Selangor's
  // 2027 district zones MFSGR01-09: "Mufti Selangor").
  source?: string;
  // For zones whose code is ours: MFSWK05 is JAKIM's SWK02 until the end of
  // 2026, then Mufti Sarawak's Zon 5.
  official?: OfficialLabel[];
};

export type PrayerTimeEntry = {
  date: string;
  imsak: string;
  fajr: string;
  syuruk: string;
  dhuha?: string;
  dhuhr: string;
  asr: string;
  maghrib: string;
  isha: string;
};
