import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";

export default function AdminSetup({ currentUser }) {
  const [centers, setCenters] = useState([]);
  const [events, setEvents] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [assignments, setAssignments] = useState([]);

  const [centerName, setCenterName] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventCenterId, setEventCenterId] = useState("");
  const [eventDate, setEventDate] = useState("");

  const [authUserId, setAuthUserId] = useState("");
  const [userFullName, setUserFullName] = useState("");
  const [userRole, setUserRole] = useState("coordinator");

  const [assignUserId, setAssignUserId] = useState("");
  const [assignCenterId, setAssignCenterId] = useState("");
  const [assignEventId, setAssignEventId] = useState("");

  const [msg, setMsg] = useState("");

  async function loadAll() {
    const [{ data: c }, { data: e }, { data: p }, { data: a }] =
      await Promise.all([
        supabase.from("centers").select("*").order("name"),
        supabase
          .from("events")
          .select("*, centers(name)")
          .order("created_at", { ascending: false }),
        supabase.from("profiles").select("*").order("full_name"),
        supabase
          .from("user_assignments")
          .select("*, profiles(full_name), centers(name), events(title)")
          .order("created_at", { ascending: false }),
      ]);

    setCenters(c || []);
    setEvents(e || []);
    setProfiles(p || []);
    setAssignments(a || []);
  }

  useEffect(() => {
    if (currentUser?.role === "super_admin") {
      loadAll();
    }
  }, [currentUser]);

  if (currentUser?.role !== "super_admin") {
    return (
      <div className="max-w-3xl mx-auto p-4">
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          हा विभाग फक्त Super Admin साठी आहे.
        </div>
      </div>
    );
  }

  const handleAddCenter = async (e) => {
    e.preventDefault();
    if (!centerName.trim()) return;
    const { error } = await supabase
      .from("centers")
      .insert([{ name: centerName.trim() }]);
    if (error) return setMsg("त्रुटी: " + error.message);
    setCenterName("");
    setMsg("नवीन Center जोडले गेले.");
    loadAll();
  };

  const handleAddEvent = async (e) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    const { error } = await supabase.from("events").insert([
      {
        title: eventTitle.trim(),
        center_id: eventCenterId || null,
        event_date: eventDate || null,
      },
    ]);
    if (error) return setMsg("त्रुटी: " + error.message);
    setEventTitle("");
    setMsg("नवीन Event तयार झाले.");
    loadAll();
  };

  const handleCreateProfile = async (e) => {
    e.preventDefault();
    if (!authUserId.trim() || !userFullName.trim()) return;
    const { error } = await supabase.from("profiles").insert([
      {
        id: authUserId.trim(),
        full_name: userFullName.trim(),
        role: userRole,
      },
    ]);
    if (error) return setMsg("त्रुटी: " + error.message);
    setAuthUserId("");
    setUserFullName("");
    setMsg("युजर प्रोफाइल सेव्ह झाले.");
    loadAll();
  };

  const handleAssign = async (e) => {
    e.preventDefault();
    if (!assignUserId) return;
    if (!assignCenterId && !assignEventId) {
      return setMsg("कृपया किमान एक Center किंवा Event निवडा.");
    }
    const { error } = await supabase.from("user_assignments").insert([
      {
        user_id: assignUserId,
        center_id: assignCenterId || null,
        event_id: assignEventId || null,
      },
    ]);
    if (error) return setMsg("त्रुटी: " + error.message);
    setMsg("असाइनमेंट जोडली गेली.");
    loadAll();
  };

  const handleDeleteAssignment = async (id) => {
    await supabase.from("user_assignments").delete().eq("id", id);
    loadAll();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      <div className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-200">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug">
          Admin सेटअप — Centers, Events व युजर असाइनमेंट
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          सेंटर्स, इव्हेंट्स आणि कोऑर्डिनेटरचे अधिकार येथून व्यवस्थापित करा
        </p>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-sm">
          {msg}
        </div>
      )}

      {/* Centers & Events Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleAddCenter}
          className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4"
        >
          <h2 className="font-bold text-lg text-slate-900">नवीन Center जोडा</h2>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              required
              value={centerName}
              onChange={(e) => setCenterName(e.target.value)}
              placeholder="उदा. Gondia Main Center"
              className="flex-1 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm"
            />
            <button className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shrink-0">
              Center सेव्ह करा
            </button>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {centers.map((c) => (
              <span
                key={c.id}
                className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-medium text-slate-700"
              >
                {c.name}
              </span>
            ))}
          </div>
        </form>

        <form
          onSubmit={handleAddEvent}
          className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4"
        >
          <h2 className="font-bold text-lg text-slate-900">नवीन Event तयार करा</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="उदा. Annual Orientation"
              className="sm:col-span-2 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm"
            />
            <select
              value={eventCenterId}
              onChange={(e) => setEventCenterId(e.target.value)}
              className="border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white"
            >
              <option value="">-- संबंधित Center (पर्यायी) --</option>
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white"
            />
          </div>
          <button className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
            Event सेव्ह करा
          </button>
          <div className="flex flex-wrap gap-2 pt-1">
            {events.map((ev) => (
              <span
                key={ev.id}
                className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800"
              >
                {ev.title} {ev.centers?.name ? `(${ev.centers.name})` : ""}
              </span>
            ))}
          </div>
        </form>
      </div>

      {/* User Profiles & Assignments Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreateProfile}
          className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-3.5"
        >
          <h2 className="font-bold text-lg text-slate-900">
            १. युजर प्रोफाइल / रोल सेट करा
          </h2>
          <p className="text-xs text-slate-500">
            Supabase Auth → Users मध्ये युजर तयार केल्यानंतर त्याचा User UID येथे टाका.
          </p>
          <input
            type="text"
            required
            value={authUserId}
            onChange={(e) => setAuthUserId(e.target.value)}
            placeholder="Auth User UUID"
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm"
          />
          <input
            type="text"
            required
            value={userFullName}
            onChange={(e) => setUserFullName(e.target.value)}
            placeholder="कोऑर्डिनेटरचे नाव"
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm"
          />
          <select
            value={userRole}
            onChange={(e) => setUserRole(e.target.value)}
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white"
          >
            <option value="coordinator">
              Coordinator (असाइन केलेलेच रिपोर्ट्स/अटेंडन्स)
            </option>
            <option value="super_admin">Super Admin (सर्व अधिकार)</option>
          </select>
          <button className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold">
            प्रोफाइल सेव्ह करा
          </button>
        </form>

        <form
          onSubmit={handleAssign}
          className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-3.5"
        >
          <h2 className="font-bold text-lg text-slate-900">
            २. युजरला Center किंवा Event Assign करा
          </h2>
          <select
            required
            value={assignUserId}
            onChange={(e) => setAssignUserId(e.target.value)}
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white"
          >
            <option value="">-- युजर निवडा --</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name} ({p.role})
              </option>
            ))}
          </select>

          <select
            value={assignCenterId}
            onChange={(e) => setAssignCenterId(e.target.value)}
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white"
          >
            <option value="">-- Center निवडा (पर्यायी) --</option>
            {centers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={assignEventId}
            onChange={(e) => setAssignEventId(e.target.value)}
            className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white"
          >
            <option value="">-- Event निवडा (पर्यायी) --</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>

          <button className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
            Assign करा
          </button>
        </form>
      </div>

      {/* Assignments List */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl shadow-sm border border-slate-200 space-y-4">
        <h2 className="font-bold text-lg text-slate-900">
          सध्याची असाइनमेंट्स यादी
        </h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-700 text-left">
                <th className="p-3 border-b border-slate-200">युजर</th>
                <th className="p-3 border-b border-slate-200">Center</th>
                <th className="p-3 border-b border-slate-200">Event</th>
                <th className="p-3 border-b border-slate-200">कृती</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {assignments.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="p-3 font-medium">
                    {a.profiles?.full_name}
                  </td>
                  <td className="p-3">{a.centers?.name || "-"}</td>
                  <td className="p-3">{a.events?.title || "-"}</td>
                  <td className="p-3">
                    <button
                      type="button"
                      onClick={() => handleDeleteAssignment(a.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 text-xs font-semibold"
                    >
                      काढा
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}