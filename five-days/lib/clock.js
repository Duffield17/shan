const $ = s => document.querySelector(s);

export function hms(ms){
  const s = Math.max(0, Math.floor(ms/1000));
  const d = Math.floor(s/86400), h = Math.floor(s%86400/3600),
        m = Math.floor(s%3600/60), ss = s%60;
  const p = n => String(n).padStart(2,"0");
  return d > 0 ? `${d}d ${p(h)}:${p(m)}:${p(ss)}` : `${p(h)}:${p(m)}:${p(ss)}`;
}

function zoneTime(tz){
  try { return new Date().toLocaleTimeString("en-GB", { timeZone: tz, hour:"2-digit", minute:"2-digit" }); }
  catch { return "--:--"; }
}

// Drives the two clocks, the return countdown, and any live "opens in" times.
export function startClocks(CONFIG){
  function ticker(){
    $("#her-time").textContent  = zoneTime(CONFIG.herZone.tz);
    $("#your-time").textContent = zoneTime(CONFIG.yourZone.tz);
    $("#her-label").textContent  = CONFIG.herZone.label;
    $("#your-label").textContent = CONFIG.yourZone.label;
    const left = new Date(CONFIG.returnAt) - new Date();
    $("#countdown").textContent = left <= 0 ? "i'm already there" : hms(left);
    document.querySelectorAll("[data-opens]").forEach(el => {
      el.textContent = hms(Number(el.dataset.opens) - Date.now());
    });
  }
  ticker();
  setInterval(ticker, 1000);
}
