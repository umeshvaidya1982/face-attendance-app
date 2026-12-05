import React, { useEffect, useMemo, useRef, useState } from "react";
import * as faceapi from "@vladmandic/face-api";
import { supabase } from "../lib/supabaseClient";
import { buildFaceMatcher, loadFaceModels } from "../utils/faceEngine";

const SCAN_INTERVAL_MS = 300; // दर 300ms ला 1 स्कॅन
const MATCH_COOLDOWN_MS = 5000; // एकाच व्यक्तीसाठी 5 सेकंद कूलडाउन
const DUPLICATE_FACE_THRESHOLD = 0.5; // 0.50 पेक्षा कमी अंतर असल्यास आधीच रजिस्टर मानले जाते

function getTodayDateKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dataUrlToBlob(dataUrl) {
  const arr = dataUrl.split(",");
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/jpeg";
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

function extractDescriptorArray(reg) {
  const raw = reg?.descriptor || reg?.face_descriptor || reg?.embedding;
  if (!raw) return null;
  if (raw instanceof Float32Array) return raw;
  if (Array.isArray(raw)) return new Float32Array(raw.map(Number));
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Float32Array(parsed.map(Number));
    } catch {
      return null;
    }
  }
  if (typeof raw === "object") {
    const vals = Object.values(raw).map(Number);
    if (vals.length > 0) return new Float32Array(vals);
  }
  return null;
}

export default function Attendance({ currentUser }) {
  const isCoordinator =
    String(currentUser?.role || "").toLowerCase() === "coordinator";

  const [centers, setCenters] = useState([]);
  const [events, setEvents] = useState([]);
  const [selectedCenter, setSelectedCenter] = useState("");
  const [selectedEvent, setSelectedEvent] = useState("");
  const [gateName, setGateName] = useState("Gate 1");
  const [saveSnapshot, setSaveSnapshot] = useState(false);

  const [modelsReady, setModelsReady] = useState(false);
  const [modelStatusText, setModelStatusText] = useState(
    "मॉडेल्स लोड होत आहेत..."
  );
  const [isScanning, setIsScanning] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [duplicateAlert, setDuplicateAlert] = useState("");
  const [markedCount, setMarkedCount] = useState(0);
  const [recentMarks, setRecentMarks] = useState([]);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const registrantsListRef = useRef([]);
  const registrantsMapRef = useRef(new Map());
  const matcherRef = useRef(null);
  const isDetectingRef = useRef(false);
  const recentMatchMapRef = useRef(new Map());
  const markedTodaySetRef = useRef(new Set());
  const latestDetectionsRef = useRef([]);

  function playBeep(frequency = 920, durationMs = 180) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }

      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume();
      }

      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);

      gainNode.gain.setValueAtTime(0.25, ctx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(
        0.001,
        ctx.currentTime + durationMs / 1000
      );

      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);

      oscillator.start();
      oscillator.stop(ctx.currentTime + durationMs / 1000);
    } catch (err) {
      console.warn("Beep sound blocked or unsupported:", err);
    }
  }

  // नवीन रजिस्ट्रेशनसाठी वापरता येईल असे helper फंक्शन (आधीच रजिस्टर चेहरा असल्यास ब्लॉक करते)
  function findExistingDuplicateFace(newDescriptor) {
    if (!newDescriptor) return null;
    for (const reg of registrantsListRef.current) {
      const existingDesc = extractDescriptorArray(reg);
      if (!existingDesc || existingDesc.length !== newDescriptor.length) continue;
      const dist = faceapi.euclideanDistance(newDescriptor, existingDesc);
      if (dist < DUPLICATE_FACE_THRESHOLD) {
        return { registrant: reg, distance: dist };
      }
    }
    return null;
  }

  useEffect(() => {
    let active = true;

    async function initData() {
      try {
        const [{ data: centerList }, { data: eventList }] = await Promise.all([
          supabase.from("centers").select("*").order("name", { ascending: true }),
          supabase.from("events").select("*"),
        ]);

        if (!active) return;

        if (!isCoordinator) {
          setCenters(centerList || []);
          setEvents(eventList || []);
        } else if (currentUser?.id) {
          const { data: assigns } = await supabase
            .from("user_assignments")
            .select("center_id, event_id")
            .eq("user_id", currentUser.id);

          const allowedCenterIds = new Set(
            (assigns || []).map((a) => a.center_id).filter(Boolean).map(String)
          );
          const allowedEventIds = new Set(
            (assigns || []).map((a) => a.event_id).filter(Boolean).map(String)
          );

          const filteredCenters = (centerList || []).filter((c) =>
            allowedCenterIds.has(String(c.id))
          );
          const filteredEvents = (eventList || []).filter(
            (ev) =>
              allowedEventIds.has(String(ev.id)) ||
              (ev.center_id && allowedCenterIds.has(String(ev.center_id)))
          );

          setCenters(filteredCenters);
          setEvents(filteredEvents);

          if (filteredCenters.length === 1) {
            setSelectedCenter(String(filteredCenters[0].id));
          }
        }
      } catch (err) {
        console.error("Failed to load centers/events:", err);
      }

      try {
        setModelStatusText("मॉडेल्स लोड होत आहेत...");
        await loadFaceModels();

        const { data: regList, error: regErr } = await supabase
          .from("registrants")
          .select("*");
        if (regErr) throw regErr;

        if (!active) return;

        registrantsListRef.current = regList || [];
        const map = new Map();
        (regList || []).forEach((r) => map.set(String(r.id), r));
        registrantsMapRef.current = map;
        matcherRef.current = buildFaceMatcher(regList || []);
        setModelsReady(true);
        setModelStatusText("AI मॉडेल्स तयार");
      } catch (err) {
        if (!active) return;
        console.error("Failed to load face models/registrants:", err);
        setModelStatusText("मॉडेल लोड करताना त्रुटी");
      }
    }

    initData();
    return () => {
      active = false;
    };
  }, [currentUser, isCoordinator]);

  const filteredEvents = useMemo(() => {
    if (!selectedCenter) return events;
    const matching = events.filter(
      (ev) => !ev.center_id || String(ev.center_id) === String(selectedCenter)
    );
    return matching.length > 0 ? matching : events;
  }, [events, selectedCenter]);

  function stopCamera() {
    setIsScanning(false);
    latestDetectionsRef.current = [];
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  async function handleStartAttendance() {
    setCameraError("");
    setDuplicateAlert("");

    if (!selectedCenter) {
      setCameraError("कृपया आधी Center निवडा.");
      return;
    }
    if (!modelsReady) {
      setCameraError("कृपया AI मॉडेल्स तयार होईपर्यंत प्रतीक्षा करा.");
      return;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === "suspended") {
          await audioCtxRef.current.resume();
        }
      }

      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      markedTodaySetRef.current.clear();
      setMarkedCount(0);
      setIsScanning(true);
    } catch (err) {
      console.error("Camera start error:", err);
      setCameraError(
        "कॅमेरा सुरू करता आला नाही. कृपया ब्राउझर कॅमेरा परवानगी व HTTPS तपासा."
      );
    }
  }

  async function uploadSnapshotIfEnabled(registrantId) {
    if (!saveSnapshot || !videoRef.current) return "";

    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = videoRef.current.videoWidth || 640;
    tempCanvas.height = videoRef.current.videoHeight || 480;
    const ctx = tempCanvas.getContext("2d");
    ctx.drawImage(videoRef.current, 0, 0, tempCanvas.width, tempCanvas.height);

    const dataUrl = tempCanvas.toDataURL("image/jpeg", 0.75);
    const blob = dataUrlToBlob(dataUrl);
    const filePath = `logs/${getTodayDateKey()}/${registrantId}_${Date.now()}.jpg`;

    const { error: upErr } = await supabase.storage
      .from("attendance-photos")
      .upload(filePath, blob, {
        contentType: "image/jpeg",
        upsert: false,
      });

    if (upErr) {
      console.error("Snapshot upload error:", upErr);
      return "";
    }

    const { data: pubData } = supabase.storage
      .from("attendance-photos")
      .getPublicUrl(filePath);

    return pubData?.publicUrl || "";
  }

  async function handleMarkAttendance(registrant) {
    const todayKey = getTodayDateKey();
    const dedupKey = `${todayKey}__${registrant.id}__${selectedCenter}__${
      selectedEvent || "none"
    }`;

    if (markedTodaySetRef.current.has(dedupKey)) {
      return;
    }
    markedTodaySetRef.current.add(dedupKey);

    try {
      const photoUrl = saveSnapshot
        ? await uploadSnapshotIfEnabled(registrant.id)
        : registrant.photo_url || registrant.avatar_url || "";

      const nowIso = new Date().toISOString();

      const payload = {
        registrant_id: registrant.id,
        center_id: selectedCenter || null,
        event_id: selectedEvent || null,
        gate_name: gateName || "Gate 1",
        captured_photo_url: photoUrl || null,
        marked_at: nowIso,
      };

      const { error: insErr } = await supabase
        .from("attendance_logs")
        .insert(payload);

      if (insErr) throw insErr;

      playBeep(920, 180);

      setMarkedCount((prev) => prev + 1);
      setRecentMarks((prev) => [
        {
          id: `${registrant.id}-${Date.now()}`,
          fullName: registrant.full_name,
          regNo: registrant.reg_no,
          gate: gateName || "Gate 1",
          time: new Date().toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }),
        },
        ...prev.slice(0, 4),
      ]);
    } catch (err) {
      markedTodaySetRef.current.delete(dedupKey);
      console.error("Failed to mark attendance:", err);
    }
  }

  useEffect(() => {
    if (!isScanning || !modelsReady || !videoRef.current) return;

    const detectorOptions = new faceapi.SsdMobilenetv1Options({
      minConfidence: 0.5,
      maxResults: 5,
    });

    const intervalId = setInterval(async () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || isDetectingRef.current) return;

      isDetectingRef.current = true;
      try {
        const detections = await faceapi
          .detectAllFaces(video, detectorOptions)
          .withFaceLandmarks()
          .withFaceDescriptors();

        const matcher = matcherRef.current;
        const now = Date.now();
        const annotated = [];

        for (const det of detections) {
          let label = "अज्ञात (Unknown)";
          let color = "#ef4444";

          if (matcher) {
            const bestMatch = matcher.findBestMatch(det.descriptor);
            if (bestMatch.label !== "unknown" && bestMatch.distance < 0.55) {
              const matchedRegistrant = registrantsMapRef.current.get(
                String(bestMatch.label)
              );
              if (matchedRegistrant) {
                label = matchedRegistrant.reg_no
                  ? `${matchedRegistrant.full_name} (${matchedRegistrant.reg_no})`
                  : matchedRegistrant.full_name;
                color = "#16a34a";

                const lastSeen =
                  recentMatchMapRef.current.get(matchedRegistrant.id) || 0;
                if (now - lastSeen > MATCH_COOLDOWN_MS) {
                  recentMatchMapRef.current.set(matchedRegistrant.id, now);
                  await handleMarkAttendance(matchedRegistrant);
                }
              }
            }
          }

          annotated.push({
            box: det.detection.box,
            label,
            color,
          });
        }

        latestDetectionsRef.current = annotated;
      } catch (err) {
        console.error("Face detection loop error:", err);
      } finally {
        isDetectingRef.current = false;
      }
    }, SCAN_INTERVAL_MS);

    return () => {
      clearInterval(intervalId);
      isDetectingRef.current = false;
    };
  }, [isScanning, modelsReady, selectedCenter, selectedEvent, gateName, saveSnapshot]);

  useEffect(() => {
    if (!isScanning) return;
    let rafId;

    const drawOverlay = () => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (canvas && video && video.videoWidth) {
        if (
          canvas.width !== video.videoWidth ||
          canvas.height !== video.videoHeight
        ) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        for (const item of latestDetectionsRef.current) {
          const { x, y, width, height } = item.box;
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = item.color;
          ctx.strokeRect(x, y, width, height);

          ctx.font = "bold 14px sans-serif";
          const textW = ctx.measureText(item.label).width;
          const labelY = Math.max(0, y - 24);
          ctx.fillStyle = item.color;
          ctx.fillRect(x, labelY, textW + 14, 24);

          ctx.fillStyle = "#ffffff";
          ctx.fillText(item.label, x + 7, labelY + 16);
        }
      }
      rafId = requestAnimationFrame(drawOverlay);
    };

    rafId = requestAnimationFrame(drawOverlay);
    return () => cancelAnimationFrame(rafId);
  }, [isScanning]);

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            लाइव्ह कॅमेरा अटेंडन्स
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Center, Event आणि Gate निवडून कॅमेरा स्कॅनिंग सुरू करा
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              modelsReady
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-800"
            }`}
          >
            {modelStatusText}
          </span>
          <span className="rounded-full bg-emerald-50 px-3.5 py-1.5 text-sm font-semibold text-emerald-700">
            नोंदी: {markedCount}
          </span>
        </div>
      </div>

      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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
              <option value="">-- Center --</option>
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
              <option value="">-- Event --</option>
              {filteredEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name || ev.title || `Event ${ev.id}`}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Gate / काउंटर
            </label>
            <input
              type="text"
              value={gateName}
              onChange={(e) => setGateName(e.target.value)}
              placeholder="Gate 1"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={saveSnapshot}
            onChange={(e) => setSaveSnapshot(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          अटेंडन्स वेळी नवीन फोटो सेव्ह करा (बंद असल्यास रजिस्ट्रेशन फोटो वापरला जातो व स्टोरेज वाचते)
        </label>

        {duplicateAlert && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-800">
            {duplicateAlert}
          </div>
        )}

        {cameraError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">
            {cameraError}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          {!isScanning ? (
            <button
              type="button"
              onClick={handleStartAttendance}
              disabled={!modelsReady}
              className="w-full rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              अटेंडन्स सुरू करा
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="w-full rounded-xl bg-rose-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700"
            >
              कॅमेरा बंद करा
            </button>
          )}
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-auto w-full object-cover"
          />
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
        </div>

        {recentMarks.length > 0 && (
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
            <div className="text-xs font-bold text-emerald-900">
              ताज्या नोंदी:
            </div>
            <div className="space-y-1 text-xs text-emerald-800">
              {recentMarks.map((m) => (
                <div key={m.id} className="flex justify-between">
                  <span>
                    <strong>{m.fullName}</strong> ({m.regNo || "-"}) — {m.gate}
                  </span>
                  <span>{m.time}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}