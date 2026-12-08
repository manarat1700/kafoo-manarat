import { useState, useEffect, useRef } from 'react';
import { db } from './firebase';
import {
  collection,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  doc,
  query,
  where,
  serverTimestamp,
  onSnapshot,
} from 'firebase/firestore';
import { sendNotify } from './notify';
import { exportExcel, exportPDF, fmtDate } from './reports';

const DEPARTMENTS = [
  'العلاج الطبيعي',
  'التمريض',
  'الأطباء',
  'الإدارة',
  'الحركة',
];

// أنواع الدوام (الشفتات + المرن)
const SHIFTS = {
  s8_4: { label: 'دوام ٨ ص – ٤ م', start: '08:00', end: '16:00', flex: false },
  s10_6: { label: 'دوام ١٠ ص – ٦ م', start: '10:00', end: '18:00', flex: false },
  s9_5: { label: 'دوام ٩ ص – ٥ م', start: '09:00', end: '17:00', flex: false },
  s3_11: { label: 'دوام ٣ م – ١١ م', start: '15:00', end: '23:00', flex: false },
  flex: { label: 'مرن (٨ ساعات)', start: '', end: '', flex: true },
};

const BLANK = {
  name: '',
  idNumber: '',
  email: '',
  phone: '',
  jobTitle: '',
  role: 'employee',
  locationName: '',
  dept: '',
  hireDate: '',
  shift: 's8_4',
  annualType: '21',
  annualBalance: '',
  emergencyBalance: '5',
};

export default function Manage({ profile }) {
  const [employees, setEmployees] = useState([]);
  const [requests, setRequests] = useState([]);
  const [locations, setLocations] = useState([]);
  const [checkpoints, setCheckpoints] = useState([]);
  const [presenceResponses, setPresenceResponses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('team');
  const [selected, setSelected] = useState(new Set());
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const [sheet, setSheet] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [editId, setEditId] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const seenResponses = useRef(null);

  const todayISO = new Date().toISOString().slice(0, 10);
  const firstOfMonthISO = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
    .toISOString()
    .slice(0, 10);
  const [repFrom, setRepFrom] = useState(firstOfMonthISO);
  const [repTo, setRepTo] = useState(todayISO);
  const [repBusy, setRepBusy] = useState(false);

  const AR = (n) => n.toString().replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const isManager = profile?.role === 'manager';
  const isHR = profile?.role === 'hr';
  const canReports = isManager || isHR;
  const myDept = profile?.dept || '';
  const canSeeDrivers =
    isManager || (profile?.role === 'supervisor' && myDept === 'الحركة');

  async function load() {
    try {
      const uSnap = await getDocs(collection(db, 'users'));
      let emps = uSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setEmployees(emps);

      const rSnap = await getDocs(collection(db, 'requests'));
      let reqs = rSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (isManager || isHR) reqs = reqs.filter((r) => r.status === 'pending_manager');
      else
        reqs = reqs.filter(
          (r) => r.status === 'pending_supervisor' && r.dept === myDept
        );
      setRequests(reqs);

      const lSnap = await getDocs(collection(db, 'locations'));
      setLocations(lSnap.docs.map((d) => ({ id: d.id, ...d.data() })));

      if (canSeeDrivers) {
        const todayKey = new Date().toISOString().slice(0, 10);
        const cSnap = await getDocs(collection(db, 'checkpoints'));
        let cps = cSnap.docs
          .map((d) => {
            const x = d.data();
            const t = x.createdAt?.toDate ? x.createdAt.toDate() : new Date();
            return { id: d.id, ...x, time: t };
          })
          .filter((c) => c.time.toISOString().slice(0, 10) === todayKey);
        cps.sort((a, b) => b.time - a.time);
        setCheckpoints(cps);
      }
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'presenceChecks'), (snap) => {
      const todayKey = new Date().toISOString().slice(0, 10);
      let presp = snap.docs
        .map((d) => {
          const x = d.data();
          const t = x.respondedAt?.toDate
            ? x.respondedAt.toDate()
            : x.missedAt?.toDate
            ? x.missedAt.toDate()
            : x.createdAt?.toDate
            ? x.createdAt.toDate()
            : new Date();
          return { id: d.id, ...x, time: t };
        })
        .filter(
          (p) =>
            p.status !== 'pending' &&
            p.time.toISOString().slice(0, 10) === todayKey
        );
      presp.sort((a, b) => b.time - a.time);

      if (seenResponses.current !== null) {
        const newOnes = presp.filter((p) => !seenResponses.current.has(p.id));
        newOnes.forEach((p) => {
          const label =
            p.status === 'missed'
              ? 'انسحاب — لم يرد'
              : p.status === 'confirmed_out'
              ? 'أثبت تواجده (خارج النطاق)'
              : 'أثبت تواجده';
          sendNotify('رد إثبات تواجد', `${p.empName || 'موظف'}: ${label}`);
        });
      }
      seenResponses.current = new Set(presp.map((p) => p.id));
      setPresenceResponses(presp);
    });
    return () => unsub();
  }, []);

  function toggle(id) {
    const n = new Set(selected);
    n.has(id) ? n.delete(id) : n.add(id);
    setSelected(n);
  }
  function daysBetween(from, to) {
    if (!from || !to) return 0;
    return Math.round((new Date(to) - new Date(from)) / 86400000) + 1;
  }

  function empNameById(uid, phone) {
    let e = employees.find((x) => (x.authUid || x.id) === uid || x.id === uid);
    if (!e && phone) e = employees.find((x) => x.phone === phone);
    return e?.name || '';
  }

  function inRange(dt) {
    if (!dt) return false;
    const d = dt?.toDate ? dt.toDate() : dt instanceof Date ? dt : new Date(dt);
    if (isNaN(d)) return false;
    const from = new Date(repFrom + 'T00:00:00');
    const to = new Date(repTo + 'T23:59:59');
    return d >= from && d <= to;
  }

  async function buildAttendance() {
    const snap = await getDocs(collection(db, 'attendance'));
    const rows = [];
    snap.forEach((d) => {
      const x = d.data();
      const t = x.timestamp?.toDate ? x.timestamp.toDate() : null;
      if (!inRange(t)) return;
      rows.push({
        name: empNameById(x.userId, x.phone) || x.phone || '',
        type: x.type === 'in' ? 'دخول' : 'خروج',
        time: t,
        locationName: x.locationName || '',
        fieldVisit: x.fieldVisit ? 'نعم' : '',
        late: x.lateMins > 0 ? `متأخر ${x.lateMins} د` : (x.earlyLeave > 0 ? `خروج مبكر ${x.earlyLeave} د` : ''),
        suspicious: x.suspicious ? 'مراجعة' : '',
      });
    });
    rows.sort((a, b) => b.time - a.time);
    return rows;
  }

  async function buildLeaves() {
    const snap = await getDocs(collection(db, 'requests'));
    const typeN = { leave: 'إجازة', perm: 'استئذان', fix: 'تعديل حضور' };
    const leaveTypeN = { annual: 'سنوية', emergency: 'اضطرارية', other: 'أخرى' };
    const stN = {
      pending_supervisor: 'بانتظار المشرف',
      pending_manager: 'بانتظار المدير',
      approved: 'مقبول',
      rejected: 'مرفوض',
    };
    const rows = [];
    snap.forEach((d) => {
      const x = d.data();
      const t = x.createdAt?.toDate ? x.createdAt.toDate() : null;
      if (!inRange(t)) return;
      rows.push({
        name: empNameById(x.userId, x.phone) || x.phone || '',
        type: typeN[x.type] || x.type,
        leaveType: x.leaveType ? leaveTypeN[x.leaveType] || x.leaveType : '',
        from: x.from || x.permDate || '',
        to: x.to || '',
        status: stN[x.status] || x.status,
        reason: x.reason || '',
        time: t,
      });
    });
    rows.sort((a, b) => b.time - a.time);
    return rows;
  }

  async function buildPresence() {
    const snap = await getDocs(collection(db, 'presenceChecks'));
    const stN = {
      confirmed: 'مؤكد',
      confirmed_out: 'خارج النطاق',
      missed: 'انسحاب',
      pending: 'بانتظار الرد',
    };
    const rows = [];
    snap.forEach((d) => {
      const x = d.data();
      const t = x.respondedAt?.toDate
        ? x.respondedAt.toDate()
        : x.missedAt?.toDate
        ? x.missedAt.toDate()
        : x.createdAt?.toDate
        ? x.createdAt.toDate()
        : null;
      if (!inRange(t)) return;
      rows.push({
        name: x.empName || empNameById(x.userId) || '',
        status: stN[x.status] || x.status,
        statement: x.statement || '',
        locationName: x.locationName || '',
        time: t,
      });
    });
    rows.sort((a, b) => b.time - a.time);
    return rows;
  }

  // تقرير الجدول (أنواع دوام الموظفين)
  async function buildSchedule() {
    const rows = employees
      .filter((e) => !e.archived)
      .filter((e) => isManager || isHR || !myDept || e.dept === myDept)
      .map((e) => {
        const sh = SHIFTS[e.shift] || SHIFTS.s8_4;
        return {
          name: e.name || '',
          dept: e.dept || '',
          shift: sh.label,
          start: sh.flex ? 'مرن' : sh.start,
          end: sh.flex ? '٨ ساعات' : sh.end,
        };
      });
    return rows;
  }

  async function runReport(kind, fmt) {
    setRepBusy(true);
    setMsg('');
    try {
      const period = `${repFrom}_${repTo}`;
      if (kind === 'attendance') {
        const rows = await buildAttendance();
        if (rows.length === 0) { setMsg('لا توجد بيانات في هذه الفترة'); setRepBusy(false); return; }
        const headers = ['الموظف', 'النوع', 'التاريخ والوقت', 'الموقع', 'الالتزام', 'زيارة ميدانية', 'ملاحظة'];
        const data = rows.map((r) => [r.name, r.type, fmtDate(r.time), r.locationName, r.late, r.fieldVisit, r.suspicious]);
        if (fmt === 'excel') exportExcel(`تقرير_الحضور_${period}`, 'الحضور', headers, data);
        else exportPDF(`Attendance_${period}`, headers, data);
      } else if (kind === 'leaves') {
        const rows = await buildLeaves();
        if (rows.length === 0) { setMsg('لا توجد بيانات في هذه الفترة'); setRepBusy(false); return; }
        const headers = ['الموظف', 'النوع', 'نوع الإجازة', 'من', 'إلى', 'الحالة', 'السبب'];
        const data = rows.map((r) => [r.name, r.type, r.leaveType, r.from, r.to, r.status, r.reason]);
        if (fmt === 'excel') exportExcel(`تقرير_الطلبات_${period}`, 'الطلبات', headers, data);
        else exportPDF(`Requests_${period}`, headers, data);
      } else if (kind === 'presence') {
        const rows = await buildPresence();
        if (rows.length === 0) { setMsg('لا توجد بيانات في هذه الفترة'); setRepBusy(false); return; }
        const headers = ['الموظف', 'الحالة', 'الإفادة', 'الموقع', 'التاريخ والوقت'];
        const data = rows.map((r) => [r.name, r.status, r.statement, r.locationName, fmtDate(r.time)]);
        if (fmt === 'excel') exportExcel(`تقرير_اثبات_التواجد_${period}`, 'إثبات التواجد', headers, data);
        else exportPDF(`Presence_${period}`, headers, data);
      } else if (kind === 'schedule') {
        const rows = await buildSchedule();
        if (rows.length === 0) { setMsg('لا يوجد موظفون'); setRepBusy(false); return; }
        const headers = ['الموظف', 'القسم', 'نوع الدوام', 'البداية', 'النهاية'];
        const data = rows.map((r) => [r.name, r.dept, r.shift, r.start, r.end]);
        if (fmt === 'excel') exportExcel(`جدول_الدوام`, 'الجدول', headers, data);
        else exportPDF(`Schedule`, headers, data);
      }
      setMsg('✅ تم إنشاء التقرير');
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setRepBusy(false);
  }

  async function sendPresenceCheck() {
    if (selected.size === 0) {
      setMsg('اختر موظفاً واحداً على الأقل');
      return;
    }
    setSending(true);
    try {
      for (const uid of selected) {
        const emp = employees.find((e) => e.id === uid);
        if (!isManager && emp?.role === 'manager') continue;
        await addDoc(collection(db, 'presenceChecks'), {
          userId: emp?.authUid || uid,
          empName: emp?.name || '',
          status: 'pending',
          createdAt: serverTimestamp(),
          sentBy: profile?.name || 'المشرف',
        });
      }
      setMsg(`✅ أُرسل الطلب لـ ${AR(selected.size)} موظف`);
      setSelected(new Set());
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setSending(false);
  }

  async function approve(req) {
    try {
      if (isManager || isHR) {
        if (
          req.type === 'leave' &&
          (req.leaveType === 'annual' || req.leaveType === 'emergency')
        ) {
          const days = daysBetween(req.from, req.to);
          const emp = employees.find((e) => e.phone === req.phone);
          if (emp) {
            const field =
              req.leaveType === 'annual' ? 'annualBalance' : 'emergencyBalance';
            await updateDoc(doc(db, 'users', emp.id), {
              [field]: Math.max(0, Number(emp[field] || 0) - days),
            });
          }
        }
        await updateDoc(doc(db, 'requests', req.id), {
          status: 'approved',
          approvedByManager: profile?.name || 'المدير',
          approvedAt: serverTimestamp(),
        });
        setMsg('✅ تمت الموافقة النهائية وخُصم الرصيد');
      } else {
        await updateDoc(doc(db, 'requests', req.id), {
          status: 'pending_manager',
          endorsedBySupervisor: profile?.name || 'المشرف',
          endorsedAt: serverTimestamp(),
        });
        setMsg('✅ تمت المصادقة — أُحيل للمدير');
      }
      setRequests(requests.filter((r) => r.id !== req.id));
      setLoading(true);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
  }

  async function confirmReject() {
    if (!rejectReason.trim()) {
      setMsg('اكتب سبب الرفض');
      return;
    }
    try {
      await updateDoc(doc(db, 'requests', rejecting.id), {
        status: 'rejected',
        rejectReason: rejectReason.trim(),
        rejectedBy: profile?.name || (isManager ? 'المدير' : 'المشرف'),
        rejectedAt: serverTimestamp(),
      });
      setRequests(requests.filter((r) => r.id !== rejecting.id));
      setRejecting(null);
      setRejectReason('');
      setMsg('تم رفض الطلب');
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
  }

  function genId() {
    return (
      'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    );
  }
  function openAdd() {
    setEditId(null);
    setForm(BLANK);
    setSheet(true);
    setMsg('');
  }
  function openEdit(emp) {
    setEditId(emp.id);
    setForm({
      name: emp.name || '',
      idNumber: emp.idNumber || '',
      email: emp.email || '',
      phone: (emp.phone || '').replace('+966', ''),
      jobTitle: emp.jobTitle || '',
      role: emp.role || 'employee',
      locationName: emp.locationName || '',
      dept: emp.dept || '',
      hireDate: emp.hireDate || '',
      shift: emp.shift || 's8_4',
      annualType: String(emp.annualType || 21),
      annualBalance: String(emp.annualBalance ?? ''),
      emergencyBalance: String(emp.emergencyBalance ?? 5),
    });
    setSheet(true);
    setMsg('');
  }

  async function saveUser() {
    if (!form.name.trim() || !form.phone.trim()) {
      setMsg('أدخل الاسم ورقم الجوال');
      return;
    }
    setSaving(true);
    try {
      let phone = form.phone.trim().replace(/\D/g, '');
      if (phone.startsWith('0')) phone = phone.slice(1);
      phone = '+966' + phone;
      const data = {
        name: form.name.trim(),
        idNumber: form.idNumber.trim(),
        email: form.email.trim(),
        phone: phone,
        jobTitle: form.jobTitle.trim(),
        role: form.role,
        locationName: form.locationName || '',
        dept: form.dept || '',
        hireDate: form.hireDate || '',
        shift: form.shift || 's8_4',
        annualType: Number(form.annualType),
        annualBalance: Number(form.annualBalance || form.annualType),
        emergencyBalance: Number(form.emergencyBalance || 5),
      };
      if (editId) {
        await updateDoc(doc(db, 'users', editId), data);
        setMsg('✅ تم تعديل المستخدم');
      } else {
        const newId = genId();
        await setDoc(doc(db, 'users', newId), {
          ...data,
          authUid: newId,
          suspended: false,
          createdAt: serverTimestamp(),
        });
        setMsg('✅ تم إضافة المستخدم');
      }
      setSheet(false);
      setForm(BLANK);
      setEditId(null);
      setLoading(true);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setSaving(false);
  }

  async function toggleSuspend(emp) {
    try {
      await updateDoc(doc(db, 'users', emp.id), { suspended: !emp.suspended });
      setMsg(emp.suspended ? '✅ تم تفعيل الحساب' : '⏸️ تم تعليق الحساب');
      setLoading(true);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
  }
  async function removeUser(emp) {
    if (!window.confirm(`حذف ${emp.name}؟ (يُؤرشف)`)) return;
    try {
      await updateDoc(doc(db, 'users', emp.id), { archived: true });
      setMsg('تم أرشفة المستخدم');
      setLoading(true);
      await load();
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
  }

  const typeName = { leave: 'إجازة', perm: 'استئذان', fix: 'تعديل حضور' };
  const leaveTypeName = {
    annual: 'سنوية',
    emergency: 'اضطرارية',
    other: 'أخرى',
  };
  const roleName = {
    employee: 'موظف',
    supervisor: 'مشرف',
    hr: 'موارد بشرية',
    manager: 'مدير',
  };
  const colors = [
    '#6D3056',
    '#003087',
    '#1D7A52',
    '#B8841F',
    '#95537A',
    '#A93333',
  ];
  const visibleEmps = employees
    .filter((e) => !e.archived)
    .filter((e) => isManager || isHR || !myDept || e.dept === myDept);

  const timeStr = (d) =>
    AR(
      String(d.getHours() % 12 || 12).padStart(2, '0') +
        ':' +
        String(d.getMinutes()).padStart(2, '0')
    ) + (d.getHours() >= 12 ? ' م' : ' ص');

  const presName = {
    confirmed: 'مؤكد ✅',
    confirmed_out: 'خارج النطاق ⚠️',
    missed: 'انسحاب ❌',
  };
  const presColor = {
    confirmed: '#1D7A52',
    confirmed_out: '#B8841F',
    missed: '#B23A3A',
  };
  const presBg = {
    confirmed: '#E3F2EA',
    confirmed_out: '#F8EFD9',
    missed: '#FAE9E9',
  };

  const driverGroups = {};
  checkpoints.forEach((c) => {
    const key = c.userId;
    if (!driverGroups[key])
      driverGroups[key] = { name: c.name, plate: c.plate, points: [] };
    driverGroups[key].points.push(c);
  });

  return (
    <div style={s.wrap} dir="rtl">
      <div style={s.hero}>
        <div style={s.title}>لوحة الإدارة</div>
        <div style={s.sub}>
          {profile?.name || ''} · {roleName[profile?.role] || ''}
          {myDept ? ' · ' + myDept : ''}
        </div>
        <div style={s.tabs}>
          <div
            style={{ ...s.tab, ...(tab === 'team' ? s.tabOn : {}) }}
            onClick={() => setTab('team')}
          >
            الفريق
          </div>
          {isManager && (
            <div
              style={{ ...s.tab, ...(tab === 'users' ? s.tabOn : {}) }}
              onClick={() => setTab('users')}
            >
              المستخدمون
            </div>
          )}
          {canSeeDrivers && (
            <div
              style={{ ...s.tab, ...(tab === 'drivers' ? s.tabOn : {}) }}
              onClick={() => setTab('drivers')}
            >
              السائقون 🚗
            </div>
          )}
          <div
            style={{ ...s.tab, ...(tab === 'presence' ? s.tabOn : {}) }}
            onClick={() => setTab('presence')}
          >
            إثبات تواجد
          </div>
          <div
            style={{ ...s.tab, ...(tab === 'approvals' ? s.tabOn : {}) }}
            onClick={() => setTab('approvals')}
          >
            {isManager || isHR ? 'الموافقات' : 'المصادقات'}{' '}
            {requests.length > 0 ? `(${AR(requests.length)})` : ''}
          </div>
          {canReports && (
            <div
              style={{ ...s.tab, ...(tab === 'reports' ? s.tabOn : {}) }}
              onClick={() => setTab('reports')}
            >
              التقارير 📊
            </div>
          )}
        </div>
      </div>

      <div style={s.body}>
        {msg && <div style={s.toast}>{msg}</div>}
        {loading && <div style={s.empty}>جارٍ التحميل…</div>}

        {!loading &&
          tab === 'team' &&
          (visibleEmps.length === 0 ? (
            <div style={s.empty}>لا يوجد موظفون</div>
          ) : (
            visibleEmps.map((e, i) => (
              <div key={e.id} style={s.row}>
                <div style={{ ...s.av, background: colors[i % colors.length] }}>
                  {(e.name || '؟')[0]}
                </div>
                <div style={s.info}>
                  <div style={s.nm}>
                    {e.name || 'بدون اسم'}
                    {e.suspended ? ' (معلّق)' : ''}
                  </div>
                  <div style={s.rl}>
                    {roleName[e.role] || 'موظف'}
                    {e.dept ? ' · ' + e.dept : ''}
                    {e.shift && SHIFTS[e.shift] ? ' · ' + SHIFTS[e.shift].label : ''}
                  </div>
                </div>
              </div>
            ))
          ))}

        {!loading && tab === 'users' && isManager && (
          <>
            <div style={s.hint}>إدارة المستخدمين — تعديل · تعليق · حذف</div>
            {visibleEmps.map((e, i) => (
              <div
                key={e.id}
                style={{ ...s.ucard, ...(e.suspended ? s.suspendedCard : {}) }}
              >
                <div style={s.urow}>
                  <div
                    style={{ ...s.av, background: colors[i % colors.length] }}
                  >
                    {(e.name || '؟')[0]}
                  </div>
                  <div style={s.info}>
                    <div style={s.nm}>
                      {e.name || 'بدون اسم'}
                      {e.suspended ? ' ⏸️' : ''}
                    </div>
                    <div style={s.rl}>
                      {roleName[e.role] || 'موظف'}
                      {e.jobTitle ? ' · ' + e.jobTitle : ''}
                      {e.dept ? ' · ' + e.dept : ''}
                    </div>
                    <div style={s.rl}>
                      ⏰ {e.shift && SHIFTS[e.shift] ? SHIFTS[e.shift].label : 'غير محدد'}
                    </div>
                    <div style={s.rl}>
                      📱 {e.phone || ''}
                      {e.email ? ' · ✉️ ' + e.email : ''}
                    </div>
                    <div style={s.rl}>
                      🏖️ {AR(e.annualBalance ?? 0)} · ⚠️{' '}
                      {AR(e.emergencyBalance ?? 0)}
                      {e.idNumber ? ' · 🆔 ' + e.idNumber : ''}
                    </div>
                  </div>
                </div>
                <div style={s.uactions}>
                  <button style={s.aEdit} onClick={() => openEdit(e)}>
                    تعديل
                  </button>
                  <button style={s.aSuspend} onClick={() => toggleSuspend(e)}>
                    {e.suspended ? 'تفعيل' : 'تعليق'}
                  </button>
                  <button style={s.aDelete} onClick={() => removeUser(e)}>
                    حذف
                  </button>
                </div>
              </div>
            ))}
            <button style={s.addBtn} onClick={openAdd}>
              ＋ إضافة مستخدم
            </button>
          </>
        )}

        {!loading &&
          tab === 'drivers' &&
          canSeeDrivers &&
          (Object.keys(driverGroups).length === 0 ? (
            <div style={s.empty}>لا توجد نقاط تحقق اليوم</div>
          ) : (
            Object.values(driverGroups).map((g, gi) => (
              <div key={gi} style={s.driverCard}>
                <div style={s.driverHead}>
                  <div
                    style={{ ...s.av, background: colors[gi % colors.length] }}
                  >
                    {(g.name || '؟')[0]}
                  </div>
                  <div style={s.info}>
                    <div style={s.nm}>{g.name || 'سائق'}</div>
                    <div style={s.rl}>
                      {g.plate ? '🚗 ' + g.plate : 'بدون لوحة'} ·{' '}
                      {AR(g.points.length)} نقطة
                    </div>
                  </div>
                </div>
                {g.points.map((p, pi) => (
                  <div key={pi} style={s.pRow}>
                    <div style={s.pInfo}>
                      <div style={s.pName}>📍 {p.station || 'نقطة'}</div>
                      <div style={s.pTime}>{timeStr(p.time)}</div>
                    </div>
                    <a
                      style={s.mapBtn}
                      href={`https://www.google.com/maps?q=${p.location.lat},${p.location.lng}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      خريطة
                    </a>
                  </div>
                ))}
              </div>
            ))
          ))}

        {!loading && tab === 'presence' && (
          <>
            <div style={s.hint}>
              اختر الموظفين وأرسل طلب إثبات تواجد (مهلة ٥ دقائق)
            </div>
            {visibleEmps
              .filter(
                (e) => (isManager || e.role !== 'manager') && !e.suspended
              )
              .map((e, i) => (
                <div
                  key={e.id}
                  style={{ ...s.row, ...(selected.has(e.id) ? s.rowSel : {}) }}
                  onClick={() => toggle(e.id)}
                >
                  <div
                    style={{
                      ...s.check,
                      ...(selected.has(e.id) ? s.checkOn : {}),
                    }}
                  >
                    {selected.has(e.id) ? '✓' : ''}
                  </div>
                  <div
                    style={{ ...s.av, background: colors[i % colors.length] }}
                  >
                    {(e.name || '؟')[0]}
                  </div>
                  <div style={s.info}>
                    <div style={s.nm}>{e.name || 'بدون اسم'}</div>
                    <div style={s.rl}>
                      {roleName[e.role] || 'موظف'}
                      {e.dept ? ' · ' + e.dept : ''}
                    </div>
                  </div>
                </div>
              ))}
            <button
              style={s.sendBtn}
              onClick={sendPresenceCheck}
              disabled={sending}
            >
              {sending
                ? 'جارٍ الإرسال…'
                : selected.size
                ? `إرسال لـ ${AR(selected.size)} موظف`
                : 'اختر موظفين'}
            </button>

            <div style={s.respTitle}>ردود اليوم</div>
            {presenceResponses.length === 0 ? (
              <div style={s.empty}>لا توجد ردود اليوم</div>
            ) : (
              presenceResponses.map((p) => (
                <div
                  key={p.id}
                  style={{
                    ...s.respCard,
                    borderRight: '4px solid ' + (presColor[p.status] || '#8A7A84'),
                  }}
                >
                  <div style={s.respTop}>
                    <div style={s.respName}>{p.empName || 'موظف'}</div>
                    <div
                      style={{
                        ...s.respBadge,
                        background: presBg[p.status] || '#F7F2F5',
                        color: presColor[p.status] || '#8A7A84',
                      }}
                    >
                      {presName[p.status] || p.status}
                    </div>
                  </div>
                  {p.statement && (
                    <div style={s.respStatement}>💬 {p.statement}</div>
                  )}
                  <div style={s.respMeta}>
                    🕐 {timeStr(p.time)}
                    {p.locationName ? ' · 📍 ' + p.locationName : ''}
                  </div>
                  {p.location && p.location.lat && (
                    <a
                      style={s.respMapBtn}
                      href={`https://www.google.com/maps?q=${p.location.lat},${p.location.lng}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      📍 عرض الموقع الفعلي على الخريطة
                    </a>
                  )}
                </div>
              ))
            )}
          </>
        )}

        {!loading && tab === 'reports' && canReports && (
          <>
            <div style={s.hint}>اختر الفترة ثم نوع التقرير والصيغة</div>
            <div style={s.repDateRow}>
              <div style={{ flex: 1 }}>
                <label style={s.repLabel}>من</label>
                <input style={s.repInput} type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={s.repLabel}>إلى</label>
                <input style={s.repInput} type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} />
              </div>
            </div>

            <div style={s.repCard}>
              <div style={s.repCardTitle}>📋 تقرير الحضور والانصراف</div>
              <div style={s.repBtns}>
                <button style={s.repExcel} disabled={repBusy} onClick={() => runReport('attendance', 'excel')}>Excel</button>
                <button style={s.repPdf} disabled={repBusy} onClick={() => runReport('attendance', 'pdf')}>PDF</button>
              </div>
            </div>

            <div style={s.repCard}>
              <div style={s.repCardTitle}>🌴 تقرير الطلبات والإجازات</div>
              <div style={s.repBtns}>
                <button style={s.repExcel} disabled={repBusy} onClick={() => runReport('leaves', 'excel')}>Excel</button>
                <button style={s.repPdf} disabled={repBusy} onClick={() => runReport('leaves', 'pdf')}>PDF</button>
              </div>
            </div>

            <div style={s.repCard}>
              <div style={s.repCardTitle}>📡 تقرير إثبات التواجد</div>
              <div style={s.repBtns}>
                <button style={s.repExcel} disabled={repBusy} onClick={() => runReport('presence', 'excel')}>Excel</button>
                <button style={s.repPdf} disabled={repBusy} onClick={() => runReport('presence', 'pdf')}>PDF</button>
              </div>
            </div>

            <div style={s.repCard}>
              <div style={s.repCardTitle}>⏰ جدول الدوام (أنواع دوام الفريق)</div>
              <div style={s.repBtns}>
                <button style={s.repExcel} disabled={repBusy} onClick={() => runReport('schedule', 'excel')}>Excel</button>
                <button style={s.repPdf} disabled={repBusy} onClick={() => runReport('schedule', 'pdf')}>PDF</button>
              </div>
            </div>

            {repBusy && <div style={s.empty}>جارٍ إنشاء التقرير…</div>}
            <div style={s.repNote}>ملاحظة: Excel يدعم العربية بشكل كامل. PDF للطباعة السريعة (قد تختلف العربية).</div>
          </>
        )}

        {!loading &&
          tab === 'approvals' &&
          (requests.length === 0 ? (
            <div style={s.empty}>
              لا توجد طلبات {isManager || isHR ? 'للموافقة' : 'للمصادقة'} ✓
            </div>
          ) : (
            requests.map((r) => (
              <div key={r.id} style={s.reqCard}>
                <div style={s.reqTop}>
                  <div style={s.reqType}>
                    {typeName[r.type]}
                    {r.type === 'leave' && r.leaveType
                      ? ' · ' + leaveTypeName[r.leaveType]
                      : ''}
                    {r.dept ? ' · ' + r.dept : ''}
                  </div>
                  <div style={s.reqName}>
                    {empNameById(r.userId, r.phone) || r.phone || 'موظف'}
                  </div>
                </div>
                {r.leaveType === 'other' && r.otherLeaveName && (
                  <div style={s.reqMeta}>النوع: {r.otherLeaveName}</div>
                )}
                <div style={s.reqReason}>{r.reason || ''}</div>
                {r.type === 'perm' && (
                  <div style={s.reqMeta}>
                    📅 {r.permDate} · {r.startTime} ← {r.endTime}
                  </div>
                )}
                {r.from && (
                  <div style={s.reqMeta}>
                    📅 {r.from} ← {r.to} ({AR(daysBetween(r.from, r.to))} يوم)
                  </div>
                )}
                {r.endorsedBySupervisor && (
                  <div style={s.reqMeta}>
                    ✓ صادق عليه: {r.endorsedBySupervisor}
                  </div>
                )}
                <div style={s.reqActions}>
                  <button
                    style={s.rejectBtn}
                    onClick={() => {
                      setRejecting(r);
                      setRejectReason('');
                    }}
                  >
                    رفض
                  </button>
                  <button style={s.approveBtn} onClick={() => approve(r)}>
                    {isManager || isHR ? 'موافقة نهائية' : 'مصادقة'}
                  </button>
                </div>
              </div>
            ))
          ))}
      </div>

      {sheet && (
        <>
          <div style={s.overlay} onClick={() => setSheet(false)}></div>
          <div style={s.sheet}>
            <div style={s.grip}></div>
            <h3 style={s.sheetTitle}>
              {editId ? 'تعديل مستخدم' : 'مستخدم جديد'}
            </h3>
            <label style={s.label}>الاسم الكامل</label>
            <input
              style={s.input}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="الاسم"
            />
            <label style={s.label}>رقم الهوية</label>
            <input
              style={s.input}
              value={form.idNumber}
              onChange={(e) => setForm({ ...form, idNumber: e.target.value })}
              placeholder="١٠xxxxxxxx"
            />
            <label style={s.label}>البريد الإلكتروني</label>
            <input
              style={s.input}
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="name@manarat.med.sa"
            />
            <label style={s.label}>رقم الجوال</label>
            <input
              style={s.input}
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="05XXXXXXXX"
            />
            <label style={s.label}>المسمى الوظيفي</label>
            <input
              style={s.input}
              value={form.jobTitle}
              onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
              placeholder="مثال: سائق"
            />
            <label style={s.label}>الدور</label>
            <div style={s.roleRow}>
              {['employee', 'supervisor', 'hr', 'manager'].map((r) => (
                <div
                  key={r}
                  style={{ ...s.roleBtn, ...(form.role === r ? s.roleOn : {}) }}
                  onClick={() => setForm({ ...form, role: r })}
                >
                  {roleName[r]}
                </div>
              ))}
            </div>
            <label style={s.label}>نوع الدوام</label>
            <select
              style={s.input}
              value={form.shift}
              onChange={(e) => setForm({ ...form, shift: e.target.value })}
            >
              {Object.entries(SHIFTS).map(([key, v]) => (
                <option key={key} value={key}>
                  {v.label}
                </option>
              ))}
            </select>
            <label style={s.label}>القسم</label>
            <select
              style={s.input}
              value={form.dept}
              onChange={(e) => setForm({ ...form, dept: e.target.value })}
            >
              <option value="">— اختر القسم —</option>
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <label style={s.label}>الموقع</label>
            <select
              style={s.input}
              value={form.locationName}
              onChange={(e) =>
                setForm({ ...form, locationName: e.target.value })
              }
            >
              <option value="">— اختر الموقع —</option>
              {locations.map((l) => (
                <option key={l.id} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
            <label style={s.label}>تاريخ التعيين</label>
            <input
              style={s.input}
              type="date"
              value={form.hireDate}
              onChange={(e) => setForm({ ...form, hireDate: e.target.value })}
            />
            <label style={s.label}>نوع الرصيد السنوي</label>
            <div style={s.roleRow}>
              {['21', '30'].map((t) => (
                <div
                  key={t}
                  style={{
                    ...s.roleBtn,
                    ...(form.annualType === t ? s.roleOn : {}),
                  }}
                  onClick={() => setForm({ ...form, annualType: t })}
                >
                  {AR(t)} يوم
                </div>
              ))}
            </div>
            <label style={s.label}>الرصيد السنوي الحالي</label>
            <input
              style={s.input}
              type="number"
              value={form.annualBalance}
              onChange={(e) =>
                setForm({ ...form, annualBalance: e.target.value })
              }
              placeholder={'افتراضي: ' + form.annualType}
            />
            <label style={s.label}>رصيد الاضطراري الحالي</label>
            <input
              style={s.input}
              type="number"
              value={form.emergencyBalance}
              onChange={(e) =>
                setForm({ ...form, emergencyBalance: e.target.value })
              }
              placeholder="5"
            />
            <button style={s.submitBtn} onClick={saveUser} disabled={saving}>
              {saving
                ? 'جارٍ الحفظ…'
                : editId
                ? 'حفظ التعديلات'
                : 'حفظ المستخدم'}
            </button>
          </div>
        </>
      )}

      {rejecting && (
        <>
          <div style={s.overlay} onClick={() => setRejecting(null)}></div>
          <div style={s.sheet}>
            <div style={s.grip}></div>
            <h3 style={s.sheetTitle}>سبب الرفض</h3>
            <label style={s.label}>اكتب سبب رفض الطلب</label>
            <textarea
              style={s.textarea}
              placeholder="مثال: الرصيد غير كافٍ…"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            <button
              style={{
                ...s.submitBtn,
                background: 'linear-gradient(150deg,#C24747,#A93333)',
              }}
              onClick={confirmReject}
            >
              تأكيد الرفض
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
  },
  hero: {
    background: 'linear-gradient(160deg,#7B3A63,#6D3056,#46203A)',
    color: '#fff',
    padding: '22px 18px 18px',
    borderRadius: '0 0 28px 28px',
  },
  title: { fontSize: '19px', fontWeight: 700 },
  sub: { fontSize: '12.5px', opacity: 0.82, marginTop: '4px' },
  tabs: { display: 'flex', gap: '8px', marginTop: '18px', overflowX: 'auto' },
  tab: {
    padding: '8px 14px',
    borderRadius: '11px',
    background: 'rgba(255,255,255,.10)',
    border: '1px solid rgba(255,255,255,.14)',
    color: '#fff',
    fontSize: '13px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    cursor: 'pointer',
    flexShrink: 0,
  },
  tabOn: { background: '#fff', color: '#6D3056', fontWeight: 700 },
  body: {
    padding: '18px 16px 0',
    display: 'flex',
    flexDirection: 'column',
    gap: '11px',
  },
  toast: {
    background: '#2A1622',
    color: '#fff',
    padding: '12px',
    borderRadius: '12px',
    fontSize: '14px',
    textAlign: 'center',
    fontWeight: 600,
  },
  empty: {
    textAlign: 'center',
    color: '#8A7A84',
    padding: '50px 20px',
    fontSize: '14px',
  },
  hint: {
    fontSize: '13px',
    color: '#8A7A84',
    textAlign: 'center',
    padding: '0 10px 6px',
  },
  row: {
    background: '#fff',
    borderRadius: '15px',
    padding: '13px 15px',
    boxShadow: '0 4px 14px rgba(26,14,22,.06)',
    border: '1.5px solid #EFE6EC',
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    cursor: 'pointer',
  },
  rowSel: { borderColor: '#003087', background: '#F6F9FE' },
  ucard: {
    background: '#fff',
    borderRadius: '15px',
    padding: '14px',
    boxShadow: '0 4px 14px rgba(26,14,22,.06)',
    border: '1.5px solid #EFE6EC',
  },
  suspendedCard: { opacity: 0.6, borderColor: '#E0C0C0' },
  urow: { display: 'flex', alignItems: 'flex-start', gap: '12px' },
  driverCard: {
    background: '#fff',
    borderRadius: '15px',
    padding: '14px',
    boxShadow: '0 4px 14px rgba(26,14,22,.06)',
    border: '1.5px solid #EFE6EC',
  },
  driverHead: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    paddingBottom: '12px',
    borderBottom: '1px solid #EFE6EC',
    marginBottom: '10px',
  },
  check: {
    width: '24px',
    height: '24px',
    borderRadius: '7px',
    border: '2px solid #EFE6EC',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    fontSize: '14px',
    fontWeight: 700,
    flexShrink: 0,
  },
  checkOn: { background: '#003087', borderColor: '#003087' },
  av: {
    width: '44px',
    height: '44px',
    borderRadius: '13px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#fff',
    fontSize: '16px',
    fontWeight: 700,
    flexShrink: 0,
  },
  info: { flex: 1, minWidth: 0 },
  nm: { fontSize: '15px', fontWeight: 700, color: '#2A1622' },
  rl: {
    fontSize: '12px',
    color: '#8A7A84',
    marginTop: '3px',
    direction: 'rtl',
  },
  uactions: {
    display: 'flex',
    gap: '8px',
    marginTop: '12px',
    paddingTop: '12px',
    borderTop: '1px solid #EFE6EC',
  },
  aEdit: {
    flex: 1,
    height: '38px',
    borderRadius: '10px',
    border: 'none',
    background: '#EFE7F1',
    color: '#6D3056',
    fontSize: '13px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  aSuspend: {
    flex: 1,
    height: '38px',
    borderRadius: '10px',
    border: 'none',
    background: '#F8EFD9',
    color: '#B8841F',
    fontSize: '13px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  aDelete: {
    flex: 1,
    height: '38px',
    borderRadius: '10px',
    border: 'none',
    background: '#FAE9E9',
    color: '#B23A3A',
    fontSize: '13px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  addBtn: {
    width: '100%',
    border: '1.5px dashed #95537A',
    borderRadius: '14px',
    height: '50px',
    background: '#FCF8FB',
    color: '#6D3056',
    fontSize: '15px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
    marginTop: '6px',
  },
  sendBtn: {
    width: '100%',
    border: 'none',
    borderRadius: '14px',
    height: '54px',
    background: 'linear-gradient(150deg,#003087,#0A2461)',
    color: '#fff',
    fontSize: '16px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
    marginTop: '10px',
  },
  respTitle: {
    fontSize: '15px',
    fontWeight: 700,
    color: '#2A1622',
    marginTop: '20px',
    paddingTop: '16px',
    borderTop: '2px solid #EFE6EC',
  },
  respCard: {
    background: '#fff',
    borderRadius: '15px',
    padding: '15px',
    boxShadow: '0 4px 14px rgba(26,14,22,.06)',
    border: '1px solid #EFE6EC',
  },
  respTop: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  respName: { fontSize: '15px', fontWeight: 700, color: '#2A1622' },
  respBadge: {
    fontSize: '11.5px',
    fontWeight: 600,
    padding: '6px 11px',
    borderRadius: '9px',
    whiteSpace: 'nowrap',
  },
  respStatement: {
    fontSize: '13.5px',
    color: '#2A1622',
    marginTop: '10px',
    lineHeight: 1.6,
  },
  respMeta: {
    fontSize: '12.5px',
    color: '#8A7A84',
    marginTop: '8px',
    direction: 'rtl',
  },
  respMapBtn: {
    display: 'block',
    textAlign: 'center',
    fontSize: '13px',
    fontWeight: 700,
    color: '#003087',
    background: '#E5EAF4',
    padding: '11px',
    borderRadius: '11px',
    textDecoration: 'none',
    marginTop: '12px',
  },
  repDateRow: { display: 'flex', gap: '12px', marginBottom: '6px' },
  repLabel: { display: 'block', fontSize: '13px', fontWeight: 600, color: '#2A1622', marginBottom: '7px' },
  repInput: { width: '100%', border: '1.5px solid #EFE6EC', borderRadius: '13px', background: '#fff', padding: '0 12px', height: '48px', fontFamily: 'inherit', fontSize: '14px', color: '#2A1622', outline: 'none', boxSizing: 'border-box' },
  repCard: { background: '#fff', borderRadius: '15px', padding: '16px', boxShadow: '0 4px 14px rgba(26,14,22,.06)', border: '1px solid #EFE6EC' },
  repCardTitle: { fontSize: '15px', fontWeight: 700, color: '#2A1622', marginBottom: '12px' },
  repBtns: { display: 'flex', gap: '10px' },
  repExcel: { flex: 1, height: '44px', borderRadius: '11px', border: 'none', background: '#1D7A52', color: '#fff', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  repPdf: { flex: 1, height: '44px', borderRadius: '11px', border: 'none', background: '#A93333', color: '#fff', fontSize: '14px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  repNote: { fontSize: '12px', color: '#8A7A84', textAlign: 'center', lineHeight: 1.7, padding: '8px 10px', background: '#F7F2F5', borderRadius: '10px', marginTop: '6px' },
  pRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '9px 0',
    borderBottom: '1px solid #F3EDF1',
  },
  pInfo: { flex: 1 },
  pName: { fontSize: '13.5px', fontWeight: 600, color: '#2A1622' },
  pTime: { fontSize: '12px', color: '#8A7A84', marginTop: '2px' },
  mapBtn: {
    fontSize: '12.5px',
    fontWeight: 700,
    color: '#003087',
    background: '#E5EAF4',
    padding: '8px 13px',
    borderRadius: '10px',
    textDecoration: 'none',
    flexShrink: 0,
  },
  reqCard: {
    background: '#fff',
    borderRadius: '15px',
    padding: '15px',
    boxShadow: '0 4px 14px rgba(26,14,22,.06)',
    border: '1px solid #EFE6EC',
  },
  reqTop: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reqType: { fontSize: '15px', fontWeight: 700, color: '#2A1622' },
  reqName: { fontSize: '13px', color: '#6D3056', fontWeight: 700 },
  reqReason: { fontSize: '13.5px', color: '#2A1622', marginTop: '8px' },
  reqMeta: {
    fontSize: '12.5px',
    color: '#8A7A84',
    marginTop: '7px',
    direction: 'rtl',
  },
  reqActions: {
    display: 'flex',
    gap: '10px',
    marginTop: '14px',
    paddingTop: '13px',
    borderTop: '1px solid #EFE6EC',
  },
  rejectBtn: {
    flex: 1,
    height: '42px',
    borderRadius: '11px',
    border: '1.5px solid #F0CECE',
    background: '#fff',
    color: '#B23A3A',
    fontSize: '14px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  approveBtn: {
    flex: 1,
    height: '42px',
    borderRadius: '11px',
    border: 'none',
    background: '#1D7A52',
    color: '#fff',
    fontSize: '14px',
    fontWeight: 700,
    cursor: 'pointer',
    fontFamily: 'inherit',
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
    marginBottom: '18px',
  },
  label: {
    display: 'block',
    fontSize: '13.5px',
    fontWeight: 600,
    color: '#2A1622',
    marginBottom: '8px',
    marginTop: '14px',
  },
  input: {
    width: '100%',
    border: '1.5px solid #EFE6EC',
    borderRadius: '14px',
    background: '#F7F2F5',
    padding: '0 14px',
    height: '50px',
    fontFamily: 'inherit',
    fontSize: '15px',
    color: '#2A1622',
    outline: 'none',
    boxSizing: 'border-box',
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
    minHeight: '90px',
    boxSizing: 'border-box',
    marginTop: '8px',
  },
  roleRow: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' },
  roleBtn: {
    padding: '12px',
    borderRadius: '12px',
    border: '1.5px solid #EFE6EC',
    textAlign: 'center',
    fontSize: '14px',
    fontWeight: 600,
    color: '#2A1622',
    cursor: 'pointer',
  },
  roleOn: { borderColor: '#6D3056', background: '#FCF8FB', color: '#6D3056' },
  submitBtn: {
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
    marginTop: '24px',
  },
};
