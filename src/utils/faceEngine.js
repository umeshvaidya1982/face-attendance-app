import * as faceapi from "@vladmandic/face-api";

let modelsLoaded = false;

export async function loadFaceModels(modelPath = "/models") {
  if (modelsLoaded) return;
  await Promise.all([
    faceapi.nets.ssdMobilenetv1.loadFromUri(modelPath),
    faceapi.nets.faceLandmark68Net.loadFromUri(modelPath),
    faceapi.nets.faceRecognitionNet.loadFromUri(modelPath),
  ]);
  modelsLoaded = true;
}

/**
 * HTMLVideoElement किंवा HTMLCanvasElement मधून 128-float face descriptor काढते
 */
export async function extractFaceDescriptor(mediaElement) {
  const detection = await faceapi
    .detectSingleFace(mediaElement, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }))
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) {
    return null;
  }
  return Array.from(detection.descriptor);
}

/**
 * सर्व रजिस्टर्ड चेहऱ्यांसाठी FaceMatcher तयार करते
 */
export function buildFaceMatcher(registrants, threshold = 0.55) {
  const labeledDescriptors = registrants
    .filter((r) => Array.isArray(r.face_descriptor) && r.face_descriptor.length === 128)
    .map(
      (r) =>
        new faceapi.LabeledFaceDescriptors(
          r.id,
          [new Float32Array(r.face_descriptor)]
        )
    );

  if (labeledDescriptors.length === 0) return null;
  return new faceapi.FaceMatcher(labeledDescriptors, threshold);
}

/**
 * लाइव्ह व्हिडिओ फ्रेममधील चेहरा मॅच करते
 */
export async function matchFaceInVideo(videoElement, faceMatcher) {
  if (!faceMatcher) return null;

  const detection = await faceapi
    .detectSingleFace(videoElement, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }))
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) return null;

  const bestMatch = faceMatcher.findBestMatch(detection.descriptor);
  if (bestMatch.label === "unknown") return null;

  return {
    registrantId: bestMatch.label,
    distance: bestMatch.distance,
  };
}

/**
 * बीप आवाज वाजवण्यासाठी
 */
export function playSuccessBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // ऑडिओ परवानगी नसल्यास शांतपणे पुढे जा
  }
}