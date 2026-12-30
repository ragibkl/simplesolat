import { startOfMinute } from "date-fns";
import React from "react";
import {
  requestWidgetUpdate,
  WidgetTaskHandlerProps,
} from "react-native-android-widget";

import { PrayerTime } from "@/lib/domain/prayerTime";
import { Zone } from "@/lib/domain/zone";
import { loadSettings, WidgetExtraTime } from "@/lib/data/settingsStore";
import { getPrayerData } from "@/lib/service/prayerData";
import { Language, resolveLanguage } from "@/lib/i18n/translate";

import { Empty } from "./Empty";
import { WidgetSize } from "./fit";
import { TimesTable } from "./TimesTable";
import { getWidgetColumns } from "./widgetColumns";

export type WaktuSolatWidgetProps = {
  date: Date;
  zone: Zone;
  prayerTime: PrayerTime;
  extraTime?: WidgetExtraTime;
  lang?: Language;
  // The space the home screen gives the widget, in dp.
  size?: WidgetSize;
};

export function WaktuSolat(props: WaktuSolatWidgetProps) {
  const { date, prayerTime, zone, extraTime, lang = "en", size } = props;

  return (
    <TimesTable
      date={date}
      zone={zone}
      lang={lang}
      look={{ fontSize: 11, padding: 8, gap: 4, margin: 2, border: 1 }}
      columns={getWidgetColumns(prayerTime, extraTime, lang)}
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
  const { widgetExtraTime, language } = await loadSettings();

  props.renderWidget(
    <WaktuSolat
      date={date}
      zone={data.zone}
      prayerTime={data.waktuSolat.prayerTime}
      extraTime={widgetExtraTime}
      lang={resolveLanguage(language)}
      size={props.widgetInfo}
    />,
  );
}

export async function waktuSolatWidgetTaskHandler(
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

export async function requestWaktuSolatWidgetUpdate(
  date: Date,
  zone: Zone,
  prayerTime: PrayerTime,
) {
  const { widgetExtraTime, language } = await loadSettings();
  await requestWidgetUpdate({
    widgetName: "WaktuSolat",
    renderWidget: (size) => (
      <WaktuSolat
        date={date}
        zone={zone}
        prayerTime={prayerTime}
        extraTime={widgetExtraTime}
        lang={resolveLanguage(language)}
        size={size}
      />
    ),
    widgetNotFound: () => {},
  });
}
