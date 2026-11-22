import { useState, useEffect } from "react";
import { auth, db } from "./firebase";
import { collection, addDoc, getDoc, getDocs, query, where, doc, serverTimestamp } from "firebase/firestore";

export default function Requests() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [me, setMe] = useState(null); // بيانات الموظف (الرصيد)
  const [form, setForm] = useState({ type: "leave", leaveType: "annual", otherLeaveName: "", reason: "", from: "", to: "", permDate: "", startTime: "", endTime: "" });

  const AR = (n) => n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);

  function daysBetween(from, to) {
    if (!from || !to) return 0;
    const a = new Date(from), b = new Date(to);
    return Math.round((b - a) / 86400000) + 1;
  }

  async function loadMe(u) {
    try {
      const byUid = await getDocs(query(collection(db, "users"), where("authUid", "==", u.uid)));
      if (!byUid.empty) return { id: byUid.docs[0].id, ...byUid.docs[0].data() };
      const direct = await getDoc(doc(db, "users", u.uid));
      if (direct.exists()) return { id: u.uid, ...direct.data() };
    } catch (e) { console.error(e); }
    return null;
  }

  async function load() {
    try {
      const u = auth.currentUser;
      if (!u) { setLoading(false); return; }
      setMe(await loadMe(u));
      const q = query(collection(db, "requests"), where("userId", "==", u.uid));
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => {
        const x = d.data();
        const t = x.createdAt?.toDate ? x.createdAt.toDate() : new Date();
        return { ...x, date: t };
      });
      rows.sort((a, b) => b.date - a.date);
      setRecords(rows);
    } catch (e) { console.error(e); }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  function minutesBetween(start, end) {
    const [sh, sm] = start.split(":").map(Number);
    const [eh, em] = end.split(":").map(Number);
    return (eh * 60 + em) - (sh * 60 + sm);
  }

  async function validatePermission() {
    const { permDate, startTime, endTime } = form;
    if (!permDate || !startTime || !endTime) return "أدخل التاريخ ووقت البداية والنهاية";
    const mins = minutesBetween(startTime, endTime);
    if (mins <= 0) return "وقت النهاية يجب أن يكون بعد البداية";
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const d = new Date(permDate); d.setHours(0, 0, 0, 0);
    const diffDays = Math.abs(Math.round((d - today) / 86400000));
    if (diffDays > 3) return "التاريخ خارج النطاق المسموح (٣ أيام قبل أو بعد)";
    const u = auth.currentUser;
    const q = query(collection(db, "requests"), where("userId", "==", u.uid), where("type", "==", "perm"));
    const snap = await getDocs(q);
    let dayMins = 0, monthMins = 0;
    const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    snap.forEach((docu) => {
      const x = docu.data();
      if (x.status === "rejected") return;
      const pd = new Date(x.permDate);
      if (x.permDate === permDate) dayMins += x.durationMins || 0;
      if (pd >= firstOfMonth) monthMins += x.durationMins || 0;
    });
    if (dayMins + mins > 180) return `تجاوز حد اليوم (٣ ساعات). تُحتسب كتأخّر.`;
    if (monthMins + mins > 540) return `تجاوز حد الشهر (٩ ساعات). تُحتسب كتأخّر.`;
    return null;
  }

  function validateLeave() {
    if (!form.from || !form.to) return "أدخل تاريخ البداية والنهاية";
    const days = daysBetween(form.from, form.to);
    if (days <= 0) return "تاريخ النهاية يجب أن يكون بعد البداية";
    if (form.leaveType === "annual") {
      const bal = Number(me?.annualBalance ?? 0);
      if (days > bal) return `لا يوجد رصيد كافٍ — رصيدك السنوي ${AR(bal)} يوم، وطلبت ${AR(days)} يوم`;
    }
    if (form.leaveType === "emergency") {
      const bal = Number(me?.emergencyBalance ?? 0);
      if (days > bal) return `لا يوجد رصيد كافٍ — رصيد الاضطراري ${AR(bal)} يوم، وطلبت ${AR(days)} يوم`;
    }
    if (form.leaveType === "other" && !form.otherLeaveName.trim()) return "اكتب نوع الإجازة";
    return null;
  }

  async function submit() {
    setErr("");
    let payload = { type: form.type };

    if (form.type === "perm") {
      const problem = await validatePermission();
      if (problem) { setErr(problem); return; }
      payload.permDate = form.permDate; payload.startTime = form.startTime; payload.endTime = form.endTime;
      payload.durationMins = minutesBetween(form.startTime, form.endTime); payload.reason = form.reason.trim();
    } else if (form.type === "leave") {
      const problem = validateLeave();
      if (problem) { setErr(problem); return; }
      payload.leaveType = form.leaveType;
      if (form.leaveType === "other") payload.otherLeaveName = form.otherLeaveName.trim();
      payload.from = form.from; payload.to = form.to; payload.reason = form.reason.trim();
    } else {
      if (!form.reason.trim()) { setErr("اكتب سبب الطلب"); return; }
      payload.reason = form.reason.trim(); payload.from = form.from; payload.to = form.to;
    }

    setSaving(true);
    try {
      const u = auth.currentUser;
      const dept = me?.dept || "";
      const myRole = me?.role || "employee";
      let hasSupervisor = false;
      if (myRole === "employee" && dept) {
        const sup = await getDocs(query(collection(db, "users"), where("role", "==", "supervisor"), where("dept", "==", dept)));
        hasSupervisor = !sup.empty;
      }
      const status = hasSupervisor ? "pending_supervisor" : "pending_manager";
      await addDoc(collection(db, "requests"), {
        ...payload, userId: u.uid, phone: u.phoneNumber || "", dept: dept, status, createdAt: serverTimestamp(),
      });
      setSheet(false);
      setForm({ type: "leave", leaveType: "annual", otherLeaveName: "", reason: "", from: "", to: "", permDate: "", startTime: "", endTime: "" });
      setLoading(true); await load();
    } catch (e) { setErr("خطأ: " + e.message); }
    setSaving(false);
  }

  const icon = { leave: "🌴", perm: "🕐", fix: "✏️" };
  const typeName = { leave: "إجازة", perm: "استئذان", fix: "تعديل حضور" };
  const leaveTypeName = { annual: "سنوية", emergency: "اضطرارية", other: "أخرى" };
  const stName = { pending_supervisor: "بانتظار المشرف", pending_manager: "بانتظار المدير", approved: "مقبول", rejected: "مرفوض" };
  const stColor = { pending_supervisor: "#B8841F", pending_manager: "#003087", approved: "#1D7A52", rejected: "#B23A3A" };
  const stBg = { pending_supervisor: "#F8EFD9", pending_manager: "#E5EAF4", approved: "#E3F2EA", rejected: "#FAE9E9" };

  const leaveDays = daysBetween(form.from, form.to);

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.title}>الطلبات</div>
        <div style={s.sub}>{loading ? "جارٍ التحميل…" : AR(records.length) + " طلب"}</div>
        {me && (
          <div style={s.balRow}>
            <div style={s.balCard}><div style={s.balN}>{AR(me.annualBalance ?? 0)}</div><div style={s.balL}>رصيد سنوي</div></div>
            <div style={s.balCard}><div style={s.balN}>{AR(me.emergencyBalance ?? 0)}</div><div style={s.balL}>اضطراري</div></div>
          </div>
        )}
      </div>

      <div style={s.list}>
        {loading && <div style={s.empty}>جارٍ التحميل…</div>}
        {!loading && records.length === 0 && <div style={s.empty}>لا توجد طلبات — أضف طلباً بزر +</div>}
        {records.map((r, i) => (
          <div key={i} style={s.card}>
            <div style={s.top}>
              <div style={s.ic}>{icon[r.type]}</div>
              <div style={s.meta}>
                <div style={s.rt}>{typeName[r.type]}{r.type === "leave" && r.leaveType ? " · " + leaveTypeName[r.leaveType] : ""}</div>
                <div style={s.rs}>{r.leaveType === "other" && r.otherLeaveName ? r.otherLeaveName + " — " : ""}{r.reason || ""}</div>
              </div>
              <div style={{ ...s.badge, background: stBg[r.status] || "#F7F2F5", color: stColor[r.status] || "#8A7A84" }}>{stName[r.status] || r.status}</div>
            </div>
            {r.type === "perm" && <div style={s.foot}>📅 {r.permDate} · {r.startTime} ← {r.endTime}</div>}
            {r.type !== "perm" && r.from && <div style={s.foot}>📅 {r.from} ← {r.to} ({AR(daysBetween(r.from, r.to))} يوم)</div>}
            {r.status === "rejected" && r.rejectReason && <div style={s.rejectNote}>سبب الرفض: {r.rejectReason}</div>}
          </div>
        ))}
      </div>

      <button style={s.fab} onClick={() => { setSheet(true); setErr(""); }}>＋</button>

      {sheet && (
        <>
          <div style={s.overlay} onClick={() => setSheet(false)}></div>
          <div style={s.sheet}>
            <div style={s.grip}></div>
            <h3 style={s.sheetTitle}>طلب جديد</h3>

            <div style={s.typeRow}>
              {["leave", "perm", "fix"].map((t) => (
                <div key={t} style={{ ...s.typeBtn, ...(form.type === t ? s.typeOn : {}) }} onClick={() => { setForm({ ...form, type: t }); setErr(""); }}>
                  <div style={{ fontSize: "22px" }}>{icon[t]}</div><div>{typeName[t]}</div>
                </div>
              ))}
            </div>

            {form.type === "leave" && (
              <>
                <label style={s.label}>نوع الإجازة</label>
                <div style={s.typeRow}>
                  {["annual", "emergency", "other"].map((lt) => (
                    <div key={lt} style={{ ...s.typeBtn, ...(form.leaveType === lt ? s.typeOn : {}) }} onClick={() => { setForm({ ...form, leaveType: lt }); setErr(""); }}>
                      {leaveTypeName[lt]}
                    </div>
                  ))}
                </div>
                {form.leaveType === "other" && (
                  <>
                    <label style={s.label}>نوع الإجازة (اكتبها)</label>
                    <input style={s.input} value={form.otherLeaveName} onChange={(e) => setForm({ ...form, otherLeaveName: e.target.value })} placeholder="مثال: إجازة وضع / وفاة / مرافق" />
                    <div style={s.policy}>الإجازات الأخرى تُراجع يدوياً (لا تُخصم من الرصيد)</div>
                  </>
                )}
                <div style={s.dateRow}>
                  <div style={{ flex: 1 }}><label style={s.label}>من</label><input style={s.input} type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} /></div>
                  <div style={{ flex: 1 }}><label style={s.label}>إلى</label><input style={s.input} type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} /></div>
                </div>
                {leaveDays > 0 && <div style={s.daysNote}>المدة: {AR(leaveDays)} يوم</div>}
                <label style={s.label}>ملاحظات (اختياري)</label>
                <textarea style={s.textarea} placeholder="ملاحظات…" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </>
            )}

            {form.type === "perm" && (
              <>
                <label style={s.label}>تاريخ الاستئذان</label>
                <input style={s.input} type="date" value={form.permDate} onChange={(e) => setForm({ ...form, permDate: e.target.value })} />
                <div style={s.dateRow}>
                  <div style={{ flex: 1 }}><label style={s.label}>من الساعة</label><input style={s.input} type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /></div>
                  <div style={{ flex: 1 }}><label style={s.label}>إلى الساعة</label><input style={s.input} type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} /></div>
                </div>
                <label style={s.label}>السبب (اختياري)</label>
                <textarea style={s.textarea} placeholder="سبب الاستئذان…" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
                <div style={s.policy}>الحد: ٣ ساعات/يوم · ٩ ساعات/شهر · خلال ٣ أيام</div>
              </>
            )}

            {form.type === "fix" && (
              <>
                <label style={s.label}>السبب</label>
                <textarea style={s.textarea} placeholder="تفاصيل تعديل الحضور…" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </>
            )}

            {err && <div style={s.error}>{err}</div>}
            <button style={s.submit} onClick={submit} disabled={saving}>{saving ? "جارٍ الإرسال…" : "إرسال الطلب"}</button>
          </div>
        </>
      )}
    </div>
  );
}

const s = {
  wrap: { minHeight: "100vh", background: "#F7F2F5", fontFamily: "system-ui,sans-serif", paddingBottom: "96px", position: "relative" },
  hero: { background: "linear-gradient(160deg,#7B3A63,#6D3056,#46203A)", color: "#fff", padding: "22px 20px 20px", borderRadius: "0 0 30px 30px" },
  title: { fontSize: "19px", fontWeight: 700 },
  sub: { fontSize: "13px", opacity: .82, marginTop: "6px" },
  balRow: { display: "flex", gap: "10px", marginTop: "16px" },
  balCard: { flex: 1, background: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.14)", borderRadius: "14px", padding: "12px", textAlign: "center" },
  balN: { fontSize: "24px", fontWeight: 700 },
  balL: { fontSize: "11.5px", opacity: .85, marginTop: "3px" },
  list: { padding: "18px 16px 0", display: "flex", flexDirection: "column", gap: "12px" },
  empty: { textAlign: "center", color: "#8A7A84", padding: "50px 20px", fontSize: "14px", lineHeight: 1.7 },
  card: { background: "#fff", borderRadius: "15px", padding: "15px", boxShadow: "0 4px 14px rgba(26,14,22,.06)", border: "1px solid #EFE6EC" },
  top: { display: "flex", alignItems: "center", gap: "12px" },
  ic: { width: "46px", height: "46px", borderRadius: "13px", background: "#F7F2F5", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "22px" },
  meta: { flex: 1 },
  rt: { fontSize: "15.5px", fontWeight: 700, color: "#2A1622" },
  rs: { fontSize: "12.5px", color: "#8A7A84", marginTop: "3px" },
  badge: { fontSize: "11.5px", fontWeight: 600, padding: "6px 11px", borderRadius: "9px", whiteSpace: "nowrap" },
  foot: { fontSize: "12.5px", color: "#8A7A84", marginTop: "11px", paddingTop: "11px", borderTop: "1px solid #EFE6EC", direction: "rtl", textAlign: "right" },
  rejectNote: { fontSize: "12.5px", color: "#B23A3A", marginTop: "8px", background: "#FAE9E9", padding: "8px 12px", borderRadius: "10px" },
  fab: { position: "fixed", bottom: "110px", left: "50%", transform: "translateX(calc(-50% + 145px))", width: "58px", height: "58px", borderRadius: "19px", border: "none", background: "linear-gradient(150deg,#7B3A63,#6D3056)", color: "#fff", fontSize: "28px", cursor: "pointer", boxShadow: "0 12px 28px rgba(109,48,86,.4)", zIndex: 60 },
  overlay: { position: "fixed", inset: 0, background: "rgba(26,14,22,.5)", zIndex: 90 },
  sheet: { position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: 0, width: "100%", maxWidth: "430px", background: "#fff", borderRadius: "26px 26px 0 0", zIndex: 95, padding: "10px 20px 30px", maxHeight: "92vh", overflowY: "auto" },
  grip: { width: "40px", height: "4.5px", background: "#EFE6EC", borderRadius: "4px", margin: "8px auto 16px" },
  sheetTitle: { fontSize: "18px", fontWeight: 700, textAlign: "center", marginBottom: "18px", color: "#2A1622" },
  typeRow: { display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px", marginBottom: "14px" },
  typeBtn: { padding: "13px 8px", borderRadius: "14px", border: "1.5px solid #EFE6EC", textAlign: "center", cursor: "pointer", fontSize: "13px", fontWeight: 600, color: "#2A1622", display: "flex", flexDirection: "column", gap: "6px", alignItems: "center" },
  typeOn: { borderColor: "#6D3056", background: "#FCF8FB", color: "#6D3056" },
  label: { display: "block", fontSize: "13.5px", fontWeight: 600, color: "#2A1622", marginBottom: "8px", marginTop: "6px" },
  textarea: { width: "100%", border: "1.5px solid #EFE6EC", borderRadius: "14px", background: "#F7F2F5", padding: "14px", fontFamily: "inherit", fontSize: "14.5px", color: "#2A1622", resize: "none", outline: "none", minHeight: "70px", boxSizing: "border-box", marginBottom: "14px" },
  dateRow: { display: "flex", gap: "12px", marginBottom: "6px" },
  input: { width: "100%", border: "1.5px solid #EFE6EC", borderRadius: "14px", background: "#F7F2F5", padding: "0 12px", height: "48px", fontFamily: "inherit", fontSize: "14px", color: "#2A1622", outline: "none", boxSizing: "border-box", marginBottom: "14px" },
  daysNote: { fontSize: "13px", color: "#6D3056", fontWeight: 700, textAlign: "center", background: "#FCF8FB", padding: "10px", borderRadius: "10px", marginBottom: "12px" },
  policy: { fontSize: "12px", color: "#8A7A84", background: "#F7F2F5", padding: "10px 12px", borderRadius: "10px", marginBottom: "12px", textAlign: "center" },
  error: { fontSize: "13px", color: "#B23A3A", background: "#FAE9E9", padding: "12px", borderRadius: "12px", marginBottom: "14px", textAlign: "center", lineHeight: 1.6, fontWeight: 600 },
  submit: { width: "100%", border: "none", borderRadius: "14px", height: "54px", background: "linear-gradient(150deg,#2E8B61,#1D7A52)", color: "#fff", fontSize: "16px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", marginTop: "6px" },
};