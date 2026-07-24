// ============================================================
// EVERYTHING YOU EDIT IS IN THIS FILE.
// Change what's below and you never need to touch the code.
// ============================================================
export const CONFIG = {

  // The gate asks a question instead of a plain password.
  question: "What's our comfort meal?",
  // Any of these count as correct. Case and spaces don't matter.
  passphrase: ["hotpot", "salmon", "cai fan"],
  // Wrong tries cycle through these in order, teasing her a little each
  // time, before falling back to the hint below for good.
  teases: [
    "wrong. and you know this one.",
    "still wrong. i'm a little concerned, honestly.",
    "okay, last tease before i just tell you.",
  ],
  // Shown once she's burned through all the teases above.
  hint: "the thing we order when neither of us can be bothered to decide",

  // First full day you're away. Format: YYYY-MM-DD (her local date).
  tripStart: "2026-08-03",

  // When you land back. Used for the countdown at the bottom.
  returnAt: "2026-08-08T21:40:00+08:00",

  // Clocks. Use IANA timezone names.
  herZone:  { label: "her", tz: "Asia/Singapore" },
  yourZone: { label: "you", tz: "Asia/Seoul" },

  // Shown on a locked day when she taps it anyway.
  nags: [
    "nope. locked. go to sleep.",
    "changing your phone's date is cheating and i will know.",
    "tomorrow. i promise it's worth the wait.",
  ],

  // The five days. Write these properly — this part is the actual gift.
  days: [
    {
      title: "Day one",
      note: `Replace this with a real note.

Long enough that she has to sit down for it. This is the one that sets the tone, so make it the sincere one — the jokes have four more days to land.`,
      // Optional: an audio file you drop next to index.html. Delete the line if unused.
      audio: null,
    },
    {
      title: "Day two",
      note: `Shorter. Funnier. Tell her the dumbest thing that's happened to you so far.`,
      audio: null,
    },
    {
      title: "Day three",
      note: `Midpoint. This is the day it starts to drag for her, so this is where the voice memo goes.

Record it on your phone, save it as day3.m4a next to this file, and set audio below.`,
      audio: null, // e.g. "day3.m4a"
    },
    {
      title: "Day four",
      note: `Ask her something and make her answer it. Not "how are you" — something she'd have to think about.

Tell her to screenshot the answer and send it to you.`,
      audio: null,
    },
    {
      title: "Day five",
      note: `What you're doing the second you land. Be specific. Names of places, times, what she should wear.

End it here, don't trail off.`,
      audio: null,
    },
  ],

  // --- Photo exchange -----------------------------------------
  // Leave both blank and photos still work, but only on the phone
  // that uploaded them. Fill these in and you actually see each other's.
  // Setup is in SETUP.sql — takes about ten minutes.
  supabaseUrl: "",
  supabaseKey: "",
  bucket: "moments",
};
