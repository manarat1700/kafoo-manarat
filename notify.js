// notify.js — إشعارات المتصفح (المستوى ٢)

// طلب إذن الإشعارات
export async function askNotifyPermission() {
  if (!("Notification" in window)) {
    return { ok: false, reason: "المتصفح لا يدعم الإشعارات" };
  }
  if (Notification.permission === "granted") {
    return { ok: true };
  }
  if (Notification.permission === "denied") {
    return { ok: false, reason: "الإشعارات محظورة — فعّلها من إعدادات المتصفح" };
  }
  const perm = await Notification.requestPermission();
  return perm === "granted"
    ? { ok: true }
    : { ok: false, reason: "لم يتم السماح بالإشعارات" };
}

// حالة الإذن الحالية
export function notifyState() {
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission; // "granted" | "denied" | "default"
}

// إرسال إشعار (يشتغل فقط لو الإذن ممنوح)
export function sendNotify(title, body) {
  try {
    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    const n = new Notification(title, {
      body: body || "",
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      dir: "rtl",
      lang: "ar",
    });
    // صوت تنبيه بسيط
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.25;
      o.start();
      o.stop(ctx.currentTime + 0.35);
    } catch (e) {}
    setTimeout(() => n.close(), 8000);
  } catch (e) {
    console.error("notify error:", e);
  }
}
