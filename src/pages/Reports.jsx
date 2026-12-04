import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import {
  getDailyFirstEntries,
  exportAttendanceToExcel,
} from "../utils/reportUtils";

export default function Reports() {
  const [logs, setLogs] = useState([]);
  const [mode, setMode] = useState("daily_first");
  const [filterType, setFilterType] = useState("date_span");
  const [selectedMonth, setSelectedMonth] = useState(
    new Date().toISOString().slice(0, 7)
  );
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadLogs() {
      setLoading(true);
      const { data, error } = await supabase
        .from("attendance_logs")
        .select(
          `
          id,
          registrant_id,
          center_id,
          event_id,
          gate_name,
          captured_photo_url,
          marked_at,
          registrants (reg_number, full_name, designation, photo_url),
          centers (name),
          events (title)
        `
        )
        .order("marked_at", { ascending: false });

      if (!error && data) {
        setLogs(data);
      }
      setLoading(false);
    }

    loadLogs();
  }, []);

  const filteredRows = useMemo(() => {
    const base = mode === "daily_first" ? getDailyFirstEntries(logs) : logs;

    return base.filter((row) => {
      const regNo = (row.registrants?.reg_number || "").toLowerCase();
      const name = (row.registrants?.full_name || "").toLowerCase();
      const role = row.registrants?.designation || "";
      const q = search.trim().toLowerCase();

      if (q && !regNo.includes(q) && !name.includes(q)) return false;
      if (roleFilter !== "ALL" && role !== roleFilter) return false;

      const rowDate = new Date(row.marked_at).toISOString().slice(0, 10);
      const rowMonth = rowDate.slice(0, 7);

      if (filterType === "month") {
        if (selectedMonth && rowMonth !== selectedMonth) return false;
      } else if (filterType === "date_span") {
        if (fromDate && rowDate < fromDate) return false;
        if (toDate && rowDate > toDate) return false;
      }

      return true;
    });
  }, [
    logs,
    mode,
    filterType,
    selectedMonth,
    fromDate,
    toDate,
    roleFilter,
    search,
  ]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      <div className="bg-white p-5 sm:p-7 rounded-2xl shadow-sm border border-slate-200 space-y-5">
        {/* Header & Excel Export */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              अटेंडन्स रिपोर्ट्स
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              एकूण फिल्टर केलेल्या नोंदी:{" "}
              <span className="font-bold text-slate-800">
                {filteredRows.length}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              exportAttendanceToExcel(
                filteredRows,
                mode === "daily_first"
                  ? "daily_first_entry.xlsx"
                  : "all_attendance_logs.xlsx"
              )
            }
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 shadow-sm transition"
          >
            Excel (.xlsx) डाउनलोड करा
          </button>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 bg-slate-50 p-4 rounded-2xl border border-slate-200">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              रिपोर्ट प्रकार
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
            >
              <option value="daily_first">Daily First-Entry (पहिली वेळ)</option>
              <option value="all_logs">All Logs (सर्व नोंदी)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              कालावधी पर्याय
            </label>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
            >
              <option value="date_span">Date Span (From - To)</option>
              <option value="month">महिन्यानुसार (Monthly)</option>
              <option value="all">सर्व तारखा</option>
            </select>
          </div>

          {filterType === "month" && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                महिना निवडा
              </label>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
              />
            </div>
          )}

          {filterType === "date_span" && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  पासून (From Date)
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  पर्यंत (To Date)
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              रोल
            </label>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
            >
              <option value="ALL">सर्व रोल</option>
              <option value="Student">Student</option>
              <option value="Staff">Staff</option>
              <option value="Faculty">Faculty</option>
              <option value="Guest">Guest</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              शोधा
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="नाव किंवा Reg. No."
              className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            रिपोर्ट लोड होत आहे...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
            निवडलेल्या फिल्टरनुसार कोणतीही नोंद आढळली नाही.
          </div>
        ) : (
          <>
            {/* Mobile Card View (< md) */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {filteredRows.map((row) => {
                const dt = new Date(row.marked_at);
                const imgSrc =
                  row.captured_photo_url || row.registrants?.photo_url || "";

                return (
                  <div
                    key={row.id}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center gap-3.5"
                  >
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={row.registrants?.full_name || "Photo"}
                        loading="lazy"
                        className="w-14 h-14 rounded-xl object-cover border border-slate-300 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-slate-200 flex items-center justify-center text-[10px] text-slate-500 shrink-0">
                        फोटो नाही
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 text-sm truncate">
                          {row.registrants?.full_name}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[11px] font-semibold shrink-0">
                          {row.registrants?.designation}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        ID: {row.registrants?.reg_number} •{" "}
                        {row.events?.title || row.centers?.name || "-"} (
                        {row.gate_name})
                      </div>
                      <div className="text-xs font-semibold text-emerald-700">
                        {dt.toLocaleDateString("en-GB")} •{" "}
                        {dt.toLocaleTimeString("en-US", { hour12: true })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tablet & Desktop Table View (>= md) */}
            <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 text-left">
                    <th className="p-3 border-b border-slate-200">फोटो</th>
                    <th className="p-3 border-b border-slate-200">
                      रजिस्ट्रेशन नंबर
                    </th>
                    <th className="p-3 border-b border-slate-200">नाव</th>
                    <th className="p-3 border-b border-slate-200">पद / रोल</th>
                    <th className="p-3 border-b border-slate-200">
                      सेंटर / इव्हेंट
                    </th>
                    <th className="p-3 border-b border-slate-200">दिनांक</th>
                    <th className="p-3 border-b border-slate-200">वेळ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredRows.map((row) => {
                    const dt = new Date(row.marked_at);
                    const imgSrc =
                      row.captured_photo_url ||
                      row.registrants?.photo_url ||
                      "";

                    return (
                      <tr key={row.id} className="hover:bg-slate-50 transition">
                        <td className="p-3">
                          {imgSrc ? (
                            <img
                              src={imgSrc}
                              alt={row.registrants?.full_name || "Photo"}
                              loading="lazy"
                              onError={(e) => {
                                if (
                                  row.registrants?.photo_url &&
                                  e.currentTarget.src !==
                                    row.registrants.photo_url
                                ) {
                                  e.currentTarget.src =
                                    row.registrants.photo_url;
                                } else {
                                  e.currentTarget.style.display = "none";
                                }
                              }}
                              className="w-11 h-11 rounded-xl object-cover border border-slate-200"
                            />
                          ) : (
                            <span className="text-xs text-slate-400">
                              फोटो नाही
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-mono text-xs">
                          {row.registrants?.reg_number}
                        </td>
                        <td className="p-3 font-semibold text-slate-900">
                          {row.registrants?.full_name}
                        </td>
                        <td className="p-3">
                          <span className="px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-semibold">
                            {row.registrants?.designation}
                          </span>
                        </td>
                        <td className="p-3 text-slate-600">
                          {row.events?.title || row.centers?.name || "-"} (
                          {row.gate_name})
                        </td>
                        <td className="p-3">
                          {dt.toLocaleDateString("en-GB")}
                        </td>
                        <td className="p-3 font-medium text-slate-800">
                          {dt.toLocaleTimeString("en-US", { hour12: true })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}