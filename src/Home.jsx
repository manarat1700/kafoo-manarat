import { useState, useEffect } from "react";
import { db } from "./firebase";
import { collection, addDoc, query, where, getDocs, getDoc, doc, serverTimestamp } from "firebase/firestore";
import { getMyLocation, checkSpecificZone, checkSuspicious } from "./location";
import { askNotifyPermission, notifyState } from "./notify";

export default function Home({ user, profile, onLogout }) {
  const [now, setNow] = useState(new Date());
  const [checkedIn, setCheckedIn] = useState(false);
  const [inTime, setInTime] = useState(null);
  const [outTime, setOutTime] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [me, setMe] = useState(profile || null);
  const [notifPerm, setNotifPerm] = useState(notifyState());

  // الساعة الحية
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // قراءة بيانات الموظف إن لم تصل
  useEffect(() => {
    async function loadMe() {
      if (me?.locationName !== undefined) return;
      if (!user?.uid) return;
      const byUid = await getDocs(query(collection(db, "users"), where("authUid", "==", user.uid)));
      if (!byUid.empty) { setMe({ id: byUid.docs[0].id, ...byUid.docs[0].data() }); return; }
      const direct = await getDoc(doc(db, "users", user.uid));
      if (direct.exists()) setMe({ id: user.uid, ...direct.data() });
    }
    loadMe();
  }, [user]);

  // قراءة آخر حالة حضور
  useEffect(() => {
    async function loadLast() {
      try {
        if (!user?.uid) return;
        const snap = await getDocs(query(collection(db, "attendance"), where("userId", "==", user.uid)));
        let last = null;
        snap.forEach((d) => {
          const x = d.data();
          const t = x.timestamp?.toDate ? x.timestamp.toDate() : new Date(0);
          if (!last || t > last.time) last = { type: x.type, time: t };
        });
        if (last) {
          setCheckedIn(last.type === "in");
          if (last.type === "in") setInTime(last.time);
          else setOutTime(last.time);
        }
      } catch (e) {
        console.error(e);
      }
    }
    loadLast();
  }, [user]);

  async function enableNotif() {
    const res = await askNotifyPermission();
    setNotifPerm(notifyState());
    if (res.ok) setStatus("✅ تم تفعيل الإشعارات");
    else setStatus("⚠️ " + (res.reason || "تعذّر تفعيل الإشعارات"));
  }

  const AR = (n) => n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const pad = (n) => String(n).padStart(2, "0");
  const timeStr = (d) => AR(pad(d.getHours() % 12 || 12) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()));
  const ampm = now.getHours() >= 12 ? "م" : "ص";
  const days = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const months = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  const dateStr = days[now.getDay()] + "، " + AR(now.getDate()) + " " + months[now.getMonth()] + " " + AR(now.getFullYear());

  const isOfficeEmployee = me?.locationName === "المكتب الرئيسي";

  // تسجيل حضور/انصراف — يتحقق من موقع الموظف المخصّص
  async function record(type, fieldVisit) {
    if (!me?.locationName) {
      setStatus("❌ لم يُحدّد موقعك — راجع الإدارة");
      return;
    }
    setBusy(true);
    setStatus("جارٍ تحديد موقعك…");
    try {
      const loc = await getMyLocation();
      const susp = checkSuspicious(loc);
      const targetLocation = fieldVisit ? "الزيارات المنزلية" : me.locationName;
      const zone = await checkSpecificZone(loc.lat, loc.lng, targetLocation);

      if (!zone.found) {
        setStatus("❌ الموقع غير معرّف في النظام — راجع الإدارة");
        setBusy(false);
        return;
      }

      if (!zone.inZone) {
        const km = (zone.dist / 1000).toFixed(1);
        setStatus("❌ خارج النطاق (" + zone.name + ") — تبعد " + AR(km) + " كم");
        setBusy(false);
        return;
      }

      await addDoc(collection(db, "attendance"), {
        userId: user.uid,
        phone: user.phone || "",
        type: type,
        timestamp: serverTimestamp(),
        location: { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy },
        locationName: zone.name,
        distance: zone.dist,
        fieldVisit: !!fieldVisit,
        suspicious: susp.suspicious,
        suspiciousFlags: susp.flags,
      });

      if (type === "in") { setCheckedIn(true); setInTime(new Date()); }
      else { setCheckedIn(false); setOutTime(new Date()); }

      let msg = "✅ تم " + (type === "in" ? "تسجيل الحضور" : "تسجيل الانصراف");
      if (fieldVisit) msg += " (زيارة ميدانية)";
      msg += " — " + zone.name;
      if (susp.suspicious) msg += " ⚠️";
      setStatus(msg);
    } catch (e) {
      setStatus("❌ " + e.message);
    }
    setBusy(false);
  }

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.top}>
          <div style={s.iconBtn} onClick={() => onLogout && onLogout()} title="خروج">⏻</div>
          <div style={s.iconBtn}>🔔</div>
        </div>
        <div style={s.greet}>
          <div style={s.hi}>مرحباً بك</div>
          <div style={s.name}>{me?.name || user?.phone || "موظف منارات"}</div>
          <div style={s.date}>{dateStr}</div>
        </div>
        <div style={s.clock}>
          <span style={s.ampm}>{ampm}</span>
          <span style={s.time}>{timeStr(now)}</span>
        </div>
      </div>

      <div style={s.card}>
        <div style={s.shiftName}>
          {me?.locationName ? "موقعك: " + me.locationName : "الشفت العام المرن"}
        </div>
        <div style={s.divider}></div>

        <div style={s.actions}>
          <button
            style={{ ...s.btn, ...s.btnOut, ...((checkedIn && !busy) ? {} : s.disabled) }}
            onClick={() => record("out", false)}
            disabled={!checkedIn || busy}
          >
            تسجيل الخروج
          </button>
          <button
            style={{ ...s.btn, ...s.btnIn, ...((!checkedIn && !busy) ? {} : s.disabled) }}
            onClick={() => record("in", false)}
            disabled={checkedIn || busy}
          >
            تسجيل الدخول
          </button>
        </div>

        {isOfficeEmployee && (
          <button
            style={{ ...s.fieldBtn, ...(busy ? s.disabled : {}) }}
            onClick={() => record("in", true)}
            disabled={busy}
          >
            تسجيل زيارة ميدانية 🚗
          </button>
        )}

        {status && <div style={s.status}>{status}</div>}
      </div>

      {notifPerm !== "granted" && (
        <div style={s.notifCard}>
          <div style={s.notifText}>
            🔔 فعّل الإشعارات لتصلك طلبات إثبات التواجد وتحديثات طلباتك
          </div>
          <button style={s.notifBtn} onClick={enableNotif}>تفعيل الإشعارات</button>
        </div>
      )}

      <div style={s.chips}>
        <div style={s.chip}>
          <div style={s.chipLbl}>تسجيل الخروج</div>
          <div style={s.chipVal}>{outTime ? timeStr(outTime) : "٠٠:٠٠:٠٠"}</div>
        </div>
        <div style={s.chip}>
          <div style={s.chipLbl}>تسجيل الدخول</div>
          <div style={s.chipVal}>{inTime ? timeStr(inTime) : "٠٠:٠٠:٠٠"}</div>
        </div>
      </div>
    </div>
  );
}

const s = {
  wrap: { minHeight: "100vh", background: "#F7F2F5", fontFamily: "system-ui,sans-serif", paddingBottom: "96px" },
  hero: { background: "linear-gradient(160deg,#7B3A63,#6D3056,#46203A)", color: "#fff", padding: "22px 22px 70px", borderRadius: "0 0 34px 34px" },
  top: { display: "flex", justifyContent: "space-between" },
  iconBtn: { width: "44px", height: "44px", borderRadius: "14px", background: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.18)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "20px", cursor: "pointer" },
  greet: { textAlign: "center", marginTop: "6px" },
  hi: { fontSize: "14px", opacity: .85 },
  name: { fontSize: "20px", fontWeight: 700, marginTop: "2px" },
  date: { fontSize: "12.5px", opacity: .8, marginTop: "8px" },
  clock: { textAlign: "center", marginTop: "14px", display: "flex", alignItems: "baseline", justifyContent: "center", gap: "8px" },
  time: { fontSize: "48px", fontWeight: 700 },
  ampm: { fontSize: "20px", opacity: .9 },
  card: { background: "#fff", margin: "-46px 18px 0", borderRadius: "22px", padding: "20px", boxShadow: "0 10px 30px rgba(26,14,22,.10)", position: "relative", zIndex: 5 },
  shiftName: { fontSize: "16px", fontWeight: 700, textAlign: "center", color: "#2A1622", paddingBottom: "16px" },
  divider: { height: "1px", background: "#EFE6EC", marginBottom: "16px" },
  actions: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "13px" },
  btn: { border: "none", borderRadius: "16px", padding: "18px 14px", fontSize: "16.5px", fontWeight: 700, color: "#fff", cursor: "pointer", fontFamily: "inherit" },
  btnIn: { background: "linear-gradient(150deg,#2E8B61,#1D7A52)" },
  btnOut: { background: "linear-gradient(150deg,#C24747,#A93333)" },
  fieldBtn: { width: "100%", border: "1.5px solid #C8A96E", borderRadius: "14px", padding: "14px", marginTop: "13px", background: "#FBF6EC", color: "#8A6D2E", fontSize: "15px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" },
  disabled: { opacity: .4, cursor: "not-allowed" },
  status: { marginTop: "16px", padding: "12px", borderRadius: "12px", background: "#F7F2F5", fontSize: "14px", fontWeight: 600, color: "#2A1622", textAlign: "center", lineHeight: 1.6 },
  notifCard: { background: "#fff", margin: "16px 18px 0", borderRadius: "16px", padding: "16px", border: "1.5px solid #EFE6EC", boxShadow: "0 4px 14px rgba(26,14,22,.06)", textAlign: "center" },
  notifText: { fontSize: "13.5px", color: "#2A1622", lineHeight: 1.7, marginBottom: "12px" },
  notifBtn: { width: "100%", border: "none", borderRadius: "13px", height: "48px", background: "linear-gradient(150deg,#7B3A63,#6D3056)", color: "#fff", fontSize: "15px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" },
  chips: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "13px", margin: "16px 18px 0" },
  chip: { background: "#fff", borderRadius: "16px", padding: "15px 16px", border: "1px solid #EFE6EC" },
  chipLbl: { fontSize: "13px", color: "#8A7A84", fontWeight: 500 },
  chipVal: { fontSize: "21px", fontWeight: 700, color: "#2A1622", marginTop: "6px" },
};
