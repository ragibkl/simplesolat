import { Language, t } from "@/lib/i18n/translate";

import type { OfficialLabel } from "@/lib/remote/simplesolat";

import { getCalculationMethod } from "./adhanCalculator";

export type OfficialZone = {
  type: "official";
  zone: string;
  country: string;
  state: string;
  district: string;
  timezone: string;
  source: string;
  // The authority's own zone names, by date. Missing on a zone saved by an
  // older version, until the next location check.
  official?: OfficialLabel[];
};

const dayKey = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");

export type CalculatedZone = {
  type: "calculated";
  lat: number;
  lng: number;
  country: string;
  countryName: string;
};

export type Zone = OfficialZone | CalculatedZone;

export function getZoneCode(zone: Zone): string {
  if (zone.type === "official") return zone.zone;
  return `CALC_${zone.lat.toFixed(2)}_${zone.lng.toFixed(2)}`;
}

export function getZoneDisplayName(zone: Zone): string {
  if (zone.type === "official") return zone.district;
  return zone.countryName;
}

export function getZoneLocationText(zone: Zone): string {
  if (zone.type === "official") return `${zone.district}, ${zone.state}`;
  return zone.countryName;
}

// The authority and its own name for the zone on that date ("Source: JAKIM,
// SWK08"). Codes made up by simplesolat-data are never shown.
export function getZoneInfoText(
  zone: Zone,
  lang: Language = "en",
  date: Date = new Date(),
): string {
  if (zone.type === "official") {
    const day = dayKey(date);
    const label = zone.official?.filter((o) => !o.from || o.from <= day).at(-1);
    const source = label?.source ?? zone.source;
    return t(lang, "zone.source", {
      source: label?.zone ? `${source}, ${label.zone}` : source,
    });
  }
  return t(lang, "zone.calculated", {
    method: getCalculationMethod(zone.country).label,
  });
}
