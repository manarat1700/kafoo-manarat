import { useState, useEffect } from 'react';
import { db } from './firebase';
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  doc,
  serverTimestamp,
  onSnapshot,
} from 'firebase/firestore';
import { getMyLocation, checkZone, checkSuspicious } from './location';
import { sendNotify } from './notify';

const LEGAL_TEXT =
  'في حال عدم الرد على المخالفات أو الانسحابات من الموظف أو رئيسه المباشر، يُعد ذلك إقراراً ضمنياً بصحة المخالفة.';

export default function Efadat({ user }) {
  const [active, setActive] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [left, setLeft] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const AR = (n) => n.toString().replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);

  async function load() {
    try {
      if (!user?.uid) {
        setLoading(false);
        return;
      }
      const q = query(
        collection(db, 'presenceChecks'),
        where('userId', '==', user.uid)
      );
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => {
        const x = d.data();
        const created = x.createdAt?.toDate ? x.createdAt.toDate() : new Date();
        return { id: d.id, ...x, created };
      });
      rows.sort((a, b) => b.created - a.created);
      setHistory(rows.filter((r) => r.status !== 'pending'));
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }

  // استماع لحظي للطلبات + صوت تنبيه + إشعار متصفح
  useEffect(() => {
    if (!user?.uid) {
      setLoading(false);
      return;
    }
    let first = true;
    const q = query(
      collection(db, 'presenceChecks'),
      where('userId', '==', user.uid)
    );
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => {
        const x = d.data();
        const created = x.createdAt?.toDate ? x.createdAt.toDate() : new Date();
        return { id: d.id, ...x, created };
      });
      rows.sort((a, b) => b.created - a.created);
      const now = Date.now();
      const act = rows.find(
        (r) => r.status === 'pending' && now - r.created.getTime() < 300000
      );
      if (!first && act) {
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.connect(g);
          g.connect(ctx.destination);
          o.frequency.value = 880;
          g.gain.value = 0.3;
          o.start();
          o.stop(ctx.currentTime + 0.4);
        } catch (e) {}
        // إشعار متصفح
        sendNotify('طلب إثبات تواجد عاجل', 'المدير يطلب إثبات تواجدك — لديك ٥ دقائق للرد');
      }
      first = false;
      setActive(act || null);
      if (act)
        setLeft(
          Math.max(0, 300 - Math.floor((now - act.created.getTime()) / 1000))
        );
      setHistory(rows.filter((r) => r.status !== 'pending'));
      setLoading(false);
    });
    return () => unsub();
  }, [user]);

  // العداد التنازلي + الانسحاب التلقائي
  useEffect(() => {
    if (!active) return;
    if (left <= 0) {
      async function markMissed() {
        try {
          await updateDoc(doc(db, 'presenceChecks', active.id), {
            status: 'missed',
            missedAt: serverTimestamp(),
            legalNotice: LEGAL_TEXT,
          });
          setActive(null);
          setMsg('⚠️ انتهى الوقت — سُجّل انسحاب. يتطلب تقديم إفادة.');
          setLoading(true);
          await load();
        } catch (e) {
          console.error(e);
        }
      }
      markMissed();
      return;
    }
    const t = setInterval(() => setLeft((p) => Math.max(0, p - 1)), 1000);
    return () => clearInterval(t);
  }, [active, left]);

  const fmtCd = (sec) => {
    const m = Math.floor(sec / 60),
      ss = sec % 60;
    return AR(m + ':' + String(ss).padStart(2, '0'));
  };

  async function respond() {
    setBusy(true);
    setMsg('جارٍ تحديد موقعك…');
    try {
      const loc = await getMyLocation();
      const susp = checkSuspicious(loc);
      const zone = await checkZone(loc.lat, loc.lng);
      await updateDoc(doc(db, 'presenceChecks', active.id), {
        status: zone.inZone ? 'confirmed' : 'confirmed_out',
        respondedAt: serverTimestamp(),
        statement: statement.trim(),
        location: { lat: loc.lat, lng: loc.lng, accuracy: loc.accuracy },
        inZone: zone.inZone,
        locationName: zone.inZone
          ? zone.matchedLocation.name
          : zone.nearest?.name || '',
        suspicious: susp.suspicious,
        legalNotice: LEGAL_TEXT,
      });
      setSheet(false);
      setStatement('');
      setMsg(
        zone.inZone
          ? '✅ تم إثبات تواجدك'
          : '✅ تم الإثبات (خارج النطاق — بملاحظة)'
      );
      setLoading(true);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setBusy(false);
  }

  const stName = {
    confirmed: 'مؤكد',
    confirmed_out: 'خارج النطاق',
    missed: 'انسحاب',
    pending: 'بانتظار الرد',
  };
  const stColor = {
    confirmed: '#1D7A52',
    confirmed_out: '#B8841F',
    missed: '#B23A3A',
    pending: '#B8841F',
  };
  const stBg = {
    confirmed: '#E3F2EA',
    confirmed_out: '#F8EFD9',
    missed: '#FAE9E9',
    pending: '#F8EFD9',
  };

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.title}>إثبات التواجد</div>
        <div style={s.sub}>طلبات التحقق من موقعك</div>
      </div>

      <div style={s.body}>
        {msg && <div style={s.toast}>{msg}</div>}

        {active && left > 0 && (
          <div style={s.activeCard}>
            <div style={s.activeHead}>
              <div style={s.radar}>📡</div>
              <div>
                <div style={s.activeLbl}>طلب تحقق عاجل</div>
                <div style={s.activeNm}>المدير يطلب إثبات تواجدك</div>
              </div>
            </div>
            <div style={s.cdCircle}>
              <div style={s.cdTime}>{fmtCd(left)}</div>
              <div style={s.cdCap}>دقائق متبقية</div>
            </div>
            <div style={s.cdNote}>
              أثبت تواجدك خلال المدة، وإلا يُسجّل <b>انسحاب</b> ويتطلب إفادة.
            </div>
            <button style={s.respondBtn} onClick={() => setSheet(true)}>
              ✋ إثبات تواجدي الآن
            </button>
          </div>
        )}

        {(!active || left <= 0) && !loading && (
          <div style={s.noActive}>لا توجد طلبات تحقق حالياً ✓</div>
        )}

        <div style={s.secTitle}>سجل الإفادات</div>
        {loading && <div style={s.empty}>جارٍ التحميل…</div>}
        {!loading && history.length === 0 && (
          <div style={s.empty}>لا توجد إفادات سابقة</div>
        )}
        {history.map((h, i) => (
          <div
            key={i}
            style={{ ...s.hrow, borderRight: '4px solid ' + stColor[h.status] }}
          >
            <div style={s.hinfo}>
              <div style={s.hl}>{h.statement || stName[h.status]}</div>
              <div style={s.hm}>
                🕐 {h.created.toLocaleDateString('ar-SA')}{' '}
                {h.locationName ? '· ' + h.locationName : ''}
              </div>
            </div>
            <div
              style={{
                ...s.hbadge,
                background: stBg[h.status],
                color: stColor[h.status],
              }}
            >
              {stName[h.status]}
            </div>
          </div>
        ))}
      </div>

      {sheet && (
        <>
          <div style={s.overlay} onClick={() => setSheet(false)}></div>
          <div style={s.sheet}>
            <div style={s.grip}></div>
            <h3 style={s.sheetTitle}>إثبات التواجد</h3>
            <div style={s.sheetSub}>سيُحدَّد موقعك تلقائياً — أضف إفادتك</div>
            <label style={s.label}>الإفادة</label>
            <textarea
              style={s.textarea}
              placeholder="مثال: متواجد في مكتبي بالفرع الرئيسي"
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
            />
            <div style={s.quick}>
              {[
                'متواجد في مكتبي',
                'في مهمة ميدانية',
                'في اجتماع',
                'في جولة',
              ].map((q) => (
                <div key={q} style={s.qchip} onClick={() => setStatement(q)}>
                  {q}
                </div>
              ))}
            </div>
            <div style={s.legal}>{LEGAL_TEXT}</div>
            <button style={s.sendBtn} onClick={respond} disabled={busy}>
              {busy ? 'جارٍ الإرسال…' : 'إرسال الإفادة'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const s = {
  wrap: {
    minHeight: '100vh',
    background: '#F7F2F5',
    fontFamily: 'system-ui,sans-serif',
    paddingBottom: '96px',
    position: 'relative',
  },
  hero: {
    background: 'linear-gradient(160deg,#7B3A63,#6D3056,#46203A)',
    color: '#fff',
    padding: '22px 20px 24px',
    borderRadius: '0 0 30px 30px',
  },
  title: { fontSize: '19px', fontWeight: 700 },
  sub: { fontSize: '12.5px', opacity: 0.82, marginTop: '4px' },
  body: {
    padding: '18px 16px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  toast: {
    background: '#2A1622',
    color: '#fff',
    padding: '12px',
    borderRadius: '12px',
    fontSize: '14px',
    textAlign: 'center',
    fontWeight: 600,
    lineHeight: 1.6,
  },
  activeCard: {
    background: 'linear-gradient(160deg,#fff,#FFF7F7)',
    border: '1.5px solid #F3C9C9',
    borderRadius: '22px',
    padding: '20px',
    boxShadow: '0 12px 30px rgba(178,58,58,.14)',
  },
  activeHead: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '16px',
  },
  radar: {
    width: '48px',
    height: '48px',
    borderRadius: '14px',
    background: '#FAE9E9',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '24px',
  },
  activeLbl: { fontSize: '11px', fontWeight: 600, color: '#B23A3A' },
  activeNm: {
    fontSize: '17px',
    fontWeight: 700,
    color: '#2A1622',
    marginTop: '2px',
  },
  cdCircle: { textAlign: 'center', padding: '10px 0 16px' },
  cdTime: {
    fontSize: '40px',
    fontWeight: 700,
    color: '#B23A3A',
    fontVariantNumeric: 'tabular-nums',
  },
  cdCap: { fontSize: '12px', color: '#8A7A84', marginTop: '4px' },
  cdNote: {
    fontSize: '13px',
    color: '#8A7A84',
    textAlign: 'center',
    lineHeight: 1.7,
    marginBottom: '14px',
  },
  respondBtn: {
    width: '100%',
    border: 'none',
    borderRadius: '15px',
    height: '54px',
    background: 'linear-gradient(150deg,#C24747,#A93333)',
    color: '#fff',
    fontSize: '16px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  noActive: {
    background: '#E3F2EA',
    color: '#1D7A52',
    padding: '18px',
    borderRadius: '15px',
    textAlign: 'center',
    fontSize: '14px',
    fontWeight: 600,
  },
  secTitle: {
    fontSize: '15px',
    fontWeight: 700,
    color: '#2A1622',
    marginTop: '4px',
  },
  empty: {
    textAlign: 'center',
    color: '#8A7A84',
    padding: '30px 20px',
    fontSize: '14px',
  },
  hrow: {
    background: '#fff',
    borderRadius: '15px',
    padding: '14px 15px',
    boxShadow: '0 4px 14px rgba(26,14,22,.06)',
    border: '1px solid #EFE6EC',
    display: 'flex',
    alignItems: 'center',
    gap: '13px',
  },
  hinfo: { flex: 1 },
  hl: { fontSize: '14.5px', fontWeight: 600, color: '#2A1622' },
  hm: { fontSize: '12px', color: '#8A7A84', marginTop: '4px' },
  hbadge: {
    fontSize: '11px',
    fontWeight: 600,
    padding: '6px 10px',
    borderRadius: '9px',
    whiteSpace: 'nowrap',
  },
  overlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(26,14,22,.5)',
    zIndex: 90,
  },
  sheet: {
    position: 'fixed',
    left: '50%',
    transform: 'translateX(-50%)',
    bottom: 0,
    width: '100%',
    maxWidth: '430px',
    background: '#fff',
    borderRadius: '26px 26px 0 0',
    zIndex: 95,
    padding: '10px 20px 30px',
    maxHeight: '92vh',
    overflowY: 'auto',
  },
  grip: {
    width: '40px',
    height: '4.5px',
    background: '#EFE6EC',
    borderRadius: '4px',
    margin: '8px auto 16px',
  },
  sheetTitle: {
    fontSize: '18px',
    fontWeight: 700,
    textAlign: 'center',
    color: '#2A1622',
  },
  sheetSub: {
    fontSize: '13px',
    color: '#8A7A84',
    textAlign: 'center',
    marginTop: '5px',
    marginBottom: '18px',
  },
  label: {
    display: 'block',
    fontSize: '13.5px',
    fontWeight: 600,
    color: '#2A1622',
    marginBottom: '8px',
  },
  textarea: {
    width: '100%',
    border: '1.5px solid #EFE6EC',
    borderRadius: '14px',
    background: '#F7F2F5',
    padding: '14px',
    fontFamily: 'inherit',
    fontSize: '14.5px',
    color: '#2A1622',
    resize: 'none',
    outline: 'none',
    minHeight: '80px',
    boxSizing: 'border-box',
  },
  quick: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '11px' },
  qchip: {
    padding: '8px 13px',
    borderRadius: '10px',
    background: '#F7F2F5',
    border: '1px solid #EFE6EC',
    fontSize: '12.5px',
    color: '#2A1622',
    cursor: 'pointer',
  },
  legal: {
    fontSize: '11.5px',
    color: '#8A7A84',
    background: '#F7F2F5',
    border: '1px solid #EFE6EC',
    padding: '12px 14px',
    borderRadius: '12px',
    marginTop: '16px',
    lineHeight: 1.7,
    textAlign: 'center',
  },
  sendBtn: {
    width: '100%',
    border: 'none',
    borderRadius: '14px',
    height: '54px',
    background: 'linear-gradient(150deg,#2E8B61,#1D7A52)',
    color: '#fff',
    fontSize: '16px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
    marginTop: '16px',
  },
};
