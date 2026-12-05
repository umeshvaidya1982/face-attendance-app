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

  const [existingRegistrants, setExistingRegistrants] = useState([]);
  const [searchText, setSearchText] = useState("");

  const [regNo, setRegNo] = useState("");
  const [fullName, setFullName] = useState("");
  const [roleTitle, setRoleTitle] = useState("Student");
  const [mobile, setMobile] = useState("");

  const [modelsReady, setModelsReady] = useState(false);
  const [modelStatusText, setModelStatusText] = useState(
    "मॉडेल्स लोड होत आहेत..."
  );

  const [cameraActive, setCameraActive] = useState(false);
  const [capturedPhotoUrl, setCapturedPhotoUrl] = useState("");
  const [capturedDescriptor, setCapturedDescriptor] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      try {
        const { data: regList, error: rErr } = await supabase
          .from("registrants")
          .select("*");
        if (rErr) throw rErr;
        if (!active) return;
        setExistingRegistrants(regList || []);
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

    loadInitialData();
    return () => {
      active = false;
    };
  }, []);

  function stopCamera() {
    setCameraActive(false);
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

  async function handleStartCamera() {
    setErrorMsg("");
    setStatusMsg("");

    if (!modelsReady) {
      setErrorMsg("कृपया AI मॉडेल्स तयार होईपर्यंत प्रतीक्षा करा.");
      return;
    }

    try {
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
      setCameraActive(true);
    } catch (err) {
      console.error("Register camera error:", err);
      setErrorMsg(
        "कॅमेरा सुरू करता आला नाही. कृपया कॅमेरा परवानगी व HTTPS तपासा."
      );
    }
  }

  function findDuplicateFaceMatch(newDescriptor) {
    if (!newDescriptor) return null;

    for (const reg of existingRegistrants) {
      const existingDesc = parseDescriptor(
        reg.descriptor || reg.face_descriptor || reg.embedding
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
      setErrorMsg("AI मॉडेल्स अद्याप तयार झाले नाहीत.");
      return;
    }

    const video = videoRef.current;
    if (!video || video.readyState < 2) {
      setErrorMsg("कृपया आधी कॅमेरा सुरू करा व चेहरा फ्रेममध्ये आणा.");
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
          "चेहरा स्पष्ट दिसला नाही. कृपया चांगल्या प्रकाशात सरळ कॅमेऱ्याकडे पाहून पुन्हा प्रयत्न करा."
        );
        return;
      }

      const duplicate = findDuplicateFaceMatch(detection.descriptor);
      if (duplicate) {
        const matchedName = duplicate.registrant.full_name || "नोंदणीकृत व्यक्ती";
        const matchedId = duplicate.registrant.reg_no || "ID नाही";
        setCapturedDescriptor(null);
        setCapturedPhotoUrl("");
        setErrorMsg(
          `हा चेहरा आधीच "${matchedName}" (${matchedId}) नावाने रजिस्टर आहे. पुन्हा रजिस्ट्रेशन करता येणार नाही.`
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
      setStatusMsg("चेहरा यशस्वी कॅप्चर झाला.");
      stopCamera();
    } catch (err) {
      console.error("Face capture error:", err);
      setErrorMsg("फोटो कॅप्चर करताना अडचण आली.");
    }
  }

  async function handleSubmitRegistration(e) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");

    if (!regNo.trim() || !fullName.trim()) {
      setErrorMsg("कृपया रजिस्ट्रेशन नंबर / ID आणि पूर्ण नाव भरा.");
      return;
    }

    if (!capturedDescriptor || !capturedPhotoUrl) {
      setErrorMsg("कृपया आधी कॅमेरामधून चेहरा कॅप्चर करा.");
      return;
    }

    const duplicateCheck = findDuplicateFaceMatch(
      new Float32Array(capturedDescriptor)
    );
    if (duplicateCheck) {
      setErrorMsg(
        `हा चेहरा आधीच "${duplicateCheck.registrant.full_name}" (${
          duplicateCheck.registrant.reg_no || "ID नाही"
        }) नावाने रजिस्टर आहे.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const { data: sameRegNo, error: checkErr } = await supabase
        .from("registrants")
        .select("id, reg_no, full_name")
        .eq("reg_no", regNo.trim())
        .limit(1);

      if (checkErr) throw checkErr;
      if (sameRegNo && sameRegNo.length > 0) {
        setErrorMsg(
          `रजिस्ट्रेशन नंबर "${regNo.trim()}" हा आधीच "${
            sameRegNo[0].full_name
          }" साठी वापरलेला आहे.`
        );
        setSubmitting(false);
        return;
      }

      let photoUrl = "";
      const blob = dataUrlToBlob(capturedPhotoUrl);
      const filePath = `registrants/${Date.now()}_${regNo.trim()}.jpg`;

      const { error: upErr } = await supabase.storage
        .from("attendance-photos")
        .upload(filePath, blob, {
          contentType: "image/jpeg",
          upsert: false,
        });

      if (!upErr) {
        const { data: pubData } = supabase.storage
          .from("attendance-photos")
          .getPublicUrl(filePath);
        photoUrl = pubData?.publicUrl || "";
      } else {
        photoUrl = capturedPhotoUrl;
      }

      const payload = {
        reg_no: regNo.trim(),
        full_name: fullName.trim(),
        role_title: roleTitle || "Student",
        mobile: mobile.trim() || null,
        photo_url: photoUrl,
        descriptor: capturedDescriptor,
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
        `"${fullName.trim()}" (${regNo.trim()}) यांचे फेस रजिस्ट्रेशन यशस्वी पूर्ण झाले!`
      );
      setRegNo("");
      setFullName("");
      setMobile("");
      setCapturedPhotoUrl("");
      setCapturedDescriptor(null);
    } catch (err) {
      console.error("Registration save error:", err);
      setErrorMsg(
        "रजिस्ट्रेशन सेव्ह करताना एरर आला. कृपया डेटाबेस कॉलम व परवानग्या तपासा."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const visibleRegistrants = existingRegistrants.filter((r) => {
    const q = searchText.trim().toLowerCase();
    if (!q) return true;
    return (
      String(r.full_name || "").toLowerCase().includes(q) ||
      String(r.reg_no || "").toLowerCase().includes(q) ||
      String(r.mobile || "").toLowerCase().includes(q) ||
      String(r.role_title || r.role || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
            विद्यार्थी / स्टाफ फेस रजिस्ट्रेशन
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            तुमची माहिती भरा आणि फ्रेममध्ये चेहरा ठेवून फोटो कॅप्चर करा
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
            रजिस्ट्रेशन नंबर / ID *
          </label>
          <input
            type="text"
            value={regNo}
            onChange={(e) => setRegNo(e.target.value)}
            placeholder="उदा. STU-1024"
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-semibold text-slate-800">
              पद / रोल *
            </label>
            <select
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
            >
              <option value="Student">Student</option>
              <option value="Staff">Staff</option>
              <option value="Faculty">Faculty</option>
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
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap gap-3">
            {!cameraActive ? (
              <button
                type="button"
                onClick={handleStartCamera}
                disabled={!modelsReady}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                कॅमेरा सुरू करा
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCaptureFace}
                  className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
                >
                  फोटो कॅप्चर करा
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-xl bg-slate-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
                >
                  कॅमेरा बंद करा
                </button>
              </>
            )}
          </div>

          <div
            className={`overflow-hidden rounded-xl border border-slate-300 bg-slate-950 ${
              cameraActive ? "block" : "hidden"
            }`}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-auto w-full object-cover"
            />
          </div>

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

      {/* फक्त super_admin साठी रजिस्टर केलेल्या लोकांची यादी */}
      {isSuperAdmin && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">
              रजिस्टर केलेले चेहरे ({visibleRegistrants.length})
            </h2>
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="नाव / ID / मोबाईल शोधा"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none sm:w-64"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">फोटो</th>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">पूर्ण नाव</th>
                  <th className="px-4 py-3">पद / रोल</th>
                  <th className="px-4 py-3">मोबाईल</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRegistrants.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-slate-500"
                    >
                      कोणतीही नोंदणी आढळली नाही.
                    </td>
                  </tr>
                ) : (
                  visibleRegistrants.map((reg) => {
                    const photo = reg.photo_url || reg.avatar_url || "";
                    return (
                      <tr key={reg.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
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
                        <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                          {reg.reg_no || "-"}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {reg.full_name || "-"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
                          {reg.role_title || reg.role || "-"}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">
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