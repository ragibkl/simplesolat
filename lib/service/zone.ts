import type { LocationObject } from "expo-location";
import PolygonLookup from "polygon-lookup";

import {
  DAILY,
  getJson,
  getText,
  getYaml,
  NEVER,
  removeOthers,
} from "@/lib/data/mirror";
import { coalesce } from "@/lib/data/coalesce";
import { zoneCheckStore } from "@/lib/data/zoneCheckStore";
import { zoneStore } from "@/lib/data/zoneStore";
import { CalculatedZone, OfficialZone, Zone } from "@/lib/domain/zone";
import { CountryConfig, ZoneConfig } from "@/lib/remote/simplesolat";
import { sameTimes } from "@/lib/service/sameTimes";

import countriesGeoData from "@/assets/geodata/countries-adm0.json";

import {
  getLocation,
  GetLocationOptions,
  getPreciseLocation,
} from "./location";

// Bundled ADM0 for fast country detection: Natural Earth 1:10m countries,
// simplified to 20% with coordinates rounded to ~10 m (2.2 MB)
const countriesLookup = new PolygonLookup(countriesGeoData as any);

// In-memory cache for PolygonLookup instances (per country)
const lookupCache = new Map<
  string,
  { lookup: PolygonLookup; geojsonUrl: string }
>();

function lookupCountry(
  lat: number,
  lng: number,
): { iso: string; name: string } | null {
  const result = countriesLookup.search(lng, lat) ?? nearbyCountry(lat, lng);
  if (!result || !result.properties) return null;
  return {
    iso: result.properties.ISO_A2,
    name: result.properties.NAME,
  };
}

// Even a detailed world map leaves small islands and some shores in the
// sea (Manama, Malé): take the nearest country within about 20 km. Its
// name and calculation method then apply; open sea stays unknown.
const COUNTRY_NEARBY_STEPS_DEG = [0.02, 0.05, 0.1, 0.2];

function nearbyCountry(lat: number, lng: number) {
  for (const step of COUNTRY_NEARBY_STEPS_DEG) {
    for (const [dLat, dLng] of DIRECTIONS) {
      const result = countriesLookup.search(
        lng + dLng * step,
        lat + dLat * step,
      );
      if (result) return result;
    }
  }
  return undefined;
}

// Country and zone lists, district maps and mappings come from the CDN
// mirror on the phone (lib/data/mirror.ts).
// The countries with official timetables (also listed in Settings → Offline data).
export async function getCountries(): Promise<CountryConfig[]> {
  return (
    await getYaml<{ countries: CountryConfig[] }>("countries.yaml", DAILY)
  ).countries;
}

async function getZonesForCountry(countryCode: string): Promise<ZoneConfig[]> {
  return (
    await getYaml<{ zones: ZoneConfig[] }>(`zones/${countryCode}.yaml`, DAILY)
  ).zones;
}

// The files a country's zone lookup reads: zone list, district map and
// mapping (all in the mirror).
export function countryMapFiles(country: CountryConfig): string[] {
  return [`zones/${country.code}.yaml`, country.geojson, country.mapping];
}

// Brings a country's map files onto the phone, so its zones can be found
// offline (Settings → Offline data, and the country you're in). Throws when
// they can't be downloaded.
export async function syncCountryMaps(cc: string) {
  const country = (await getCountries()).find((c) => c.code === cc);
  if (!country) return;
  const [zones, geojson, mapping] = countryMapFiles(country);
  await getText(zones, DAILY);
  // Read as text: the maps are only parsed when a lookup needs them.
  await getText(geojson, NEVER);
  await getText(mapping, NEVER);
}

async function getPolygonLookup(
  country: CountryConfig,
): Promise<PolygonLookup> {
  const cached = lookupCache.get(country.code);
  if (cached && cached.geojsonUrl === country.geojson) {
    return cached.lookup;
  }

  // Maps have dated names: a new map is a new file, so never re-checked.
  const geojson = await getJson<unknown>(country.geojson, NEVER);

  const lookup = new PolygonLookup(geojson as any);
  lookupCache.set(country.code, { lookup, geojsonUrl: country.geojson });
  return lookup;
}

async function getMapping(
  country: CountryConfig,
): Promise<Record<string, { zone: string; state: string }>> {
  return getJson<Record<string, { zone: string; state: string }>>(
    country.mapping,
    NEVER,
  );
}

function buildCalculatedZone(
  lat: number,
  lng: number,
  countryIso: string | null,
  countryName: string | null,
): CalculatedZone {
  return {
    type: "calculated",
    lat,
    lng,
    country: countryIso ?? "XX",
    countryName: countryName ?? "Unknown",
  };
}

// The bundled country map is coarse (Natural Earth: Singapore is 5 points,
// Brunei 21), so coasts and islands such as Colombo, George Town, Muara or
// Changi fall outside every country. So it only suggests candidates: the
// country it finds, then every country whose outline box, widened by this
// margin, holds the point. Each candidate's detailed zone map decides.
const COUNTRY_MARGIN_DEG = 0.5;
// About 1, 2 and 4 km, in eight directions.
const NEARBY_STEPS_DEG = [0.01, 0.02, 0.04];
const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

type BBox = { minLng: number; minLat: number; maxLng: number; maxLat: number };

function boxesByCountry(): Map<string, BBox> {
  const boxes = new Map<string, BBox>();
  for (const feature of (countriesGeoData as any).features) {
    const iso: string | undefined = feature.properties?.ISO_A2;
    const geometry = feature.geometry;
    if (!iso || !geometry) continue;
    const polygons: number[][][][] =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.coordinates;
    const box = boxes.get(iso) ?? {
      minLng: Infinity,
      minLat: Infinity,
      maxLng: -Infinity,
      maxLat: -Infinity,
    };
    for (const [lng, lat] of polygons.flat(2)) {
      box.minLng = Math.min(box.minLng, lng);
      box.minLat = Math.min(box.minLat, lat);
      box.maxLng = Math.max(box.maxLng, lng);
      box.maxLat = Math.max(box.maxLat, lat);
    }
    boxes.set(iso, box);
  }
  return boxes;
}

const countryBoxes = boxesByCountry();

function nearbyCountries(lat: number, lng: number): string[] {
  const m = COUNTRY_MARGIN_DEG;
  return [...countryBoxes.entries()]
    .filter(
      ([, b]) =>
        lng >= b.minLng - m &&
        lng <= b.maxLng + m &&
        lat >= b.minLat - m &&
        lat <= b.maxLat + m,
    )
    .map(([iso]) => iso);
}

function officialLabels(country: CountryConfig, zone: ZoneConfig) {
  if (zone.official) return zone.official;
  const source = zone.source ?? country.source;
  return [country.official_codes ? { zone: zone.code, source } : { source }];
}

// The official zone containing the point in this country's detailed map.
async function lookupOfficialZone(
  countryConfig: CountryConfig,
  lat: number,
  lng: number,
): Promise<Zone | null> {
  const lookup = await getPolygonLookup(countryConfig);
  const result = lookup.search(lng, lat);
  if (!result || !result.properties) return null;

  const lookupKey = result.properties[countryConfig.shape_property];
  const district = result.properties.shapeName;
  if (!lookupKey) return null;

  const mapping = await getMapping(countryConfig);
  const zoneEntry = mapping[lookupKey];
  if (!zoneEntry) return null;

  const zones = await getZonesForCountry(countryConfig.code);
  const zoneConfig = zones.find((z) => z.code === zoneEntry.zone);
  if (!zoneConfig) return null;

  return {
    type: "official",
    zone: zoneEntry.zone,
    country: countryConfig.code,
    state: zoneEntry.state,
    district,
    timezone: zoneConfig.timezone,
    source: zoneConfig.source ?? countryConfig.source,
    official: officialLabels(countryConfig, zoneConfig),
  };
}

export async function lookupZoneByGps(lat: number, lng: number): Promise<Zone> {
  const country = lookupCountry(lat, lng);
  const candidates = [
    ...new Set([
      ...(country ? [country.iso] : []),
      ...nearbyCountries(lat, lng),
    ]),
  ];

  let countries: CountryConfig[];
  try {
    countries = await getCountries();
  } catch (error) {
    // Offline with nothing cached: an ocean point used to skip this fetch.
    if (!country) return buildCalculatedZone(lat, lng, null, null);
    throw error;
  }

  // Remove maps the country list no longer points to (replaced by newer ones).
  try {
    removeOthers(
      "geojson",
      countries.map((c) => c.geojson),
    );
    removeOthers(
      "mappings",
      countries.map((c) => c.mapping),
    );
  } catch {}

  const configs = candidates
    .map((iso) => countries.find((c) => c.code === iso))
    .filter((c): c is CountryConfig => c !== undefined);

  for (const countryConfig of configs) {
    const zone = await lookupOfficialZone(countryConfig, lat, lng);
    if (zone) return zone;
  }

  // On a beach or a pier the point can sit just outside the district maps
  // (Port Dickson): take the nearest district within about 4 km.
  for (const step of NEARBY_STEPS_DEG) {
    for (const [dLat, dLng] of DIRECTIONS) {
      for (const countryConfig of configs) {
        const zone = await lookupOfficialZone(
          countryConfig,
          lat + dLat * step,
          lng + dLng * step,
        );
        if (zone) return zone;
      }
    }
  }

  return buildCalculatedZone(
    lat,
    lng,
    country?.iso ?? null,
    country?.name ?? null,
  );
}

export async function updateZoneViaGps(
  lat: number,
  lng: number,
): Promise<Zone> {
  return await saveZone(await lookupZoneByGps(lat, lng));
}

async function saveZone(newZone: Zone): Promise<Zone> {
  const existingZone = await zoneStore.load();

  if (
    existingZone &&
    JSON.stringify(existingZone) === JSON.stringify(newZone)
  ) {
    return existingZone;
  }

  await zoneStore.save(newZone);
  return newZone;
}

// The cheap location fix can be a few km off. Within that distance of a zone
// border, or of one of JAKIM's small special zones (Genting Highlands, Bukit
// Fraser and the other hilltop circles are only 2-4 km across), it can land
// in the wrong zone: up to 7 minutes off at Maghrib. Then one better fix
// (Wi-Fi/cell, about 100 m) settles it. Fixes better than this are trusted.
const TRUSTED_ACCURACY_M = 300;
// About 1, 2, 3 and 5 km, in eight directions.
const AROUND_STEPS_DEG = [0.01, 0.02, 0.03, 0.045];
const KM_PER_DEG = 111;

// Whether a point within `radiusKm` of the fix belongs to another official
// zone of the same country (the sea and other countries don't count). A zone
// with the same times doesn't count either: a better fix wouldn't change them.
async function nearOtherTimes(
  zone: OfficialZone,
  lat: number,
  lng: number,
  radiusKm: number,
): Promise<boolean> {
  const countryConfig = (await getCountries()).find(
    (c) => c.code === zone.country,
  );
  if (!countryConfig) return false;
  const same = new Set([zone.zone]);
  for (const step of AROUND_STEPS_DEG) {
    if (step * KM_PER_DEG > radiusKm + 0.5) break;
    for (const [dLat, dLng] of DIRECTIONS) {
      const other = await lookupOfficialZone(
        countryConfig,
        lat + dLat * step,
        lng + dLng * step,
      );
      if (other?.type !== "official" || same.has(other.zone)) continue;
      if (!(await sameTimes(zone, other, new Date()))) return true;
      same.add(other.zone);
    }
  }
  return false;
}

// The zone for a location fix: the fix's own zone, or, near a border or a
// small special zone, the zone of one better fix. Used by the screens and by
// background updates alike.
export function resolveZone(
  location: LocationObject,
  options: GetLocationOptions = {},
): Promise<Zone> {
  // The home screen and the widget updater resolve the same fix at once:
  // share one lookup (and at most one better fix).
  const { latitude, longitude, accuracy } = location.coords;
  return coalesce(`resolveZone:${latitude},${longitude},${accuracy}`, () =>
    resolveZoneOnce(location, options),
  );
}

async function resolveZoneOnce(
  location: LocationObject,
  options: GetLocationOptions,
): Promise<Zone> {
  const { latitude, longitude, accuracy } = location.coords;
  const zone = await lookupZoneByGps(latitude, longitude);
  const rough = accuracy === null || accuracy > TRUSTED_ACCURACY_M;
  if (zone.type === "official" && rough) {
    const radiusKm = Math.min(Math.max((accuracy ?? 3000) / 1000, 1), 5);
    if (await nearOtherTimes(zone, latitude, longitude, radiusKm)) {
      const precise = await getPreciseLocation(options);
      if (precise) {
        return await lookupZoneByGps(
          precise.coords.latitude,
          precise.coords.longitude,
        );
      }
    }
  }
  return zone;
}

export async function getUpdatedZone(
  options: GetLocationOptions = {},
): Promise<Zone | null> {
  const location = await getLocation(options);
  if (!location) return await zoneStore.load();
  const zone = await saveZone(await resolveZone(location, options));
  await zoneCheckStore.save(Date.now());
  return zone;
}
