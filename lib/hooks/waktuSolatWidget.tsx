import { useEffect } from "react";
import { AppState } from "react-native";

import { scheduleAllWaktuSolatNotifications } from "@/lib/service/notifee";
import {
  getReminderDays,
  requestUpdateWaktuSolatWidgets,
} from "@/lib/service/waktuSolatWidget";
import { updatePinnedNotification } from "@/lib/service/pinnedNotification";
import { syncOfflineCountries } from "@/lib/service/offlineCountries";
import { refreshTravelGeofence } from "@/lib/service/travelGeofence";
import { registerBackgroundTasks } from "@/lib/tasks/backgroundTasks";
import { updateIosWidgets } from "@/lib/widgets/ios/updateIosWidgets";

import { useCurrentDate } from "./date";
import { useWaktuSolatCurrent } from "./waktuSolat";
import { useUpdatedZone } from "./zone";

export function useWaktuSolatWidgetUpdate() {
  const { date } = useCurrentDate();
  const { zone } = useUpdatedZone();
  const { waktuSolat } = useWaktuSolatCurrent();

  useEffect(() => {
    async function effect() {
      await registerBackgroundTasks();
    }
    effect();
  }, []);

  // iOS: redraw the travel circle when the app opens and when the zone
  // changes (not every minute).
  const zoneKey = zone ? JSON.stringify(zone) : null;
  useEffect(() => {
    if (zoneKey) refreshTravelGeofence();
  }, [zoneKey]);

  // Keep the countries for offline use (adds the one you're in).
  useEffect(() => {
    if (zone) syncOfflineCountries(new Date(), zone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneKey]);

  // Also when the app comes back to the front, even with the same zone and
  // day: iOS keeps the app in memory for days, and the widget's 3-day
  // timeline ran out meanwhile ("Tap to update"), so opening the app didn't
  // update it until the app was closed and started again (user report,
  // 2026-12-04). Tapping the widget opens the app, so that refreshes it.
  useEffect(() => {
    if (!zone) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        updateIosWidgets(new Date(), zone);
        updatePinnedNotification(new Date(), zone);
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneKey]);

  // iOS widget timeline: rebuild when the zone or the day changes.
  const dayKey = date.toDateString();
  useEffect(() => {
    if (zone) {
      updateIosWidgets(new Date(), zone);
      updatePinnedNotification(new Date(), zone);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneKey, dayKey]);

  useEffect(() => {
    async function effect() {
      if (zone && waktuSolat) {
        await requestUpdateWaktuSolatWidgets(date, zone, waktuSolat);
        await scheduleAllWaktuSolatNotifications(
          await getReminderDays(date, waktuSolat),
          zone,
        );
      }
    }
    effect();
  }, [date, zone, waktuSolat]);
}
