import { evaluatePosCouponAction } from '@/app/pos/actions';
import { requireFeature } from '@/modules/auth/guards';
import { getCustomerById } from '@/modules/customers/repository';
import { applyDeliveryGp } from '@/modules/pos/cart';
import { deliveryCartConflict, listDeliveryApps } from '@/modules/delivery-apps/repository';
import type { Cart } from '@/modules/pos/types';
import type { NativeSalesInput, NativeSaleQuote } from './contracts';
import { satang } from './catalog';
import { cartHasPassItems } from '@/modules/prepaid-passes/rules';

/** บิลที่กดปุ่มแอปเดลิเวอรี: ค่า GP คิดที่เซิร์ฟเวอร์จาก % ที่ร้านตั้ง ใช้ร่วมกับส่วนลดอื่น/คูปอง/แพ็กไม่ได้ */
async function quoteDeliverySale(original: Cart, input: NativeSalesInput, canDiscount: boolean): Promise<{ cart: Cart; quote: NativeSaleQuote }> {
  if (!canDiscount) throw new Error('ไม่มีสิทธิ์ลดราคา');
  if (input.manualDiscountSatang) throw new Error('บิลแอปเดลิเวอรีใช้ส่วนลดท้ายบิลร่วมไม่ได้');
  const conflict = deliveryCartConflict(original, { couponCode: input.couponCode });
  if (conflict) throw new Error(conflict);
  if (input.customerId) {
    await requireFeature('loyaltyPoints');
    const customer = await getCustomerById(original.storeId, input.customerId);
    if (customer.error || !customer.data || customer.data.storeId !== original.storeId || !customer.data.isActive) throw new Error('ลูกค้าไม่พร้อมใช้งานในร้านนี้');
  }
  const apps = await listDeliveryApps(original.storeId);
  if (apps.error) throw new Error(apps.error);
  const app = apps.data.find(item => item.id === input.deliveryAppId);
  if (!app) throw new Error('แอปเดลิเวอรีนี้ถูกปิดใช้แล้ว กรุณาเลือกใหม่');
  const cart = applyDeliveryGp(original, app);
  if (!cart.deliveryGp) throw new Error('ยอดบิลน้อยเกินกว่าจะหักค่า GP ได้');
  return { cart, quote: { subtotalSatang: satang(cart.subtotal), manualDiscountSatang: satang(cart.discount), couponDiscountSatang: 0, totalSatang: satang(cart.total), couponCode: null, deliveryAppId: app.id } };
}

/** Preview only: checkout and its SQL transaction independently revalidate. */
export async function quoteNativeSale(original: Cart, input: NativeSalesInput, canDiscount: boolean): Promise<{ cart: Cart; quote: NativeSaleQuote }> {
  if (input.deliveryAppId) return quoteDeliverySale(original, input, canDiscount);
  const manual = input.manualDiscountSatang ?? 0;
  if (!Number.isSafeInteger(manual) || manual < 0 || manual > satang(original.subtotal)) throw new Error('ส่วนลดไม่ถูกต้อง');
  if (manual > 0 && !canDiscount) throw new Error('ไม่มีสิทธิ์ลดราคา');
  const passBill = cartHasPassItems(original);
  // ใช้แพ็กต้องยืนยันรหัสสมาชิก (ลูกค้าเปิดรหัส 6 หลักจากหน้าสมาชิก) — ปิดบิลจะตรวจซ้ำอีกชั้น
  if (passBill && (!input.memberVerificationId || !input.customerId)) throw new Error('ใช้แพ็กต้องยืนยันรหัสสมาชิกของลูกค้าก่อน');
  if (input.customerId) {
    await requireFeature('loyaltyPoints');
    const customer = await getCustomerById(original.storeId, input.customerId);
    if (customer.error || !customer.data || customer.data.storeId !== original.storeId || !customer.data.isActive) throw new Error('ลูกค้าไม่พร้อมใช้งานในร้านนี้');
  }
  const cart: Cart = { ...original, discount: manual / 100, total: (satang(original.subtotal) - manual) / 100, ...(manual ? { discountNote: 'ส่วนลดท้ายบิลจากแอป' } : {}) };
  let couponDiscount = 0; let couponCode: string | null = null;
  if (input.couponCode?.trim()) {
    const coupon = await evaluatePosCouponAction(input.couponCode.trim(), cart, input.customerId);
    if (coupon.error) throw new Error(coupon.error);
    if (coupon.rewardProduct) throw new Error('คูปองแลกสินค้าให้ทำบนเว็บก่อน แอปรองรับคูปองส่วนลด');
    couponDiscount = satang(coupon.discount);
    if (!coupon.couponId || !coupon.normalizedCode || !Number.isSafeInteger(couponDiscount) || couponDiscount <= 0 || couponDiscount > satang(cart.total)) throw new Error('คูปองไม่ถูกต้อง');
    couponCode = coupon.normalizedCode;
  }
  const total = satang(cart.total) - couponDiscount;
  if (total < 0 || (total === 0 && !passBill)) throw new Error('บิลยอดศูนย์ให้ทำบนเว็บก่อน');
  if (total === 0 && couponCode) throw new Error('บิลที่ใช้แพ็กทั้งบิลใช้คูปองร่วมไม่ได้ — ล้างคูปองก่อน');
  return { cart, quote: { subtotalSatang: satang(original.subtotal), manualDiscountSatang: manual, couponDiscountSatang: couponDiscount, totalSatang: total, couponCode } };
}
