import { startOfMinute } from "date-fns";
import React from "react";
import {
  requestWidgetUpdate,
  WidgetTaskHandlerProps,
} from "react-native-android-widget";

import { PrayerTime } from "@/lib/domain/prayerTime";
import { Zone } from "@/lib/domain/zone";
import { getPrayerData } from "@/lib/service/prayerData";
import { compactWidgetExtraTime, loadSettings } from "@/lib/data/settingsStore";
import { resolveLanguage } from "@/lib/i18n/translate";

import { Empty } from "./Empty";
import { TimesTable } from "./TimesTable";
import { WaktuSolatWidgetProps } from "./WaktuSolat";
import { getWidgetColumns } from "./widgetColumns";

// The five prayers. Made wider (5 columns on most phones), it also shows the
// extra time picked in Settings.
export function WaktuSolatCompact(props: WaktuSolatWidgetProps) {
  const {
    date,
    prayerTime,
    zone,
    extraTime = "none",
    lang = "en",
    size,
  } = props;

  return (
    <TimesTable
      date={date}
      zone={zone}
      lang={lang}
      look={{ fontSize: 10, padding: 5, gap: 2, margin: 1, border: 0 }}
      columns={getWidgetColumns(prayerTime, "none", lang)}
      wideColumns={getWidgetColumns(prayerTime, extraTime, lang)}
      size={size}
    />
  );
}

async function updateWaktuSolatAndRender(props: WidgetTaskHandlerProps) {
  const date = startOfMinute(new Date());
  const data = await getPrayerData(date, false);
  if (!data) {
    return;
  }

  const settings = await loadSettings();
  props.renderWidget(
    <WaktuSolatCompact
      date={date}
      zone={data.zone}
      prayerTime={data.waktuSolat.prayerTime}
      extraTime={compactWidgetExtraTime(settings)}
      lang={resolveLanguage(settings.language)}
      size={props.widgetInfo}
    />,
  );
}

export async function waktuSolatCompactTaskHandler(
  props: WidgetTaskHandlerProps,
) {
  switch (props.widgetAction) {
    case "WIDGET_ADDED":
      props.renderWidget(<Empty />);
      await updateWaktuSolatAndRender(props);
      break;

    case "WIDGET_UPDATE":
    case "WIDGET_RESIZED":
      await updateWaktuSolatAndRender(props);
      break;

    case "WIDGET_DELETED":
      // Not needed for now
      break;

    default:
      break;
  }
}

export async function requestWaktuSolatCompactUpdate(
  date: Date,
  zone: Zone,
  prayerTime: PrayerTime,
) {
  const settings = await loadSettings();
  await requestWidgetUpdate({
    widgetName: "WaktuSolatCompact",
    renderWidget: (size) => (
      <WaktuSolatCompact
        date={date}
        zone={zone}
        prayerTime={prayerTime}
        extraTime={compactWidgetExtraTime(settings)}
        lang={resolveLanguage(settings.language)}
        size={size}
      />
    ),
    widgetNotFound: () => {},
  });
}
