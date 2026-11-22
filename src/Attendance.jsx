import { useState, useEffect } from "react";
import { auth, db } from "./firebase";
import { collection, query, where, getDocs } from "firebase/firestore";

export default function Attendance() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);

  const AR = (n) => n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const pad = (n) => String(n).padStart(2, "0");
  const days = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

  useEffect(() => {
    async function load() {
      try {
        const u = auth.currentUser;
        if (!u) { setLoading(false); return; }
        const q = query(collection(db, "attendance"), where("userId", "==", u.uid));
        const snap = await getDocs(q);
        const rows = snap.docs.map((d) => {
          const x = d.data();
          const t = x.timestamp?.toDate ? x.timestamp.toDate() : new Date();
          return {
            type: x.type,
            locationName: x.locationName || "",
            distance: x.distance,
            suspicious: x.suspicious,
            date: t,
          };
        });
        rows.sort((a, b) => b.date - a.date);
        setRecords(rows);
      } catch (e) {
        console.error("خطأ قراءة السجلات:", e);
      }
      setLoading(false);
    }
    load();
  }, []);

  const timeStr = (d) => AR(pad(d.getHours() % 12 || 12) + ":" + pad(d.getMinutes())) + (d.getHours() >= 12 ? " م" : " ص");
  const dayStr = (d) => days[d.getDay()] + " " + AR(d.getDate());

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.title}>سجل الحضور</div>
        <div style={s.sub}>{loading ? "جارٍ التحميل…" : AR(records.length) + " سجل"}</div>
      </div>

      <div style={s.list}>
        {loading && <div style={s.empty}>جارٍ تحميل سجلاتك…</div>}
        {!loading && records.length === 0 && (
          <div style={s.empty}>لا توجد سجلات بعد — سجّل حضورك من الشاشة الرئيسية</div>
        )}
        {records.map((r, i) => {
          const isIn = r.type === "in";
          const color = isIn ? "#1D7A52" : "#B23A3A";
          const bg = isIn ? "#E3F2EA" : "#FAE9E9";
          const km = r.distance != null ? (r.distance / 1000).toFixed(1) : null;
          return (
            <div key={i} style={{ ...s.row, borderRight: "4px solid " + color }}>
              <div style={s.info}>
                <div style={s.rowTop}>
                  <span style={{ ...s.badge, background: bg, color: color }}>
                    {isIn ? "دخول" : "خروج"}
                  </span>
                  <span style={s.day}>{dayStr(r.date)}</span>
                </div>
                <div style={s.time}>{timeStr(r.date)}</div>
                <div style={s.loc}>
                  📍 {r.locationName}{km ? " · " + AR(km) + " كم" : ""}
                  {r.suspicious && <span style={s.warn}> ⚠️ مراجعة</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const s = {
  wrap: { minHeight: "100vh", background: "#F7F2F5", fontFamily: "system-ui,sans-serif", paddingBottom: "96px" },
  hero: { background: "linear-gradient(160deg,#7B3A63,#6D3056,#46203A)", color: "#fff", padding: "22px 20px 24px", borderRadius: "0 0 30px 30px" },
  title: { fontSize: "19px", fontWeight: 700 },
  sub: { fontSize: "13px", opacity: .82, marginTop: "6px" },
  list: { padding: "18px 16px 0", display: "flex", flexDirection: "column", gap: "11px" },
  empty: { textAlign: "center", color: "#8A7A84", padding: "50px 20px", fontSize: "14px", lineHeight: 1.7 },
  row: { background: "#fff", borderRadius: "15px", padding: "15px", boxShadow: "0 4px 14px rgba(26,14,22,.06)", border: "1px solid #EFE6EC" },
  info: { flex: 1 },
  rowTop: { display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" },
  badge: { fontSize: "12px", fontWeight: 700, padding: "5px 12px", borderRadius: "9px" },
  day: { fontSize: "13px", color: "#8A7A84", fontWeight: 600 },
  time: { fontSize: "22px", fontWeight: 700, color: "#2A1622", direction: "ltr", textAlign: "right" },
  loc: { fontSize: "13px", color: "#8A7A84", marginTop: "7px" },
  warn: { color: "#B8841F", fontWeight: 600 },
};