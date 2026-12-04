import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "../lib/supabaseClient";

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDateKeyFromTimestamp(ts) {
  if (!ts) return "";
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return String(ts).slice(0, 10);
  return formatLocalDate(dt);
}

function getTimeStringFromTimestamp(ts) {
  if (!ts) return "";
  const dt = new Date(ts);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

export default function Reports({ currentUser }) {
  const todayStr = useMemo(() => formatLocalDate(new Date()), []);
  const firstOfMonthStr = useMemo(() => {
    const now = new Date();
    return formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 1));
  }, []);

  const [centers, setCenters] = useState([]);
  const [events, setEvents] = useState([]);
  const [allowedCenterIds, setAllowedCenterIds] = useState(new Set());
  const [allowedEventIds, setAllowedEventIds] = useState(new Set());

  const [selectedCenter, setSelectedCenter] = useState("");
  const [selectedEvent, setSelectedEvent] = useState("");
  const [reportMode, setReportMode] = useState("date_span"); // "date_span" | "monthly"
  const [fromDate, setFromDate] = useState(firstOfMonthStr);
  const [toDate, setToDate] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(todayStr.slice(0, 7)); // YYYY-MM
  const [dailyFirstEntryOnly, setDailyFirstEntryOnly] = useState(true);
  const [searchText, setSearchText] = useState("");

  const [rawLogs, setRawLogs] = useState([]);
  const [registrantsMap, setRegistrantsMap] = useState(new Map());
  const [centersMap, setCentersMap] = useState(new Map());
  const [eventsMap, setEventsMap] = useState(new Map());
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let active = true;

    async function loadMetaAndAssignments() {
      try {
        const [{ data: centerList, error: cErr }, { data: eventList, error: eErr }] =
          await Promise.all([
            supabase.from("centers").select("*").order("name", { ascending: true }),
            supabase.from("events").select("*").order("created_at", { ascending: false }),
          ]);

        if (cErr) throw cErr;
        if (eErr) throw eErr;

        let centerSet = new Set((centerList || []).map((c) => c.id));
        let eventSet = new Set((eventList || []).map((e) => e.id));

        if (currentUser?.role === "coordinator" && currentUser?.id) {
          const { data: assigns, error: aErr } = await supabase
            .from("user_assignments")
            .select("center_id, event_id")
            .eq("user_id", currentUser.id);

          if (aErr) throw aErr;

          centerSet = new Set((assigns || []).map((a) => a.center_id).filter(Boolean));
          eventSet = new Set((assigns || []).map((a) => a.event_id).filter(Boolean));
        }

        const visibleCenters =
          currentUser?.role === "coordinator"
            ? (centerList || []).filter((c) => centerSet.has(c.id))
            : centerList || [];

        const visibleEvents =
          currentUser?.role === "coordinator"
            ? (eventList || []).filter(
                (ev) => eventSet.has(ev.id) || centerSet.has(ev.center_id)
              )
            : eventList || [];

        if (!active) return;

        setAllowedCenterIds(centerSet);
        setAllowedEventIds(eventSet);
        setCenters(visibleCenters);
        setEvents(visibleEvents);

        const cMap = new Map();
        (centerList || []).forEach((c) => cMap.set(c.id, c));
        setCentersMap(cMap);

        const eMap = new Map();
        (eventList || []).forEach((e) => eMap.set(e.id, e));
        setEventsMap(eMap);

        if (
          currentUser?.role === "coordinator" &&
          visibleCenters.length === 1 &&
          !selectedCenter
        ) {
          setSelectedCenter(visibleCenters[0].id);
        }
      } catch (err) {
        if (!active) return;
        console.error("Reports metadata error:", err);
        setErrorMsg("सेंटर व इव्हेंट माहिती लोड करताना अडचण आली.");
      }
    }

    loadMetaAndAssignments();
    return () => {
      active = false;
    };
  }, [currentUser]);

  useEffect(() => {
    let active = true;

    async function fetchAttendanceAndRegistrants() {
      setLoading(true);
      setErrorMsg("");

      try {
        let startIso = "";
        let endIso = "";

        if (reportMode === "monthly" && selectedMonth) {
          const [yStr, mStr] = selectedMonth.split("-");
          const year = Number(yStr);
          const monthIdx = Number(mStr) - 1;
          const firstDay = new Date(year, monthIdx, 1, 0, 0, 0, 0);
          const lastDay = new Date(year, monthIdx + 1, 0, 23, 59, 59, 999);
          startIso = firstDay.toISOString();
          endIso = lastDay.toISOString();
        } else {
          if (fromDate) {
            startIso = new Date(`${fromDate}T00:00:00`).toISOString();
          }
          if (toDate) {
            endIso = new Date(`${toDate}T23:59:59.999`).toISOString();
          }
        }

        let logsQuery = supabase
          .from("attendance_logs")
          .select("*")
          .order("marked_at", { ascending: true });

        if (startIso) {
          logsQuery = logsQuery.gte("marked_at", startIso);
        }
        if (endIso) {
          logsQuery = logsQuery.lte("marked_at", endIso);
        }
        if (selectedCenter) {
          logsQuery = logsQuery.eq("center_id", selectedCenter);
        }
        if (selectedEvent) {
          logsQuery = logsQuery.eq("event_id", selectedEvent);
        }

        const [{ data: logsData, error: logsErr }, { data: regData, error: regErr }] =
          await Promise.all([
            logsQuery,
            supabase.from("registrants").select("*"),
          ]);

        if (logsErr) throw logsErr;
        if (regErr) throw regErr;

        if (!active) return;

        const rMap = new Map();
        (regData || []).forEach((r) => rMap.set(r.id, r));
        setRegistrantsMap(rMap);
        setRawLogs(logsData || []);
      } catch (err) {
        if (!active) return;
        console.error("Reports fetch error:", err);
        setErrorMsg("अटेंडन्स रिपोर्ट्स आणताना एरर आला.");
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchAttendanceAndRegistrants();
    return () => {
      active = false;
    };
  }, [
    currentUser,
    reportMode,
    fromDate,
    toDate,
    selectedMonth,
    selectedCenter,
    selectedEvent,
  ]);

  const filteredEvents = useMemo(() => {
    if (!selectedCenter) return events;
    return events.filter((ev) => ev.center_id === selectedCenter);
  }, [events, selectedCenter]);

  const processedRows = useMemo(() => {
    const authorizedLogs = (rawLogs || []).filter((log) => {
      if (currentUser?.role === "coordinator") {
        const hasAccess =
          allowedCenterIds.has(log.center_id) ||
          allowedEventIds.has(log.event_id);
        if (!hasAccess) return false;
      }
      if (selectedCenter && log.center_id !== selectedCenter) return false;
      if (selectedEvent && log.event_id !== selectedEvent) return false;
      return true;
    });

    // logs आधीच marked_at ascending नुसार आहेत; Daily First-Entry साठी प्रत्येक दिवस + व्यक्ती + सेंटर/इव्हेंटची पहिलीच नोंद ठेवतो
    const firstEntrySeen = new Set();
    const baseList = [];

    for (const log of authorizedLogs) {
      const dateKey = getDateKeyFromTimestamp(log.marked_at);
      const personKey = log.registrant_id || log.reg_no || log.full_name || log.id;
      const scopeKey = `${dateKey}__${personKey}__${log.center_id || ""}__${log.event_id || ""}`;

      if (dailyFirstEntryOnly) {
        if (firstEntrySeen.has(scopeKey)) continue;
        firstEntrySeen.add(scopeKey);
      }

      const reg = registrantsMap.get(log.registrant_id) || {};
      const centerObj = centersMap.get(log.center_id) || {};
      const eventObj = eventsMap.get(log.event_id) || {};

      const displayPhoto =
  log.captured_photo_url || log.photo_url || reg.photo_url || reg.avatar_url || "";

      baseList.push({
        id: log.id,
        date: dateKey,
        time: getTimeStringFromTimestamp(log.marked_at),
        markedAt: log.marked_at,
        regNo: log.reg_no || reg.reg_no || "-",
        fullName: log.full_name || reg.full_name || "-",
        roleTitle: log.role_title || reg.role_title || reg.role || "-",
        mobile: log.mobile || reg.mobile || "-",
        centerName: centerObj.name || log.center_name || "-",
        eventName: eventObj.name || log.event_name || "-",
        gate: log.gate_name || log.gate || "Gate 1",
        confidence:
          typeof log.confidence === "number"
            ? `${Math.round(log.confidence * 100)}%`
            : log.confidence || "-",
        photoUrl: displayPhoto,
      });
    }

    const q = searchText.trim().toLowerCase();
    const searched = q
      ? baseList.filter(
          (item) =>
            String(item.regNo).toLowerCase().includes(q) ||
            String(item.fullName).toLowerCase().includes(q) ||
            String(item.centerName).toLowerCase().includes(q) ||
            String(item.eventName).toLowerCase().includes(q) ||
            String(item.mobile).toLowerCase().includes(q)
        )
      : baseList;

    // UI मध्ये नवीनतम नोंद वर दिसावी म्हणून reverse करतो
    return searched.reverse();
  }, [
    rawLogs,
    currentUser,
    allowedCenterIds,
    allowedEventIds,
    selectedCenter,
    selectedEvent,
    dailyFirstEntryOnly,
    registrantsMap,
    centersMap,
    eventsMap,
    searchText,
  ]);

  function handleExportExcel() {
    if (!processedRows.length) return;

    const exportData = processedRows.map((row, idx) => ({
      "अ.क्र.": idx + 1,
      दिनांक: row.date,
      वेळ: row.time,
      "रजिस्ट्रेशन नंबर / ID": row.regNo,
      "पूर्ण नाव": row.fullName,
      "पद / रोल": row.roleTitle,
      "मोबाईल नंबर": row.mobile,
      सेंटर: row.centerName,
      इव्हेंट: row.eventName,
      "Gate / काउंटर": row.gate,
      अचूकता: row.confidence,
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance Report");

    const fileLabel =
      reportMode === "monthly" ? selectedMonth : `${fromDate}_to_${toDate}`;
    XLSX.writeFile(workbook, `FaceAttend_Report_${fileLabel}.xlsx`);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            अटेंडन्स रिपोर्ट्स
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {currentUser?.role === "coordinator"
              ? "तुम्हाला मॅप केलेल्या Center / Event चेच रिपोर्ट्स व Excel एक्सपोर्ट उपलब्ध आहे."
              : "Date Span, Monthly, Daily First-Entry आणि Excel (.xlsx) रिपोर्ट्स पहा."}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="rounded-full bg-indigo-50 px-3.5 py-1.5 text-sm font-semibold text-indigo-700">
            नोंदी: {processedRows.length}
          </span>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!processedRows.length}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Excel (.xlsx) डाउनलोड
          </button>
        </div>
      </div>

      {/* Filters Card */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Center निवडा
            </label>
            <select
              value={selectedCenter}
              onChange={(e) => {
                setSelectedCenter(e.target.value);
                setSelectedEvent("");
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">
                {currentUser?.role === "coordinator"
                  ? "-- मॅप केलेले सर्व Centers --"
                  : "-- सर्व Centers --"}
              </option>
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Event निवडा
            </label>
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="">-- सर्व Events --</option>
              {filteredEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              रिपोर्ट प्रकार
            </label>
            <select
              value={reportMode}
              onChange={(e) => setReportMode(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="date_span">Date Span (कालावधी)</option>
              <option value="monthly">Monthly (मासिक)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              शोधा (नाव / ID / सेंटर)
            </label>
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="उदा. STU-1024 किंवा नाव"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-3">
          {reportMode === "monthly" ? (
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">
                महिना निवडा:
              </label>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">
                पासून:
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              />
              <label className="text-xs font-semibold text-slate-700">
                पर्यंत:
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-800">
            <input
              type="checkbox"
              checked={dailyFirstEntryOnly}
              onChange={(e) => setDailyFirstEntryOnly(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Daily First-Entry (दररोजची पहिलीच नोंद दाखवा)
          </label>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Desktop Table View */}
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
            <tr>
              <th className="px-4 py-3">फोटो</th>
              <th className="px-4 py-3">दिनांक / वेळ</th>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">पूर्ण नाव</th>
              <th className="px-4 py-3">Center</th>
              <th className="px-4 py-3">Event</th>
              <th className="px-4 py-3">Gate</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  रिपोर्ट्स लोड होत आहेत...
                </td>
              </tr>
            ) : processedRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  निवडलेल्या निकषांनुसार कोणतीही अटेंडन्स नोंद आढळली नाही.
                </td>
              </tr>
            ) : (
              processedRows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5">
                    {row.photoUrl ? (
                      <img
                        src={row.photoUrl}
                        alt={row.fullName}
                        className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-200"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-500">
                        {row.fullName.slice(0, 1)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{row.date}</div>
                    <div className="text-xs text-slate-500">{row.time}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                    {row.regNo}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-slate-900">
                    {row.fullName}
                  </td>
                  <td className="px-4 py-2.5 text-slate-700">{row.centerName}</td>
                  <td className="px-4 py-2.5 text-slate-700">{row.eventName}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{row.gate}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            रिपोर्ट्स लोड होत आहेत...
          </div>
        ) : processedRows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            कोणतीही अटेंडन्स नोंद आढळली नाही.
          </div>
        ) : (
          processedRows.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              {row.photoUrl ? (
                <img
                  src={row.photoUrl}
                  alt={row.fullName}
                  className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-600">
                  {row.fullName.slice(0, 1)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-slate-900">
                  {row.fullName}{" "}
                  <span className="font-mono text-xs font-normal text-slate-500">
                    ({row.regNo})
                  </span>
                </div>
                <div className="truncate text-xs text-slate-600">
                  {row.centerName} • {row.eventName}
                </div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {row.date} • {row.time} • {row.gate}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}