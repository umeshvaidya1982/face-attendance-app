import * as XLSX from "xlsx";

/**
 * प्रत्येक व्यक्तीसाठी आणि प्रत्येक तारखेसाठी सर्वात पहिली वेळ (earliest timestamp) ठेवते
 */
export function getDailyFirstEntries(logs) {
  const map = new Map();

  for (const row of logs) {
    const dt = new Date(row.marked_at);
    const dateKey = dt.toISOString().slice(0, 10); // YYYY-MM-DD
    const personKey = `${row.registrant_id}__${dateKey}__${row.event_id || "none"}`;

    const existing = map.get(personKey);
    if (!existing || new Date(row.marked_at) < new Date(existing.marked_at)) {
      map.set(personKey, row);
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.marked_at) - new Date(a.marked_at)
  );
}

export function exportAttendanceToExcel(rows, fileName = "attendance_report.xlsx") {
  const formatted = rows.map((r, idx) => {
    const dt = new Date(r.marked_at);
    return {
      "Sr. No.": idx + 1,
      "Registration No.": r.registrants?.reg_number || "",
      "Full Name": r.registrants?.full_name || "",
      "Role / Designation": r.registrants?.designation || "",
      "Center": r.centers?.name || "",
      "Event": r.events?.title || "",
      "Gate": r.gate_name || "",
      "Date": dt.toLocaleDateString("en-GB"),
      "Time": dt.toLocaleTimeString("en-US", { hour12: true }),
      "Photo URL": r.captured_photo_url || r.registrants?.photo_url || "",
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(formatted);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance");
  XLSX.writeFile(workbook, fileName);
}