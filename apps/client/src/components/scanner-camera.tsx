"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, CameraOff, RefreshCw, Zap } from "lucide-react";
import {
  BarcodeFormat,
  BrowserMultiFormatReader,
  type IScannerControls,
} from "@zxing/browser";

type FacingMode = "environment" | "user";
type TorchTrack = MediaStreamTrack & {
  getCapabilities?: () => MediaTrackCapabilities & { torch?: boolean };
  applyConstraints: (constraints?: MediaTrackConstraints & {
    advanced?: Array<MediaTrackConstraintSet & { torch: boolean }>;
  }) => Promise<void>;
};

const barcodeFormats: Record<string, BarcodeFormat> = {
  code_39: BarcodeFormat.CODE_39,
  code_128: BarcodeFormat.CODE_128,
  ean_8: BarcodeFormat.EAN_8,
  ean_13: BarcodeFormat.EAN_13,
  qr_code: BarcodeFormat.QR_CODE,
  upc_a: BarcodeFormat.UPC_A,
  upc_e: BarcodeFormat.UPC_E,
};

function createDecoder(formats: string[]) {
  const possibleFormats = formats.flatMap((format) =>
    barcodeFormats[format] ? [barcodeFormats[format]] : [],
  );
  if (!possibleFormats.length) {
    throw new Error("No supported barcode formats were selected.");
  }
  const decoder = new BrowserMultiFormatReader();
  decoder.possibleFormats = possibleFormats;
  return decoder;
}

type ScannerCameraProps = {
  formats: string[];
  modeLabel: string;
  scanText: string;
  isResolving: boolean;
  setScanText: (value: string) => void;
  scanError: string;
  setScanError: (value: string) => void;
  onClose: () => void;
  onResolve: (value: string) => Promise<void>;
};

export function cameraErrorMessage(error: unknown): string {
  const name = typeof error === "object" && error !== null && "name" in error && typeof error.name === "string"
    ? error.name
    : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "The camera is already in use by another application.";
  }
  if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
    return "The selected camera is unavailable. Try the other camera.";
  }
  if (name === "SecurityError") {
    return "Camera access is blocked by browser security settings.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "Camera could not be started.";
}

function isSecureCameraContext(): boolean {
  const localHosts = ["localhost", "127.0.0.1", "::1"];
  return window.isSecureContext || localHosts.includes(window.location.hostname);
}

export default function ScannerCamera({
  formats,
  modeLabel,
  scanText,
  isResolving,
  setScanText,
  scanError,
  setScanError,
  onClose,
  onResolve,
}: ScannerCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processedRef = useRef(false);
  const closeRequestedRef = useRef(false);
  const [active, setActive] = useState(false);
  const [facingMode, setFacingMode] = useState<FacingMode>("environment");
  const [cameraCount, setCameraCount] = useState(0);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [status, setStatus] = useState("Camera is off");

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";

    return () => {
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyOverflow;
    };
  }, []);

  useEffect(() => {
    if (!active) return;

    let running = true;
    let stream: MediaStream | undefined;
    let streamStopped = false;
    let controls: IScannerControls | undefined;
    const video = videoRef.current;
    const stopStream = () => {
      if (!stream || streamStopped) return;
      streamStopped = true;
      stream.getTracks().forEach((track) => track.stop());
      if (streamRef.current === stream) streamRef.current = null;
      if (video?.srcObject === stream) video.srcObject = null;
    };

    const start = async () => {
      try {
        if (!isSecureCameraContext()) {
          throw new Error("Camera access requires HTTPS or localhost.");
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("This browser does not provide camera access.");
        }

        setStatus(`Requesting ${facingMode === "user" ? "front" : "rear"} camera access…`);
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        });
        if (!running) {
          stopStream();
          return;
        }

        streamRef.current = stream;
        if (!video) throw new Error("Camera preview is unavailable.");
        video.srcObject = stream;
        await video.play();
        if (!running) return;

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (running) {
            setCameraCount(devices.filter((device) => device.kind === "videoinput").length);
          }
        } catch {
          if (running) setScanError("Camera is active, but available cameras could not be listed.");
        }
        if (!running) return;

        const track = stream.getVideoTracks()[0] as TorchTrack | undefined;
        const capabilities = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        const canUseTorch = capabilities?.torch === true;
        if (running) {
          setTorchAvailable(Boolean(canUseTorch));
          setTorchEnabled(false);
        }

        const decoder = createDecoder(formats);
        setStatus(`Scanning with ${facingMode === "user" ? "front" : "rear"} camera`);
        controls = await decoder.decodeFromStream(stream, video, (result) => {
          if (!running || processedRef.current) return;
          const value = result?.getText().trim();
          if (!value) return;
          processedRef.current = true;
          setScanText(value);
          setStatus("Code detected · looking up");
          setActive(false);
          void onResolve(value).catch((error: unknown) => {
            setScanError(
              error instanceof Error
                ? error.message
                : "Could not resolve the scanned code.",
            );
            setStatus("Code lookup failed");
          });
        });
        if (!running) {
          controls.stop();
          return;
        }
      } catch (error) {
        if (running) {
          setScanError(cameraErrorMessage(error));
          setStatus("Camera unavailable");
          setActive(false);
        } else {
          stopStream();
        }
      }
    };

    void start();
    return () => {
      running = false;
      controls?.stop();
      stopStream();
    };
  }, [active, facingMode, formats, onResolve, setScanError, setScanText]);

  useEffect(() => {
    processedRef.current = false;
  }, [active, facingMode]);

  const switchCamera = (mode: FacingMode) => {
    if (mode === facingMode || cameraCount < 2) return;
    setScanError("");
    setTorchEnabled(false);
    setTorchAvailable(false);
    setFacingMode(mode);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0] as TorchTrack | undefined;
    if (!track || !torchAvailable) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchEnabled(next);
      setScanError("");
    } catch (error) {
      setScanError(`Flashlight could not be changed: ${cameraErrorMessage(error)}`);
    }
  };

  const startCamera = () => {
    processedRef.current = false;
    setTorchEnabled(false);
    setTorchAvailable(false);
    setScanError("");
    setActive(true);
  };

  const stopCamera = () => {
    setTorchEnabled(false);
    setTorchAvailable(false);
    setActive(false);
  };

  const closeScanner = () => {
    if (closeRequestedRef.current) return;
    closeRequestedRef.current = true;
    stopCamera();
    onClose();
  };

  const scanImage = async (file: File | undefined) => {
    if (!file) return;
    setActive(false);
    setScanError("");
    setStatus("Reading image…");
    let imageUrl: string | undefined;
    try {
      if (!file.type.startsWith("image/")) {
        throw new Error("Choose an image file containing a supported code.");
      }
      imageUrl = URL.createObjectURL(file);
      const result = await createDecoder(formats).decodeFromImageUrl(imageUrl);
      const value = result.getText().trim();
      if (!value) throw new Error("No supported code was found in this image.");
      setScanText(value);
      setStatus("Code detected · looking up");
      await onResolve(value);
      setStatus("Lookup complete");
    } catch (error) {
      setScanError(
        error instanceof Error
          ? error.message
          : "Image scanning failed. Try another image.",
      );
      setStatus("Image scan failed");
    } finally {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-3">
      <section className="h-[calc(100dvh-1.5rem)] max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-2xl">
        <header className="sticky top-0 z-20 flex items-start justify-between gap-3 border-b bg-white p-4 sm:p-5">
          <div className="min-w-0 flex-1">
            <button type="button" onClick={closeScanner} className="inline-flex min-h-10 max-w-full items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600">
              <ArrowLeft size={16} className="shrink-0" />
              <span>Back to Scanner</span>
            </button>
            <div className="mt-3">
              <h2 className="font-bold">{modeLabel} Scanner</h2>
              <p className="text-sm text-slate-500">Camera permission is requested only when you start the camera.</p>
            </div>
          </div>
          <button type="button" onClick={closeScanner} aria-label="Close scanner" className="shrink-0 rounded-lg p-2 hover:bg-slate-100">
            <CameraOff />
          </button>
        </header>

        <div className="space-y-4 px-4 pb-8 pt-4 sm:px-5 sm:pb-10 sm:pt-5">
          <div className="relative overflow-hidden rounded-xl bg-slate-950">
            <video
              ref={videoRef}
              muted
              playsInline
              aria-label="Live camera preview"
              className="aspect-video max-h-[55dvh] w-full object-contain"
            />
            <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_999px_rgba(2,6,23,0.28)]">
              <span className="absolute -top-2 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-emerald-400 shadow-[0_0_18px_4px_rgba(52,211,153,0.65)]" />
            </div>
            <p role="status" aria-live="polite" className="absolute bottom-3 left-3 right-3 rounded-lg bg-slate-950/70 px-3 py-2 text-center text-sm text-white">
              {status}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {!active ? (
              <button onClick={startCamera} disabled={isResolving} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
                <Camera size={16} /> Start Camera
              </button>
            ) : (
              <button onClick={stopCamera} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold hover:bg-slate-50">
                <CameraOff size={16} /> Stop Camera
              </button>
            )}
            <button disabled={cameraCount < 2} onClick={() => switchCamera(facingMode === "user" ? "environment" : "user")} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40">
              <RefreshCw size={16} /> Switch Camera
            </button>
            <button aria-pressed={facingMode === "user"} disabled={cameraCount < 2} onClick={() => switchCamera("user")} className={`min-h-10 rounded-lg border px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${facingMode === "user" ? "border-emerald-700 text-emerald-800" : ""}`}>
              Front Camera
            </button>
            <button aria-pressed={facingMode === "environment"} disabled={cameraCount < 2} onClick={() => switchCamera("environment")} className={`min-h-10 rounded-lg border px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${facingMode === "environment" ? "border-emerald-700 text-emerald-800" : ""}`}>
              Rear Camera
            </button>
            <button disabled={!active || !torchAvailable} aria-pressed={torchEnabled} onClick={() => void toggleTorch()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40">
              <Zap size={16} /> {torchEnabled ? "Flashlight On" : "Flashlight"}
            </button>
          </div>
          {active && cameraCount === 1 && <p className="text-center text-xs text-slate-500">Only one camera is available; camera switching is disabled.</p>}
          {active && cameraCount > 1 && <p className="text-center text-xs text-slate-500">{cameraCount} cameras available. Switching stops the current stream before opening the selected camera.</p>}

          <label className="block text-sm font-semibold">
            Or enter a code manually
            <input
              value={scanText}
              onChange={(event) => setScanText(event.target.value)}
              onKeyDown={(event) => {
                  if (event.key === "Enter" && !isResolving) {
                  event.preventDefault();
                  void onResolve(scanText).catch((error) => setScanError(error instanceof Error ? error.message : "Code lookup failed."));
                }
              }}
              maxLength={256}
              placeholder="Enter SKU, barcode, or QR content"
              className="mt-1.5 w-full rounded-lg border px-3 py-2.5 font-normal"
            />
          </label>
          <label className="block text-sm font-semibold">
            Or scan an image file
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              aria-label="Scan code from image"
              disabled={isResolving}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void scanImage(file);
              }}
              className="mt-1.5 block w-full rounded-lg border px-3 py-2 text-sm font-normal"
            />
          </label>
          {scanError && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{scanError}</p>}
        </div>

        <footer className="flex flex-wrap justify-end gap-2 border-t bg-slate-50 p-4">
          <button type="button" onClick={closeScanner} className="min-h-10 rounded-lg border bg-white px-4 py-2.5">Close</button>
            <button disabled={!scanText.trim() || isResolving} onClick={() => void onResolve(scanText).catch((error) => setScanError(error instanceof Error ? error.message : "Code lookup failed."))} className="min-h-10 rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white disabled:opacity-40">{isResolving ? "Looking up…" : "Look Up Code"}</button>
        </footer>
      </section>
    </div>
  );
}
