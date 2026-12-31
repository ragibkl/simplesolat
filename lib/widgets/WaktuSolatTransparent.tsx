import { startOfMinute } from "date-fns";
import React from "react";
import {
  requestWidgetUpdate,
  TextWidgetStyle,
  WidgetTaskHandlerProps,
} from "react-native-android-widget";

import { PrayerTime } from "@/lib/domain/prayerTime";
import { Zone } from "@/lib/domain/zone";
import { loadSettings } from "@/lib/data/settingsStore";
import { getPrayerData } from "@/lib/service/prayerData";
import { resolveLanguage } from "@/lib/i18n/translate";

import { EmptyTransparent } from "./EmptyTransparent";
import { TimesTable } from "./TimesTable";
import { WaktuSolatWidgetProps } from "./WaktuSolat";
import { getWidgetColumns } from "./widgetColumns";

const textStyle: TextWidgetStyle = {
  color: "#FFFFFF",
  textShadowColor: "#000000",
  textShadowRadius: 1,
  textShadowOffset: { height: 1, width: 1 },
};

export function WaktuSolatTransparent(props: WaktuSolatWidgetProps) {
  const { date, prayerTime, zone, extraTime, lang = "en", size } = props;

  return (
    <TimesTable
      date={date}
      zone={zone}
      lang={lang}
      look={{ fontSize: 11, padding: 8, gap: 4, margin: 2, border: 0 }}
      columns={getWidgetColumns(prayerTime, extraTime, lang)}
      size={size}
      textStyle={textStyle}
      transparent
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
    <WaktuSolatTransparent
      date={date}
      zone={data.zone}
      prayerTime={data.waktuSolat.prayerTime}
      extraTime={widgetExtraTime}
      lang={resolveLanguage(language)}
      size={props.widgetInfo}
    />,
  );
}

export async function waktuSolatTransparentTaskHandler(
  props: WidgetTaskHandlerProps,
) {
  switch (props.widgetAction) {
    case "WIDGET_ADDED":
      props.renderWidget(<EmptyTransparent />);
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

export async function requestWaktuSolatTransparentUpdate(
  date: Date,
  zone: Zone,
  prayerTime: PrayerTime,
) {
  const { widgetExtraTime, language } = await loadSettings();
  await requestWidgetUpdate({
    widgetName: "WaktuSolatTransparent",
    renderWidget: (size) => (
      <WaktuSolatTransparent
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
