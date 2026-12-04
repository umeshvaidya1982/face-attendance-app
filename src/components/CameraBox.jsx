import React, { useEffect, useRef, useState } from "react";

export default function CameraBox({ videoRef, onReady, allowSwitch = true }) {
  const streamRef = useRef(null);
  const [facingMode, setFacingMode] = useState("user");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function startCamera() {
      setError("");
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.onloadedmetadata = () => {
            videoRef.current.play();
            if (onReady) onReady(videoRef.current);
          };
        }
      } catch {
        setError(
          "कॅमेरा सुरू करता आला नाही. कृपया कॅमेरा परवानगी आणि HTTPS तपासा."
        );
      }
    }

    startCamera();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [facingMode, videoRef, onReady]);

  return (
    <div className="space-y-3">
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] sm:aspect-video border border-slate-200 shadow-inner">
        <video
          ref={videoRef}
          playsInline
          muted
          className="w-full h-full object-cover"
        />
        {/* Face Guide Frame */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-44 h-56 sm:w-52 sm:h-64 rounded-3xl border-2 border-dashed border-white/60" />
        </div>
      </div>

      {allowSwitch && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() =>
              setFacingMode((prev) => (prev === "user" ? "environment" : "user"))
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shadow-sm transition"
          >
            कॅमेरा बदला ({facingMode === "user" ? "Front" : "Back"})
          </button>
        </div>
      )}
    </div>
  );
}