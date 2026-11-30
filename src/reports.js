// reports.js — تصدير التقارير (Excel + PDF)
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

// تنسيق التاريخ
function fmtDate(d) {
  if (!d) return "";
  const dt = d?.toDate ? d.toDate() : d instanceof Date ? d : new Date(d);
  if (isNaN(dt)) return "";
  return (
    dt.getFullYear() +
    "-" +
    String(dt.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(dt.getDate()).padStart(2, "0") +
    " " +
    String(dt.getHours()).padStart(2, "0") +
    ":" +
    String(dt.getMinutes()).padStart(2, "0")
  );
}

// ===== تصدير Excel =====
export function exportExcel(filename, sheetName, headers, rows) {
  const data = [headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws["!cols"] = headers.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, filename + ".xlsx");
}

// ===== تصدير PDF =====
export function exportPDF(title, headers, rows) {
  const docp = new jsPDF({ orientation: "landscape" });
  docp.setFontSize(14);
  docp.text(title, 14, 15);
  docp.setFontSize(9);
  docp.text(new Date().toLocaleString("en-GB"), 14, 22);

  const opts = {
    head: [headers],
    body: rows,
    startY: 28,
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [109, 48, 86] },
    margin: { left: 10, right: 10 },
  };

  // يدعم الطريقتين حسب نسخة المكتبة
  if (typeof docp.autoTable === "function") {
    docp.autoTable(opts);
  } else {
    autoTable(docp, opts);
  }

  docp.save(title + ".pdf");
}

export { fmtDate };
