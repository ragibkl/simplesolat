import React from "react";
import { PixelRatio } from "react-native";
import { FlexWidget, TextWidgetStyle } from "react-native-android-widget";

import { getMonoStyle } from "@/lib/components/monoui";
import { MonoTextWidget } from "@/lib/components/MonoTextWidget";
import { getTimeText } from "@/lib/domain/prayerTime";
import { getZoneDisplayName, Zone } from "@/lib/domain/zone";
import { dateText, Language } from "@/lib/i18n/translate";

import { columnsFit, fitPlace, fitWidget, WidgetLook, WidgetSize } from "./fit";
import { WaktuColumn } from "./WaktuColumn";
import { WidgetColumn } from "./widgetColumns";
import { WidgetContainer } from "./WidgetContainer";

type TimesTableProps = {
  date: Date;
  zone: Zone;
  lang: Language;
  look: WidgetLook;
  columns: WidgetColumn[];
  // Shown instead of columns when the widget is wide enough for them.
  wideColumns?: WidgetColumn[];
  size?: WidgetSize;
  transparent?: boolean;
  textStyle?: TextWidgetStyle;
};

function columnChars(columns: WidgetColumn[]): number[] {
  return columns.map(({ label, start }) =>
    Math.max(label.length, getTimeText(start).length),
  );
}

// The date and place above a row of prayer times, drawn to fit the widget.
export function TimesTable(props: TimesTableProps) {
  const { date, zone, lang, look, wideColumns, size, transparent } = props;
  const { borderColor } = getMonoStyle();
  const fontScale = PixelRatio.getFontScale() || 1;

  const columns =
    wideColumns && columnsFit(look, columnChars(wideColumns), size, fontScale)
      ? wideColumns
      : props.columns;
  const fit = fitWidget(look, columnChars(columns), size, fontScale);

  const textStyle = { ...props.textStyle, fontSize: fit.fontSize };
  const day = dateText(lang, date);
  const place = fitPlace(getZoneDisplayName(zone), day, fit.headerChars);

  return (
    <WidgetContainer transparent={transparent} style={{ padding: fit.padding }}>
      {fit.showHeader ? (
        <FlexWidget
          style={{
            flexDirection: "row",
            width: "match_parent",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <MonoTextWidget style={textStyle}>{day}</MonoTextWidget>
          <MonoTextWidget style={textStyle}>{place}</MonoTextWidget>
        </FlexWidget>
      ) : null}

      <FlexWidget
        style={{
          flexDirection: "row",
          width: "match_parent",
          marginTop: fit.showHeader ? fit.gap : 0,
          ...(look.border
            ? { borderRadius: 4, borderColor, borderWidth: look.border }
            : {}),
        }}
      >
        {columns.map((column) => (
          <WaktuColumn
            key={column.label}
            date={date}
            label={column.label}
            start={column.start}
            end={column.end}
            textStyle={textStyle}
            wrapperStyle={{ marginVertical: fit.margin }}
          />
        ))}
      </FlexWidget>
    </WidgetContainer>
  );
}
