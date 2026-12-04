import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import {
  loadFaceModels,
  buildFaceMatcher,
  matchFaceInVideo,
  playSuccessBeep,
} from "../utils/faceEngine";
import CameraBox from "../components/CameraBox";

const COOLDOWN_MS = 15000;

export default function Attendance({ currentUser }) {
  const videoRef = useRef(null);
  const matcherRef = useRef(null);
  const registrantsMapRef = useRef(new Map());
  const lastMarkedRef = useRef(new Map());
  const scanningRef = useRef(false);

  const [centers, setCenters] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedCenter, setSelectedCenter] = useState("");
  const [selectedEvent, setSelectedEvent] = useState("");
  const [gateName, setGateName] = useState("Gate 1");
  const [captureSnapshot, setCaptureSnapshot] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [lastBanner, setLastBanner] = useState(null);
  const [countToday, setCountToday] = useState(0);

  useEffect(() => {
    async function initData() {
      await loadFaceModels();

      const [{ data: regList }, { data: centerList }, { data: eventList }] =
        await Promise.all([
          supabase.from("registrants").select("*"),
          supabase.from("centers").select("*").order("name"),
          supabase
            .from("events")
            .select("*")
            .order("created_at", { ascending: false }),
        ]);

      const map = new Map();
      (regList || []).forEach((r) => map.set(r.id, r));
      registrantsMapRef.current = map;
      matcherRef.current = buildFaceMatcher(regList || []);

      if (currentUser?.role === "super_admin") {
        setCenters(centerList || []);
        setEvents(eventList || []);
      } else {
        const { data: assigns } = await supabase
          .from("user_assignments")
          .select("center_id, event_id")
          .eq("user_id", currentUser.id);

        const allowedCenterIds = new Set(
          (assigns || []).map((a) => a.center_id).filter(Boolean)
        );
        const allowedEventIds = new Set(
          (assigns || []).map((a) => a.event_id).filter(Boolean)
        );

        const filteredEvents = (eventList || []).filter(
          (ev) =>
            allowedEventIds.has(ev.id) || allowedCenterIds.has(ev.center_id)
        );

        setCenters((centerList || []).filter((c) => allowedCenterIds.has(c.id)));
        setEvents(filteredEvents);
      }
    }

    initData();
  }, [currentUser]);

  useEffect(() => {
    if (!isActive) return;

    const interval = setInterval(async () => {
      if (scanningRef.current || !videoRef.current || !matcherRef.current)
        return;
      if (videoRef.current.readyState < 2) return;

      scanningRef.current = true;
      try {
        const match = await matchFaceInVideo(
          videoRef.current,
          matcherRef.current
        );
        if (match) {
          const now = Date.now();
          const prevTime = lastMarkedRef.current.get(match.registrantId) || 0;
          if (now - prevTime < COOLDOWN_MS) {
            scanningRef.current = false;
            return;
          }

          lastMarkedRef.current.set(match.registrantId, now);
          const person = registrantsMapRef.current.get(match.registrantId);
          if (!person) return;

          let snapshotUrl = null;
          if (captureSnapshot) {
            const snapCanvas = document.createElement("canvas");
            snapCanvas.width = 320;
            snapCanvas.height = 240;
            snapCanvas
              .getContext("2d")
              .drawImage(videoRef.current, 0, 0, 320, 240);
            const blob = await new Promise((res) =>
              snapCanvas.toBlob(res, "image/jpeg", 0.65)
            );
            const safeRegNo = person.reg_number.replace(/[^a-zA-Z0-9_-]/g, "_");
            const path = `logs/${safeRegNo}_${now}.jpg`;
            const { error: upErr } = await supabase.storage
              .from("attendance-photos")
              .upload(path, blob, { contentType: "image/jpeg" });
            if (!upErr) {
              snapshotUrl = supabase.storage
                .from("attendance-photos")
                .getPublicUrl(path).data.publicUrl;
            }
          }

          const markedAtIso = new Date().toISOString();
          const { error: insErr } = await supabase
            .from("attendance_logs")
            .insert([
              {
                registrant_id: person.id,
                center_id: selectedCenter || null,
                event_id: selectedEvent || null,
                gate_name: gateName.trim() || "Gate 1",
                captured_photo_url: snapshotUrl || null,
                marked_at: markedAtIso,
              },
            ]);

          if (!insErr) {
            playSuccessBeep();
            setCountToday((c) => c + 1);
            setLastBanner({
              person,
              gate: gateName,
              time: new Date(markedAtIso).toLocaleTimeString(),
            });
          }
        }
      } finally {
        scanningRef.current = false;
      }
    }, 900);

    return () => clearInterval(interval);
  }, [isActive, selectedCenter, selectedEvent, gateName, captureSnapshot]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5">
      <div className="bg-white p-5 sm:p-7 rounded-2xl shadow-sm border border-slate-200 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              लाइव्ह कॅमेरा अटेंडन्स
            </h1>
            <p className="text-xs sm:text-sm text-slate-500">
              Center, Event आणि Gate निवडून कॅमेरा स्कॅनिंग सुरू करा
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3.5 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs sm:text-sm font-bold">
              नोंदी: {countToday}
            </span>
          </div>
        </div>

        {/* Center / Event / Gate Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Center निवडा
            </label>
            <select
              value={selectedCenter}
              onChange={(e) => setSelectedCenter(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">-- Center --</option>
              {centers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Event निवडा
            </label>
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">-- Event --</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">
              Gate / काउंटर
            </label>
            <input
              type="text"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="उदा. Gate 1"
            />
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
          <label className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={captureSnapshot}
              onChange={(e) => setCaptureSnapshot(e.target.checked)}
              className="mt-0.5 sm:mt-0 w-4 h-4 rounded text-indigo-600"
            />
            <span>
              अटेंडन्स वेळी नवीन फोटो सेव्ह करा (बंद असल्यास रजिस्ट्रेशन फोटो वापरला जातो व स्टोरेज वाचते)
            </span>
          </label>

          <button
            type="button"
            onClick={() => setIsActive((prev) => !prev)}
            className={`w-full sm:w-auto px-6 py-2.5 rounded-xl text-white text-sm font-bold shadow transition ${
              isActive
                ? "bg-rose-600 hover:bg-rose-700"
                : "bg-indigo-600 hover:bg-indigo-700"
            }`}
          >
            {isActive ? "स्कॅनिंग थांबवा" : "अटेंडन्स सुरू करा"}
          </button>
        </div>

        {/* Recognition Confirmation Banner */}
        {lastBanner && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 flex items-center gap-4 shadow-sm">
            <img
              src={lastBanner.person.photo_url}
              alt={lastBanner.person.full_name}
              className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-500 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Attendance Marked
              </div>
              <div className="font-bold text-slate-900 text-base sm:text-lg truncate">
                {lastBanner.person.full_name} ({lastBanner.person.reg_number})
              </div>
              <div className="text-xs sm:text-sm text-slate-600">
                रोल: {lastBanner.person.designation} • {lastBanner.gate} •{" "}
                {lastBanner.time}
              </div>
            </div>
          </div>
        )}

        <CameraBox videoRef={videoRef} />
      </div>
    </div>
  );
}