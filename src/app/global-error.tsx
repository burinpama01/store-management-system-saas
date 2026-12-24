"use client";

/** ใช้เมื่อ layout หลักเองพัง — ไม่มี CSS ของแอปให้พึ่ง จึงใส่สไตล์ในตัว */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="th">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#faf6f0", color: "#2b2521" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16, textAlign: "center" }}>
          <div role="alert" style={{ maxWidth: 420 }}>
            <h1 style={{ fontSize: 24 }}>ระบบเปิดไม่สำเร็จ</h1>
            <p>ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง ถ้าเพิ่งกดบันทึกหรือรับเงิน ให้ตรวจรายการล่าสุดก่อนทำซ้ำ</p>
            <button
              type="button"
              onClick={reset}
              style={{ minHeight: 48, padding: "0 24px", fontSize: 16, border: 0, borderRadius: 11, background: "#a8492a", color: "#fff" }}
            >
              ลองอีกครั้ง
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
