import { useState, useRef } from 'react';
import { db } from './firebase';
import { collection, query, where, getDocs } from 'firebase/firestore';

const TEMP_OTP = '123456'; // مؤقت لحين تفعيل SMS

export default function Login({ onSuccess }) {
  const [step, setStep] = useState('phone');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const userRef = useRef(null);

  const cleanPhone = (raw) => {
    let p = raw.replace(/\D/g, '');
    if (p.startsWith('966')) p = p.slice(3);
    if (p.startsWith('0')) p = p.slice(1);
    return p;
  };

  // الخطوة ١: تحقق من الجوال + كلمة المرور من Firestore
  const checkCredentials = async () => {
    setMsg('');
    const p = cleanPhone(phone);
    if (p.length !== 9) {
      setMsg('أدخل رقم جوال صحيح (٩ أرقام)');
      return;
    }
    if (!password) {
      setMsg('أدخل كلمة المرور');
      return;
    }
    setLoading(true);
    try {
      // نبحث بكل الصيغ الممكنة للجوال
      const variants = [p, '0' + p, '+966' + p, '966' + p];
      const col = collection(db, 'users');
      let found = null;
      for (const v of variants) {
        const snap = await getDocs(query(col, where('phone', '==', v)));
        if (!snap.empty) {
          found = { id: snap.docs[0].id, ...snap.docs[0].data() };
          break;
        }
      }
      if (!found) {
        setMsg('رقم الجوال غير مسجّل — راجع الإدارة');
        setLoading(false);
        return;
      }
      if (found.status === 'suspended' || found.status === 'archived') {
        setMsg('الحساب معلّق — راجع الإدارة');
        setLoading(false);
        return;
      }
      // كلمة المرور: إن لم تُعيّن بعد، الموحّدة manarat123
      const stored = found.password || 'manarat123';
      if (password !== stored) {
        setMsg('كلمة المرور غير صحيحة');
        setLoading(false);
        return;
      }
      userRef.current = found;
      setStep('otp');
      setMsg('');
    } catch (e) {
      setMsg('خطأ: ' + e.message);
    }
    setLoading(false);
  };

  // الخطوة ٢: تحقق من الرمز الثابت
  const verifyOtp = async () => {
    setMsg('');
    if (otp !== TEMP_OTP) {
      setMsg('الرمز غير صحيح');
      return;
    }
    setLoading(true);
    try {
      const u = userRef.current;
      // user "وهمي" متوافق مع بقية النظام (uid يستخدمه App و Home وغيرها)
      const sessionUser = {
        uid: u.authUid || u.uid || u.id,
        phone: u.phone,
        _docId: u.id,
      };
      // لو كلمة المرور لسه الموحّدة → افرض التغيير
      if (!u.password || u.password === 'manarat123') {
        userRef.current = { ...u, _session: sessionUser };
        setStep('changePass');
        setLoading(false);
        return;
      }
      localStorage.setItem('kafoo_uid', sessionUser.uid);
      if (onSuccess) onSuccess(sessionUser);
    } catch (e) {
      setMsg('خطأ: ' + e.message);
    }
    setLoading(false);
  };

  // الخطوة ٣: تغيير كلمة المرور أول دخول
  const [newPass, setNewPass] = useState('');
  const [newPass2, setNewPass2] = useState('');
  const saveNewPass = async () => {
    setMsg('');
    if (newPass.length < 6) {
      setMsg('كلمة المرور ٦ أحرف على الأقل');
      return;
    }
    if (newPass !== newPass2) {
      setMsg('كلمتا المرور غير متطابقتين');
      return;
    }
    setLoading(true);
    try {
      const { doc, updateDoc } = await import('firebase/firestore');
      const u = userRef.current;
      await updateDoc(doc(db, 'users', u.id), { password: newPass });
      const sessionUser = u._session;
      localStorage.setItem('kafoo_uid', sessionUser.uid);
      if (onSuccess) onSuccess(sessionUser);
    } catch (e) {
      setMsg('خطأ: ' + e.message);
    }
    setLoading(false);
  };

  return (
    <div style={st.wrap} dir="rtl">
      <div style={st.top}>
        <div style={st.logo}>
          <span style={st.emoji}>🧑‍💼</span>
        </div>
        <h1 style={st.h1}>كفوو</h1>
        <p style={st.p}>نظام المتابعة والطلبات</p>
      </div>

      <div style={st.sheet}>
        {step === 'phone' && (
          <>
            <h2 style={st.h2}>تسجيل الدخول</h2>
            <p style={st.sub}>أدخل رقم جوالك وكلمة المرور</p>
            <label style={st.label}>رقم الجوال</label>
            <div style={st.phoneRow}>
              <span style={st.cc}>+966</span>
              <input
                style={st.input}
                type="tel"
                inputMode="numeric"
                placeholder="5XXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                maxLength={10}
              />
            </div>
            <label style={{ ...st.label, marginTop: '16px' }}>كلمة المرور</label>
            <input
              style={st.input}
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && checkCredentials()}
            />
            <button style={st.btn} onClick={checkCredentials} disabled={loading}>
              {loading ? '...' : 'التالي'}
            </button>
          </>
        )}

        {step === 'otp' && (
          <>
            <h2 style={st.h2}>رمز التحقق</h2>
            <p style={st.sub}>أدخل رمز التحقق</p>
            <input
              style={{ ...st.input, ...st.otpInput }}
              type="tel"
              inputMode="numeric"
              placeholder="------"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
              maxLength={6}
              onKeyDown={(e) => e.key === 'Enter' && verifyOtp()}
            />
            <button style={st.btn} onClick={verifyOtp} disabled={loading}>
              {loading ? '...' : 'تأكيد ودخول'}
            </button>
            <button
              style={st.linkBtn}
              onClick={() => {
                setStep('phone');
                setMsg('');
                setOtp('');
              }}
            >
              رجوع
            </button>
          </>
        )}

        {step === 'changePass' && (
          <>
            <h2 style={st.h2}>تعيين كلمة مرور جديدة</h2>
            <p style={st.sub}>لأمان حسابك، غيّر كلمة المرور الموحّدة</p>
            <label style={st.label}>كلمة المرور الجديدة</label>
            <input
              style={st.input}
              type="password"
              placeholder="••••••••"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
            />
            <label style={{ ...st.label, marginTop: '16px' }}>تأكيد كلمة المرور</label>
            <input
              style={st.input}
              type="password"
              placeholder="••••••••"
              value={newPass2}
              onChange={(e) => setNewPass2(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && saveNewPass()}
            />
            <button style={st.btn} onClick={saveNewPass} disabled={loading}>
              {loading ? '...' : 'حفظ ودخول'}
            </button>
          </>
        )}

        {msg && <div style={st.msg}>{msg}</div>}
      </div>
    </div>
  );
}

const st = {
  wrap: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    background: 'linear-gradient(160deg,#7B3A63,#6D3056,#46203A)',
    fontFamily: 'system-ui,sans-serif',
  },
  top: { textAlign: 'center', color: '#fff', padding: '60px 24px 40px' },
  logo: {
    width: '88px',
    height: '88px',
    borderRadius: '26px',
    background: 'rgba(255,255,255,.14)',
    border: '1px solid rgba(255,255,255,.22)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    margin: '0 auto 18px',
  },
  emoji: { fontSize: '44px' },
  h1: { fontSize: '30px', fontWeight: 700 },
  p: { fontSize: '14px', opacity: 0.85, marginTop: '6px' },
  sheet: {
    background: '#fff',
    borderRadius: '30px 30px 0 0',
    flex: 1,
    padding: '32px 24px',
    marginTop: '10px',
  },
  h2: {
    fontSize: '21px',
    fontWeight: 700,
    textAlign: 'center',
    color: '#2A1622',
  },
  sub: {
    fontSize: '14px',
    color: '#8A7A84',
    textAlign: 'center',
    marginTop: '8px',
    marginBottom: '26px',
  },
  label: {
    display: 'block',
    fontSize: '13.5px',
    fontWeight: 600,
    color: '#2A1622',
    marginBottom: '9px',
  },
  phoneRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '4px',
  },
  cc: {
    background: '#F7F2F5',
    padding: '0 14px',
    height: '56px',
    display: 'flex',
    alignItems: 'center',
    borderRadius: '15px',
    fontWeight: 600,
    color: '#2A1622',
    direction: 'ltr',
    fontSize: '15px',
  },
  input: {
    flex: 1,
    width: '100%',
    height: '56px',
    border: '1.5px solid #EFE6EC',
    borderRadius: '15px',
    padding: '0 16px',
    fontSize: '17px',
    outline: 'none',
    boxSizing: 'border-box',
    direction: 'ltr',
    textAlign: 'left',
    fontFamily: 'inherit',
    letterSpacing: '1px',
    background: '#F7F2F5',
    color: '#2A1622',
  },
  otpInput: {
    textAlign: 'center',
    letterSpacing: '10px',
    fontSize: '24px',
    fontWeight: 700,
  },
  btn: {
    width: '100%',
    height: '56px',
    border: 'none',
    borderRadius: '15px',
    marginTop: '24px',
    background: 'linear-gradient(150deg,#7B3A63,#6D3056)',
    color: '#fff',
    fontSize: '17px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  linkBtn: {
    width: '100%',
    background: 'none',
    border: 'none',
    color: '#95537A',
    marginTop: '14px',
    fontSize: '14px',
    cursor: 'pointer',
    fontWeight: 600,
    fontFamily: 'inherit',
  },
  msg: {
    marginTop: '18px',
    fontSize: '14px',
    color: '#6D3056',
    fontWeight: 600,
    textAlign: 'center',
    lineHeight: 1.6,
  },
};