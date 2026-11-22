// location.js — قراءة الموقع + التحقق من نطاق محدّد
import { db } from "./firebase";
import { collection, getDocs, query, where } from "firebase/firestore";

function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function getMyLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("المتصفح لا يدعم تحديد الموقع")); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy), mocked: pos.coords.mocked || false }),
      () => reject(new Error("تعذّر تحديد الموقع — تأكد من السماح بالوصول")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  });
}

export function checkSuspicious(loc) {
  const flags = [];
  if (loc.accuracy !== undefined && loc.accuracy <= 1) flags.push("دقة مثالية غير واقعية");
  if (loc.mocked === true) flags.push("الجهاز أبلغ عن موقع مزوّر");
  return { suspicious: flags.length > 0, flags };
}

// جلب موقع محدّد بالاسم
async function getLocationByName(name) {
  const snap = await getDocs(query(collection(db, "locations"), where("name", "==", name)));
  if (snap.empty) return null;
  return snap.docs[0].data();
}

// التحقق من نطاق موقع محدّد بالاسم
export async function checkSpecificZone(myLat, myLng, locationName) {
  const loc = await getLocationByName(locationName);
  if (!loc) return { found: false };
  const dist = distanceMeters(myLat, myLng, loc.lat, loc.lng);
  return { found: true, inZone: dist <= loc.radius, dist, name: loc.name };
}

// التحقق من أي نطاق (لإثبات التواجد — يقبل أي موقع)
export async function checkZone(myLat, myLng) {
  const snap = await getDocs(collection(db, "locations"));
  let nearest = null, inZone = false, matched = null;
  snap.docs.forEach((d) => {
    const loc = d.data();
    const dist = distanceMeters(myLat, myLng, loc.lat, loc.lng);
    if (!nearest || dist < nearest.dist) nearest = { name: loc.name, dist };
    if (dist <= loc.radius) { inZone = true; matched = { name: loc.name, dist }; }
  });
  return { inZone, matchedLocation: matched, nearest };
}