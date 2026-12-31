# Architecture

## Design Principles

- **Privacy-first zone resolution** — GPS-to-zone lookup happens entirely on-device using geojson polygon data. No location data is sent to any server. The CDN only receives the zone code in the prayer times URL path.
- **Minimal network calls** — Files from the CDN are kept on the phone. The small lists and the current zone's and country's prayer times are checked once a day; an unchanged file costs a 304. Maps have dated names and are never re-checked.
- **Offline-capable** — Official zones cache 2 months of prayer times per visited zone. Calculated zones (adhan-js) work entirely offline with no network access needed.
- **Fully automatic widgets** — Home screen widgets update automatically in the background every 15 minutes. When you cross a zone boundary (e.g., driving from KL to Johor), the widget detects the new zone via GPS and refreshes with the correct prayer times — no need to open the app or manually select a zone.
- **Dynamic country support** — Supported countries and zone data are driven by upstream `countries.yaml`. Adding a new country requires no app update.

## App Startup

1. `app/_layout.tsx` mounts, wraps app in `zoneStore.Provider` and `waktuSolatStore.Provider`
2. `requestAllPermissions()` runs once — requests foreground/background location, notifications, exact alarms, battery optimization
3. Main screen (`app/index.tsx`) renders and triggers hooks

## Data Flow

```
GPS → Country Detection (bundled ADM0) → Zone Resolution (fetched geojson) → Prayer Times (CDN, HH:MM) → Timezone Conversion → Display / Notifications / Widgets
```

### 1. Location Polling

- `useLocation()` fetches GPS on app resume and date change
- Parameters: maxAge 15min, required accuracy 3km
- Falls back to cached location if GPS fails

### 2. Zone Resolution

`lookupZoneByGps(lat, lng)` in `lib/service/zone.ts`:

1. **Country detection** — Bundled Natural Earth ADM0 geojson (729KB) → country ISO code (sync, instant)
   - `ISO_A2` comes from Natural Earth's `ISO_A2` field, except where that is `-99`: there it takes `ISO_A2_EH`, which has the real code for France (FR), Norway (NO), Kosovo (XK) and a few territories. Without this, France never matched its UOIF method. The 13 features still at `-99` are disputed areas and bases with no ISO code.
2. **Country config** — `countries.yaml` (checked daily) → check if country is officially supported
3. **Zone lookup** — Fetch country's geojson + mapping from CDN (cached indefinitely by URL) → `PolygonLookup.search()` → shapeName → mapping → zone code
4. **Zone timezone** — `zones/{CC}.yaml` (checked daily) → IANA timezone, and `official`: the authority's own name for the zone by date (`MFSWK05` is JAKIM's SWK02 until the end of 2026, then Mufti Sarawak's Zon 5). The home screen shows that, never a code made up by simplesolat-data
5. **Result** — `OfficialZone { zone, country, state, district, timezone, source, official }` or `CalculatedZone` for unsupported countries
6. **Better fix** — A rough fix near another zone gets one precise fix, unless both zones have the same times for the coming week (`lib/service/sameTimes.ts`)
7. Zone is persisted to AsyncStorage via `zoneStore`

### 3. Prayer Time Fetching

`fetchAndMergePrayerTimes()` in `lib/service/waktuSolat.ts`:

1. Check local cache: `waktuSolatStore[year::month::date::zone]`
2. If cached → return immediately
3. If not cached:
   - Acquire per-zone mutex lock (prevents duplicate fetches)
   - Double-check cache after acquiring lock (previous holder may have fetched)
   - **Official zones**: fetch monthly JSON from CDN (`prayer-times/{CC}/{zone}/{year}-{month}.json`), convert HH:MM → epoch using zone's IANA timezone via `date-fns-tz`
   - **Calculated zones**: compute locally via adhan-js
   - Merge into cache, trim entries older than yesterday
   - Release lock

### 4. Display

Main screen uses:

- `useWaktuSolatCurrent()` — today's prayer times
- `useWaktuSolatTomorrow()` — tomorrow's (swipe to view)
- `useUpdatedZone()` — current zone from GPS

## Background Task

Registered in `lib/tasks/backgroundTasks.ts`. OS triggers every ~15 minutes.

Each run:

1. Fetch GPS → resolve zone
2. Load/fetch prayer times for today
3. Update all widget styles (parallel)
4. Reschedule prayer time notifications

## Notifications

`lib/service/notifee.ts`:

- **7 notifications** scheduled per day (one per prayer time)
- **Deterministic IDs**: `waktu_solat::prayer::year::month::date::zone` — same ID replaces, preventing duplicates
- **Trigger**: `SET_ALARM_CLOCK` with `allowWhileIdle: true` (survives Doze mode)
- **Channel**: single `waktu_solat` channel with `AndroidImportance.HIGH`
- On notification delivery → widget update triggered immediately (`lib/service/notifeeBackground.ts`)

## Widgets

`lib/service/waktuSolatWidget.ts`:

- Multiple widget styles: Standard, Compact, Imsak, Large, Transparent
- `lib/widgets/fit.ts` fits them to the size the home screen gives: tighter spacing first, then smaller text, and last without the date and place. They can be resized; Compact adds the extra time from Settings when it is wide enough
- Some home screens report a size that is too big (e.g. ColorOS after Display size is changed), so `patches/react-native-android-widget` also shrinks a drawn widget that is larger than its space instead of cutting it off
- All update in parallel via `Promise.all`
- Updated on: date/zone/prayer time change, notification delivery, background task

## Caching

| Data                               | Where                            | Checked                     |
| ---------------------------------- | -------------------------------- | --------------------------- |
| countries.yaml, zones/{CC}.yaml    | `lib/data/mirror.ts` (files)     | Daily                       |
| GeoJSON, mappings                  | `lib/data/mirror.ts` (files)     | Never (dated names)         |
| Current zone's months              | `lib/data/mirror.ts` (files)     | Daily                       |
| Whole country, this month and next | `lib/data/countryStore.ts` files | Daily; other kept: weekly   |
| Zone                               | `zoneStore` (AsyncStorage)       | Until GPS finds another one |

GeoJSON/mapping invalidation: URLs in `countries.yaml` are datestamped. New date = new URL → fetch. `removeOthers()` deletes the old ones.

## Per-Zone Mutex

Module-level `Map<string, Promise<void>>` in `lib/hooks/waktuSolat.tsx`.

Prevents race conditions when multiple hooks (today + tomorrow) request the same zone simultaneously. The second caller waits for the first fetch to complete, then reads from cache.

## Calculated Prayer Times

For zones outside officially supported countries, `lib/domain/adhanCalculator.ts` uses adhan-js:

- Calculation method determined by country ISO code
- Shafi madhab for Asr timing
- Imsak = Fajr minus 10 minutes
- All computation is offline

## Project Structure

```
lib/
├── domain/              # Pure types + business logic (no I/O)
│   ├── zone.ts          # Zone types, display helpers
│   ├── prayerTime.ts    # PrayerTime/WaktuSolat types, getTimeText
│   ├── adhanCalculator.ts  # Country→method mapping + adhan calculation
│   └── datetime.ts      # HH:MM + timezone → epoch conversion
├── data/                # Persistence (AsyncStorage, filesystem)
│   ├── dataStore.tsx     # Generic React context + AsyncStorage factory
│   ├── zoneStore.ts
│   ├── waktuSolatStore.ts
│   ├── asyncCacheStore.ts  # TTL-based AsyncStorage cache
│   └── fileCacheStore.ts   # URL-keyed filesystem cache
├── service/             # Side effects + orchestration
│   ├── zone.ts          # GPS → zone resolution (fetches geojson on demand)
│   ├── waktuSolat.ts    # Prayer time fetch + merge + cache
│   ├── waktuSolatWidget.ts  # Widget update orchestration
│   ├── prayerData.ts    # Zone + prayer time aggregation
│   ├── notifee.ts       # Notification scheduling
│   ├── notifeeBackground.ts  # Notification delivery handler
│   ├── location.ts      # GPS access
│   └── permissions.ts   # Permission requests
├── remote/              # Network fetch
│   └── simplesolat.ts   # CDN fetch (countries, zones, geojson, prayer times)
├── hooks/               # React hooks
├── widgets/             # Android home screen widget components
└── tasks/               # Background task registration
```
