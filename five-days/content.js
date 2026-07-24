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
  // TEMP: pulled back to today so all 5 days are unlocked for testing.
  // Revert to "2026-07-27" before the actual trip.
  tripStart: "2026-07-18",

  // When you land back. Used for the countdown at the bottom.
  // TODO: confirm the actual landing time — this keeps the old placeholder time (21:40).
  returnAt: "2026-07-31T21:40:00+08:00",

  // Clocks. Use IANA timezone names.
  herZone:  { label: "her", tz: "Asia/Singapore" },
  yourZone: { label: "you", tz: "Asia/Ho_Chi_Minh" },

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
      note: `Hey shan i hope ur not missing me too much! i assure u im doing very well!  I know u know how to take care of urself but dont forget the water! hope work wasnt too rough for u , take this week for urself okay? ik u gotta lock in for the report, dont forget to ask me also, will help in any way i can. ill send u lots of pics yah... lmk if u have anything uw to buy over thr. ill keep a look out for solomons and other things!`,
      // Optional: an audio file you drop next to index.html. Delete the line if unused.
      audio: null,
    },
    {
      title: "Day two",
      note: `babes like ill be sure to have fun over here! Yummy snacks WILL be brought back for u so sit tight and enjoy it!!!drink lots of water okay? MUAH`,
      audio: null,
    },
    {
      title: "Day three",
      note: `Hope everythings going well on ur end! ill be sure to try and take lots of bubbles for u!!`,
      audio: null, // e.g. "day3.m4a"
    },
    {
      title: "Day four",
      note: `LMK if theres anything uw to get cuz ill be back soon! cant wait to see u XOXO

lots of hugs n kisses for u soooon`,
      audio: null,
    },
    {
      title: "Day five",
      note: `im landing and ill make sure to meet u reallll sooon bubbssss MUAH`,
      audio: null,
    },
  ],

  // --- Photo exchange -----------------------------------------
  // Leave both blank and photos still work, but only on the phone
  // that uploaded them. Fill these in and you actually see each other's.
  // Setup is in SETUP.sql — takes about ten minutes.
  supabaseUrl: "https://kbrnsdrmjnkagrweetyh.supabase.co",
  supabaseKey: "sb_publishable_x8TopYdFV9LkOZK_sC5xsw_qLJt40Uc",
  bucket: "moments",
};
