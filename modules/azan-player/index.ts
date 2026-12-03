import { requireOptionalNativeModule } from "expo";

// One azan to play: at (epoch ms), prayer (fajr, dhuhr, asr, maghrib,
// isha), and the reminder's title and body.
export type AzanItem = {
  at: number;
  prayer: string;
  title: string;
  body: string;
};

// Texts the native side shows: the Stop button and the channel's name.
export type AzanLabels = {
  stop: string;
  channel: string;
};

// Android only; null on iOS.
type AzanPlayerModule = {
  // Replaces all scheduled azans.
  schedule(json: string): Promise<void>;
  // Plays one now (Settings: "Try azan").
  test(json: string): Promise<void>;
  stop(): Promise<void>;
};

export default requireOptionalNativeModule<AzanPlayerModule>("AzanPlayer");
