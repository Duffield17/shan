import { CONFIG } from "./content.js";
import { initGate } from "./lib/gate.js";
import { startClocks } from "./lib/clock.js";
import { initStorage } from "./lib/photos.js";
import { renderDays, fillExistingPhotos, openedCount, dayOpensAt } from "./lib/days.js";

async function boot(){
  await initStorage(CONFIG);
  const strip = document.querySelector("#strip");

  renderDays(CONFIG, strip);
  startClocks(CONFIG);
  await fillExistingPhotos(CONFIG, strip);

  // a day can tick over while the page is open
  setInterval(() => {
    const opened = openedCount(strip);
    if (opened < CONFIG.days.length && Date.now() >= dayOpensAt(CONFIG, opened).getTime()) location.reload();
  }, 30000);
}

initGate(CONFIG, boot);
