import { useState, useEffect, useRef } from "react";
import { getUserRole, db } from "./firebase";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { sendNotify } from "./notify";
import Login from "./Login";
import Home from "./Home";
import Attendance from "./Attendance";
import Requests from "./Requests";
import Efadat from "./Efadat";
import Manage from "./Manage";
import Driver from "./Driver";
import Nav from "./Nav";

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState("home");
  const [hasAlert, setHasAlert] = useState(false);
  const seenChecks = useRef<Set<string> | null>(null);

  // استرجاع الجلسة المحفوظة عند فتح التطبيق
  useEffect(() => {
    const uid = localStorage.getItem("kafoo_uid");
    if (!uid) { setLoading(false); return; }
    (async () => {
      const prof = await getUserRole({ uid });
      setProfile(prof);
      setUser({ uid });
      setLoading(false);
    })();
  }, []);

  // عند نجاح الدخول من شاشة Login
  const handleLogin = async (u: any) => {
    setUser(u);
    setProfile(await getUserRole(u));
  };

  const handleLogout = () => {
    localStorage.removeItem("kafoo_uid");
    setUser(null);
    setProfile(null);
    setPage("home");
  };

  // مستمع عام: طلبات إثبات التواجد للموظف (من أي صفحة) + إشعار + النقطة الحمراء
  useEffect(() => {
    if (!user?.uid) return;
    const q = query(collection(db, "presenceChecks"), where("userId", "==", user.uid), where("status", "==", "pending"));
    const unsub = onSnapshot(q, (snap) => {
      const now = Date.now();
      const activeDocs = snap.docs.filter((d) => {
        const c = d.data().createdAt?.toDate ? d.data().createdAt.toDate().getTime() : 0;
        return (now - c) < 300000;
      });
      setHasAlert(activeDocs.length > 0);

      // إشعار عند طلب جديد (نتجاهل أول تحميل)
      if (seenChecks.current !== null) {
        activeDocs.forEach((d) => {
          if (!seenChecks.current!.has(d.id)) {
            sendNotify("طلب إثبات تواجد عاجل", "المدير يطلب إثبات تواجدك — لديك ٥ دقائق للرد");
          }
        });
      }
      seenChecks.current = new Set(activeDocs.map((d) => d.id));
    });
    return () => unsub();
  }, [user]);

  if (loading) return <div style={{ padding: "40px", textAlign: "center", fontFamily: "system-ui" }}>...</div>;

  if (user && profile?.blocked) return (
    <div style={{ padding: "80px 24px", textAlign: "center", fontFamily: "system-ui", color: "#B23A3A" }} dir="rtl">
      <div style={{ fontSize: "44px" }}>⏸️</div>
      <div style={{ fontSize: "17px", fontWeight: 700, marginTop: "12px" }}>الحساب معلّق</div>
      <div style={{ fontSize: "14px", color: "#8A7A84", marginTop: "8px" }}>يرجى مراجعة الإدارة</div>
      <button onClick={handleLogout} style={{ marginTop: "24px", padding: "10px 28px", border: "none", borderRadius: "12px", background: "#6D3056", color: "#fff", fontWeight: 700, fontSize: "14px", cursor: "pointer" }}>خروج</button>
    </div>
  );

  if (!user) return <Login onSuccess={handleLogin} />;

  const role = profile?.role || "employee";
  const dept = profile?.dept || "";

  return (
    <>
      {page === "home" && <Home user={user} profile={profile} onLogout={handleLogout} />}
      {page === "attendance" && <Attendance user={user} />}
      {page === "requests" && <Requests user={user} />}
      {page === "efadat" && <Efadat user={user} />}
      {page === "manage" && <Manage profile={profile} />}
      {page === "driver" && <Driver user={user} />}
      <Nav active={page} onNav={setPage} role={role} dept={dept} hasAlert={hasAlert} />
    </>
  );
}
