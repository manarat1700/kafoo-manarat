export default function Nav({ active, onNav, role, dept, hasAlert }) {
  const base = [
    { id: "efadat", label: "الإفادات", icon: "📁" },
    { id: "requests", label: "الطلبات", icon: "📝" },
    { id: "attendance", label: "الحضور", icon: "📅" },
    { id: "home", label: "الرئيسية", icon: "🏠" },
  ];
  const items = [...base];
  // قسم الحركة يشوف تبويب السائق
  if (dept === "الحركة") items.unshift({ id: "driver", label: "الحركة", icon: "🚗" });
  // المشرف/المدير/HR يشوفون الإدارة
  if (role === "supervisor" || role === "manager" || role === "hr") items.unshift({ id: "manage", label: "الإدارة", icon: "👔" });

  return (
    <div style={s.nav} dir="rtl">
      {items.map((it) => (
        <div key={it.id} style={{ ...s.item, ...(active === it.id ? s.on : {}) }} onClick={() => onNav(it.id)}>
          <div style={s.iconWrap}>
            <span style={s.icon}>{it.icon}</span>
            {it.id === "efadat" && hasAlert && <span style={s.dot}></span>}
          </div>
          <div>{it.label}</div>
        </div>
      ))}
    </div>
  );
}
const s = {
  nav: { position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)", width: "100%", maxWidth: "430px", background: "#fff", borderTop: "1px solid #EFE6EC", display: "flex", justifyContent: "space-around", padding: "10px 4px 14px", boxShadow: "0 -6px 24px rgba(26,14,22,.06)", zIndex: 50 },
  item: { display: "flex", flexDirection: "column", alignItems: "center", gap: "5px", color: "#8A7A84", fontSize: "11px", fontWeight: 500, cursor: "pointer", flex: 1 },
  on: { color: "#6D3056", fontWeight: 700 },
  iconWrap: { position: "relative" },
  icon: { fontSize: "21px" },
  dot: { position: "absolute", top: "-2px", right: "-4px", width: "11px", height: "11px", borderRadius: "50%", background: "#B23A3A", border: "2px solid #fff" },
};