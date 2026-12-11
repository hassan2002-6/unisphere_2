"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ImageUp, QrCode, X } from "lucide-react";
import jsQR from "jsqr";
import { Button } from "@/components/ui/button";

/**
 * Quick-login QR entry point on the public sign-in page.
 *
 * Works with an uploaded PNG (decoded on an offscreen canvas) or a camera when
 * one is available. A recognised `/qr-login?t=...` URL is opened immediately;
 * the server then verifies the HMAC and mints a fresh Clerk ticket.
 */
export function QrSignIn() {
  const [open, setOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  function stopCamera() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }

  useEffect(() => stopCamera, []);

  function openDecoded(text: string) {
    setError(null);
    try {
      const url = new URL(text, window.location.origin);
      if (url.pathname !== "/qr-login" && !url.pathname.endsWith("/qr-login")) {
        setError("That QR code is not a UniSphere quick-login card.");
        return;
      }
      stopCamera();
      window.location.assign(`${url.pathname}${url.search}${url.hash}`);
    } catch {
      setError("That QR code could not be read. Try a clearer PNG or scan again.");
    }
  }

  async function decodeFile(file: File) {
    setError(null);
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = canvasRef.current ?? document.createElement("canvas");
      canvasRef.current = canvas;
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("canvas unavailable");
      context.drawImage(bitmap, 0, 0);
      const image = context.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
      if (!code?.data) {
        setError("No QR code found in that image. Use the PNG downloaded from UniSphere.");
        return;
      }
      openDecoded(code.data);
    } catch {
      setError("That image could not be opened. Try a PNG screenshot of the QR card.");
    }
  }

  async function startCamera() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser has no camera access. Upload the QR PNG instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
      setScanning(true);

      const tick = () => {
        if (!videoRef.current || !streamRef.current) return;
        if (videoRef.current.readyState >= 2) {
          const canvas = canvasRef.current ?? document.createElement("canvas");
          canvasRef.current = canvas;
          canvas.width = videoRef.current.videoWidth;
          canvas.height = videoRef.current.videoHeight;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (context) {
            context.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
            const image = context.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(image.data, image.width, image.height);
            if (code?.data) {
              openDecoded(code.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      stopCamera();
      setError("Camera permission was denied or no camera is available. Upload the QR PNG instead.");
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" className="w-full" onClick={() => setOpen(true)}>
        <QrCode className="mr-2 h-4 w-4" />
        Quick Login with QR
      </Button>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-muted/20 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Quick Login with QR</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Upload the QR card PNG, or scan it with this device&apos;s camera.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Close QR sign-in"
          onClick={() => {
            stopCamera();
            setOpen(false);
          }}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (file) void decodeFile(file);
        }}
        className="mt-3 rounded-lg border-2 border-dashed border-border bg-background px-4 py-6 text-center"
      >
        <ImageUp className="mx-auto h-6 w-6 text-muted-foreground" />
        <p className="mt-2 text-sm">Drop a QR PNG here, or</p>
        <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => fileRef.current?.click()}>
          Choose QR image
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void decodeFile(file);
          }}
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void startCamera()} disabled={scanning}>
          <Camera className="mr-1.5 h-3.5 w-3.5" />
          {scanning ? "Scanning…" : "Scan with Camera"}
        </Button>
        {scanning ? (
          <Button type="button" size="sm" variant="ghost" onClick={stopCamera}>
            <CameraOff className="mr-1.5 h-3.5 w-3.5" />
            Stop camera
          </Button>
        ) : null}
      </div>
      <video ref={videoRef} muted playsInline className={scanning ? "mt-3 w-full rounded-lg border" : "hidden"} />

      {error ? (
        <p role="alert" className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
