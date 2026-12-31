// Works out how to draw a prayer times widget in the space the home screen
// gives it. Rows and columns differ a lot between phones (a 5x9 grid has much
// shorter rows than a 5x6 one), and whatever doesn't fit is cut off, so the
// widget has to adapt: tighter spacing first, then smaller text, and last
// without the date and place, so that the times always show in full.

// All sizes are in dp, except fontSize, which is before the phone's own text
// size setting is applied (sp).
export type WidgetFit = {
  fontSize: number;
  padding: number;
  // Between the date and place line and the times.
  gap: number;
  // Above and below each label and time.
  margin: number;
  showHeader: boolean;
  // How many characters fit on the date and place line.
  headerChars: number;
};

type Spacing = Pick<WidgetFit, "padding" | "gap" | "margin">;

export type WidgetLook = Spacing & { fontSize: number; border: number };

export type WidgetSize = { width: number; height: number };

const TIGHT: Spacing = { padding: 3, gap: 1, margin: 0 };

// JetBrains Mono: every character is 0.6 of the text size wide, and a line is
// 1.32 of it high (rounded up here for pixel rounding).
const CHAR_WIDTH = 0.6;
const LINE_HEIGHT = 1.34;
// Kept free, as launchers round the size they report.
const SPARE = 1;
const COLUMN_SPARE = 1;

// Text sizes as they appear on the screen, in dp.
const SMALLEST_WITH_HEADER = 9;
const SMALLEST = 7;
const LARGEST = 14;
const STEP = 0.5;
// Only a widget made taller than one row gets larger text.
const TALL = 110;

// From the usual spacing to the tight one, so it only tightens as needed.
function spacingsDown(usual: Spacing): Spacing[] {
  return [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    padding: usual.padding + (TIGHT.padding - usual.padding) * t,
    gap: usual.gap + (TIGHT.gap - usual.gap) * t,
    margin: usual.margin + (TIGHT.margin - usual.margin) * t,
  }));
}

function sizesDown(from: number, to: number): number[] {
  const sizes: number[] = [];
  for (let size = from; size > to; size -= STEP) sizes.push(size);
  sizes.push(to);
  return sizes;
}

function fits(
  size: WidgetSize,
  text: number,
  spacing: Spacing,
  border: number,
  columnChars: number[],
  header: boolean,
): boolean {
  const line = text * LINE_HEIGHT;
  const longest = Math.max(...columnChars);
  const width =
    2 * (spacing.padding + border) +
    columnChars.length * (longest * CHAR_WIDTH * text + COLUMN_SPARE);
  const height =
    2 * (spacing.padding + border) +
    2 * (line + 2 * spacing.margin) +
    (header ? line + spacing.gap : 0);
  return width <= size.width && height + SPARE <= size.height;
}

// columnChars: the length of the longest text in each column.
export function fitWidget(
  look: WidgetLook,
  columnChars: number[],
  size: WidgetSize | undefined,
  fontScale = 1,
): WidgetFit {
  const { border } = look;
  const usual: Spacing = {
    padding: look.padding,
    gap: look.gap,
    margin: look.margin,
  };
  const base = look.fontSize * fontScale;

  const result = (text: number, spacing: Spacing, showHeader: boolean) => ({
    fontSize: text / fontScale,
    ...spacing,
    showHeader,
    headerChars: size?.width
      ? Math.floor((size.width - 2 * spacing.padding) / (text * CHAR_WIDTH))
      : Infinity,
  });

  // Some launchers don't report a size (or not yet).
  if (!size || !(size.width > 0) || !(size.height > 0)) {
    return result(base, usual, true);
  }

  const ok = (text: number, spacing: Spacing, header: boolean) =>
    fits(size, text, spacing, border, columnChars, header);

  if (size.height >= TALL && base < LARGEST) {
    const text = sizesDown(LARGEST, base).find((t) => ok(t, usual, true));
    if (text) return result(text, usual, true);
  }
  const spacing = spacingsDown(usual).find((s) => ok(base, s, true));
  if (spacing) return result(base, spacing, true);

  const withHeader = sizesDown(base, Math.min(base, SMALLEST_WITH_HEADER)).find(
    (t) => ok(t, TIGHT, true),
  );
  if (withHeader) return result(withHeader, TIGHT, true);

  const text =
    sizesDown(base, Math.min(base, SMALLEST)).find((t) =>
      ok(t, TIGHT, false),
    ) ?? Math.min(base, SMALLEST);
  // When it's the width that is short, the date and place may still fit.
  return result(text, TIGHT, ok(text, TIGHT, true));
}

// Whether the columns fit at the widget's own text size, or at the size the
// phone's text setting makes of it if that's smaller.
export function columnsFit(
  look: WidgetLook,
  columnChars: number[],
  size: WidgetSize | undefined,
  fontScale = 1,
): boolean {
  if (!size || !(size.width > 0)) return false;
  return fits(
    { width: size.width, height: Infinity },
    look.fontSize * Math.min(fontScale, 1),
    TIGHT,
    look.border,
    columnChars,
    true,
  );
}

// The place name, shortened to what's left beside the date.
export function fitPlace(place: string, date: string, chars: number): string {
  const left = chars - date.length - 1;
  if (place.length <= left) return place;
  return left < 4 ? "" : `${place.slice(0, left - 1).trimEnd()}…`;
}
