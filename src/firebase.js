// firebase.js — الاتصال بمشروع منارات
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore, doc, getDoc, collection, query, where, getDocs, setDoc, updateDoc, serverTimestamp } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyDd8wgfuQI8ewtw6GwOx5NFDAtagzWV8a8",
  authDomain: "manarat-hudoor.firebaseapp.com",
  projectId: "manarat-hudoor",
  storageBucket: "manarat-hudoor.firebasestorage.app",
  messagingSenderId: "947904589025",
  appId: "1:947904589025:web:30f49e88ece3886736dba0"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

// فحص التعليق/الأرشفة (يدعم status الجديد و suspended/archived القديم)
function isBlocked(data) {
  return (
    data.status === "suspended" ||
    data.status === "archived" ||
    data.suspended === true ||
    data.archived === true
  );
}

// قراءة دور المستخدم + الربط بالرقم + فحص التعليق/الأرشفة
export async function getUserRole(user) {
  try {
    const uid = user.uid;
    const phone = user.phone || user.phoneNumber || "";

    // ١. اتربط من قبل بهذا الـ uid؟
    const byUid = await getDocs(query(collection(db, "users"), where("authUid", "==", uid)));
    if (!byUid.empty) {
      const d = byUid.docs[0];
      const data = d.data();
      if (isBlocked(data)) return { blocked: true };
      return { id: d.id, ...data };
    }

    // ٢. سجل بالـ uid كـ Document ID؟
    const direct = await getDoc(doc(db, "users", uid));
    if (direct.exists()) {
      const data = direct.data();
      if (isBlocked(data)) return { blocked: true };
      return { id: uid, ...data };
    }

    // ٣. موظف مُضاف بنفس الرقم؟ → نحدّث المستند القديم نفسه
    if (phone) {
      const byPhone = await getDocs(query(collection(db, "users"), where("phone", "==", phone)));
      if (!byPhone.empty) {
        const existing = byPhone.docs[0];
        const data = existing.data();
        if (isBlocked(data)) return { blocked: true };
        await updateDoc(doc(db, "users", existing.id), { authUid: uid, linkedAt: serverTimestamp() });
        return { id: existing.id, ...data, authUid: uid };
      }
    }

    // ٤. مستخدم غير معروف → موظف عادي (بدون إنشاء مستند تلقائي)
    return { role: "employee", phone, uid };
  } catch (e) {
    console.error("خطأ قراءة الدور:", e);
    return { role: "employee" };
  }
}