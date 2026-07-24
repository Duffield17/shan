import { upload, publicUrl, isConnected } from "./photos.js";

export function dayOpensAt(CONFIG, i){
  const [y,m,d] = CONFIG.tripStart.split("-").map(Number);
  return new Date(y, m-1, d + i, 0, 0, 0, 0); // her local midnight
}
function fmtDate(dt){
  return dt.toLocaleDateString(undefined, { weekday:"short", day:"numeric", month:"short" });
}

function lockedCard(CONFIG, i, opensAt){
  const el = document.createElement("article");
  el.className = "print locked";
  el.innerHTML = `
    <div class="sheet">
      <div class="locked-body">
        <p class="locked-line">day ${String(i+1).padStart(2,"0")} &middot; undeveloped</p>
        <p class="locked-time" data-opens="${opensAt.getTime()}">--</p>
        <p class="nag"></p>
      </div>
    </div>`;
  let n = 0;
  el.addEventListener("click", () => {
    el.querySelector(".nag").textContent = CONFIG.nags[n % CONFIG.nags.length];
    n++;
  });
  return el;
}

function openCard(CONFIG, i, opensAt){
  const day = CONFIG.days[i];
  const el = document.createElement("article");
  el.className = "print developing";
  el.style.animationDelay = (i * 90) + "ms";
  el.innerHTML = `
    <div class="sheet">
      <div class="sheet-head">
        <span class="day-no">DAY ${String(i+1).padStart(2,"0")}</span>
        <span class="day-date">${fmtDate(opensAt)}</span>
      </div>
      <h2 class="day-title">${day.title}</h2>
      <p class="note">${day.note.replace(/</g,"&lt;")}</p>
      ${day.audio ? `<audio class="audio" controls preload="none" src="${day.audio}"></audio>` : ""}
      <div class="pair">
        ${slotHTML(i+1, "her", "her day")}
        ${slotHTML(i+1, "him", "my day")}
      </div>
      <p class="pair-stamp">fixed &middot; both in</p>
      <p class="err" hidden></p>
    </div>`;
  return el;
}

function slotHTML(day, who, label){
  return `
    <div>
      <div class="slot" data-day="${day}" data-who="${who}">
        <button class="slot-btn" type="button">
          <span class="plus">+</span><span>add photo</span>
        </button>
        <input type="file" accept="image/*" capture="environment" hidden>
      </div>
      <div class="cap"><span>${label}</span><span class="cap-state"></span></div>
    </div>`;
}

function wireSlot(CONFIG, slot){
  const btn = slot.querySelector(".slot-btn");
  const input = slot.querySelector("input");
  btn.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    slot.classList.add("busy");
    setCap(slot, "sending…");
    try {
      const url = await upload(CONFIG, Number(slot.dataset.day), slot.dataset.who, file);
      showPhoto(slot, url);
    } catch {
      showErr(slot, "didn't send. check your signal and try again.");
      setCap(slot, "");
    }
    slot.classList.remove("busy");
  });
}
function setCap(slot, text){
  slot.parentElement.querySelector(".cap-state").textContent = text;
}
function showErr(slot, msg){
  const p = slot.closest(".sheet").querySelector(".err");
  p.textContent = msg; p.hidden = false;
}
function showPhoto(slot, url){
  if (!url) return;
  slot.querySelector(".slot-btn")?.remove();
  slot.querySelector("input")?.remove();
  const img = new Image();
  img.src = url; img.alt = "";
  slot.appendChild(img);
  setCap(slot, "in");
  checkPair(slot.closest(".pair"));
}
function checkPair(pair){
  if (!pair) return;
  const filled = pair.querySelectorAll(".slot img").length;
  if (filled === 2){
    pair.classList.add("fixed");
    pair.parentElement.querySelector(".pair-stamp").classList.add("on");
  }
}

export function renderDays(CONFIG, strip){
  const now = Date.now();
  CONFIG.days.forEach((_, i) => {
    const opensAt = dayOpensAt(CONFIG, i);
    strip.appendChild(opensAt.getTime() <= now ? openCard(CONFIG, i, opensAt) : lockedCard(CONFIG, i, opensAt));
  });
  strip.querySelectorAll(".slot").forEach(slot => wireSlot(CONFIG, slot));
}

// Pulls anything already uploaded (e.g. by the other phone) into the slots.
export async function fillExistingPhotos(CONFIG, strip){
  if (!isConnected()) return;
  for (const slot of strip.querySelectorAll(".slot")){
    const url = await publicUrl(CONFIG, Number(slot.dataset.day), slot.dataset.who);
    if (url) showPhoto(slot, url);
  }
}

export function openedCount(strip){
  return strip.querySelectorAll(".print:not(.locked)").length;
}
