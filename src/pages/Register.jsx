import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { loadFaceModels, extractFaceDescriptor } from "../utils/faceEngine";
import CameraBox from "../components/CameraBox";

export default function Register() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  const [modelsReady, setModelsReady] = useState(false);
  const [form, setForm] = useState({
    reg_number: "",
    full_name: "",
    designation: "Student",
    mobile: "",
    department: "",
  });
  const [photoDataUrl, setPhotoDataUrl] = useState("");
  const [descriptor, setDescriptor] = useState(null);
  const [statusMsg, setStatusMsg] = useState({ type: "", text: "" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    loadFaceModels().then(() => setModelsReady(true));
  }, []);

  const handleCapture = async () => {
    setStatusMsg({ type: "", text: "" });
    const video = videoRef.current;
    if (!video || !modelsReady) {
      setStatusMsg({
        type: "error",
        text: "फेस मॉडेल्स लोड होत आहेत, कृपया थांबा.",
      });
      return;
    }

    const canvas = canvasRef.current;
    canvas.width = 480;
    canvas.height = 360;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const faceVec = await extractFaceDescriptor(canvas);
    if (!faceVec) {
      setStatusMsg({
        type: "error",
        text: "चेहरा स्पष्ट दिसला नाही. चांगल्या प्रकाशात सरळ कॅमेऱ्यासमोर पाहून पुन्हा फोटो घ्या.",
      });
      return;
    }

    const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    setPhotoDataUrl(dataUrl);
    setDescriptor(faceVec);
    setStatusMsg({
      type: "success",
      text: "चेहरा यशस्वीरीत्या स्कॅन झाला! आता खालील रजिस्ट्रेशन बटण दाबा.",
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatusMsg({ type: "", text: "" });

    if (!form.reg_number.trim() || !form.full_name.trim()) {
      setStatusMsg({
        type: "error",
        text: "रजिस्ट्रेशन नंबर आणि पूर्ण नाव आवश्यक आहे.",
      });
      return;
    }
    if (!descriptor || !photoDataUrl) {
      setStatusMsg({
        type: "error",
        text: "कृपया आधी कॅमेऱ्याने चेहरा कॅप्चर करा.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const safeRegNo = form.reg_number
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "_");
      const blob = await (await fetch(photoDataUrl)).blob();
      const filePath = `registrants/${safeRegNo}_${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from("attendance-photos")
        .upload(filePath, blob, { contentType: "image/jpeg" });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("attendance-photos")
        .getPublicUrl(filePath);

      const { error: insertError } = await supabase.from("registrants").insert([
        {
          reg_number: form.reg_number.trim(),
          full_name: form.full_name.trim(),
          designation: form.designation,
          mobile: form.mobile.trim() || null,
          department: form.department.trim() || null,
          photo_url: urlData.publicUrl,
          face_descriptor: descriptor,
        },
      ]);

      if (insertError) {
        if (insertError.code === "23505") {
          throw new Error("हा रजिस्ट्रेशन नंबर आधीच नोंदणीकृत आहे.");
        }
        throw insertError;
      }

      setStatusMsg({ type: "success", text: "रजिस्ट्रेशन यशस्वी झाले!" });
      setForm({
        reg_number: "",
        full_name: "",
        designation: form.designation,
        mobile: "",
        department: form.department,
      });
      setPhotoDataUrl("");
      setDescriptor(null);
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: err.message || "रजिस्ट्रेशन करताना त्रुटी आली.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
      <div className="bg-white p-5 sm:p-8 rounded-2xl shadow-sm border border-slate-200 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              विद्यार्थी / स्टाफ फेस रजिस्ट्रेशन
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              तुमची माहिती भरा आणि फ्रेममध्ये चेहरा ठेवून फोटो कॅप्चर करा
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              modelsReady
                ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : "bg-amber-50 text-amber-700 border border-amber-200"
            }`}
          >
            {modelsReady ? "AI मॉडेल्स तयार" : "मॉडेल्स लोड होत आहेत..."}
          </span>
        </div>

        {statusMsg.text && (
          <div
            className={`p-3.5 rounded-xl text-sm border ${
              statusMsg.type === "success"
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-rose-50 border-rose-200 text-rose-800"
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6"
        >
          {/* Left Form Fields */}
          <div className="lg:col-span-6 space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                रजिस्ट्रेशन नंबर / ID *
              </label>
              <input
                type="text"
                required
                value={form.reg_number}
                onChange={(e) =>
                  setForm({ ...form, reg_number: e.target.value })
                }
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="उदा. STU-1024"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                पूर्ण नाव *
              </label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) =>
                  setForm({ ...form, full_name: e.target.value })
                }
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="संपूर्ण नाव"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                  पद / रोल *
                </label>
                <select
                  value={form.designation}
                  onChange={(e) =>
                    setForm({ ...form, designation: e.target.value })
                  }
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="Student">Student</option>
                  <option value="Staff">Staff</option>
                  <option value="Faculty">Faculty</option>
                  <option value="Guest">Guest</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                  मोबाईल नंबर
                </label>
                <input
                  type="tel"
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="98XXXXXXXX"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                सेंटर / विभाग
              </label>
              <input
                type="text"
                value={form.department}
                onChange={(e) =>
                  setForm({ ...form, department: e.target.value })
                }
                className="w-full border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="उदा. Computer Dept"
              />
            </div>
          </div>

          {/* Right Camera Section */}
          <div className="lg:col-span-6 space-y-4">
            <CameraBox videoRef={videoRef} />
            <canvas ref={canvasRef} className="hidden" />

            <div className="flex items-center justify-between gap-4 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={handleCapture}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 shadow-sm transition"
              >
                फोटो कॅप्चर करा
              </button>

              {photoDataUrl ? (
                <div className="flex items-center gap-2.5">
                  <img
                    src={photoDataUrl}
                    alt="Captured Preview"
                    className="w-12 h-12 rounded-xl object-cover border-2 border-emerald-500"
                  />
                  <span className="text-xs font-semibold text-emerald-700">
                    चेहरा स्कॅन झाला
                  </span>
                </div>
              ) : (
                <span className="text-xs text-slate-400">
                  अद्याप फोटो कॅप्चर केलेला नाही
                </span>
              )}
            </div>
          </div>

          <div className="lg:col-span-12 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-xl bg-emerald-600 text-white text-sm sm:text-base font-bold hover:bg-emerald-700 shadow transition disabled:opacity-50"
            >
              {submitting ? "सेव्ह होत आहे..." : "रजिस्ट्रेशन पूर्ण करा"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}