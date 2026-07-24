// ============================================================
// EVERYTHING YOU EDIT IS IN THIS FILE.
// Change what's below and you never need to touch the code.
// ============================================================
export const CONFIG = {

  // The gate picks one of these questions at random every time the page
  // loads. Case and spaces don't matter on answers, and you can list more
  // than one acceptable answer per question. Wrong tries cycle through
  // that question's teases in order, then fall back to its hint for good.
  // Add or remove questions freely — just copy the shape of one.
  questions: [
    {
      question: "Where did we have our first kiss?",
      answers: ["bench", "void deck"],
      teases: [
        "wrong. we were literally sitting there.",
        "still wrong, and honestly a little offended.",
        "last try — ground floor, under the block, on a bench.",
      ],
      hint: "downstairs, under the block, on that bench",
    },
    {
      question: "Who spotted us when we were on our first hangout?",
      answers: ["hui en"],
      teases: [
        "wrong.",
        "still wrong. she saw everything and told everyone.",
        "one more try before i just say the name.",
      ],
      hint: "her name starts with H, and she never let either of us live it down",
    },
    {
      question: "Kick life in the?",
      answers: ["butt"],
      teases: [
        "wrong.",
        "still wrong, come on, you say this one all the time.",
        "last try — it's a body part, and it's the punchline.",
      ],
      hint: "it's the phrase you say right before you actually do something about it",
    },
    {
      question: "Where are we going next May?",
      answers: ["korea"],
      teases: [
        "wrong.",
        "still wrong. we already half-planned this one.",
        "last one — think passport, think next spring.",
      ],
      hint: "the country, not the city",
    },
  ],

  // First full day you're away. Format: YYYY-MM-DD (her local date).
  tripStart: "2026-07-27",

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
