import React, { useEffect, useRef, useState } from "react";
import * as faceapi from "@vladmandic/face-api";
import { supabase } from "../lib/supabaseClient";
import { loadFaceModels } from "../utils/faceEngine";

const DUPLICATE_FACE_THRESHOLD = 0.5;

function parseDescriptor(raw) {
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

export default function Register({ currentUser }) {
  const isSuperAdmin =
    String(currentUser?.role || "").toLowerCase() === "super_admin";

  const isMobileDevice =
    typeof navigator !== "undefined" &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

  const [existingRegistrants, setExistingRegistrants] = useState([]);

  const [regNumber, setRegNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [designation, setDesignation] = useState("Student");
  const [mobile, setMobile] = useState("");
  const [department, setDepartment] = useState("");

  const [modelsReady, setModelsReady] = useState(false);
  const [modelStatusText, setModelStatusText] = useState(
    "मॉडेल्स लोड होत आहेत..."
  );

  const [facingMode, setFacingMode] = useState("user");
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState("");
  const [capturedDescriptor, setCapturedDescriptor] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const { data: regList, error: rErr } = await supabase
          .from("registrants")
          .select("*")
          .order("created_at", { ascending: false });

        if (!rErr && active) {
          setExistingRegistrants(regList || []);
        } else if (rErr) {
          const { data: fallbackList } = await supabase
            .from("registrants")
            .select("*");
          if (active) setExistingRegistrants(fallbackList || []);
        }
      } catch (err) {
        console.error("Failed to load registrants:", err);
      }

      try {
        setModelStatusText("मॉडेल्स लोड होत आहेत...");
        await loadFaceModels();
        if (!active) return;
        setModelsReady(true);
        setModelStatusText("AI मॉडेल्स तयार");
      } catch (err) {
        if (!active) return;
        console.error("Model load error on Register:", err);
        setModelStatusText("मॉडेल लोड करताना त्रुटी");
      }
    }

    init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function startLiveCamera() {
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop());
          streamRef.current = null;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setErrorMsg("");
      } catch (err) {
        console.error("Live camera error:", err);
        if (active) {
          setErrorMsg(
            "कॅमेरा सुरू करता आला नाही. कृपया ब्राउझर कॅमेरा परवानगी व HTTPS तपासा."
          );
        }
      }
    }

    startLiveCamera();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [facingMode]);

  function findDuplicateFaceMatch(newDescriptor) {
    if (!newDescriptor) return null;

    for (const reg of existingRegistrants) {
      const existingDesc = parseDescriptor(
        reg.face_descriptor || reg.descriptor || reg.embedding
      );
      if (!existingDesc || existingDesc.length !== newDescriptor.length) continue;

      const distance = faceapi.euclideanDistance(newDescriptor, existingDesc);
      if (distance < DUPLICATE_FACE_THRESHOLD) {
        return { registrant: reg, distance };
      }
    }
    return null;
  }

  async function handleCaptureFace() {
    setErrorMsg("");
    setStatusMsg("");

    if (!modelsReady) {
      setErrorMsg("कृपया AI मॉडेल्स तयार होईपर्यंत प्रतीक्षा करा.");
      return;
    }

    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      setErrorMsg("कॅमेरा अद्याप तयार नाही. कृपया काही क्षण प्रतीक्षा करा.");
      return;
    }

    try {
      const detection = await faceapi
        .detectSingleFace(
          video,
          new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 })
        )
        .withFaceLandmarks()
        .withFaceDescriptor();

      if (!detection || !detection.descriptor) {
        setErrorMsg(
          "चेहरा स्पष्ट दिसला नाही. कृपया चांगल्या प्रकाशात सरळ कॅमेऱ्याकडे पाहून पुन्हा फोटो कॅप्चर करा."
        );
        return;
      }

      const duplicate = findDuplicateFaceMatch(detection.descriptor);
      if (duplicate) {
        const matchedName = duplicate.registrant.full_name || "नोंदणीकृत व्यक्ती";
        const matchedId = duplicate.registrant.reg_number || "ID नाही";
        setCapturedDescriptor(null);
        setCapturedPhotoUrl("");
        setErrorMsg(
          `हा चेहरा आधीच "${matchedName}" (${matchedId}) नावाने रजिस्टर आहे. पुन्हा नवीन रजिस्ट्रेशन करता येणार नाही.`
        );
        return;
      }

      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.85);

      setCapturedDescriptor(Array.from(detection.descriptor));
      setCapturedPhotoUrl(dataUrl);
      setStatusMsg("फोटो कॅप्चर झाला. हा चेहरा नवीन असल्याचे तपासले गेले आहे.");
    } catch (err) {
      console.error("Face capture error:", err);
      setErrorMsg("फोटो कॅप्चर करताना अडचण आली.");
    }
  }

  async function handleSubmitRegistration(e) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");

    if (!regNumber.trim() || !fullName.trim()) {
      setErrorMsg("कृपया रजिस्ट्रेशन नंबर / ID आणि पूर्ण नाव भरा.");
      return;
    }

    if (!capturedDescriptor || !capturedPhotoUrl) {
      setErrorMsg("कृपया आधी 'फोटो कॅप्चर करा' बटणावर क्लिक करा.");
      return;
    }

    const duplicateCheck = findDuplicateFaceMatch(
      new Float32Array(capturedDescriptor)
    );
    if (duplicateCheck) {
      setErrorMsg(
        `हा चेहरा आधीच "${duplicateCheck.registrant.full_name}" (${
          duplicateCheck.registrant.reg_number || "ID नाही"
        }) नावाने रजिस्टर आहे. पुन्हा रजिस्ट्रेशन होऊ शकत नाही.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const { data: sameRegNo, error: checkErr } = await supabase
        .from("registrants")
        .select("id, reg_number, full_name")
        .eq("reg_number", regNumber.trim())
        .limit(1);

      if (checkErr) throw checkErr;
      if (sameRegNo && sameRegNo.length > 0) {
        setErrorMsg(
          `रजिस्ट्रेशन नंबर "${regNumber.trim()}" हा आधीच "${
            sameRegNo[0].full_name
          }" साठी वापरलेला आहे.`
        );
        setSubmitting(false);
        return;
      }

      let photoUrl = "";
      const blob = dataUrlToBlob(capturedPhotoUrl);
      const filePath = `registrants/${Date.now()}_${regNumber.trim()}.jpg`;

      const { error: upErr } = await supabase.storage
        .from("attendance-photos")
        .upload(filePath, blob, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (upErr) {
        throw new Error(
          `फोटो अपलोड करता आला नाही: ${upErr.message || "Storage परवानगी तपासा"}`
        );
      }

      const { data: pubData } = supabase.storage
        .from("attendance-photos")
        .getPublicUrl(filePath);
      photoUrl = pubData?.publicUrl || "";

      if (!photoUrl) {
        throw new Error("फोटोचा Public URL मिळाला नाही.");
      }

      const payload = {
        reg_number: regNumber.trim(),
        full_name: fullName.trim(),
        designation: designation || "Student",
        mobile: mobile.trim() || null,
        department: department.trim() || null,
        photo_url: photoUrl,
        face_descriptor: capturedDescriptor,
      };

      const { data: insertedRow, error: insErr } = await supabase
        .from("registrants")
        .insert(payload)
        .select("*")
        .single();

      if (insErr) throw insErr;

      if (insertedRow) {
        setExistingRegistrants((prev) => [insertedRow, ...prev]);
      }

      setStatusMsg(
        `"${fullName.trim()}" (${regNumber.trim()}) यांचे फेस रजिस्ट्रेशन यशस्वी पूर्ण झाले!`
      );
      setRegNumber("");
      setFullName("");
      setMobile("");
      setDepartment("");
      setCapturedPhotoUrl("");
      setCapturedDescriptor(null);
    } catch (err) {
      console.error("Registration save error:", err);
      setErrorMsg(
        err?.message
          ? `रजिस्ट्रेशन सेव्ह करताना एरर: ${err.message}`
          : "रजिस्ट्रेशन सेव्ह करताना एरर आला. कृपया डेटाबेस कॉलम व परवानग्या तपासा."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            विद्यार्थी / स्टाफ फेस रजिस्ट्रेशन
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            माहिती भरा आणि लाइव्ह कॅमेरामधून फोटो कॅप्चर करा
          </p>
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            modelsReady
              ? "bg-emerald-100 text-emerald-800"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          {modelStatusText}
        </span>
      </div>

      <form
        onSubmit={handleSubmitRegistration}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-800">
            रजिस्ट्रेशन नंबर / Learner ID *
          </label>
          <input
            type="text"
            value={regNumber}
            onChange={(e) => setRegNumber(e.target.value)}
            placeholder="उदा. MH260800000090/542100000"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-semibold text-slate-800">
            पूर्ण नाव *
          </label>
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="संपूर्ण नाव"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-800">
              पद / रोल *
            </label>
            <select
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="Student">Student</option>
              <option value="Faculty">Faculty</option>
              <option value="Staff">Staff</option>
              <option value="Faculty">ALC</option>
              <option value="Guest">Guest</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-800">
              मोबाईल नंबर
            </label>
            <input
              type="text"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="98XXXXXXXX"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-800">
              विभाग / कोर्स (Department)
            </label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="उदा. MS-CIT / Admin"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          {isMobileDevice && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                कॅमेरा निवडा:
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFacingMode("user")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    facingMode === "user"
                      ? "bg-indigo-600 text-white"
                      : "border border-slate-300 bg-white text-slate-700"
                  }`}
                >
                  Front कॅमेरा
                </button>
                <button
                  type="button"
                  onClick={() => setFacingMode("environment")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    facingMode === "environment"
                      ? "bg-indigo-600 text-white"
                      : "border border-slate-300 bg-white text-slate-700"
                  }`}
                >
                  Back कॅमेरा
                </button>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-300 bg-slate-950">
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-auto w-full object-cover"
            />
          </div>

          <button
            type="button"
            onClick={handleCaptureFace}
            disabled={!modelsReady}
            className="w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            फोटो कॅप्चर करा
          </button>

          {capturedPhotoUrl && (
            <div className="flex items-center gap-4 rounded-xl border border-emerald-200 bg-white p-3">
              <img
                src={capturedPhotoUrl}
                alt="Captured face"
                className="h-20 w-20 rounded-xl object-cover ring-1 ring-slate-200"
              />
              <div className="text-xs text-slate-700">
                <div className="font-bold text-emerald-700">
                  फोटो कॅप्चर पूर्ण
                </div>
                <div className="mt-0.5">
                  हा चेहरा आधीच रजिस्टर नसल्याची खात्री झाली आहे.
                </div>
              </div>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">
            {errorMsg}
          </div>
        )}

        {statusMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-800">
            {statusMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || !capturedDescriptor}
          className="w-full rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? "सेव्ह होत आहे..." : "रजिस्ट्रेशन सेव्ह करा"}
        </button>
      </form>

      {isSuperAdmin && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">
              रजिस्टर केलेले चेहरे ({existingRegistrants.length})
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">फोटो</th>
                  <th className="px-3 py-2.5">ID</th>
                  <th className="px-3 py-2.5">पूर्ण नाव</th>
                  <th className="px-3 py-2.5">पद / रोल</th>
                  <th className="px-3 py-2.5">मोबाईल</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {existingRegistrants.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-6 text-center text-slate-500"
                    >
                      अद्याप कोणतेही रजिस्ट्रेशन झालेले नाही.
                    </td>
                  </tr>
                ) : (
                  existingRegistrants.map((reg) => {
                    const photo = reg.photo_url || reg.avatar_url || "";
                    return (
                      <tr key={reg.id} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2">
                          {photo ? (
                            <img
                              src={photo}
                              alt={reg.full_name}
                              className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-200"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                              {(reg.full_name || "?").slice(0, 1)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs text-slate-700">
                          {reg.reg_number || reg.reg_no || "-"}
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900">
                          {reg.full_name || "-"}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {reg.designation || reg.role_title || reg.role || "-"}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {reg.mobile || "-"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}