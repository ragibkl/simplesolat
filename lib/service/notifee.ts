import notifee, {
  AlarmType,
  AndroidImportance,
  AuthorizationStatus,
  TriggerType,
} from "@notifee/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

import AzanPlayer, { AzanItem } from "@/modules/azan-player";

import {
  AZAN_PRAYERS,
  AzanPrayer,
  loadSettings,
} from "@/lib/data/settingsStore";
import {
  formatClock,
  getTimeFormat,
  PrayerTime,
  WaktuSolat,
} from "@/lib/domain/prayerTime";
import { Zone, getZoneLocationText } from "@/lib/domain/zone";
import { Language, loadLanguage, prayerName, t } from "@/lib/i18n";

export const WAKTU_SOLAT_CHANNEL = "waktu_solat";

// Android: prayers with the full azan get their reminder from the native
// azan player (modules/azan-player) instead of notifee, which plays the azan
// (assets/azan, copied to res/raw by plugins/withAzanSounds) until it ends or
// the user taps Stop.
function isAzanPrayer(waktu: keyof PrayerTime): waktu is AzanPrayer {
  return (AZAN_PRAYERS as string[]).includes(waktu);
}

function reminderText(
  waktuSolat: WaktuSolat,
  zone: Zone,
  waktu: keyof PrayerTime,
  lang: Language,
  epochSeconds: number,
) {
  const dateText = formatClock(getEpochDate(epochSeconds), {
    padHour: false,
  });
  return {
    title: t(lang, "notification.title", {
      prayer: prayerName(lang, waktu),
      time: dateText,
    }),
    body: t(lang, "notification.body", {
      prayer: prayerName(lang, waktu),
      place: getZoneLocationText(zone),
    }),
  };
}

function azanLabels(lang: Language) {
  return {
    stop: t(lang, "notification.stopAzan"),
    channel: t(lang, "notification.azanChannel"),
  };
}

// Settings: play the azan now, to check the volume and the Stop button.
export async function playTestAzan(prayer: AzanPrayer) {
  if (!AzanPlayer) return;
  const lang = await loadLanguage();
  await AzanPlayer.test(
    JSON.stringify({
      prayer,
      title: t(lang, "notification.testTitle"),
      body: t(lang, "notification.testBody"),
      ...azanLabels(lang),
    }),
  );
}

// Bump when the notification data format changes. Notifications scheduled
// with an older version are cancelled and rescheduled.
const NOTIFICATION_VERSION = "v2";

// The language (and the 24-hour format, when chosen) is part of the id, so
// changing it replaces the scheduled reminders, whose titles show the time
// (existing ids are otherwise left alone).
function notificationIdPrefix(waktuSolat: WaktuSolat, lang: Language): string {
  return [
    WAKTU_SOLAT_CHANNEL,
    NOTIFICATION_VERSION,
    getTimeFormat() === "24h" ? `${lang}-24h` : lang,
    waktuSolat.year,
    waktuSolat.month,
    waktuSolat.date,
    waktuSolat.zone,
  ].join("::");
}

function notificationId(
  waktuSolat: WaktuSolat,
  waktu: keyof PrayerTime,
  lang: Language,
) {
  return `${notificationIdPrefix(waktuSolat, lang)}::${waktu}`;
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
) {
  const epochSeconds = waktuSolat.prayerTime[waktu];
  if (epochSeconds === undefined) {
    return;
  }

  const date = getEpochDate(epochSeconds);

  // skip if time already passed
  if (date.getTime() < Date.now()) {
    return;
  }

  // Create a channel (required for Android)
  const channelId = await notifee.createChannel({
    id: WAKTU_SOLAT_CHANNEL,
    name: t(lang, "notification.channel"),
    sound: "default",
    importance: AndroidImportance.HIGH,
  });

  // Trigger a notification
  await notifee.createTriggerNotification(
    {
      id: notificationId(waktuSolat, waktu, lang),
      ...reminderText(waktuSolat, zone, waktu, lang, epochSeconds),
      android: {
        channelId,
        importance: AndroidImportance.HIGH,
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
  }[] = [];
  const azans: AzanItem[] = [];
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
      if (withAzan(waktu)) {
        azans.push({
          at: epochSeconds * 1000,
          prayer: waktu,
          ...reminderText(waktuSolat, zone, waktu, lang, epochSeconds),
        });
        continue;
      }
      candidates.push({
        id: notificationId(waktuSolat, waktu, lang),
        at: epochSeconds * 1000,
        waktuSolat,
        waktu,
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
  for (const [id, { waktuSolat, waktu }] of wanted) {
    if (!existing.has(id)) {
      await scheduleWaktuSolatNotification(waktuSolat, zone, waktu, lang);
    }
  }
  // Replaces every stored azan (an empty list when none is on).
  await AzanPlayer?.schedule(
    JSON.stringify({ items: azans, ...azanLabels(lang) }),
  );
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
