let sb = null;

// Dynamic import so the page still works when Supabase isn't configured.
export async function initStorage(CONFIG){
  if (!CONFIG.supabaseUrl || !CONFIG.supabaseKey) return;
  try {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey);
  } catch { sb = null; }
}

export function isConnected(){
  return !!sb;
}

const pathFor = (day, who) => `d${day}-${who}.jpg`;

export async function publicUrl(CONFIG, day, who){
  if (!sb) return null;
  const { data } = sb.storage.from(CONFIG.bucket).getPublicUrl(pathFor(day, who));
  if (!data?.publicUrl) return null;
  const url = data.publicUrl + "?t=" + Date.now();
  try {
    const r = await fetch(url, { method: "HEAD" });
    return r.ok ? url : null;
  } catch { return null; }
}

export async function upload(CONFIG, day, who, file){
  if (!sb) return URL.createObjectURL(file); // local-only preview
  const { error } = await sb.storage.from(CONFIG.bucket)
    .upload(pathFor(day, who), file, { upsert: true, contentType: file.type || "image/jpeg" });
  if (error) throw error;
  return await publicUrl(CONFIG, day, who);
}
