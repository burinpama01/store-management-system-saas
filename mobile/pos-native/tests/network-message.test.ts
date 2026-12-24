import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn(), deleteItemAsync: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
import { api, login, type Session } from '../src/client';

const session = (expiresAt = Date.now() + 3600000): Session => ({ base: 'https://store.example', token: 't', refreshToken: 'r', userId: 'u', expiresAt, supabaseUrl: 'https://project.supabase.co', publishableKey: 'p' });
const offline = () => vi.mocked(fetch).mockRejectedValue(new TypeError('Network request failed'));
beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });

it('โหลดข้อมูลตอนเน็ตหลุด: บอกให้ตรวจเน็ตแล้วลองใหม่', async () => {
  offline();
  await expect(api(session(), 's', 'orders')).rejects.toThrow('ตรวจ Wi-Fi');
  await expect(api(session(), 's', 'quote', {})).rejects.toThrow('ลองอีกครั้ง');
  await expect(login('https://store.example', 'a@example.invalid', 'x')).rejects.toThrow('กดเข้าสู่ระบบอีกครั้ง');
});
it('ส่งรายการตอนเน็ตหลุด: ไม่บอกว่าไม่สำเร็จ และให้ตรวจก่อนทำซ้ำ', async () => {
  offline();
  await expect(api(session(), 's', 'table-settle', {})).rejects.toThrow('ก่อนทำซ้ำ');
});
it('รับชำระ: หมดเวลา เน็ตหลุดระหว่างอ่านผล หรือหลุดตอนต่ออายุเซสชัน ต้องไม่ปลดบิลเดิม', async () => {
  const expected = { notCreated: false, message: expect.stringContaining('อย่าเก็บเงินซ้ำ') };
  vi.mocked(fetch).mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
  await expect(api(session(), 's', 'checkout', {})).rejects.toMatchObject(expected);
  vi.mocked(fetch).mockResolvedValueOnce({ ok: true, status: 200, text: () => Promise.reject(new TypeError('network lost')) } as unknown as Response);
  await expect(api(session(), 's', 'checkout', {})).rejects.toMatchObject(expected);
  offline();
  await expect(api(session(0), 's', 'checkout', {})).rejects.toMatchObject(expected);
});
