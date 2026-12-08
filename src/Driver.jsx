import { useState, useEffect } from "react";
import { db } from "./firebase";
import { collection, addDoc, getDocs, query, where, getDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { getMyLocation } from "./location";

export default function Driver({ user }) {
  const [plate, setPlate] = useState("");
  const [savedPlate, setSavedPlate] = useState("");
  const [points, setPoints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [station, setStation] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [me, setMe] = useState(null);

  const AR = (n) => n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const todayKey = new Date().toISOString().slice(0, 10);

  async function loadMe(uid) {
    const byUid = await getDocs(query(collection(db, "users"), where("authUid", "==", uid)));
    if (!byUid.empty) return { id: byUid.docs[0].id, ...byUid.docs[0].data() };
    const direct = await getDoc(doc(db, "users", uid));
    if (direct.exists()) return { id: uid, ...direct.data() };
    return null;
  }

  async function load() {
    try {
      if (!user?.uid) { setLoading(false); return; }
      const m = await loadMe(user.uid);
      setMe(m);
      // لوحة اليوم
      const plateDoc = await getDoc(doc(db, "driverPlates", user.uid + "_" + todayKey));
      if (plateDoc.exists()) setSavedPlate(plateDoc.data().plate || "");
      // نقاط اليوم
      const snap = await getDocs(query(collection(db, "checkpoints"), where("userId", "==", user.uid)));
      const rows = snap.docs.map((d) => {
        const x = d.data();
        const t = x.createdAt?.toDate ? x.createdAt.toDate() : new Date();
        return { ...x, time: t };
      }).filter((r) => r.time.toISOString().slice(0, 10) === todayKey);
      rows.sort((a, b) => b.time - a.time);
      setPoints(rows);
    } catch (e) { console.error(e); }
    setLoading(false);
  }
  useEffect(() => { load(); }, [user]);

  async function savePlate() {
    if (!plate.trim()) { setMsg("أدخل رقم اللوحة"); return; }
    if (!user?.uid) { setMsg("❌ خطأ في الجلسة — أعد الدخول"); return; }
    try {
      await setDoc(doc(db, "driverPlates", user.uid + "_" + todayKey), {
        userId: user.uid, plate: plate.trim(), date: todayKey, name: me?.name || "", createdAt: serverTimestamp(),
      });
      setSavedPlate(plate.trim()); setPlate(""); setMsg("✅ تم تسجيل اللوحة");
    } catch (e) { setMsg("❌ " + e.message); }
  }

  async function addCheckpoint() {
    if (!user?.uid) { setMsg("❌ خطأ في الجلسة — أعد الدخول"); return; }
    setBusy(true); setMsg("جارٍ تحديد موقعك…");
    try {
      const loc = await getMyLocation();
      await addDoc(collection(db, "checkpoints"), {
        userId: user.uid, name: me?.name || "", station: station.trim(),
        plate: savedPlate, location: { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy },
        createdAt: serverTimestamp(),
      });
      setStation(""); setMsg("✅ تم تسجيل النقطة");
      setLoading(true); await load();
    } catch (e) { setMsg("❌ " + e.message); }
    setBusy(false);
  }

  const timeStr = (d) => AR(String(d.getHours() % 12 || 12).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0")) + (d.getHours() >= 12 ? " م" : " ص");

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.title}>الحركة 🚗</div>
        <div style={s.sub}>تسجيل اللوحة ونقاط التحقق</div>
      </div>

      <div style={s.body}>
        {msg && <div style={s.toast}>{msg}</div>}

        {/* لوحة السيارة */}
        <div style={s.card}>
          <div style={s.cardTitle}>سيارة اليوم</div>
          {savedPlate ? (
            <div style={s.plateBox}>🚗 {savedPlate}</div>
          ) : (
            <div style={s.plateRow}>
              <input style={s.input} value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="رقم اللوحة" />
              <button style={s.plateBtn} onClick={savePlate}>تسجيل</button>
            </div>
          )}
        </div>

        {/* تسجيل نقطة */}
        <div style={s.card}>
          <div style={s.cardTitle}>تسجيل نقطة تحقق</div>
          <input style={s.input} value={station} onChange={(e) => setStation(e.target.value)} placeholder="اسم المحطة / العميل (اختياري)" />
          <button style={s.checkBtn} onClick={addCheckpoint} disabled={busy}>
            {busy ? "جارٍ…" : "📍 تسجيل نقطة الآن"}
          </button>
        </div>

        {/* نقاط اليوم */}
        <div style={s.secTitle}>نقاط اليوم ({AR(points.length)})</div>
        {loading && <div style={s.empty}>جارٍ التحميل…</div>}
        {!loading && points.length === 0 && <div style={s.empty}>لا توجد نقاط اليوم</div>}
        {points.map((p, i) => (
          <div key={i} style={s.pRow}>
            <div style={s.pIc}>📍</div>
            <div style={s.pInfo}>
              <div style={s.pName}>{p.station || "نقطة تحقق"}</div>
              <div style={s.pTime}>{timeStr(p.time)}</div>
            </div>
            <a style={s.mapBtn} href={`https://www.google.com/maps?q=${p.location.lat},${p.location.lng}`} target="_blank" rel="noreferrer">خريطة</a>
          </div>
        ))}
      </div>
    </div>
  );
}

const s = {
  wrap: { minHeight: "100vh", background: "#F7F2F5", fontFamily: "system-ui,sans-serif", paddingBottom: "96px" },
  hero: { background: "linear-gradient(160deg,#7B3A63,#6D3056,#46203A)", color: "#fff", padding: "22px 20px 24px", borderRadius: "0 0 30px 30px" },
  title: { fontSize: "19px", fontWeight: 700 },
  sub: { fontSize: "12.5px", opacity: .82, marginTop: "4px" },
  body: { padding: "18px 16px 0", display: "flex", flexDirection: "column", gap: "14px" },
  toast: { background: "#2A1622", color: "#fff", padding: "12px", borderRadius: "12px", fontSize: "14px", textAlign: "center", fontWeight: 600 },
  card: { background: "#fff", borderRadius: "18px", padding: "18px", boxShadow: "0 6px 18px rgba(26,14,22,.07)", border: "1px solid #EFE6EC" },
  cardTitle: { fontSize: "15px", fontWeight: 700, color: "#2A1622", marginBottom: "14px" },
  plateRow: { display: "flex", gap: "10px" },
  input: { flex: 1, width: "100%", border: "1.5px solid #EFE6EC", borderRadius: "14px", background: "#F7F2F5", padding: "0 14px", height: "50px", fontFamily: "inherit", fontSize: "15px", color: "#2A1622", outline: "none", boxSizing: "border-box" },
  plateBtn: { border: "none", borderRadius: "14px", padding: "0 20px", background: "#6D3056", color: "#fff", fontSize: "15px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 },
  plateBox: { fontSize: "22px", fontWeight: 700, color: "#6D3056", textAlign: "center", background: "#FCF8FB", padding: "16px", borderRadius: "14px", letterSpacing: "1px" },
  checkBtn: { width: "100%", border: "none", borderRadius: "14px", height: "54px", background: "linear-gradient(150deg,#2E8B61,#1D7A52)", color: "#fff", fontSize: "16px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", marginTop: "12px" },
  secTitle: { fontSize: "15px", fontWeight: 700, color: "#2A1622", marginTop: "4px" },
  empty: { textAlign: "center", color: "#8A7A84", padding: "30px 20px", fontSize: "14px" },
  pRow: { background: "#fff", borderRadius: "15px", padding: "14px 15px", boxShadow: "0 4px 14px rgba(26,14,22,.06)", border: "1px solid #EFE6EC", display: "flex", alignItems: "center", gap: "13px" },
  pIc: { fontSize: "22px" },
  pInfo: { flex: 1 },
  pName: { fontSize: "14.5px", fontWeight: 700, color: "#2A1622" },
  pTime: { fontSize: "12.5px", color: "#8A7A84", marginTop: "3px" },
  mapBtn: { fontSize: "13px", fontWeight: 700, color: "#003087", background: "#E5EAF4", padding: "9px 14px", borderRadius: "10px", textDecoration: "none", flexShrink: 0 },
};
