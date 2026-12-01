const MODEL_URL =
  "https://teachablemachine.withgoogle.com/models/kSTRbIzI8/";

const LOW_CONFIDENCE = 0.70; // below this the result is shown with a warning

const $ = (selector) => document.querySelector(selector);

const imageInput = $("#wasteImage");
const preview = $("#preview");
const previewCaption = $("#previewCaption");
const analyzeBtn = $("#analyzeBtn");
const message = $("#message");

const categoryElement = $("#category");
const confidenceElement = $("#confidence");
const instructionsElement = $("#instructions");

const resultCard = $("#resultCard");
const confidenceBar = $("#confidenceBar");
const confidenceMeter = $("#confidenceMeter");
const lowConfidenceBox = $("#lowConfidence");
const lowConfidenceText = $("#lowConfidenceText");
const tipsList = $("#tipsList");
const safetyBox = $("#safetyBox");
const safetyText = $("#safetyText");
const breakdownWrap = $("#breakdownWrap");
const breakdownList = $("#breakdown");

const modeUploadBtn = $("#modeUpload");
const modeCameraBtn = $("#modeCamera");
const uploadPanel = $("#uploadPanel");
const cameraPanel = $("#cameraPanel");
const chooseLabel = $("#chooseLabel");
const removeImageBtn = $("#removeImageBtn");

const video = $("#cameraVideo");
const videoWrap = document.querySelector(".ai-video-wrap");
const liveDot = $("#liveDot");
const startCameraBtn = $("#startCameraBtn");
const stopCameraBtn = $("#stopCameraBtn");
const captureBtn = $("#captureBtn");
const cameraStatus = $("#cameraStatus");

let model = null;
let busy = false;            // true while a prediction is running
let mode = "upload";         // "upload" | "camera"
let objectUrl = null;        // current gallery preview URL (revoked when replaced)

// ---------------------------------------------------------------------------
// Disposal guidance: tips + safety warning for each of the four categories
// ---------------------------------------------------------------------------
const disposalGuidance = {
  "wet waste": {
    label: "Wet Waste",
    summary:
      "Put food scraps, vegetable peels and other biodegradable waste in the wet-waste (green) bin.",
    tips: [
      "Drain extra liquid before putting it in the bin.",
      "Use a paper or biodegradable bag, not a plastic bag.",
      "Compost fruit and vegetable waste at home if you can.",
      "Empty the wet-waste bin daily so it does not smell or attract pests."
    ],
    safety:
      "Wet waste rots quickly and attracts flies and rats. Wash your hands after handling it and never mix it with dry or hazardous waste."
  },
  "dry waste": {
    label: "Dry Waste",
    summary:
      "Keep clean and dry paper, plastic, glass and metal in the dry-waste (blue) bin for recycling.",
    tips: [
      "Rinse food containers and let them dry before binning.",
      "Flatten cartons and boxes to save space.",
      "Keep paper, plastic, glass and metal separate where your area asks for it.",
      "Do not put dirty or oily items such as greasy pizza boxes with recyclables."
    ],
    safety:
      "Wrap broken glass and sharp metal in thick paper and label it “sharp”. Wear gloves when handling them."
  },
  "e-waste": {
    label: "E-waste",
    summary:
      "Take electronic items to an authorised e-waste collection or recycling point. Never put them in ordinary bins.",
    tips: [
      "Remove batteries and keep them separate.",
      "Delete personal data from phones, laptops and storage devices first.",
      "Look for a manufacturer take-back scheme or a certified e-waste recycler.",
      "Keep cables, chargers and small devices together for one drop-off."
    ],
    safety:
      "Do not break open, burn or crush electronics. Damaged lithium batteries can catch fire or leak toxic chemicals. Keep them away from water and heat."
  },
  "hazardous waste": {
    label: "Hazardous Waste",
    summary:
      "Handle with care and take it to a hazardous-waste collection point. Do not mix it with ordinary waste.",
    tips: [
      "Keep the item in its original, tightly closed container with the label visible.",
      "Never mix different chemicals together.",
      "Store it away from children, pets, food and heat until you drop it off.",
      "Ask your municipality or pollution control board where hazardous waste is collected."
    ],
    safety:
      "Wear gloves, avoid touching your face and keep the area ventilated. Never pour chemicals, paint or medicine down the drain or into the ground, and never burn them."
  }
};

// "E-Waste", "e waste", "Electronic waste" ... -> "e-waste"; unknown label -> null
function normalizeCategory(name) {
  const clean = String(name || "").trim().toLowerCase().replace(/[^a-z]/g, "");
  const map = {
    wetwaste: "wet waste",
    drywaste: "dry waste",
    ewaste: "e-waste",
    electronicwaste: "e-waste",
    hazardouswaste: "hazardous waste"
  };
  return map[clean] || null;
}

// ---------------------------------------------------------------------------
// Result display
// ---------------------------------------------------------------------------
function resetResult() {
  resultCard.dataset.category = "none";
  categoryElement.textContent = "Not analyzed yet";
  confidenceElement.textContent = "--";
  confidenceBar.style.width = "0";
  confidenceMeter.setAttribute("aria-valuenow", "0");
  instructionsElement.textContent =
    "Upload an image or use the camera to see disposal guidance.";
  lowConfidenceBox.hidden = true;
  safetyBox.hidden = true;
  tipsList.hidden = true;
  tipsList.innerHTML = "";
  breakdownWrap.hidden = true;
  breakdownList.innerHTML = "";
}

function renderResult(sortedPredictions) {
  const best = sortedPredictions[0];
  const rawName = best.className.trim();
  const key = normalizeCategory(rawName);
  const info = key ? disposalGuidance[key] : null;
  const confidence = best.probability;
  const percent = (confidence * 100).toFixed(1);
  const isLow = confidence < LOW_CONFIDENCE;

  resultCard.dataset.category = key || "unknown";
  categoryElement.textContent = info ? info.label : rawName;
  confidenceElement.textContent = percent + "%";
  confidenceBar.style.width = percent + "%";
  confidenceMeter.setAttribute("aria-valuenow", String(Math.round(confidence * 100)));

  lowConfidenceBox.hidden = !isLow;
  if (isLow) {
    lowConfidenceText.textContent =
      `The model is only ${percent}% sure. Take a clearer, well-lit photo of a single item ` +
      "and check it manually. Do not rely on this result for hazardous items.";
  }

  tipsList.innerHTML = "";
  if (info) {
    instructionsElement.textContent = isLow
      ? "Not sure about this one. If the category is correct, this is what to do:  " + info.summary
      : info.summary;
    info.tips.forEach((tip) => {
      const li = document.createElement("li");
      li.textContent = tip;
      tipsList.appendChild(li);
    });
    tipsList.hidden = false;
    safetyText.textContent = info.safety;
    safetyBox.hidden = false;
  } else {
    instructionsElement.textContent =
      "No specific disposal guidance is configured for this label. Please verify the item before disposing of it.";
    tipsList.hidden = true;
    safetyText.textContent =
      "When unsure, do not mix the item with other waste. Ask your local waste authority.";
    safetyBox.hidden = false;
  }

  breakdownList.innerHTML = "";
  sortedPredictions.forEach((p, index) => {
    const pct = (p.probability * 100).toFixed(1);
    const li = document.createElement("li");
    if (index === 0) li.className = "is-top";
    const name = document.createElement("span");
    name.textContent = p.className.trim();
    const bar = document.createElement("span");
    bar.className = "bar";
    const fill = document.createElement("i");
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    const value = document.createElement("span");
    value.className = "pct";
    value.textContent = pct + "%";
    li.append(name, bar, value);
    breakdownList.appendChild(li);
  });
  breakdownWrap.hidden = false;

  return isLow
    ? "Low-confidence prediction — please verify."
    : info
      ? "Prediction complete. AI results may be incorrect; please verify."
      : "Prediction complete — check the predicted label carefully.";
}

// ---------------------------------------------------------------------------
// Mode switch + image upload
// ---------------------------------------------------------------------------
function setMode(next) {
  // A leftover image from the other tab would be confusing, so start clean.
  if (next !== mode) clearImage();
  mode = next;
  const isUpload = next === "upload";
  uploadPanel.hidden = !isUpload;
  cameraPanel.hidden = isUpload;
  analyzeBtn.hidden = !isUpload;
  captureBtn.hidden = isUpload;
  modeUploadBtn.classList.toggle("is-active", isUpload);
  modeCameraBtn.classList.toggle("is-active", !isUpload);
  modeUploadBtn.setAttribute("aria-pressed", String(isUpload));
  modeCameraBtn.setAttribute("aria-pressed", String(!isUpload));
  if (isUpload) stopCamera();
  message.textContent = isUpload
    ? (hasImage() ? "Image ready. Click Identify Waste." : "Choose a waste photo from your gallery.")
    : "Start the camera, point it at the waste item and click Capture & Identify.";
}

modeUploadBtn.addEventListener("click", () => setMode("upload"));
modeCameraBtn.addEventListener("click", () => setMode("camera"));

function hasImage() {
  return !!preview.getAttribute("src");
}

function showPreview(src, caption) {
  preview.src = src;
  preview.hidden = false;
  previewCaption.textContent = caption;
  previewCaption.hidden = false;
}

function clearImage() {
  if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
  preview.hidden = true;
  preview.removeAttribute("src");
  previewCaption.hidden = true;
  imageInput.value = "";
  removeImageBtn.hidden = true;
  chooseLabel.textContent = "Choose from gallery";
  resetResult();
}

imageInput.addEventListener("change", function () {
  const file = imageInput.files[0];

  if (!file) {
    clearImage();
    message.textContent = "Please select an image.";
    return;
  }

  if (!file.type.startsWith("image/")) {
    clearImage();
    message.textContent = "Please select a valid image file (JPG, PNG, WebP...).";
    return;
  }

  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  showPreview(objectUrl, file.name);
  resetResult();
  removeImageBtn.hidden = false;
  chooseLabel.textContent = "Change image";
  message.textContent = "Image uploaded successfully! Click Identify Waste.";
});

// Drag & drop a photo onto the upload box (same path as choosing a file).
const dropzone = $("#dropzone");
if (dropzone) {
  ["dragenter", "dragover"].forEach((type) =>
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.add("is-drag");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    dropzone.addEventListener(type, (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-drag");
    })
  );
  dropzone.addEventListener("drop", (event) => {
    const files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length) {
      imageInput.files = files;
      imageInput.dispatchEvent(new Event("change"));
    }
  });
}

removeImageBtn.addEventListener("click", function () {
  clearImage();
  message.textContent = "Image removed. Choose another photo from your gallery.";
});

// ---------------------------------------------------------------------------
// Live camera
// ---------------------------------------------------------------------------
let stream = null;
let cameraStarting = false;
let cameraToken = 0; // lets Stop cancel a Start that is still waiting for permission

function setCameraUI(live) {
  videoWrap.classList.toggle("is-live", live);
  liveDot.hidden = !live;
  startCameraBtn.disabled = live || cameraStarting;
  stopCameraBtn.disabled = !live;
  captureBtn.disabled = !live || busy;
}

function setCameraStatus(text, isError) {
  cameraStatus.textContent = text;
  cameraStatus.classList.toggle("is-error", !!isError);
}

async function startCamera() {
  if (stream || cameraStarting) return;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setCameraStatus(
      "Camera is not available here. Open WasteWise at http://localhost:3000 (camera needs a secure page) and use an up-to-date browser.",
      true
    );
    return;
  }

  cameraStarting = true;
  const token = ++cameraToken;
  setCameraUI(false);
  setCameraStatus("Waiting for camera permission...");

  try {
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });

    if (token !== cameraToken) { // user pressed Stop or left the tab meanwhile
      media.getTracks().forEach((t) => t.stop());
      return;
    }

    stream = media;
    video.srcObject = stream;
    await video.play();
    setCameraStatus("Camera is live. Hold the item steady in good light, then click Capture & Identify.");
    message.textContent = "Camera is live.";
  } catch (error) {
    console.error("Camera error:", error);
    stopCamera(true);
    const reasons = {
      NotAllowedError: "Camera permission was denied. Allow camera access in your browser's address-bar settings, then click Start Camera again.",
      PermissionDeniedError: "Camera permission was denied. Allow camera access in your browser's address-bar settings, then click Start Camera again.",
      NotFoundError: "No camera was found on this device. You can still use Upload Photo.",
      DevicesNotFoundError: "No camera was found on this device. You can still use Upload Photo.",
      NotReadableError: "The camera is being used by another app. Close it and try again.",
      OverconstrainedError: "This camera does not support the requested settings."
    };
    setCameraStatus(reasons[error.name] || "Could not start the camera: " + (error.message || error.name), true);
  } finally {
    cameraStarting = false;
    setCameraUI(!!stream);
  }
}

function stopCamera(keepStatus) {
  cameraToken++;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  setCameraUI(false);
  if (!keepStatus) setCameraStatus("Camera stopped. Click Start Camera to use it again.");
}

startCameraBtn.addEventListener("click", startCamera);
stopCameraBtn.addEventListener("click", () => {
  stopCamera();
  message.textContent = "Camera stopped.";
});
// Never leave the camera running in the background.
window.addEventListener("pagehide", () => stopCamera(true));
document.addEventListener("visibilitychange", () => {
  if (document.hidden && stream) {
    stopCamera();
    setCameraStatus("Camera stopped because you left this tab. Click Start Camera to continue.");
  }
});

captureBtn.addEventListener("click", async function () {
  if (busy || !stream || !video.videoWidth) {
    message.textContent = "Camera is not ready yet. Please wait a moment.";
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);

  if (objectUrl) { URL.revokeObjectURL(objectUrl); objectUrl = null; }
  showPreview(canvas.toDataURL("image/jpeg", 0.92), "Captured frame");
  resetResult();
  await analyzePreview();
});

// ---------------------------------------------------------------------------
// AI model + prediction
// ---------------------------------------------------------------------------
async function loadModel() {
  if (!model) {
    message.textContent = "Loading AI model. Please wait...";
    model = await tmImage.load(
      MODEL_URL + "model.json",
      MODEL_URL + "metadata.json"
    );
  }
  return model;
}

// Start loading the model early, without blocking the page.
window.addEventListener("load", function () {
  loadModel()
    .then(() => {
      message.textContent = "AI is ready! Upload a waste image or start the camera.";
    })
    .catch((error) => {
      console.error("Model preload failed:", error);
      message.textContent =
        "AI will load when you click Identify Waste.";
    });
});

function setBusy(value) {
  busy = value;
  analyzeBtn.disabled = value;
  captureBtn.disabled = value || !stream;
}

analyzeBtn.addEventListener("click", function () {
  analyzePreview();
});

// One prediction path for BOTH gallery photos and camera captures.
async function analyzePreview() {
  if (busy) return;

  if (!hasImage()) {
    message.textContent = "Please upload an image first.";
    return;
  }

  setBusy(true);

  try {
    try { await preview.decode(); } catch (e) { /* fall through to size check */ }
    if (!preview.complete || preview.naturalWidth === 0) {
      message.textContent = "Image is still loading or could not be read. Please try again.";
      return;
    }

    const loadedModel = await loadModel();
    message.textContent = "Analyzing image...";

    const predictions = await loadedModel.predict(preview);
    predictions.sort((a, b) => b.probability - a.probability);

    const best = predictions[0];
    const category = best.className.trim();
    const confidence = best.probability;

    // Show the result first. The save status is added to the message afterwards.
    const resultMessage = renderResult(predictions);
    message.textContent = resultMessage + " Saving to history...";

    // One id per prediction: the server ignores a second save with the same id.
    const saveResult = await saveWastePrediction(
      category, confidence, newPredictionId()
    );
    message.textContent = resultMessage + " " + saveResult;
  } catch (error) {
    console.error("Model error:", error);
    message.textContent =
      "Could not load or run the AI model. Check your internet connection and model link.";
  } finally {
    setBusy(false);
  }
}

setCameraUI(false);



const findCentersBtn = document.querySelector("#findCentersBtn");
const mapMessage = document.querySelector("#mapMessage");

let wasteMap = null;
let userMarker = null;
let centerMarkers = L.layerGroup();

findCentersBtn.addEventListener("click", function () {
  if (!navigator.geolocation) {
    mapMessage.textContent = "Location is not supported.";
    return;
  }

  mapMessage.textContent = "Finding nearby recycling points...";

  navigator.geolocation.getCurrentPosition(async function (position) {
    const lat = position.coords.latitude;
    const lon = position.coords.longitude;

    if (!wasteMap) {
      wasteMap = L.map("map").setView([lat, lon], 14);

      L.tileLayer(
        "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
          attribution: "&copy; OpenStreetMap contributors"
        }
      ).addTo(wasteMap);

      centerMarkers.addTo(wasteMap);
    } else {
      wasteMap.setView([lat, lon], 14);
    }

    if (userMarker) {
      userMarker.setLatLng([lat, lon]);
    } else {
      userMarker = L.marker([lat, lon])
        .addTo(wasteMap)
        .bindPopup("Your location");
    }

    centerMarkers.clearLayers();

    
    const query = `
      [out:json][timeout:10];
      (
        node["amenity"="recycling"](around:5000,${lat},${lon});
        node["amenity"="waste_disposal"](around:5000,${lat},${lon});
      );
      out body;
    `;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      let response;

      try {
        response = await fetch(
          "https://overpass.private.coffee/api/interpreter",
          {
            method: "POST",
            body: new URLSearchParams({ data: query }),
            signal: controller.signal
          }
        );
      } finally {
        clearTimeout(timeoutId);
      }

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const data = await response.json();
      let count = 0;

      data.elements.forEach(function (place) {
        if (place.lat == null || place.lon == null) return;

        const name = place.tags?.name || "Unnamed waste point";

        L.marker([place.lat, place.lon])
          .addTo(centerMarkers)
          .bindPopup(`<b>${name}</b><br>Listed on OpenStreetMap`);

        count++;
      });

      if (count > 0) {
        mapMessage.textContent =
          `Found ${count} mapped waste or recycling points within about 5 km. Verify details before visiting.`;
      } else {
        mapMessage.textContent =
          "No mapped points found nearby. Try the manual search link below.";
      }

    } catch (error) {
      console.error("Center search failed:", error);

      mapMessage.innerHTML =
        'Automatic search is unavailable. ' +
        '<a href="https://www.openstreetmap.org/search?query=recycling%20centre" ' +
        'target="_blank" rel="noopener noreferrer">' +
        'Search recycling centers online</a>';

    } finally {
      setTimeout(function () {
        wasteMap.invalidateSize();
      }, 200);
    }
   }, function () {
  mapMessage.textContent =
    "Location unavailable. Please allow location permission.";
});
});



function newPredictionId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "p-" + Date.now().toString(36) + "-" +
    Math.random().toString(36).slice(2, 12);
}

// Returns a short status sentence for the user. Never throws.
async function saveWastePrediction(category, confidence, predictionId) {
  try {
    const response = await fetch(wwApiUrl("/api/predictions"), {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, confidence, predictionId })
    });

    let data = null;
    try { data = await response.json(); } catch (e) { /* non-JSON error page */ }

    if (!response.ok) {
      throw new Error((data && data.error) || "Server returned " + response.status);
    }

    console.log("Prediction saved to WasteWise database:", data);
    return "\u2705 Scan saved to history.";
  } catch (error) {
    console.error("Database save failed:", error);
    return "\u26a0\ufe0f Warning: this scan was NOT saved to history (" +
      error.message + "). Start the backend (run \"npm start\" in the project folder) and scan again.";
  }
}
