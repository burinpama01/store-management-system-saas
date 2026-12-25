import { afterEach, describe, expect, it, vi } from "vitest";
import { createWindowsVoiceHost } from "@/modules/voice-pos/windows-host";

function openIn(userAgent: string) {
  const webview = { postMessage: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal("window", { chrome: { webview }, navigator: { userAgent } });
  return webview;
}

describe("คำปลุกขึ้นเฉพาะแอปที่รับคำปลุกได้จริง", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("แอป StoreOS POS มี webview แต่ไม่มีตัวรับคำปลุก จึงใช้ไม่ได้", () => {
    const webview = openIn("Mozilla/5.0 Chrome/140 Edg/140 StoreOSPos/1.2.3");
    expect(createWindowsVoiceHost().available).toBe(false);
    expect(webview.addEventListener).not.toHaveBeenCalled();
  });

  it("StoreOS Launcher ตัวเดิมยังใช้คำปลุกได้", () => {
    openIn("Mozilla/5.0 Chrome/140 Edg/140");
    expect(createWindowsVoiceHost().available).toBe(true);
  });
});
