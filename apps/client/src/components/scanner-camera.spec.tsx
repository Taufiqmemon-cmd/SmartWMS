import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScannerCamera, { cameraErrorMessage } from "./scanner-camera";

const zxingMocks = vi.hoisted(() => ({
  decodeFromStream: vi.fn(),
  decodeFromImageUrl: vi.fn(),
}));
const formats = ["qr_code", "code_128"];
vi.mock("@zxing/browser", () => ({
  BarcodeFormat: {
    CODE_39: "CODE_39",
    CODE_128: "CODE_128",
    EAN_8: "EAN_8",
    EAN_13: "EAN_13",
    QR_CODE: "QR_CODE",
    UPC_A: "UPC_A",
    UPC_E: "UPC_E",
  },
  BrowserMultiFormatReader: class {
    possibleFormats: string[] = [];
    decodeFromStream = zxingMocks.decodeFromStream;
    decodeFromImageUrl = zxingMocks.decodeFromImageUrl;
  },
}));

type MockStream = MediaStream & {
  getTracks: ReturnType<typeof vi.fn>;
  getVideoTracks: ReturnType<typeof vi.fn>;
};
type DecoderResult = { getText: () => string };

function createStream() {
  const track = {
    stop: vi.fn(),
    getCapabilities: () => ({}),
    applyConstraints: vi.fn().mockResolvedValue(undefined),
  };
  const stream = {
    getTracks: vi.fn(() => [track]),
    getVideoTracks: vi.fn(() => [track]),
  } as unknown as MockStream;
  return { stream, track };
}

describe("ScannerCamera", () => {
  let container: HTMLDivElement;
  let root: Root;
  let mediaDevices: {
    getUserMedia: ReturnType<typeof vi.fn>;
    enumerateDevices: ReturnType<typeof vi.fn>;
  };
  let onResolve: ReturnType<typeof vi.fn>;
  let onClose: ReturnType<typeof vi.fn>;
  let setScanText: ReturnType<typeof vi.fn>;
  let setScanError: ReturnType<typeof vi.fn>;
  let detected: ((result: DecoderResult | undefined) => void) | undefined;
  let controls: { stop: ReturnType<typeof vi.fn> };
  let originalDescriptors: Array<[object, PropertyKey, PropertyDescriptor | undefined]>;

  const renderScanner = async () => {
    await act(async () => {
      function Harness() {
        const [text, updateText] = useState("");
        const [error, updateError] = useState("");
        const updateScanText = useCallback((value: string) => {
          setScanText(value);
          updateText(value);
        }, []);
        const updateScanError = useCallback((value: string) => {
          setScanError(value);
          updateError(value);
        }, []);
        return (
          <ScannerCamera
            formats={formats}
            modeLabel="Product Barcode"
            scanText={text}
            setScanText={updateScanText}
            scanError={error}
            setScanError={updateScanError}
            onClose={onClose}
            onResolve={onResolve}
          />
        );
      }
      root.render(<Harness />);
    });
  };

  const click = async (label: string) => {
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
    if (!button) throw new Error(`Button not found: ${label}`);
    await act(async () => {
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  beforeEach(() => {
    originalDescriptors = [
      [navigator, "mediaDevices", Object.getOwnPropertyDescriptor(navigator, "mediaDevices")],
      [window, "isSecureContext", Object.getOwnPropertyDescriptor(window, "isSecureContext")],
      [window.HTMLMediaElement.prototype, "play", Object.getOwnPropertyDescriptor(window.HTMLMediaElement.prototype, "play")],
      [URL, "createObjectURL", Object.getOwnPropertyDescriptor(URL, "createObjectURL")],
      [URL, "revokeObjectURL", Object.getOwnPropertyDescriptor(URL, "revokeObjectURL")],
      [globalThis, "IS_REACT_ACT_ENVIRONMENT", Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT")],
    ];
    Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onResolve = vi.fn().mockResolvedValue(undefined);
    onClose = vi.fn();
    setScanText = vi.fn();
    setScanError = vi.fn();
    mediaDevices = {
      getUserMedia: vi.fn(),
      enumerateDevices: vi.fn().mockResolvedValue([
        { kind: "videoinput", deviceId: "rear", label: "Rear camera" },
        { kind: "videoinput", deviceId: "front", label: "Front camera" },
      ]),
    };
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: mediaDevices });
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(window.HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    controls = { stop: vi.fn() };
    detected = undefined;
    zxingMocks.decodeFromStream.mockReset().mockImplementation(
      (
        _stream: MediaStream,
        _video: HTMLVideoElement,
        callback: (result: DecoderResult | undefined) => void,
      ) => {
        detected = callback;
        return Promise.resolve(controls);
      },
    );
    zxingMocks.decodeFromImageUrl.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    for (const [target, key, descriptor] of originalDescriptors) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else Reflect.deleteProperty(target, key);
    }
    vi.restoreAllMocks();
  });

  it("fits the viewport, keeps Back visible, scrolls modal content, and restores page scrolling", async () => {
    const previousRootOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    await renderScanner();

    const modal = container.querySelector("section");
    const header = container.querySelector("header");
    const video = container.querySelector("video");
    expect(modal?.className).toContain("h-[calc(100dvh-1.5rem)]");
    expect(modal?.className).toContain("max-h-[calc(100dvh-1.5rem)]");
    expect(modal?.className).toContain("overflow-y-auto");
    expect(header?.className).toContain("sticky");
    expect(video?.className).toContain("aspect-video");
    expect(video?.className).toContain("max-h-[55dvh]");
    expect(video?.className).toContain("object-contain");
    expect(modal?.querySelector(".space-y-4")?.className).toContain("pb-8");
    expect(modal?.querySelector(".space-y-4")?.className).toContain("sm:pb-10");
    expect([...container.querySelectorAll("button")].some((button) => button.textContent?.includes("Back to Scanner"))).toBe(true);
    expect(container.querySelector('input[aria-label="Scan code from image"]')).not.toBeNull();
    expect(container.textContent).toContain("Or enter a code manually");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");

    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    expect(document.documentElement.style.overflow).toBe(previousRootOverflow);
    expect(document.body.style.overflow).toBe(previousBodyOverflow);
  });

  it("requests permission only after Start Camera and stops the previous stream when switching", async () => {
    const rear = createStream();
    const front = createStream();
    mediaDevices.getUserMedia
      .mockResolvedValueOnce(rear.stream)
      .mockResolvedValueOnce(front.stream);

    await renderScanner();
    expect(mediaDevices.getUserMedia).not.toHaveBeenCalled();

    await click("Start Camera");
    expect(mediaDevices.getUserMedia).toHaveBeenNthCalledWith(1, {
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    expect(container.textContent).toContain("2 cameras available");

    await click("Front Camera");
    expect(rear.track.stop).toHaveBeenCalledOnce();
    expect(mediaDevices.getUserMedia).toHaveBeenNthCalledWith(2, {
      video: { facingMode: { ideal: "user" } },
      audio: false,
    });

    await click("Stop Camera");
    expect(front.track.stop).toHaveBeenCalledOnce();
    expect(controls.stop).toHaveBeenCalled();
  });

  it("closes from Back once and stops ZXing and the active media stream", async () => {
    const camera = createStream();
    mediaDevices.getUserMedia.mockResolvedValue(camera.stream);
    await renderScanner();
    await click("Start Camera");
    expect(controls.stop).not.toHaveBeenCalled();

    await click("Back to Scanner");
    await click("Back to Scanner");

    expect(onClose).toHaveBeenCalledOnce();
    expect(controls.stop).toHaveBeenCalledOnce();
    expect(camera.track.stop).toHaveBeenCalledOnce();
  });

  it("stops a camera stream that resolves after Back is clicked", async () => {
    let resolveCamera!: (stream: MediaStream) => void;
    mediaDevices.getUserMedia.mockImplementation(() => new Promise((resolve) => {
      resolveCamera = resolve;
    }));
    await renderScanner();
    await click("Start Camera");
    await click("Back to Scanner");

    const camera = createStream();
    await act(async () => {
      resolveCamera(camera.stream);
      await Promise.resolve();
    });

    expect(onClose).toHaveBeenCalledOnce();
    expect(camera.track.stop).toHaveBeenCalledOnce();
    expect(zxingMocks.decodeFromStream).not.toHaveBeenCalled();
  });

  it("starts a fresh camera stream after the modal is reopened", async () => {
    const firstCamera = createStream();
    const reopenedCamera = createStream();
    mediaDevices.getUserMedia
      .mockResolvedValueOnce(firstCamera.stream)
      .mockResolvedValueOnce(reopenedCamera.stream);

    await renderScanner();
    await click("Start Camera");
    await click("Back to Scanner");
    expect(firstCamera.track.stop).toHaveBeenCalledOnce();

    await act(async () => {
      root.unmount();
      root = createRoot(container);
    });
    await renderScanner();
    await click("Start Camera");

    expect(mediaDevices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(zxingMocks.decodeFromStream).toHaveBeenCalledTimes(2);
    expect(reopenedCamera.track.stop).not.toHaveBeenCalled();
    await click("Stop Camera");
    expect(reopenedCamera.track.stop).toHaveBeenCalledOnce();
  });

  it("shows a clear permission error and keeps manual lookup available", async () => {
    mediaDevices.getUserMedia.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    await renderScanner();
    await click("Start Camera");

    expect(container.textContent).toContain("Camera permission was denied");
    expect(container.querySelector("input")).not.toBeNull();
  });

  it("processes a detected barcode once and stops the live stream", async () => {
    const camera = createStream();
    mediaDevices.getUserMedia.mockResolvedValue(camera.stream);

    await renderScanner();
    await click("Start Camera");
    expect(detected).toBeDefined();
    await act(async () => {
      detected?.({ getText: () => "SKU-123" });
      detected?.({ getText: () => "SKU-123" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(setScanText).toHaveBeenCalledWith("SKU-123");
    expect(onResolve).toHaveBeenCalledOnce();
    expect(camera.track.stop).toHaveBeenCalledOnce();
    expect(controls.stop).toHaveBeenCalledOnce();
  });

  it("decodes an image file through the same selected format set", async () => {
    const imageUrl = "blob:qr-label";
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => imageUrl),
    });
    const revoke = vi.fn();
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revoke,
    });
    zxingMocks.decodeFromImageUrl.mockResolvedValue({
      getText: () => "SMARTWMS:PRODUCT:product-1",
    });
    await renderScanner();

    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Scan code from image"]',
    );
    if (!input) throw new Error("Image input was not rendered.");
    const file = new File(["qr"], "product.png", { type: "image/png" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(zxingMocks.decodeFromImageUrl).toHaveBeenCalledWith(imageUrl);
    expect(setScanText).toHaveBeenCalledWith("SMARTWMS:PRODUCT:product-1");
    expect(onResolve).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledWith(imageUrl);
  });

  it("explains common camera permission and availability errors", () => {
    expect(cameraErrorMessage(new DOMException("", "NotFoundError"))).toContain("No camera was found");
    expect(cameraErrorMessage(new DOMException("", "NotReadableError"))).toContain("already in use");
    expect(cameraErrorMessage(new Error("network unavailable"))).toBe("network unavailable");
  });
});
