import notifee, {
  AlarmType,
  AndroidImportance,
  AuthorizationStatus,
  TriggerType,
} from "@notifee/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import {
  AZAN_PRAYERS,
  AzanPrayer,
  loadSettings,
} from "@/lib/data/settingsStore";
import { PrayerTime, WaktuSolat } from "@/lib/domain/prayerTime";
import { Zone, getZoneLocationText } from "@/lib/domain/zone";
import { Language, loadLanguage, prayerName, t } from "@/lib/i18n";

export const WAKTU_SOLAT_CHANNEL = "waktu_solat";

// Android: one channel per prayer whose sound is that prayer's azan
// (assets/azan, copied to res/raw by plugins/withAzanSounds). A channel's
// sound can't change once created, so a new recording needs a new id.
const AZAN_CHANNEL_VERSION = "v1";
export const STOP_AZAN_ACTION = "stop-azan";

function azanChannelId(waktu: AzanPrayer): string {
  return `azan_${waktu}_${AZAN_CHANNEL_VERSION}`;
}

function isAzanPrayer(waktu: keyof PrayerTime): waktu is AzanPrayer {
  return (AZAN_PRAYERS as string[]).includes(waktu);
}

async function createAzanChannel(waktu: AzanPrayer, lang: Language) {
  return notifee.createChannel({
    id: azanChannelId(waktu),
    name: t(lang, "notification.azanChannel", {
      prayer: prayerName(lang, waktu),
    }),
    sound: `azan_${waktu}`,
    importance: AndroidImportance.HIGH,
  });
}

// Bump when the notification data format changes. Notifications scheduled
// with an older version are cancelled and rescheduled.
const NOTIFICATION_VERSION = "v2";

// The language is part of the id, so changing it replaces the scheduled
// reminders (existing ids are otherwise left alone).
function notificationIdPrefix(waktuSolat: WaktuSolat, lang: Language): string {
  return [
    WAKTU_SOLAT_CHANNEL,
    NOTIFICATION_VERSION,
    lang,
    waktuSolat.year,
    waktuSolat.month,
    waktuSolat.date,
    waktuSolat.zone,
  ].join("::");
}

// With the azan, the id ends in "::azan", so switching the azan on or off
// replaces the scheduled reminder.
function notificationId(
  waktuSolat: WaktuSolat,
  waktu: keyof PrayerTime,
  lang: Language,
  azan = false,
) {
  return `${notificationIdPrefix(waktuSolat, lang)}::${waktu}${azan ? "::azan" : ""}`;
}

export function getEpochDate(epochSeconds: number): Date {
  const date = new Date(0);
  date.setUTCSeconds(epochSeconds);
  return date;
}

async function scheduleWaktuSolatNotification(
  waktuSolat: WaktuSolat,
  zone: Zone,
  waktu: keyof PrayerTime,
  lang: Language,
  azan: boolean,
) {
  const epochSeconds = waktuSolat.prayerTime[waktu];
  if (epochSeconds === undefined) {
    return;
  }

  const date = getEpochDate(epochSeconds);
  const dateText = date.toLocaleString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  // skip if time already passed
  if (date.getTime() < Date.now()) {
    return;
  }

  // Create a channel (required for Android)
  const channelId =
    azan && isAzanPrayer(waktu)
      ? await createAzanChannel(waktu, lang)
      : await notifee.createChannel({
          id: WAKTU_SOLAT_CHANNEL,
          name: t(lang, "notification.channel"),
          sound: "default",
          importance: AndroidImportance.HIGH,
        });

  // Trigger a notification
  await notifee.createTriggerNotification(
    {
      id: notificationId(waktuSolat, waktu, lang, azan),
      title: t(lang, "notification.title", {
        prayer: prayerName(lang, waktu),
        time: dateText,
      }),
      body: t(lang, "notification.body", {
        prayer: prayerName(lang, waktu),
        place: getZoneLocationText(zone),
      }),
      android: {
        channelId,
        importance: AndroidImportance.HIGH,
        // Android 7 and older take the sound from the notification itself.
        ...(azan && isAzanPrayer(waktu) ? { sound: `azan_${waktu}` } : {}),
        // Cancelling the notification stops its sound: Stop, a swipe or a
        // tap (which opens the app) all end the azan. So does pulling down
        // the notification shade: Android ends a notification's sound once
        // the user has seen it (tested on the realme, 2026-12-02).
        ...(azan
          ? {
              actions: [
                {
                  title: t(lang, "notification.stopAzan"),
                  pressAction: { id: STOP_AZAN_ACTION },
                },
              ],
            }
          : {}),
      },
      // Plain strings only: notifee stores this as an Android Parcel, and
      // nested values have failed to read back (BadParcelableException).
      data: {
        waktuSolat: JSON.stringify(waktuSolat),
        waktu,
        zone: JSON.stringify(zone),
      },
    },
    {
      type: TriggerType.TIMESTAMP,
      timestamp: date.getTime(),
      alarmManager: {
        allowWhileIdle: true,
        // type: AlarmType.SET_EXACT_AND_ALLOW_WHILE_IDLE,
        type: AlarmType.SET_ALARM_CLOCK,
      },
    },
  );
}

export async function sendTestNotification() {
  const lang = await loadLanguage();
  const channelId = await notifee.createChannel({
    id: WAKTU_SOLAT_CHANNEL,
    name: t(lang, "notification.channel"),
    sound: "default",
    importance: AndroidImportance.HIGH,
  });
  await notifee.displayNotification({
    title: t(lang, "notification.testTitle"),
    body: t(lang, "notification.testBody"),
    android: { channelId, importance: AndroidImportance.HIGH },
  });
}

// iOS keeps at most 64 scheduled notifications per app.
// iOS keeps at most 64 scheduled notifications per app. Leave one for the
// "open the app" nudge.
const IOS_MAX_SCHEDULED = 59;
// On iOS, Imsak, Syuruk and Dhuha are scheduled only for the next two days,
// so the five daily prayers can be scheduled further ahead (about 12 days).
const IOS_EXTRAS_DAYS = 2;
const FIVE_PRAYERS: (keyof PrayerTime)[] = [
  "fajr",
  "dhuhr",
  "asr",
  "maghrib",
  "isha",
];

function nudgeId(epochMs: number, lang: Language): string {
  return `${WAKTU_SOLAT_CHANNEL}::${NOTIFICATION_VERSION}::${lang}::nudge::${epochMs}`;
}

// After the last scheduled reminder, ask the user to open the app, so
// reminders don't stop silently if iOS never gave us background time.
async function scheduleNudge(epochMs: number, lang: Language) {
  await notifee.createTriggerNotification(
    {
      id: nudgeId(epochMs, lang),
      title: "simplesolat",
      body: t(lang, "notification.stale"),
    },
    { type: TriggerType.TIMESTAMP, timestamp: epochMs },
  );
}

const TRIGGERS_RESET_KEY = "NOTIFEE_TRIGGERS_RESET_V1";

async function resetStoredTriggersOnce() {
  try {
    if (await AsyncStorage.getItem(TRIGGERS_RESET_KEY)) return;
    await notifee.cancelTriggerNotifications();
    await AsyncStorage.setItem(TRIGGERS_RESET_KEY, "1");
  } catch {
    // Try again next time.
  }
}

function isToday(waktuSolat: WaktuSolat): boolean {
  const now = new Date();
  return (
    waktuSolat.year === now.getFullYear() &&
    waktuSolat.month === now.getMonth() + 1 &&
    waktuSolat.date === now.getDate()
  );
}

// Runs one at a time: the app, the background task and the widgets can all
// ask at once (around midnight especially), and overlapping runs cancelled
// each other's reminders.
let scheduling: Promise<void> = Promise.resolve();

// Schedules reminders for the given days (Android: today, rescheduled by the
// background task; iOS: up to about 12 days, since background runs are rare)
// and cancels any others.
export function scheduleAllWaktuSolatNotifications(
  days: WaktuSolat[],
  zone: Zone,
): Promise<void> {
  const run = scheduling.then(() => scheduleAll(days, zone));
  scheduling = run.catch(() => {});
  return run;
}

async function scheduleAll(days: WaktuSolat[], zone: Zone) {
  // Times for another day (state not yet updated after midnight) would make
  // today's reminders look unwanted. The next run has the right day.
  if (days.length === 0 || !isToday(days[0])) {
    return;
  }

  const settings = await notifee.getNotificationSettings();
  if (settings.authorizationStatus === AuthorizationStatus.DENIED) {
    return;
  }

  const isIos = Platform.OS === "ios";
  const { notifications: enabled, azan: azanSettings = {} } =
    await loadSettings();
  const withAzan = (waktu: keyof PrayerTime) =>
    !isIos && isAzanPrayer(waktu) && azanSettings[waktu] === true;
  const lang = await loadLanguage();
  const now = Date.now();
  let candidates: {
    id: string;
    at: number;
    waktuSolat: WaktuSolat;
    waktu: keyof PrayerTime;
    azan: boolean;
  }[] = [];
  days.forEach((waktuSolat, dayIndex) => {
    const waktuKeys = Object.keys(
      waktuSolat.prayerTime,
    ) as (keyof PrayerTime)[];
    for (const waktu of waktuKeys) {
      const epochSeconds = waktuSolat.prayerTime[waktu];
      if (!enabled[waktu] || epochSeconds === undefined) continue;
      if (epochSeconds * 1000 <= now) continue;
      if (isIos && dayIndex >= IOS_EXTRAS_DAYS && !FIVE_PRAYERS.includes(waktu))
        continue;
      const azan = withAzan(waktu);
      candidates.push({
        id: notificationId(waktuSolat, waktu, lang, azan),
        at: epochSeconds * 1000,
        waktuSolat,
        waktu,
        azan,
      });
    }
  });
  candidates.sort((a, b) => a.at - b.at);
  if (isIos) {
    candidates = candidates.slice(0, IOS_MAX_SCHEDULED);
  }
  const wanted = new Map(candidates.map((c) => [c.id, c]));

  // The nudge goes 10 minutes after the last reminder, only when several
  // days are scheduled (iOS).
  const last = candidates[candidates.length - 1];
  const nudgeAt =
    isIos && days.length > IOS_EXTRAS_DAYS && last
      ? last.at + 10 * 60 * 1000
      : null;
  const wantedNudge = nudgeAt === null ? null : nudgeId(nudgeAt, lang);

  // Once per install, cancel every stored reminder and schedule afresh:
  // notifee crashed reading one stored by an older version
  // (BadParcelableException in NotificationModel when it fired).
  await resetStoredTriggersOnce();

  // Only read the ids. getTriggerNotifications() unparcels every stored
  // notification, which crashes the app when one can't be read back.
  const ids = await notifee.getTriggerNotificationIds();
  const existing = new Set(ids);

  // Schedule first, cancel after: a run cut short (background time limit)
  // then leaves extra reminders rather than missing ones.
  for (const [id, { waktuSolat, waktu, azan }] of wanted) {
    if (!existing.has(id)) {
      await scheduleWaktuSolatNotification(waktuSolat, zone, waktu, lang, azan);
    }
  }
  if (nudgeAt !== null && wantedNudge && !existing.has(wantedNudge)) {
    await scheduleNudge(nudgeAt, lang);
  }

  // Anything not wanted goes, including ids in an older format: the app
  // schedules nothing else.
  for (const id of ids) {
    if (!wanted.has(id) && id !== wantedNudge) {
      await notifee.cancelTriggerNotification(id);
    }
  }
}
