import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import {
  loadFaceModels,
  buildFaceMatcher,
  matchFaceInVideo,
  playSuccessBeep,
} from "../utils/faceEngine";
import CameraBox from "../components/CameraBox";

const COOLDOWN_MS = 15000; // १५ सेकंद प्रति व्यक्ती कूलडाउन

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
  const [captureSnapshot, setCaptureSnapshot] = useState(true);
  const [isActive, setIsActive] = useState(false);
  const [lastBanner, setLastBanner] = useState(null);
  const [countToday, setCountToday] = useState(0);

  useEffect(() => {
    let active = true;

    async function initData() {
      try {
        const [{ data: centerList }, { data: eventList }] = await Promise.all([
          supabase.from("centers").select("*").order("name"),
          supabase
            .from("events")
            .select("*")
            .order("created_at", { ascending: false }),
        ]);

        if (!active) return;

        if (currentUser?.role === "super_admin") {
          setCenters(centerList || []);
          setEvents(eventList || []);
        } else if (currentUser?.id) {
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
      } catch (err) {
        console.error("Failed to load centers/events:", err);
      }

      try {
        await loadFaceModels();
        const { data: regList } = await supabase.from("registrants").select("*");
        if (!active) return;

        const map = new Map();
        (regList || []).forEach((r) => map.set(r.id, r));
        registrantsMapRef.current = map;
        matcherRef.current = buildFaceMatcher(regList || []);
      } catch (err) {
        console.error("Failed to load face models/registrants:", err);
      }
    }

    initData();
    return () => {
      active = false;
    };
  }, [currentUser]);

  useEffect(() => {
    if (!isActive) return;

    const interval = setInterval(async () => {
      if (scanningRef.current || !videoRef.current || !matcherRef.current) return;
      if (videoRef.current.readyState < 2) return;

      scanningRef.current = true;
      try {
        const match = await matchFaceInVideo(videoRef.current, matcherRef.current);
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
            snapCanvas.getContext("2d").drawImage(videoRef.current, 0, 0, 320, 240);
            const blob = await new Promise((res) =>
              snapCanvas.toBlob(res, "image/jpeg", 0.7)
            );
            const path = `logs/${person.reg_number}_${now}.jpg`;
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
          const { error: insErr } = await supabase.from("attendance_logs").insert([
            {
              registrant_id: person.id,
              center_id: selectedCenter || null,
              event_id: selectedEvent || null,
              gate_name: gateName.trim() || "Gate 1",
              captured_photo_url: snapshotUrl || person.photo_url,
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
    <div className="max-w-4xl mx-auto p-4 space-y-6">
      <div className="bg-white p-6 rounded-xl shadow border space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">लाइव्ह कॅमेरा अटेंडन्स</h1>
          <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-sm font-semibold">
            नोंदी: {countToday}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium mb-1">Center निवडा</label>
            <select
              value={selectedCenter}
              onChange={(e) => setSelectedCenter(e.target.value)}
              className="w-full border rounded-lg px-3 py-2"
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
            <label className="block text-sm font-medium mb-1">Event निवडा</label>
            <select
              value={selectedEvent}
              onChange={(e) => setSelectedEvent(e.target.value)}
              className="w-full border rounded-lg px-3 py-2"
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
            <label className="block text-sm font-medium mb-1">Gate / काउंटर</label>
            <input
              type="text"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              className="w-full border rounded-lg px-3 py-2"
              placeholder="उदा. Gate 1"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={captureSnapshot}
              onChange={(e) => setCaptureSnapshot(e.target.checked)}
            />
            अटेंडन्स वेळी फोटो सेव्ह करा (गर्दीच्या वेळी बंद केल्यास वेग वाढतो)
          </label>

          <button
            type="button"
            onClick={() => setIsActive((prev) => !prev)}
            className={`px-5 py-2 rounded-lg text-white font-semibold ${
              isActive ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"
            }`}
          >
            {isActive ? "स्कॅनिंग थांबवा" : "अटेंडन्स सुरू करा"}
          </button>
        </div>

        {lastBanner && (
          <div className="p-4 rounded-xl bg-green-50 border border-green-300 flex items-center gap-4">
            <img
              src={lastBanner.person.photo_url}
              alt={lastBanner.person.full_name}
              className="w-16 h-16 rounded-full object-cover border"
            />
            <div>
              <div className="font-bold text-green-900 text-lg">
                {lastBanner.person.full_name} ({lastBanner.person.reg_number})
              </div>
              <div className="text-sm text-green-800">
                रोल: {lastBanner.person.designation} | Gate: {lastBanner.gate} | वेळ:{" "}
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