import { useState, useEffect } from "react";
import { db } from "./firebase";
import { collection, query, where, getDocs, doc, updateDoc, serverTimestamp } from "firebase/firestore";

export default function Attendance({ user }) {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState(null); // السجل اللي نكتب له إفادة
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const AR = (n) => n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const pad = (n) => String(n).padStart(2, "0");
  const days = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

  async function load() {
    try {
      if (!user?.uid) { setLoading(false); return; }
      const q = query(collection(db, "attendance"), where("userId", "==", user.uid));
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => {
        const x = d.data();
        const t = x.timestamp?.toDate ? x.timestamp.toDate() : new Date();
        return {
          id: d.id,
          type: x.type,
          locationName: x.locationName || "",
          distance: x.distance,
          suspicious: x.suspicious,
          lateMins: x.lateMins || 0,
          earlyLeave: x.earlyLeave || 0,
          justification: x.justification || "",
          fieldVisit: x.fieldVisit,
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
  useEffect(() => { load(); }, [user]);

  const timeStr = (d) => AR(pad(d.getHours() % 12 || 12) + ":" + pad(d.getMinutes())) + (d.getHours() >= 12 ? " م" : " ص");
  const dayStr = (d) => days[d.getDay()] + " " + AR(d.getDate());

  // هل ما زال ضمن نافذة الـ ٣ أيام؟
  function withinWindow(d) {
    const diffDays = (Date.now() - d.getTime()) / 86400000;
    return diffDays <= 3;
  }

  async function saveJustification() {
    if (!text.trim()) { setMsg("اكتب الإفادة"); return; }
    setSaving(true);
    try {
      await updateDoc(doc(db, "attendance", sheet.id), {
        justification: text.trim(),
        justifiedAt: serverTimestamp(),
      });
      setSheet(null);
      setText("");
      setMsg("✅ تم تقديم الإفادة");
      setLoading(true);
      await load();
    } catch (e) {
      setMsg("❌ " + e.message);
    }
    setSaving(false);
  }

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.title}>سجل الحضور</div>
        <div style={s.sub}>{loading ? "جارٍ التحميل…" : AR(records.length) + " سجل"}</div>
      </div>

      <div style={s.list}>
        {msg && <div style={s.toast}>{msg}</div>}
        {loading && <div style={s.empty}>جارٍ تحميل سجلاتك…</div>}
        {!loading && records.length === 0 && (
          <div style={s.empty}>لا توجد سجلات بعد — سجّل حضورك من الشاشة الرئيسية</div>
        )}
        {records.map((r, i) => {
          const isIn = r.type === "in";
          const color = isIn ? "#1D7A52" : "#B23A3A";
          const bg = isIn ? "#E3F2EA" : "#FAE9E9";
          const km = r.distance != null ? (r.distance / 1000).toFixed(1) : null;
          const issue = r.lateMins > 0 ? `متأخر ${AR(r.lateMins)} دقيقة` : (r.earlyLeave > 0 ? `خروج مبكر ${AR(r.earlyLeave)} دقيقة` : "");
          const canJustify = issue && !r.justification && !r.fieldVisit && withinWindow(r.date);
          return (
            <div key={i} style={{ ...s.row, borderRight: "4px solid " + (issue ? "#B8841F" : color) }}>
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

                {issue && (
                  <div style={s.issueBox}>⏰ {issue}</div>
                )}
                {r.justification && (
                  <div style={s.justBox}>📝 إفادتك: {r.justification}</div>
                )}
                {canJustify && (
                  <button style={s.justBtn} onClick={() => { setSheet(r); setText(""); setMsg(""); }}>
                    تقديم إفادة
                  </button>
                )}
                {issue && !r.justification && !r.fieldVisit && !withinWindow(r.date) && (
                  <div style={s.expired}>انتهت مهلة الإفادة (٣ أيام)</div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {sheet && (
        <>
          <div style={s.overlay} onClick={() => setSheet(null)}></div>
          <div style={s.bottomSheet}>
            <div style={s.grip}></div>
            <h3 style={s.sheetTitle}>تقديم إفادة</h3>
            <div style={s.sheetSub}>
              {sheet.lateMins > 0 ? `تأخّر ${AR(sheet.lateMins)} دقيقة` : `خروج مبكر ${AR(sheet.earlyLeave)} دقيقة`}
              {" · "}{dayStr(sheet.date)}
            </div>
            <label style={s.label}>سبب التأخّر / ملاحظتك</label>
            <textarea
              style={s.textarea}
              placeholder="مثال: ظرف طارئ / كنت في استئذان / زحام مروري…"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <button style={s.submit} onClick={saveJustification} disabled={saving}>
              {saving ? "جارٍ الإرسال…" : "إرسال الإفادة"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const s = {
  wrap: { minHeight: "100vh", background: "#F7F2F5", fontFamily: "system-ui,sans-serif", paddingBottom: "96px", position: "relative" },
  hero: { background: "linear-gradient(160deg,#7B3A63,#6D3056,#46203A)", color: "#fff", padding: "22px 20px 24px", borderRadius: "0 0 30px 30px" },
  title: { fontSize: "19px", fontWeight: 700 },
  sub: { fontSize: "13px", opacity: .82, marginTop: "6px" },
  list: { padding: "18px 16px 0", display: "flex", flexDirection: "column", gap: "11px" },
  toast: { background: "#2A1622", color: "#fff", padding: "12px", borderRadius: "12px", fontSize: "14px", textAlign: "center", fontWeight: 600 },
  empty: { textAlign: "center", color: "#8A7A84", padding: "50px 20px", fontSize: "14px", lineHeight: 1.7 },
  row: { background: "#fff", borderRadius: "15px", padding: "15px", boxShadow: "0 4px 14px rgba(26,14,22,.06)", border: "1px solid #EFE6EC" },
  info: { flex: 1 },
  rowTop: { display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" },
  badge: { fontSize: "12px", fontWeight: 700, padding: "5px 12px", borderRadius: "9px" },
  day: { fontSize: "13px", color: "#8A7A84", fontWeight: 600 },
  time: { fontSize: "22px", fontWeight: 700, color: "#2A1622", direction: "ltr", textAlign: "right" },
  loc: { fontSize: "13px", color: "#8A7A84", marginTop: "7px" },
  warn: { color: "#B8841F", fontWeight: 600 },
  issueBox: { marginTop: "10px", background: "#F8EFD9", color: "#B8841F", padding: "9px 12px", borderRadius: "10px", fontSize: "13px", fontWeight: 700 },
  justBox: { marginTop: "8px", background: "#F7F2F5", color: "#2A1622", padding: "9px 12px", borderRadius: "10px", fontSize: "13px", lineHeight: 1.6 },
  justBtn: { marginTop: "10px", width: "100%", border: "1.5px solid #6D3056", borderRadius: "12px", height: "42px", background: "#FCF8FB", color: "#6D3056", fontSize: "14px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" },
  expired: { marginTop: "8px", fontSize: "12px", color: "#8A7A84", textAlign: "center" },
  overlay: { position: "fixed", inset: 0, background: "rgba(26,14,22,.5)", zIndex: 90 },
  bottomSheet: { position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 0, width: "100%", maxWidth: "430px", background: "#fff", borderRadius: "26px 26px 0 0", zIndex: 95, padding: "10px 20px 30px" },
  grip: { width: "40px", height: "4.5px", background: "#EFE6EC", borderRadius: "4px", margin: "8px auto 16px" },
  sheetTitle: { fontSize: "18px", fontWeight: 700, textAlign: "center", color: "#2A1622" },
  sheetSub: { fontSize: "13px", color: "#8A7A84", textAlign: "center", marginTop: "6px", marginBottom: "18px" },
  label: { display: "block", fontSize: "13.5px", fontWeight: 600, color: "#2A1622", marginBottom: "8px" },
  textarea: { width: "100%", border: "1.5px solid #EFE6EC", borderRadius: "14px", background: "#F7F2F5", padding: "14px", fontFamily: "inherit", fontSize: "14.5px", color: "#2A1622", resize: "none", outline: "none", minHeight: "90px", boxSizing: "border-box" },
  submit: { width: "100%", border: "none", borderRadius: "14px", height: "54px", background: "linear-gradient(150deg,#2E8B61,#1D7A52)", color: "#fff", fontSize: "16px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", marginTop: "16px" },
};
