const $ = s => document.querySelector(s);
const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// In-memory only, so it re-asks on refresh. No localStorage/sessionStorage.
export function initGate(CONFIG, onUnlock){
  let tries = 0;
  const gate = $("#gate");
  const passInput = $("#pass");
  const picked = CONFIG.questions[Math.floor(Math.random() * CONFIG.questions.length)];
  const answers = picked.answers.map(norm);

  $(".gate-title").textContent = picked.question;

  function unlock(){
    gate.style.transition = "opacity .5s";
    gate.style.opacity = "0";
    setTimeout(() => { gate.remove(); }, 500);
    $("#room").hidden = false;
    onUnlock();
  }
  function tryPass(){
    const val = norm(passInput.value);
    if (!val) return;
    if (answers.includes(val)) { unlock(); return; }
    tries++;
    const box = $(".gate-inner");
    box.classList.remove("shake");
    void box.offsetWidth;
    box.classList.add("shake");
    $("#gate-msg").textContent = tries <= picked.teases.length ? picked.teases[tries - 1] : picked.hint;
    passInput.select();
  }
  $("#gate-go").addEventListener("click", tryPass);
  passInput.addEventListener("keydown", e => { if (e.key === "Enter") tryPass(); });
  setTimeout(() => passInput.focus(), 300);
}
