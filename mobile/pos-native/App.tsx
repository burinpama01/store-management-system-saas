import React, { useMemo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Image, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as Print from 'expo-print';
import Constants from 'expo-constants';
import type { NativeCustomer, NativeDeliveryApp, NativeSalesInput, NativeSaleQuote, NativeBootstrap, NativeCheckoutInput, NativeCheckoutResult, NativeDeliveryOrder, NativeLine, NativeOrder, NativeProduct } from '../../src/modules/native-pos/contracts';
import { addLine, acceptAiProposal, emptyDraft, restoreDraft, setQuantity, totalSatang, type Draft } from './src/domain/cart';
import { availableDeliveryActions, deliveryLabel } from './src/domain/delivery';
import { resolveAiLines } from './src/domain/ai';
import { runPrintJob } from './src/domain/printing';
import { api, ApiError, login, savedSession, saveSession, type Session } from './src/client';
import { createWriteQueue, canReleaseRejectedCheckout } from './src/domain/storage';
import { AppHeader } from './src/AppHeader';
import { demo, demoDelivery } from './src/demo';
import { Brand, EntryButton, EntryField, EntryLayout, SessionLoading, e } from './src/Entry';
import { initialEntryScreen, homeScreen, productionBase } from './src/domain/entry';
import { useSearchKeyboard } from './src/useSearchKeyboard';
import { cashSummary } from './src/domain/cash-summary';
import { MenuCard } from './src/MenuCard';
import { SalesTools } from './src/SalesTools';
import { DiscountTools } from './src/DiscountTools';
import { DeliveryApps } from './src/DeliveryApps';
import { cashRoundingSatang, gpSatang } from './src/domain/delivery-gp';
import { BillSummary } from './src/BillSummary';
import { billSummary } from './src/domain/discount';
import {Receipt} from './src/Receipt';
import { PaidPanel, type PaidBill } from './src/PaidPanel';
import { ReceiptPrinter } from './src/printers/ReceiptPrinter';
import { PRINT_BUSY, PrintGuard, type ReceiptJob, type ReceiptPrintState } from './src/domain/receipt-job';
import { SalesTargetBar } from './src/SalesTargetBar';
import { BillingBanner } from './src/BillingBanner';
import { billingBlockText, billingNoticeText, isBillingInactive } from './src/domain/billing';
import { backAction, homeTabFor } from './src/domain/back';
import { customerScreen } from './modules/customer-display';
import { displayRenderCount, publishDisplay } from './src/customer-display/store';
import { configRetryMs, startSecondScreen, type SecondScreenStatus } from './src/domain/second-screen';
import { CustomerDisplaySettings } from './src/customer-display/CustomerDisplaySettings';
import { NetworkDisplaySettings, useNetworkDisplay } from './src/customer-display/NetworkDisplay';
import { DISPLAY_MODE_KEY, ReceiverMode } from './src/customer-display/ReceiverMode';
const CUSTOMER_DISPLAY_KEY = 'storeos.customerDisplay.enabled';
import { displayCustomerName, displayStatus, nativeDisplaySnapshot, DISPLAY_PAID_FLASH_MS, displayQrFor } from './src/domain/customer-display';
import { APP_UPDATE_PROMPT_KEY, localDay, platformUpdate, updatePrompt } from './src/domain/app-update';
import { CASH_GATE_TEXT, cashGateFrom, type CashGate } from './src/domain/cash-gate';
import { QrImage } from './src/QrImage';
import { SunmiPrinterSettings } from './src/printers/SunmiPrinterSettings';
import { BeamCard, useQrExpired } from './src/BeamPayment';
import { AppVersionCard } from './src/AppVersionCard';
import { OnlineAlert, QrAlert } from './src/OnlineAlert';
import { startPush, stopPush } from './src/push';
import { startBeam, advanceBeam, restoreBeamPending, isBeamPending, canChangeBeamMethod, type PendingPayment } from './src/domain/beam';
import {canAutoCheckBeam,createBeamPolling} from './src/domain/beam-polling';
import type { NativeBeamQr } from '../../src/modules/native-pos/contracts';
import { salesFingerprint, confirmedSale, type ConfirmedSale } from './src/domain/sales';
import { theme } from './src/theme';
import { PosWorkflow } from './src/PosWorkflow';
import { createDemoWorkflow } from './src/demo-workflow';
import { startParking, finishParking, startResuming, releaseWorkflow, finishResuming, workflowBlocked } from './src/domain/workflow';
import type { NativeTicketResume } from '../../src/modules/native-pos/workflow-contracts';
import { cartCounts, nextTileSize, parseTileSize, quickSaleLine, saleLayout, TILE_SIZE_KEY, TILE_SIZE_LABEL, type TileSize } from './src/domain/sale-layout';
import { FEATURES, LEGAL_LINKS } from './src/features';
import { MoreMenu } from './src/MoreMenu';
import { ProductOptions } from './src/ProductOptions';
import { moreSections } from './src/domain/more-menu';
import { productSheetLayout } from './src/domain/product-sheet';
import { PressScale, ScreenTransition } from './src/Motion';
import { AppSplash } from './src/Splash';
import type { NativeCustomerDisplayConfig, NativeMemberVerification, NativeParityConfig, NativePromptPayQr, NativeStationTickets, NativeTableSendResult } from '../../src/modules/native-pos/parity-contracts';
import { checkoutLines, clearPasses, localTotalSatang } from './src/domain/parity';
import { OwnUseBill } from './src/OwnUse';
import { ownUseBlocked, ownUseItems, ownUseKey } from './src/domain/own-use';
import { Tables } from './src/Tables';
import { CashReceived } from './src/CashReceived';
import { KitchenQueue } from './src/KitchenQueue';
import { OnlineOrders } from './src/OnlineOrders';
import { RiderJobs } from './src/RiderJobs';
import { Attendance } from './src/Attendance';
import { Approvals } from './src/Approvals';
import { MyLeave } from './src/MyLeave';
import { MyAdvance } from './src/MyAdvance';
import { Stock, StockLowBar } from './src/Stock';
import { EMPTY_STOCK_BADGE, STOCK_POLL_MS, lowBarText, stockTodo } from './src/domain/stock';
import type { NativeStockBadge } from '../../src/modules/native-pos/stock-contracts';
import { Ops } from './src/Ops';
import { OPS_BADGE_POLL_MS } from './src/domain/ops';
import type { NativeOpsBadge } from '../../src/modules/native-pos/ops-contracts';
import { Finance } from './src/Finance';
import { MUSIC_BAR_HEIGHT, MUSIC_BAR_INLINE_MIN, musicBarWidth } from './src/domain/music';
import { MusicPlayer } from './src/MusicPlayer';
import { useLateBeam } from './src/useLateBeam';
import { Badge } from './src/Badge';
import { LogoMark } from './src/LogoMark';
import { APPROVALS_POLL_MS } from './src/domain/approvals';
import { MemberPasses } from './src/MemberPasses';
import { StationPrinter } from './src/printers/StationPrinter';
import { AutoPrintSetting } from './src/printers/AutoPrintSetting';
import { markAutoPrint } from './src/domain/auto-print';
const DeferredPrinterSettings = React.lazy(() => import('./src/printers/PrinterSettings').then(module => ({ default: module.PrinterSettings })));
const DeferredBluetoothSettings = React.lazy(() => import('./src/printers/BluetoothSettings').then(module => ({ default: module.BluetoothSettings })));
function PrinterSettings() { return <React.Suspense fallback={<Text>กำลังโหลดเครื่องพิมพ์…</Text>}><DeferredPrinterSettings /></React.Suspense>; }

const money = (satang: number) => `฿${(satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tabs = [['sale', 'ขายสินค้า', '▦'], ['delivery', 'เดลิเวอรี', '↗'], ['orders', 'บิลวันนี้', '≡'], ['printers', 'เครื่องพิมพ์', '▤'], ['settings', 'ตั้งค่า', '⚙'], ['cash', 'กะเงินสด', '฿'], ['tickets', 'บิลพัก', '▣'], ['tables', 'โต๊ะ', '⊞'], ['kitchen', 'คิวครัว', '♨'], ['online', 'ออนไลน์', '⇪'], ['rider', 'คนส่ง', '➤'], ['attendance', 'ลงเวลา', '⏱'], ['display', 'จับคู่จอลูกค้า', '▭'], ['approvals', 'รออนุมัติ', '✓'], ['leave', 'ขอลา', '✎'], ['advance', 'เบิกเงิน', '฿'], ['finance', 'รายรับรายจ่าย', '±'], ['stock', 'สต็อกวัตถุดิบ', '▥'], ['ops', 'งานหน้าร้าน', '☑'], ['music', 'เพลงในร้าน', '♫'], ['more', 'เพิ่มเติม', '•••']] as const;
/** แพลตฟอร์มของ token แจ้งเตือน — เซิร์ฟเวอร์ใช้เลือกรูปแบบข้อความ FCM */
const PUSH_PLATFORM = Platform.OS === 'android' ? 'android' : 'ios';
const MORE_TABS = ['printers', 'settings', 'cash', 'tickets', 'kitchen', 'rider', 'attendance', 'display', 'approvals', 'leave', 'advance', 'finance', 'stock', 'ops', 'music'];
type Tab = typeof tabs[number][0];
type Pending = PendingPayment;
type Sheet = 'product' | 'payment' | 'own-use' | 'ai' | 'cart' | 'sales' | 'discount' | 'receipt' | 'paid' | null;
/**
 * primary = ปุ่มหลักของหน้านั้น (รับชำระ/ยืนยัน/ใช้) สีเข้ม ใหญ่ เด่นกว่าปุ่มอื่น
 * secondary = ปุ่มรอง พื้นขาวมีขอบ — แยกออกจากปุ่มหลักได้ด้วยตาทันที
 */
function Button({ label, onPress, secondary = false, primary = false, disabled = false, detail, dense = false }: { label: string; onPress: () => void; /** ปุ่มเตี้ยข้างบิล */ dense?: boolean; secondary?: boolean; primary?: boolean; disabled?: boolean; detail?: string }) {
  return <PressScale accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, bs.solid, secondary && bs.outline, primary && !secondary && bs.primary, dense && bs.dense, disabled && (primary && !secondary ? bs.primaryDisabled : s.disabled), pressed && { opacity: .7 }]}><Text style={[s.buttonText, bs.text, secondary && { color: theme.primary }, primary && !secondary && bs.primaryText, dense && { fontSize: 13 }]}>{label}</Text>{detail ? <Text numberOfLines={1} style={[bs.detail, secondary && { color: theme.success }]}>{detail}</Text> : null}</PressScale>;
}
function PosApp({ onReady }: { onReady: () => void }) {
  const { width, height, fontScale } = useWindowDimensions();
  const searchKeyboard = useSearchKeyboard();
  const searchInput = useRef<TextInput>(null);
  function finishSearch() { searchInput.current?.blur(); Keyboard.dismiss(); searchKeyboard.blur(); }
  const [catalogWidth, setCatalogWidth] = useState<number | undefined>();
  // Card size is a per-device choice (like the web POS), not a per-account setting.
  const [tileSize, setTileSize] = useState<TileSize>('medium');
  const { rail, wide, compact, inlineFilters: inline, sidebarWidth, cartWidth, cardWidth } = saleLayout(width, fontScale, catalogWidth, height, tileSize);
  const [session, setSession] = useState<Session | null>(null);
  const [boot, setBoot] = useState<NativeBootstrap | null>(null);
  const [cart, setCart] = useState<Draft | null>(null); const cartRef = useRef<Draft | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [isDemo, setDemo] = useState(false); const [busy, setBusy] = useState(false); const busyRef = useRef(false);
  const [message, setMessage] = useState(''); const [tab, setTab] = useState<Tab>('sale'); const [sheet, setSheet] = useState<Sheet>(null);
  const searching = tab === 'sale' && sheet === null && searchKeyboard.active;
  const [base, setBase] = useState(productionBase); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [starting, setStarting] = useState(true);
  // โหมด "ใช้เครื่องนี้เป็นจอลูกค้า" (E3-B) — จำไว้ เปิดแอปใหม่ก็เป็นจอลูกค้าต่อ
  const [displayMode, setDisplayMode] = useState<boolean | null>(null);
  useEffect(() => { void AsyncStorage.getItem(DISPLAY_MODE_KEY).then(value => setDisplayMode(value === '1'), () => setDisplayMode(false)); }, []); const [advanced, setAdvanced] = useState(false);
  const [screen, setScreen] = useState('store-picker');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [search, setSearch] = useState(''); const [category, setCategory] = useState('all');
  const [product, setProduct] = useState<NativeProduct | null>(null); const [variantId, setVariant] = useState<string | null>(null); const [optionIds, setOptions] = useState<string[]>([]); const [note, setNote] = useState(''); const sheetScroll = useRef<ScrollView>(null);
  const productSheet = productSheetLayout(width, fontScale, (product?.groups.length ?? 0) + (product?.variants.length ? 1 : 0));
  const [sales,setSales] = useState<NativeSalesInput>({}); const salesRef=useRef<NativeSalesInput>({});
  const [customer,setCustomer] = useState<NativeCustomer|null>(null); const [quoted,setQuoted]=useState<ConfirmedSale|null>(null);
  const [receiptOrderId,setReceiptOrderId]=useState<string|null>(null);
  const [paidBill,setPaidBill]=useState<PaidBill|null>(null);
  const [receiptJobs,setReceiptJobs]=useState<ReceiptJob[]>([]);const [receiptPrints,setReceiptPrints]=useState<Record<string,ReceiptPrintState>>({});
  const printGuard=useRef(new PrintGuard());
  /** พิมพ์ใบเสร็จของบิลโดยไม่เปิดหน้าใบเสร็จ — กดซ้ำระหว่างพิมพ์ไม่นับ */
  function printReceipt(orderId:string){
    if(isDemo){setReceiptPrints(all=>({...all,[orderId]:{busy:false,ok:true,message:'โหมดสาธิต ไม่ส่งพิมพ์จริง'}}));return;}
    if(!printGuard.current.begin(orderId))return;
    setReceiptPrints(all=>({...all,[orderId]:PRINT_BUSY}));setReceiptJobs(queue=>[...queue,{id:Crypto.randomUUID(),orderId}]);
  }
  const [paidAt,setPaidAt]=useState<number|null>(null);
  const [paidTotal,setPaidTotal]=useState(0);
  const [displayOn,setDisplayOn]=useState(true);
  // แถบเพลงอยู่ในแถบหัวจอ (จอกว้าง) หรือแถวของตัวเองใต้หัวจอ (มือถือ) ไม่ทับหน้าขาย
  const [musicBar,setMusicBar]=useState(false);const [headerHeight,setHeaderHeight]=useState(0);const [contentTop,setContentTop]=useState(0);
  const [screenStatus,setScreenStatus]=useState<SecondScreenStatus>({ state: 'none' });
  const secondScreen=useRef<ReturnType<typeof startSecondScreen> | null>(null);
  const [displayConfig,setDisplayConfig]=useState<NativeCustomerDisplayConfig|null>(null);
  function changeSales(input:NativeSalesInput, selected?:NativeCustomer|null){
    let value=input;
    // การยืนยันรหัสสมาชิกผูกกับลูกค้าคนเดียว — เปลี่ยน/ล้างลูกค้า = ยกเลิกการยืนยันและแพ็กในบิล
    if(value.memberVerificationId&&(!memberRef.current||value.memberVerificationId!==memberRef.current.verificationId||value.customerId!==memberRef.current.customer.id))value={...value,memberVerificationId:null};
    salesRef.current=value;setSales(value);setQuoted(null);if(selected!==undefined)setCustomer(selected);
    if(!value.memberVerificationId){setMember(null);memberRef.current=null;const draft=cartRef.current;if(draft?.lines.some(line=>line.passId)&&!draft.parking&&!draft.resuming)void change(clearPasses(draft)).catch(()=>setMessage('ล้างแพ็กในบิลไม่สำเร็จ กรุณากดเลิกใช้แพ็กหรือลบรายการเอง'));}
  }
  useEffect(()=>{changeSales({},null);printGuard.current.reset();setReceiptJobs([]);setReceiptPrints({});setPaidBill(null)},[cart?.storeId,cart?.userId]);
  useEffect(()=>{if(cart && !cart.lines.length && !pending)changeSales({},null)},[cart?.lines.length,pending]);
  const [method, setMethod] = useState<NativeCheckoutInput['method']>('cash'); const [received, setReceived] = useState('');
  const [beamEnabled,setBeamEnabled]=useState(false);
  const [parity,setParity]=useState<NativeParityConfig|null>(null); const [ppQr,setPpQr]=useState<NativePromptPayQr|null>(null);
  const [member,setMember]=useState<NativeMemberVerification|null>(null); const memberRef=useRef<NativeMemberVerification|null>(null); memberRef.current=member;
  const attendanceLanding = useRef<'pending' | 'done'>('done');
  const [billingBlock, setBillingBlock] = useState<{ canManage: boolean } | null>(null);
  // หน้าขายต้องเปิดกะเงินสดก่อน (เหมือน forceOpenPrompt ของเว็บ) — ตรวจใหม่ทุกครั้งที่เปิดแท็บขาย
  const [cashGate, setCashGate] = useState<CashGate>('unknown'); const cashGateLoad = useRef(0);
  const [tableTarget,setTableTarget]=useState<{id:string;label:string}|null>(null); const tableOp=useRef<{key:string;id:string}|null>(null);
  const [stationJobs,setStationJobs]=useState<Array<NativeStationTickets&{id:string}>>([]);
  const navTabs = tabs.filter(([id]) => ['sale', 'orders', 'more'].includes(id) || (id === 'delivery' && FEATURES.delivery) || (id === 'tables' && !!parity?.tables) || (id === 'online' && !!parity?.online) || (id === 'rider' && !!parity?.rider && !parity?.online));
  // จุดแดงคำขอรออนุมัติ (เจ้าของ/ผู้จัดการ) — ถามเฉพาะตอนแอปเปิดอยู่ โหลดไม่ได้ = คงเลขเดิม ไม่รบกวนการขาย
  const [pendingApprovals, setPendingApprovals] = useState(0);
  useEffect(() => {
    setPendingApprovals(0);
    if (!parity?.approvals || isDemo || !session || !boot?.store) return;
    let active = true; const storeId = boot.store.id;
    const check = () => { if (AppState.currentState === 'active') api<{ pending: number }>(session, storeId, 'approvals-count').then(result => { if (active) setPendingApprovals(result.pending); }).catch(() => undefined); };
    check();
    const timer = setInterval(check, APPROVALS_POLL_MS); const subscription = AppState.addEventListener('change', check);
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [parity?.approvals, session?.base, session?.userId, boot?.store?.id, isDemo]);
  // สต็อก: จุดแดงรายวันที่ยังไม่นับ + แถบของใกล้หมด — โหลดไม่ได้ = คงเลขเดิม ไม่รบกวนการขาย
  const [stockBadge, setStockBadge] = useState<NativeStockBadge>(EMPTY_STOCK_BADGE); const checkStock = useRef<() => void>(() => undefined);
  useEffect(() => {
    setStockBadge(EMPTY_STOCK_BADGE); checkStock.current = () => undefined;
    if (!parity?.stock || isDemo || !session || !boot?.store) return;
    let active = true; const storeId = boot.store.id;
    const check = () => { if (AppState.currentState === 'active') api<NativeStockBadge>(session, storeId, 'stock-badge').then(result => { if (active) setStockBadge(result); }).catch(() => undefined); };
    checkStock.current = check; check();
    const timer = setInterval(check, STOCK_POLL_MS); const subscription = AppState.addEventListener('change', check);
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [parity?.stock, session?.base, session?.userId, boot?.store?.id, isDemo]);
  // งานหน้าร้าน: เช็กลิสต์ของตัวเองที่ยังไม่ส่ง
  const [opsDue, setOpsDue] = useState(0); const checkOps = useRef<() => void>(() => undefined);
  useEffect(() => {
    setOpsDue(0); checkOps.current = () => undefined;
    if (!parity?.ops || isDemo || !session || !boot?.store) return;
    let active = true; const storeId = boot.store.id;
    const check = () => { if (AppState.currentState === 'active') api<NativeOpsBadge>(session, storeId, 'ops-badge').then(result => { if (active) setOpsDue(result.due); }).catch(() => undefined); };
    checkOps.current = check; check();
    const timer = setInterval(check, OPS_BADGE_POLL_MS); const subscription = AppState.addEventListener('change', check);
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [parity?.ops, session?.base, session?.userId, boot?.store?.id, isDemo]);
  const moreCount = pendingApprovals + stockTodo(stockBadge) + opsDue;
  // แท็บใน 'เพิ่มเติม' ที่ไม่ได้อยู่บนแถบหลัก → ไฮไลต์ปุ่มเพิ่มเติมแทน
  const moreActive = MORE_TABS.includes(tab) && !navTabs.some(([id]) => id === tab);
  const [orders, setOrders] = useState<NativeOrder[]>([]); const [delivery, setDelivery] = useState<NativeDeliveryOrder[]>([]); const [nextPage, setNextPage] = useState<number | null>(null);
  const [utterance, setUtterance] = useState(''); const [proposal, setProposal] = useState<{ storeId: string; revision: number; lines: NativeLine[] } | null>(null);
  const writes = useRef(createWriteQueue());
  const demoWorkflow = useRef(createDemoWorkflow());
  const workflowLocked = workflowBlocked(cart);
  const total = pending?.input.expectedTotalSatang ?? (cart && quoted?.fingerprint===salesFingerprint(cart,sales) ? quoted.quote.totalSatang : cart ? localTotalSatang(cart) : 0);
  // ยอดสรุปท้ายบิลแบบเว็บ (ยอดรวม/ส่วนลด/คูปอง/สุทธิ) — ใช้ผลตรวจยอดเมื่อยังตรงกับบิล
  const freshQuote = cart && quoted?.fingerprint===salesFingerprint(cart,sales) ? quoted.quote : null;
  // ปุ่มแอปเดลิเวอรี: ค่า GP คิดตามยอดปัจจุบันเสมอ (แก้จำนวนสินค้าแล้วยอดตามทันที)
  const gpApp = parity?.deliveryApps?.find(app => app.id === sales.deliveryAppId) ?? null;
  const localSubtotal = cart ? localTotalSatang(cart) : 0;
  const summary = billSummary(localSubtotal, gpApp ? { ...sales, manualDiscountSatang: gpSatang(localSubtotal, gpApp.gpPercent) } : sales, freshQuote);
  const discountLabel = gpApp ? `GP ${gpApp.name}` : undefined;
  // จอลูกค้าเห็นยอดเดียวกับจอพนักงานทันทีที่กดส่วนลด ไม่ต้องรอตรวจยอดตอนรับชำระ
  const displayTotal = pending ? total : summary.totalSatang;
  function toggleDeliveryApp(app: NativeDeliveryApp) {
    const { couponCode, ...rest } = salesRef.current;
    if (rest.deliveryAppId === app.id) { changeSales({ ...salesRef.current, deliveryAppId: null }); return; }
    changeSales({ ...rest, manualDiscountSatang: 0, deliveryAppId: app.id });
    if (couponCode) setMessage(`เอาคูปอง ${couponCode} ออกแล้ว — บิลแอปเดลิเวอรีใช้คูปองร่วมไม่ได้`);
  }
  // แผงส่วนลดเปิดจากหน้ารับชำระ → ใช้แล้วตรวจยอดใหม่และกลับไปหน้ารับชำระ
  const discountFrom=useRef<'cart'|'payment'>('cart');
  function openDiscount(from:'cart'|'payment'){discountFrom.current=from;setSheet('discount');}
  function applyDiscount(amountSatang:number){
    changeSales({...salesRef.current,manualDiscountSatang:amountSatang,deliveryAppId:null});
    if(discountFrom.current==='payment')void run(openPayment);else setSheet(null);
  }
  // หน้าลูกค้า/คูปองเปิดจากบิลหรือหน้ารับชำระ → ยืนยันแล้วกลับไปที่เดิม
  const salesFrom=useRef<'cart'|'payment'>('cart');
  function openSales(from:'cart'|'payment'){salesFrom.current=from;setSheet('sales');}
  function confirmSales(){if(salesFrom.current==='payment')void run(openPayment);else setSheet(null);}
  const beamScope=useRef({pending,session,storeId:boot?.store?.id,userId:boot?.userId,operationId:pending?.operationId});
  beamScope.current={pending,session,storeId:boot?.store?.id,userId:boot?.userId,operationId:pending?.operationId};
  const automaticBeam=!!session && boot?.store?.id===cart?.storeId && boot?.userId===cart?.userId && screen!=='store-picker' && canAutoCheckBeam(pending,isDemo);
  const autoCheck=useRef<()=>Promise<void|boolean>>(async()=>{});
  autoCheck.current=async()=>{
    if(!automaticBeam || !canAutoCheckBeam(pending,isDemo))return false;
    if(busyRef.current)return;
    // ถามสถานะโดยไม่ล็อกหน้าจอ (ถามถี่ขึ้น ปุ่มต้องไม่กะพริบ) — ล็อกเฉพาะตอนสถานะเปลี่ยนและต้องปิดบิล
    const scope=beamScope.current;const current=pending!;let locked=false;
    try{
      const {qr}=await workflowRequest<{qr:NativeBeamQr}>('beam-status',{operationId:current.operationId,gatewayPaymentId:current.input.gatewayPaymentId,expectedTotalSatang:current.input.expectedTotalSatang});
      const now=beamScope.current;
      if(busyRef.current||now.pending!==scope.pending||now.session!==scope.session||now.storeId!==scope.storeId||now.userId!==scope.userId)return;
      if(qr.status===current.beam?.status)return;
      locked=true;busyRef.current=true;setBusy(true);
      const next=advanceBeam(current,qr);await change(cart!,next);if(qr.status==='PAID')await checkout(next);
    }catch(error){if(isBillingInactive(error)){setBillingBlock({canManage:!!error.canManageBilling});setMessage('');throw error;}setMessage(`${error instanceof Error?error.message:'ตรวจ Beam ไม่สำเร็จ'} · รายการเดิมยังถูกล็อกไว้ กรุณาตรวจผลก่อนเริ่มบิลใหม่`);throw error;}
    finally{if(locked){busyRef.current=false;setBusy(false);}}
  };
  useEffect(()=>{
    if(!automaticBeam)return;
    const polling=createBeamPolling(()=>autoCheck.current(),AppState.currentState==='active');
    const subscription=AppState.addEventListener('change',state=>polling.setActive(state==='active'));
    return ()=>{polling.stop();subscription.remove();};
  },[automaticBeam,pending?.operationId,pending?.input.gatewayPaymentId,session?.base,boot?.store?.id,boot?.userId]);
  async function openPayment(released=false){
    const draft=cartRef.current; if(!draft?.lines.length||(pending&&!released)||workflowBlocked(draft))throw new Error('ตรวจบิลเดิมก่อนรับชำระ');
    const selection={...salesRef.current}; const fingerprint=salesFingerprint(draft,selection);
    const lines=checkoutLines(draft.lines);
    let quote:NativeSaleQuote;
    if(isDemo){const subtotal=totalSatang(draft),manual=selection.manualDiscountSatang??0;if(manual>subtotal)throw new Error('ส่วนลดเกินยอดบิล');if(selection.couponCode&&selection.couponCode.toUpperCase()!=='DEMO10')throw new Error('โหมดสาธิตใช้คูปอง DEMO10');const coupon=selection.couponCode?Math.round((subtotal-manual)*.1):0;quote={subtotalSatang:subtotal,manualDiscountSatang:manual,couponDiscountSatang:coupon,totalSatang:subtotal-manual-coupon,couponCode:selection.couponCode?'DEMO10':null}}
    else {const result=await workflowRequest<{quote:NativeSaleQuote}>('quote',{lines,...selection});quote=result.quote;}
    const snapshot={fingerprint,quote};confirmedSale(cartRef.current!,salesRef.current,snapshot);setQuoted(snapshot);setReceived((quote.totalSatang/100).toFixed(2));setSheet('payment');
    setMethod('cash');setBeamEnabled(false);setPpQr(null);
    if(isDemo)setBeamEnabled(true);
    else {try{const config=await workflowRequest<{enabled:boolean}>('beam-config');setBeamEnabled(config.enabled);}catch{setMessage('ตรวจการตั้งค่า QR ไม่สำเร็จ · รับเงินสดได้ตามปกติ');}}
  }
  // ใช้เอง: บิลเดิมใช้รหัสเดิม กดซ้ำหลังเน็ตหลุดจึงไม่ตัดวัตถุดิบสองรอบ
  const ownUseRequest = useRef<{ key: string; id: string } | null>(null);
  function ownUseId(draft: Draft) { const key = ownUseKey(draft); if (ownUseRequest.current?.key !== key) ownUseRequest.current = { key, id: Crypto.randomUUID() }; return ownUseRequest.current.id; }
  async function finishOwnUse(text: string) { const draft = cartRef.current; if (draft) await change(emptyDraft(draft.storeId, draft.userId), null); ownUseRequest.current = null; setSheet(null); setMessage(text); checkStock.current(); }
  const keyFor = (draft: Draft) => `storeos.native.bill.v1.${draft.userId}.${draft.storeId}`;
  async function run(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) {
      // แพ็กเกจหมด: แสดงแถบแดงแทนข้อความ error ทั่วไป (เซิร์ฟเวอร์บอกด้วยว่ายังไม่ได้สร้างออเดอร์)
      if (isBillingInactive(error)) { setBillingBlock({ canManage: !!error.canManageBilling }); setMessage(''); }
      else setMessage(error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ');
    }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function persist(draft: Draft, operation: Pending | null) {
    await writes.current.write(() => AsyncStorage.setItem(keyFor(draft), JSON.stringify({ draft, pending: operation })));
  }
  async function change(draft: Draft, operation: Pending | null = pending) {
    await persist(draft, operation); cartRef.current = draft; setCart(draft); setPending(operation);
  }

  // บิลที่เปลี่ยนวิธีชำระจาก Beam แล้ว: ตรวจแบบจำกัดครั้งว่าลูกค้าจ่าย QR เดิมทีหลังไหม
  const watchLateBeam = useLateBeam({ storeId: boot?.store?.id ?? null, userId: boot?.userId ?? null, request: workflowRequest, enabled: !isDemo && !!session });
  // Push แจ้งเตือน: ลงทะเบียนเมื่อเข้าร้านจริง (ไม่ใช่โหมดสาธิต) · เปลี่ยนร้าน = ผูกสาขาใหม่
  const pushStoreId = !isDemo && session ? boot?.store?.id ?? null : null;
  useEffect(() => {
    if (!session || !pushStoreId) return;
    let stop: (() => void) | null = null; let cancelled = false;
    void startPush(token => api(session, pushStoreId, 'push-register', { token, platform: PUSH_PLATFORM }))
      .then(unsubscribe => { if (cancelled) unsubscribe(); else stop = unsubscribe; })
      .catch(() => undefined);
    return () => { cancelled = true; stop?.(); };
  }, [session, pushStoreId]);
  async function leavePush() {
    const storeId = boot?.store?.id ?? cart?.storeId ?? null;
    if (!session || isDemo) return;
    await stopPush(storeId ? token => api(session, storeId, 'push-unregister', { token, platform: PUSH_PLATFORM }) : null).catch(() => undefined);
  }

  async function workflowRequest<T>(operation: string, body?: unknown): Promise<T> {
    if (isDemo) return demoWorkflow.current<T>(operation, body);
    if (!session || !boot?.store) throw new Error('กรุณาเข้าสู่ระบบและเลือกร้าน');
    return api<T>(session, boot.store.id, operation, body);
  }
  /** ปฏิเสธแน่นอน (notCreated) = ปลดล็อกหน้าขายให้เลย · เน็ตหลุด/ไม่ทราบผล = ล็อกไว้ให้ตรวจคำขอเดิม */
  async function releaseRefused(intent: Draft, error: unknown): Promise<never> {
    if (error instanceof ApiError && error.notCreated) await change(releaseWorkflow(intent), null);
    throw error;
  }
  async function parkBill(label: string) {
    const draft = cartRef.current;
    if (!draft || pending) throw new Error('ตรวจบิลที่รอชำระก่อนพักบิล');
    if(salesRef.current.customerId||salesRef.current.couponCode||salesRef.current.manualDiscountSatang||salesRef.current.deliveryAppId||draft.lines.some(line=>line.passId))throw new Error('ลูกค้า ส่วนลด และแพ็กยังไม่รองรับบิลพัก กรุณาล้างในเครื่องมือบิลก่อนพัก');
    const intent = draft.parking ? draft : startParking(draft, label, Crypto.randomUUID(), !!pending);
    if (!draft.parking) await change(intent, null);
    const result = await workflowRequest<{ ticket: { id: string } }>('ticket-save', { id: intent.parking!.id, label: intent.parking!.label, lines: intent.lines, expectedTotalSatang: totalSatang(intent) }).catch(error => releaseRefused(intent, error));
    await change(finishParking(intent, result.ticket.id), null);
    setMessage('พักบิลแล้ว รายการเก็บบนระบบหลังบ้าน · พร้อมเริ่มบิลใหม่');
  }
  async function resumeBill(ticket?: { id: string; updatedAt: string }) {
    const draft = cartRef.current;
    if (!draft || pending) throw new Error('ตรวจบิลที่รอชำระก่อนเรียกบิลกลับ');
    if (!draft.resuming && !ticket) throw new Error('กรุณาเลือกบิลพัก');
    const intent = draft.resuming ? draft : startResuming(draft, ticket!, Crypto.randomUUID(), !!pending);
    if (!draft.resuming) await change(intent, null);
    // คำขอที่ค้างมาจากรุ่นเก่ามีฟิลด์เกิน ส่งเฉพาะที่เซิร์ฟเวอร์ใช้
    const { id, updatedAt, claimId } = intent.resuming!;
    const result = await workflowRequest<NativeTicketResume>('ticket-resume', { id, updatedAt, claimId }).catch(error => releaseRefused(intent, error));
    const resumed = finishResuming(intent, result);
    await change(resumed, null);
    setMessage(result.previousTotalSatang === undefined ? 'เรียกบิลกลับแล้ว เปิดหน้าขายเพื่อตรวจรายการและรับชำระ' : `เรียกบิลกลับแล้ว · ราคาสินค้าเปลี่ยนหลังพักบิล ยอดเดิม ${money(result.previousTotalSatang)} ยอดใหม่ ${money(totalSatang(resumed))} กรุณาแจ้งลูกค้าก่อนรับชำระ`);
  }

  async function abandonClaimedBill() {
    if(isBeamPending(pending))throw new Error('มีรายการ Beam ค้าง กรุณาตรวจรายการเดิมก่อนยุติบิล');
    const draft = cartRef.current;
    if (!draft?.checkoutOperationId) throw new Error('ไม่พบบิลที่เรียกกลับ');
    if (!isDemo) {
      const result = await workflowRequest<{ outcome: string; orderId?: string }>('cancel-operation', { operationId: draft.checkoutOperationId });
      if (result.outcome !== 'not_created') throw new Error(`มีบิล ${result.orderId ?? ''} แล้ว กรุณาจัดการบิลเดิมใน StoreOS`);
    }
    await change(emptyDraft(draft.storeId, draft.userId), null);
    setMessage('ยุติคำขอที่ยังไม่สร้างออเดอร์แล้ว ไม่มีการยกเลิกบิลที่รับชำระ');
  }
  async function enter(data: NativeBootstrap, demoMode: boolean) {
    if (!data.store) { setBoot(data); setScreen(initialEntryScreen(false)); return; }
    const initial = emptyDraft(data.store.id, data.userId);
    const savedFavorites = await AsyncStorage.getItem(`storeos.favorites.${data.userId}.${data.store.id}`);
    try { const parsed: unknown = JSON.parse(savedFavorites ?? '[]'); setFavorites(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []); } catch { setFavorites([]); }
    const raw = await AsyncStorage.getItem(keyFor(initial));
    let restored = initial; let operation: Pending | null = null;
    if (raw) {
      try { const saved = JSON.parse(raw); const recovered = restoreDraft(JSON.stringify(saved.draft), data.store.id, data.userId); if (!recovered) throw new Error(); restored = recovered; operation = saved.pending ?? null; if (operation?.input?.method==='beam')operation=restoreBeamPending(operation);else if (operation && (!operation.operationId || !operation.input || !['sending', 'unknown', 'partial'].includes(operation.state))) throw new Error(); }
      catch { throw new Error('ข้อมูลบิลที่เก็บไว้ไม่สมบูรณ์ กรุณาตรวจสอบก่อนเริ่มบิลใหม่'); }
    }
    cartRef.current = restored; setCart(restored); setPending(operation); setPaidAt(null); setBoot(data); setDemo(demoMode); setOrders([]); setDelivery(demoMode ? demoDelivery : []); setNextPage(null); setTab('sale'); setTableTarget(null); setStationJobs([]); setParity(null); setBillingBlock(null); setCashGate('unknown'); cashGateLoad.current++; attendanceLanding.current = 'pending'; setScreen(initialEntryScreen(true));
  }
  async function restoreSession() { await run(async () => { const saved = await savedSession(); if (!saved) return; setSession(saved); setBase(saved.base); await enter(await api<NativeBootstrap>(saved, null, 'bootstrap'), false); }); setStarting(false); }
  useEffect(() => { void restoreSession(); }, []);
  useEffect(() => { if (!starting) onReady(); }, [starting]);
  useEffect(() => { void AsyncStorage.getItem(TILE_SIZE_KEY).then(raw => setTileSize(parseTileSize(raw))).catch(() => undefined); }, []);
  // สวิตช์ฟีเจอร์ของร้านนี้ (คิดที่เซิร์ฟเวอร์จากแพ็กเกจ/สิทธิ์/ตั้งค่า) — โหลดไม่ได้ = ซ่อนฟีเจอร์ใหม่ ขายได้ตามเดิม
  useEffect(() => {
    let active = true; setParity(null);
    if (isDemo || !session || !boot?.store) return;
    api<NativeParityConfig>(session, boot.store.id, 'parity-config').then(config => {
      if (!active) return; setParity(config); setBillingBlock(null);
      // บิลค้างที่เลือกแอปซึ่งร้านเอาออกแล้ว: ล้างค่า GP ให้ ไม่งั้นไม่มีปุ่มให้กดยกเลิก
      const appId = salesRef.current.deliveryAppId;
      if (appId && !config.deliveryApps?.some(app => app.id === appId)) changeSales({ ...salesRef.current, deliveryAppId: null });
      // พนักงานหน้างาน: เข้าร้านแล้วเปิดหน้าลงเวลาก่อน (เหมือนหน้าแรกของเว็บ) — ครั้งเดียวต่อการเข้าร้าน และไม่ทับบิลที่ค้างอยู่
      if (attendanceLanding.current !== 'pending') return; attendanceLanding.current = 'done';
      if (config.attendanceHome && config.attendance && !cartRef.current?.lines.length) openWork('attendance');
    }).catch(error => { if (active && isBillingInactive(error)) setBillingBlock({ canManage: !!error.canManageBilling }); });
    return () => { active = false; };
  }, [session?.base, session?.userId, boot?.store?.id, boot?.userId, isDemo]);
  async function checkCashGate() {
    const generation = ++cashGateLoad.current;
    if (isDemo || !session || !boot?.store) { setCashGate('unknown'); return; }
    try {
      const result = await api<{ session: unknown; canRecord: boolean }>(session, boot.store.id, 'cash-session');
      if (generation === cashGateLoad.current) setCashGate(cashGateFrom(result));
    } catch (error) {
      // โหลดไม่ได้ = ไม่ขวางการขาย (เซิร์ฟเวอร์ยังปฏิเสธรับเงินสดถ้าไม่มีกะ) แต่แพ็กเกจหมดต้องขึ้นแถบแดง
      if (generation !== cashGateLoad.current) return;
      setCashGate('unknown'); if (isBillingInactive(error)) setBillingBlock({ canManage: !!error.canManageBilling });
    }
  }
  useEffect(() => { if (tab === 'sale' && screen === 'sale') void checkCashGate(); else cashGateLoad.current++; }, [tab, screen, session?.base, session?.userId, boot?.store?.id, boot?.userId, isDemo]);
  // ชวนอัปเดตแอป: ครั้งแรกของวันที่เข้าร้าน/กลับมาเปิดแอป (iPad หน้าร้านมักเปิดค้างข้ามวัน) — ต่ำกว่า minBuild เตือนทุกครั้ง
  useEffect(() => {
    const { installed, info } = platformUpdate(Platform.OS, parity, Constants.platform, Constants.expoConfig); if (!info) return;
    let showing = false;
    const check = async () => {
      if (showing) return;
      const today = localDay(); const last = await AsyncStorage.getItem(APP_UPDATE_PROMPT_KEY).catch(() => null);
      const prompt = updatePrompt(installed, info, last, today); if (!prompt || showing) return;
      showing = true; if (!prompt.required) await AsyncStorage.setItem(APP_UPDATE_PROMPT_KEY, today).catch(() => undefined);
      const open = () => { showing = false; void Linking.openURL(prompt.url).catch(() => undefined); };
      Alert.alert(prompt.title, prompt.body, prompt.required ? [{ text: 'อัปเดตตอนนี้', onPress: open }] : [{ text: 'ไว้ทีหลัง', style: 'cancel', onPress: () => { showing = false; } }, { text: 'อัปเดต', onPress: open }]);
    };
    void check();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => subscription.remove();
  }, [parity?.appUpdate?.latestBuild, parity?.appUpdate?.minBuild, parity?.appUpdate?.url, parity?.appUpdateAndroid?.latestBuild, parity?.appUpdateAndroid?.minBuild, parity?.appUpdateAndroid?.url]);
  // Android: ปุ่มย้อนกลับไม่ปิดแอปกลางหน้าขาย (iOS ไม่มีปุ่มนี้ — listener ไม่ถูกเรียก)
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const action = backAction<Tab>({ screen, tab, searching, homeTab: homeTabFor(parity, isDemo), busy: busyRef.current });
      if (action.kind === 'exit') return false;
      if (action.kind === 'search') finishSearch();
      else if (action.kind === 'home') { finishSearch(); setSheet(null); setScreen('home'); }
      else if (action.tab !== tab) openWork(action.tab);
      return true;
    });
    return () => subscription.remove();
  }, [screen, tab, searching, parity?.attendanceHome, parity?.attendance, isDemo]);
  function cycleTileSize() { const next = nextTileSize(tileSize); setTileSize(next); void AsyncStorage.setItem(TILE_SIZE_KEY, next).catch(() => undefined); }
  async function chooseStore() { await writes.current.idle(); if (isDemo) { setScreen('home'); return; } if (!session) return; const data = await api<NativeBootstrap>(session, null, 'bootstrap'); setBoot(data); setScreen('store-picker'); setSheet(null); }
  function openWork(id: Tab) { finishSearch(); setTab(id); setScreen(id); setSheet(null); }
  async function refresh(page = 0) {
    if (isDemo) { setMessage('กำลังแสดงข้อมูลสาธิต ไม่เชื่อม JDC จริง'); return; }
    if (!session || !boot?.store) return;
    if (tab === 'delivery') { const result = await api<{ orders: NativeDeliveryOrder[]; nextPage: number | null }>(session, boot.store.id, `delivery?page=${page}`); setDelivery(previous => page === 0 ? result.orders : [...previous.filter(p => !result.orders.some(n => n.id === p.id)), ...result.orders]); setNextPage(result.nextPage); }
    if (tab === 'orders') { const result = await api<{ orders: NativeOrder[] }>(session, boot.store.id, 'orders'); setOrders(result.orders); }
  }
  function openProduct(value: NativeProduct) {
    if (busyRef.current || pending || !cart || !boot?.permissions.sell || !value.available) return;
    const line = quickSaleLine(value);
    if (line) { void run(() => change(addLine(cartRef.current ?? cart, line))); return; }
    finishSearch(); setProduct(value); setVariant(null); setOptions([]); setNote(''); setSheet('product');
  }
  function toggleFavorite(id: string) {
    if (!cart || busyRef.current) return;
    void run(async () => {
      const next = favorites.includes(id) ? favorites.filter(value => value !== id) : [...favorites, id];
      await writes.current.write(() => AsyncStorage.setItem(`storeos.favorites.${cart.userId}.${cart.storeId}`, JSON.stringify(next)));
      setFavorites(next);
    });
  }
  const visibleProducts = boot?.products.filter(p => (category === 'all' || (category === 'favorites' ? favorites.includes(p.id) : p.categoryId === category)) && p.name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  async function addProduct() {
    if (!product || !cart || pending || !boot?.permissions.sell) return;
    if (product.variants.length && !variantId) throw new Error('กรุณาเลือกขนาดหรือรูปแบบ');
    for (const group of product.groups) { const count = group.options.filter(o => optionIds.includes(o.id)).length; if (count < group.min || count > group.max) throw new Error(`กรุณาเลือก ${group.name} จำนวน ${group.min}–${group.max}`); }
    const variant = product.variants.find(v => v.id === variantId); const options = product.groups.flatMap(g => g.options).filter(o => optionIds.includes(o.id));
    const line: NativeLine = { key: JSON.stringify([product.id, variantId, [...optionIds].sort(), note.trim()]), productId: product.id, name: product.name, quantity: 1, unitSatang: product.priceSatang + (variant?.priceSatang ?? 0) + options.reduce((sum, o) => sum + o.priceSatang, 0), variantId, optionIds, note: note.trim(), choiceLabel: [variant?.name, ...options.map(o => o.name)].filter(Boolean).join(' · ') };
    await change(addLine(cart, line)); setSheet(null);
  }
  async function beamPrepare(input:NativeCheckoutInput):Promise<NativeBeamQr>{
    if(isDemo)return {gatewayPaymentId:input.operationId,totalSatang:input.expectedTotalSatang,status:'PENDING',imageUri:null,expiresAt:null};
    const {method:_,receivedSatang:__,gatewayPaymentId:___,...payload}=input;
    return (await workflowRequest<{qr:NativeBeamQr}>('beam-prepare',payload)).qr;
  }
  async function beginBeam(){
    if(!cart||pending||workflowBlocked(cart)||!beamEnabled)throw new Error('ตรวจบิลเดิมก่อนสร้าง QR');
    confirmedSale(cart,sales,quoted);
    const input:NativeCheckoutInput={operationId:cart.checkoutOperationId??Crypto.randomUUID(),expectedTotalSatang:total,method:'beam',receivedSatang:total,...sales,lines:checkoutLines(cart.lines)};
    const next=await startBeam(input,p=>change(cart,p),beamPrepare);await change(cart,next);
    if(next.beam?.status==='PAID')await checkout(next);
  }
  async function checkBeam(){
    if(!cart||!pending||!isBeamPending(pending))return;
    // Once checkout may have created an order, reconcile that same order rather than creating another charge.
    if(pending.orderId||['sending','unknown','partial'].includes(pending.state)&&pending.input.gatewayPaymentId){await checkout(pending);return;}
    const qr=isDemo?{...pending.beam!,gatewayPaymentId:pending.input.operationId,totalSatang:pending.input.expectedTotalSatang,status:'PAID' as const,imageUri:null,expiresAt:null}:pending.input.gatewayPaymentId?(await workflowRequest<{qr:NativeBeamQr}>('beam-status',{operationId:pending.operationId,gatewayPaymentId:pending.input.gatewayPaymentId,expectedTotalSatang:pending.input.expectedTotalSatang})).qr:await beamPrepare(pending.input);
    // จ่ายหลัง QR หมดอายุ แต่บิลนี้ยังรอเงินอยู่ → ใช้เงินก้อนนั้นปิดบิลเดิม
    if(qr.status==='LATE_PAID'&&!isDemo){await changeBeamMethod();return;}
    const next=advanceBeam(pending,qr);await change(cart,next);
    if(qr.status==='PAID')await checkout(next);else setMessage('ยังไม่ยืนยันรับเงิน · ตรวจรายการ Beam เดิมต่อ');
  }
  /** QR ยังใช้ได้อยู่ต้องถามก่อน · ระหว่างหน้าต่างถามเปิดอยู่ ระบบอาจปิดบิลไปแล้ว จึงเทียบรายการล่าสุดก่อนทำ */
  function askChangeBeamMethod(){
    const asked=pending;if(!asked)return;
    if(!asked.beam||!canAutoCheckBeam(asked,isDemo)){void run(changeBeamMethod);return;}
    Alert.alert('เปลี่ยนวิธีชำระเงิน?','ถ้าลูกค้ากำลังสแกนหรือโอนอยู่ ให้รอผลก่อน\nระบบจะถาม Beam อีกครั้ง ถ้าเงินเข้าแล้วจะปิดบิลนี้ให้เลย ถ้ายังไม่เข้าจึงเลือกวิธีใหม่ได้ และห้ามให้ลูกค้าสแกน QR เดิมอีก',[{text:'รอลูกค้าจ่ายต่อ',style:'cancel'},{text:'เปลี่ยนวิธีชำระ',onPress:()=>{if(beamScope.current.operationId===asked.operationId&&canChangeBeamMethod(beamScope.current.pending))void run(()=>changeMethodRef.current());}}]);
  }
  /** เซิร์ฟเวอร์ถาม Beam และปิดรายการเดิมก่อน จึงเลือกวิธีชำระใหม่ได้ (เงินเข้าแล้ว = ปิดบิลเดิมแทน) */
  async function changeBeamMethod(){
    if(!cart||!pending||!isBeamPending(pending))return;
    if(!isDemo){
      const result=await workflowRequest<{released:true}|{released:false;qr:NativeBeamQr}>('beam-cancel',{operationId:pending.operationId,expectedTotalSatang:pending.input.expectedTotalSatang});
      if(!result.released){const next=advanceBeam(pending,result.qr);await change(cart,next);if(result.qr.status==='PAID'){await checkout(next);return;}throw new Error('Beam มีเงินเข้าหรือต้องตรวจก่อน ห้ามรับเงินทางอื่นซ้ำ · ตรวจรายการใน StoreOS');}
    }
    if(!isDemo)await watchLateBeam({storeId:cart.storeId,userId:cart.userId,operationId:pending.operationId,totalSatang:pending.input.expectedTotalSatang,expiresAt:pending.beam?.expiresAt}).catch(()=>undefined);
    await change(cart,null);await openPayment(true);
  }
  const changeMethodRef=useRef(changeBeamMethod);useEffect(()=>{changeMethodRef.current=changeBeamMethod;});
  async function checkout(paidBeam?:Pending) {
    if(isBeamPending(pending)&&!paidBeam){await checkBeam();return;}
    const existing=paidBeam??pending;
    if (workflowBlocked(cart)) throw new Error('ตรวจผลบิลพักหรือเรียกบิลกลับก่อนรับชำระ');
    if (!cart || !cart.lines.length) return;
    if(!existing)confirmedSale(cart,sales,quoted);
    if (!existing && !/^\d+(\.\d{1,2})?$/.test(received)) throw new Error('กรุณาระบุเงินรับเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง');
    const receivedSatang = Math.round(Number(received) * 100);
    const riderRounding = !existing && method === 'cash' && sales.deliveryAppId ? cashRoundingSatang(receivedSatang, total) : 0;
    if (!existing && method === 'cash' && receivedSatang < total && !riderRounding) throw new Error('เงินรับยังไม่ครบ');
    if (!existing && method === 'qr_promptpay' && (!ppQr || ppQr.totalSatang !== total)) throw new Error('ยอด QR ไม่ตรงกับยอดบิล กรุณาสร้าง QR ใหม่');
    if (isDemo) { const order: NativeOrder = { id: Crypto.randomUUID(), number: `DEMO-${orders.length + 1}`, status: 'paid', totalSatang: total, createdAt: new Date().toISOString(), lines: cart.lines }; await change(emptyDraft(cart.storeId, cart.userId), null); setOrders([order, ...orders]); setPaidBill({orderId:order.id,number:order.number,totalSatang:total,changeSatang:method==='cash'?(riderRounding?0:receivedSatang-total):null}); setSheet('paid'); setPaidAt(Date.now()); setPaidTotal(total); setMessage('จบบิลสาธิตแล้ว ไม่มีการรับเงินหรือบันทึกยอดจริง'); return; }
    if (!session || !boot?.store) throw new Error('กรุณาเข้าสู่ระบบ');
    const input: NativeCheckoutInput = existing?.input ?? { operationId: cart.checkoutOperationId ?? Crypto.randomUUID(), expectedTotalSatang: total, method, receivedSatang, ...sales, lines: checkoutLines(cart.lines) };
    const operation: Pending = { ...existing, operationId: input.operationId, input, state: 'sending' };
    await change(cart, operation);
    try {
      const result = await api<NativeCheckoutResult>(session, cart.storeId, 'checkout', input);
      if (result.error) { await change(cart, { ...operation, state: result.orderId ? 'partial' : 'unknown', orderId: result.orderId }); throw new Error(`${result.error} · ตรวจบิลบน StoreOS ก่อนดำเนินการต่อ`); }
      if (!result.orderId && !result.order?.id) throw new Error('ไม่พบเลขออเดอร์ที่ยืนยันแล้ว');
      if (result.outcome === 'closed') {
        await change(emptyDraft(cart.storeId, cart.userId), null); setSheet(null);
        setMessage(`บิลเดิมปิดแล้ว: ${result.closedStatus === 'refunded' ? 'คืนเงิน' : result.closedStatus === 'voided' ? 'ยกเลิกบิล' : 'ยกเลิกออเดอร์'} · พร้อมเริ่มบิลใหม่ ไม่มีการรับชำระเพิ่ม`);
        return;
      }
      if (result.order) setOrders([result.order, ...orders]);
      await change(emptyDraft(cart.storeId, cart.userId), null); markAutoPrint(result.order?.id??result.orderId!,isDemo);setPaidBill({orderId:result.order?.id??result.orderId!,number:result.order?.number??result.orderId!,totalSatang:input.expectedTotalSatang,changeSatang:input.method==='cash'?(input.deliveryAppId&&cashRoundingSatang(input.receivedSatang,input.expectedTotalSatang)?0:input.receivedSatang-input.expectedTotalSatang):null});setSheet('paid');setPaidAt(Date.now());setPaidTotal(input.expectedTotalSatang);setMessage('');setPpQr(null);
      void printKitchen(result.order?.id??result.orderId!);
    } catch (error) { if (input.method!=='beam' && error instanceof ApiError && canReleaseRejectedCheckout(!!existing, error.notCreated)) await change(cart, null); setSheet(null); throw error; }
  }
  /** ร้านโหมดพิมพ์ตรง: เครื่องนี้พิมพ์ตั๋วครัวของบิลที่ตัวเองสร้าง (จองที่เซิร์ฟเวอร์ก่อน ไม่ออกซ้ำกับจออื่น) */
  async function printKitchen(orderId: string) {
    if (isDemo || !parity?.stationTickets || Platform.OS === 'web' || !FEATURES.lanPrinter) return;
    try {
      const job = await workflowRequest<NativeStationTickets>('kitchen-tickets', { orderId });
      if (job.mode !== 'direct') return;
      if (!job.tickets.length) { if (job.unrouted) setMessage(previous => `${previous ? `${previous} · ` : ''}${job.unrouted} ชิ้นไม่มีสถานีครัวผูกเครื่องพิมพ์`); return; }
      setStationJobs(queue => [...queue, { ...job, id: `${orderId}.${Date.now()}` }]);
    } catch (error) { setMessage(previous => `${previous ? `${previous} · ` : ''}เตรียมตั๋วครัวไม่สำเร็จ: ${error instanceof Error ? error.message : 'เชื่อมต่อไม่ได้'}`); }
  }
  async function sendToTable() {
    const draft = cartRef.current; const target = tableTarget;
    if (!draft?.lines.length || !target || pending || workflowBlocked(draft)) throw new Error('ยังไม่มีรายการที่จะส่งเข้าโต๊ะ');
    if (draft.lines.some(line => line.passId) || salesRef.current.customerId || salesRef.current.couponCode || salesRef.current.manualDiscountSatang || salesRef.current.deliveryAppId) throw new Error('สั่งเข้าโต๊ะไม่รวมลูกค้า/ส่วนลด/แพ็ก — ล้างในเครื่องมือบิลก่อน แล้วใช้ตอนเก็บเงินบนเว็บ');
    const key = `${target.id}:${draft.revision}:${draft.lines.map(line => `${line.key}x${line.quantity}`).join('|')}`;
    // ส่งซ้ำด้วยรายการเดิม (เช่น เน็ตหลุดระหว่างส่ง) ใช้รหัสคำขอเดิม เซิร์ฟเวอร์จึงไม่สร้างออเดอร์ซ้ำ
    if (tableOp.current?.key !== key) tableOp.current = { key, id: Crypto.randomUUID() };
    const result = await workflowRequest<NativeTableSendResult>('table-add', { tableId: target.id, operationId: tableOp.current.id, lines: checkoutLines(draft.lines).map(({ passId: _, ...line }) => line) });
    tableOp.current = null;
    await change(emptyDraft(draft.storeId, draft.userId), null);
    setTableTarget(null); setMessage(`ส่งเข้าโต๊ะ ${target.label} แล้ว · ออเดอร์ #${result.orderNumber}`);
    void printKitchen(result.orderId);
    openWork('tables');
  }
  async function askAi() {
    if (!cart || !boot || pending) return;
    if (isDemo) throw new Error('AI ต้องใช้ร้านจริงและแพ็กเกจที่เปิด AI โหมดสาธิตไม่มีการเรียกโมเดล');
    if (!session) return;
    setProposal(null);
    const snapshot = { storeId: cart.storeId, revision: cart.revision };
    const result = await api<{ ok: boolean; intent: unknown; error?: string }>(session, cart.storeId, 'voice', { requestId: Crypto.randomUUID(), utterance, locale: 'th-TH', origin: 'push_to_talk' });
    if (!result.ok) throw new Error(result.error ?? 'AI ยังไม่พร้อม');
    setProposal({ ...snapshot, lines: resolveAiLines(result.intent, boot.products) });
  }
  async function printTest() {
    if (Platform.OS === 'web') throw new Error('ทดสอบเครื่องพิมพ์ผ่านแอป iOS/Android บนอุปกรณ์จริง');
    const result = await runPrintJob(async () => { await Print.printAsync({ html: '<!doctype html><html><head><meta charset="UTF-8"><style>body{font:20px sans-serif;padding:12px;text-align:center}</style></head><body><h1>StoreOS POS</h1><h2>ทดสอบเครื่องพิมพ์</h2><p>ภาษาไทย สระ วรรณยุกต์<br>กิ กี กึ กื กุ กู ก่ ก้ ก๊ ก๋</p><p>0123456789 · ฿123.45</p><hr><p>เอกสารทดสอบ ไม่ใช่ใบเสร็จรับเงิน</p></body></html>' }); return { confirmed: false }; });
    setMessage(result.state === 'submitted' ? 'ส่งให้ระบบพิมพ์แล้ว กรุณาตรวจว่ากระดาษออกและภาษาไทยถูกต้อง' : 'ยังไม่ทราบผลการพิมพ์ กรุณาตรวจเครื่องก่อนลองใหม่');
  }
  // จอลูกค้า: ส่งบิลปัจจุบันไปจอที่สอง (ในเครื่อง ไม่ผ่านเน็ต) ทุกครั้งที่บิล/ขั้นจ่ายเงินเปลี่ยน
  const displayLines = cart?.lines; const beamExpired = useQrExpired(isBeamPending(pending) ? pending?.beam?.expiresAt : null); const pendingBeam = isBeamPending(pending) ? pending?.beam ?? null : null; const displayBeam = useMemo(() => pendingBeam && beamExpired ? { ...pendingBeam, imageUri: null } : pendingBeam, [pendingBeam, beamExpired]); const displayPaying = sheet === 'payment' || !!displayBeam?.imageUri; const beamPaid = displayBeam?.status === 'PAID'; const displayStore = boot?.store?.name ?? '';
  useEffect(() => {
    const now = Date.now();
    const status = displayStatus({ lineCount: displayLines?.length ?? 0, paying: displayPaying, paidAt, now, beamPaid });
    publishDisplay({ storeId: cart?.storeId, storeName: displayStore, demo: isDemo, ads: displayConfig?.ads ?? null, snapshot: nativeDisplaySnapshot({ lines: status === 'paid' ? [] : displayLines ?? [], totalSatang: status === 'paid' && !beamPaid ? paidTotal : displayTotal, status, customerName: displayCustomerName(status, customer?.name), qr: displayQrFor({ method, promptPay: ppQr, beam: displayBeam, beamPending: !!displayBeam }) }) });
    if (status !== 'paid' || paidAt === null) return;
    const timer = setTimeout(() => setPaidAt(null), Math.max(0, DISPLAY_PAID_FLASH_MS - (now - paidAt)));
    return () => clearTimeout(timer);
  }, [displayLines, displayPaying, paidAt, displayTotal, method, ppQr, displayBeam, displayStore, isDemo, displayConfig, paidTotal, cart?.storeId, customer?.name]);
  // เปิดจอลูกค้าเองเมื่อพบจอที่สอง (POS 2 จอ / ต่อ HDMI) และเมื่อเสียบจอระหว่างใช้งาน
  const signedIn = !!boot?.store;
  useEffect(() => { void AsyncStorage.getItem(CUSTOMER_DISPLAY_KEY).then(raw => setDisplayOn(raw !== '0')).catch(() => undefined); }, []);
  // ค่าจอลูกค้าของร้าน (เปิดตามแพ็กเกจ + โฆษณา) — ดึงใหม่ทุก 5 นาทีเหมือนจอเว็บ; โหมดสาธิตไม่มีโฆษณา
  // iOS ก็ต้องรู้ (ไม่มีจอที่สองในเครื่อง แต่ส่งบิลไปจอลูกค้าผ่านเครือข่ายได้)
  const displayStoreId = boot?.store?.id;
  useEffect(() => {
    if (!signedIn || isDemo || !session || !displayStoreId) { setDisplayConfig(null); return; }
    let alive = true; let failures = 0; let timer: ReturnType<typeof setTimeout> | undefined;
    // โหลดไม่สำเร็จ (เน็ตเพิ่งต่อตอนเปิดเครื่อง) ลองใหม่เร็วขึ้น ไม่งั้นจอที่สองว่างนานถึง 5 นาที
    const load = () => api<NativeCustomerDisplayConfig>(session, displayStoreId, 'customer-display').then(config => { failures = 0; if (alive) setDisplayConfig(config); }, () => { failures += 1; }).then(() => { if (alive) timer = setTimeout(load, configRetryMs(failures)); });
    void load();
    return () => { alive = false; clearTimeout(timer); };
  }, [signedIn, isDemo, session, displayStoreId]);
  // รอค่าร้านก่อน (แพ็กเกจไม่มีฟีเจอร์ต้องไม่โผล่จอแม้ชั่วครู่) — โหมดสาธิตไม่มีค่าร้าน
  const displayAllowed = displayOn && (isDemo || displayConfig?.enabled === true);
  // จอลูกค้าผ่านเครือข่าย (E3): ส่งบิลไปจอ /display ที่จับคู่กับเครื่องนี้ — ไม่ขึ้นกับสวิตช์จอที่สองในเครื่อง
  const network = useNetworkDisplay({ active: signedIn && !isDemo && !!displayStoreId && displayConfig?.enabled === true, supabaseUrl: session?.supabaseUrl, publishableKey: session?.publishableKey, request: workflowRequest, storeKey: displayStoreId ?? '' });
  // ใช้ ref: token ต่ออายุ (session เปลี่ยน) ต้องไม่ปิด-เปิดจอลูกค้าใหม่
  const displayReport = useRef((_event: 'opened' | 'removed' | 'failed', _extra: Record<string, unknown>) => {});
  displayReport.current = (event, extra) => {
    if (isDemo || !session || !displayStoreId) return;
    void api(session, displayStoreId, 'customer-display-event', { event, ...extra }).catch(() => undefined);
  };
  useEffect(() => {
    if (!customerScreen.supported || !signedIn) return;
    if (!displayAllowed) { setScreenStatus({ state: 'none' }); void customerScreen.hide().catch(() => undefined); return; }
    const control = startSecondScreen({ screen: customerScreen, renderCount: displayRenderCount, onStatus: setScreenStatus, report: (event, extra = {}) => displayReport.current(event, extra) });
    secondScreen.current = control;
    const back = AppState.addEventListener('change', state => { if (state === 'active') control.retry(); });
    return () => { back.remove(); secondScreen.current = null; control.stop(); };
  }, [signedIn, displayAllowed]);
  // จอกว้าง: บิลเต็มความสูงด้านขวา แถบเพลงกับข้อความต่างๆ อยู่ฝั่งเมนู จึงไม่กินที่รายการในบิล
  // บิลวางแบบ absolute ในกล่องเดียวกัน การ์ดออเดอร์ออนไลน์และการ์ด Beam จึงยังบังเต็มจอรวมบิล
  const sideCart = wide && tab === 'sale' && !(cashGate === 'needed' && !isDemo);
  const mainWidth = width - (rail ? sidebarWidth : 0) - (sideCart ? cartWidth : 0);
  const barInHeader = rail && mainWidth >= MUSIC_BAR_INLINE_MIN;
  const header = <AppHeader title={tabs.find(t => t[0] === tab)?.[1] ?? 'ขายสินค้า'} storeName={boot?.store?.name} demo={isDemo} compact={compact} reserve={musicBar && barInHeader ? { width: musicBarWidth(mainWidth), height: MUSIC_BAR_HEIGHT } : undefined} />;
    if (displayMode) return <ReceiverMode base={session?.base ?? base} onExit={() => setDisplayMode(false)} />;
    if (starting || displayMode === null) return <SessionLoading />;
  if (!boot?.store || !cart || screen === 'store-picker') return <EntryLayout motionKey={session && boot ? 'store-picker' : 'login'}><Brand /><Text style={e.heading}>{session && boot ? 'เลือกร้านของคุณ' : 'ยินดีต้อนรับกลับมา'}</Text><Text style={e.muted}>เข้าสู่ร้านของคุณ เพื่อดูสินค้า บิล และออเดอร์ในที่เดียว</Text><BillingBanner text={billingBlock ? billingBlockText(billingBlock.canManage) : null} />{busy && <ActivityIndicator color={theme.primary} />}{message ? <Text accessibilityRole="alert" style={e.error}>{message}</Text> : null}{session && boot ? <>{boot.stores.map(store => <EntryButton key={store.id} label={store.name} disabled={busy} onPress={() => void run(async () => enter(await api<NativeBootstrap>(session, store.id, 'bootstrap'), false))} />)}{!boot.stores.length && <Text style={e.muted}>บัญชีนี้ยังไม่มีร้านที่เข้าถึงได้</Text>}{cart && <EntryButton secondary label="กลับร้านเดิม / บิลเดิม" disabled={busy} onPress={() => void run(async () => { const data = await api<NativeBootstrap>(session, cart.storeId, 'bootstrap'); await enter(data, false); })} />}</> : <><EntryField label="อีเมล" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" placeholder="อีเมลที่ใช้กับ StoreOS" value={email} onChangeText={setEmail} editable={!busy} /><EntryField label="รหัสผ่าน" secureTextEntry autoComplete="current-password" placeholder="รหัสผ่านของคุณ" value={password} onChangeText={setPassword} editable={!busy} /><EntryButton label="เข้าสู่ระบบ" disabled={busy || !base || !email.trim() || !password} onPress={() => void run(async () => { const next = await login(base.trim(), email.trim(), password); setPassword(''); setSession(next); await enter(await api<NativeBootstrap>(next, null, 'bootstrap'), false); })} /></>}{session && !boot && <EntryButton secondary label="ลองโหลดข้อมูลร้านอีกครั้ง" disabled={busy} onPress={() => void run(async () => enter(await api<NativeBootstrap>(session, null, 'bootstrap'), false))} />}{!session && <EntryButton secondary label="ใช้เครื่องนี้เป็นจอลูกค้า" disabled={busy} onPress={() => void AsyncStorage.setItem(DISPLAY_MODE_KEY, '1').then(() => setDisplayMode(true), () => setDisplayMode(true))} />}{FEATURES.demoMode && <><EntryButton secondary label="ลองหน้าขายแบบสาธิต" disabled={busy} onPress={() => void run(() => enter(demo, true))} /><Text style={e.hint}>โหมดสาธิตไม่เชื่อมระบบจริง และไม่บันทึกยอดขายจริง</Text></>}{!session && <Text style={e.hint}>ใช้บัญชีเดียวกับระบบหลังร้าน StoreOS · เจ้าของร้านเพิ่มพนักงานได้ที่หน้าเว็บ</Text>}{FEATURES.serverOverride && <><Pressable accessibilityRole="button" accessibilityState={{ expanded: advanced }} style={e.link} onPress={() => setAdvanced(value => !value)}><Text style={e.linkText}>ตั้งค่าการเชื่อมต่อร้าน {advanced ? '⌄' : '›'}</Text></Pressable>{advanced && <EntryField label="ที่อยู่ระบบ StoreOS" autoCapitalize="none" autoCorrect={false} keyboardType="url" value={base} onChangeText={setBase} editable={!busy} />}</>}{session && <EntryButton secondary label="ออกจากระบบ" disabled={busy} onPress={() => void run(async () => { await writes.current.idle(); await leavePush(); await saveSession(null); setSession(null); setBoot(null); setCart(null); cartRef.current = null; setPending(null); setDemo(false); setPassword(''); })} />}</EntryLayout>;
  if (screen === 'home') return <EntryLayout motionKey="home"><Brand /><Text style={e.heading}>วันนี้เริ่มงานอะไรดี?</Text><BillingBanner text={billingBlock ? billingBlockText(billingBlock.canManage) : billingNoticeText(parity?.billingNotice, !!parity?.canManageBilling)} /><View style={e.card}><Text style={e.muted}>{isDemo ? 'ร้านสาธิต' : 'ร้านที่เลือก'}</Text><Text style={e.heading}>{boot.store.name}</Text><Text style={e.muted}>{isDemo ? 'ข้อมูลสาธิต · ไม่มีการรับเงินจริง' : 'โหลดข้อมูลร้านแล้ว · ไม่ใช่สถานะเครือข่ายแบบสด'}</Text>{!isDemo && <EntryButton secondary label="เลือกร้าน / สาขา" disabled={busy} onPress={() => void run(chooseStore)} />}</View>{pending && <Text accessibilityRole="alert" style={e.error}>มีบิลรอตรวจสอบ เปิดหน้าขายเพื่อทำต่อด้วยบิลเดิม</Text>}{message ? <Text accessibilityRole="alert" style={e.error}>{message}</Text> : null}<EntryButton label="เปิดหน้าขาย" disabled={busy || !boot.permissions.sell} onPress={() => openWork('sale')} />{!boot.permissions.sell && <Text style={e.muted}>บัญชีนี้ไม่มีสิทธิ์ขายสินค้า</Text>}<EntryButton secondary label="บิลล่าสุด" disabled={busy} onPress={() => openWork('orders')} />{parity?.approvals && !isDemo && <View><EntryButton secondary label="รออนุมัติ" disabled={busy} onPress={() => openWork('approvals')} /><Badge corner count={pendingApprovals} /></View>}{parity?.attendance && !isDemo && <EntryButton secondary label="ลงเวลาเข้า-ออกงาน" disabled={busy} onPress={() => openWork('attendance')} />}{parity?.ops && !isDemo && <View><EntryButton secondary label="งานหน้าร้าน / เช็กลิสต์" disabled={busy} onPress={() => openWork('ops')} /><Badge corner count={opsDue} label="เช็กลิสต์ที่ยังไม่ส่ง" /></View>}{parity?.stock && !isDemo && <View><EntryButton secondary label="สต็อกวัตถุดิบ / ตรวจนับ" disabled={busy} onPress={() => openWork('stock')} /><Badge corner count={stockTodo(stockBadge)} label="สต็อกรอทำ" /></View>}{parity?.leave && !isDemo && <EntryButton secondary label="ขอลา / คำขอของฉัน" disabled={busy} onPress={() => openWork('leave')} />}{parity?.advance && !isDemo && <EntryButton secondary label="เบิกเงิน" disabled={busy} onPress={() => openWork('advance')} />}{parity?.music && !isDemo && <EntryButton secondary label="เพลงในร้าน" disabled={busy} onPress={() => openWork('music')} />}{FEATURES.delivery && <EntryButton secondary label="ออเดอร์เดลิเวอรี" disabled={busy} onPress={() => openWork('delivery')} />}<Text style={e.hint}>{isDemo ? 'ข้อมูลทั้งหมดเป็นการสาธิต' : 'บิลปัจจุบันเก็บอยู่ในอุปกรณ์ · เปิดหน้าขายเพื่อทำต่อ'}</Text></EntryLayout>;
const counts = cartCounts(cart.lines);
  // จอเตี้ยและแท็บเล็ตแนวนอน: ค้นหา + หมวด อยู่แถวเดียว (inline) เหลือที่ให้สินค้า
  const categoryChips = <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[s.categories, { height: Math.max(58, 32 * fontScale + 24) }, inline && { height: Math.max(50, 24 * fontScale + 24), marginVertical: 0, flexShrink: 1, flexGrow: 1 }]} contentContainerStyle={{ gap: 8 }}><Pressable accessibilityRole="button" accessibilityState={{ selected: category === 'all' }} onPress={() => setCategory('all')} style={[s.chip, category === 'all' && s.chipActive]}><Text style={category === 'all' ? s.chipTextActive : s.chipText}>ทั้งหมด</Text></Pressable><Pressable accessibilityRole="button" accessibilityState={{ selected: category === 'favorites' }} onPress={() => setCategory('favorites')} style={[s.chip, category === 'favorites' && s.chipActive]}><Text style={category === 'favorites' ? s.chipTextActive : s.chipText}>★ รายการโปรด</Text></Pressable>{boot.categories.map(c => <Pressable accessibilityRole="button" accessibilityState={{ selected: category === c.id }} key={c.id} onPress={() => setCategory(c.id)} style={[s.chip, category === c.id && s.chipActive]}><Text style={category === c.id ? s.chipTextActive : s.chipText}>{c.name}</Text></Pressable>)}</ScrollView>;
  // ชื่อลูกค้า/คูปองบนปุ่ม ใช้ทั้งในบิลและหน้ารับชำระ
  const salesDetail = [customer?.name, sales.couponCode ? `คูปอง ${sales.couponCode}` : null].filter(Boolean).join(' · ') || undefined;
  // ปุ่มปิดบิลของแต่ละวิธีจ่าย: อยู่นอกส่วนที่เลื่อน จึงเห็นตลอดแม้จอเตี้ยหรือแป้นพิมพ์เปิด
  const payOff = busy || workflowLocked || !!pending;
  const payAction = method === 'delivery_app' ? { label: 'ปิดบิล รอแอปโอน', off: payOff || !gpApp, go: () => checkout() }
    : method === 'qr_promptpay' ? { label: 'ได้รับเงินแล้ว ปิดบิล', off: payOff || !ppQr || ppQr.totalSatang !== total, go: () => checkout() }
    : method === 'beam' ? { label: isDemo ? 'ลอง Beam QR สาธิต' : 'สร้าง Beam QR', off: payOff, go: () => beginBeam() }
    : { label: isDemo ? 'ยืนยันบิลสาธิต' : 'ยืนยันว่าได้รับเงินแล้ว', off: payOff, go: () => checkout() };
  const deliveryApps = tableTarget ? null : <DeliveryApps dense={wide} apps={parity?.deliveryApps ?? []} selectedId={sales.deliveryAppId ?? null} disabled={busy || workflowLocked || !!pending || !cart.lines.length} toggle={toggleDeliveryApp} />;
  // แอปเดียวอยู่แถวเดียวกับคูปอง/ส่วนลด · หลายแอปแยกแถวเลื่อนได้
  const appsInline = !tableTarget && wide && cartWidth >= 380 && parity?.deliveryApps?.length === 1;
  const cartPanel = <View style={[s.cart, wide ? { width: cartWidth, minWidth: cartWidth, flexBasis: cartWidth, maxWidth: cartWidth, flexShrink: 0, flexGrow: 0 } : { maxWidth: '100%', minHeight: 0 }, wide && { paddingVertical: 10 }]}><View style={[s.rowBetween, wide && { minHeight: 40, flexWrap: 'nowrap' }]}><Text numberOfLines={1} style={[s.sectionTitle, wide && { flexShrink: 1 }]}>บิลปัจจุบัน{wide && <Text style={s.muted}>  {cart.lines.reduce((sum, l) => sum + l.quantity, 0)} ชิ้น</Text>}</Text>{!wide ? <Text style={s.muted}>{cart.lines.reduce((sum, l) => sum + l.quantity, 0)} ชิ้น</Text> : tableTarget ? null : <Pressable accessibilityRole="button" accessibilityLabel="พักบิล / เรียกบิลกลับ" disabled={busy || !!pending} onPress={() => { setSheet(null); openWork('tickets'); }} style={{ minHeight: 40, justifyContent: 'center', opacity: busy || pending ? 0.5 : 1 }}><Text style={{ color: theme.primary, fontWeight: '700' }}>{cartWidth >= 380 ? 'พักบิล / เรียกบิลกลับ ›' : 'พักบิล ›'}</Text></Pressable>}</View>{tableTarget ? <View style={[s.rowBetween, { backgroundColor: theme.soft, borderRadius: 10, padding: 8 }]}><Text style={{ color: theme.primary, fontWeight: '700' }}>สั่งเข้าโต๊ะ {tableTarget.label}</Text><Pressable accessibilityRole="button" accessibilityLabel="ยกเลิกสั่งเข้าโต๊ะ" disabled={busy} onPress={() => setTableTarget(null)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: theme.danger }}>ยกเลิก</Text></Pressable></View> : wide ? null : compact ? <Pressable accessibilityRole="button" accessibilityLabel="พักบิล / เรียกบิลกลับ" disabled={busy || !!pending} onPress={() => { setSheet(null); openWork('tickets'); }} style={{ minHeight: 40, justifyContent: 'center', opacity: busy || pending ? 0.5 : 1 }}><Text style={{ color: theme.primary, fontWeight: '700' }}>พักบิล / เรียกบิลกลับ ›</Text></Pressable> : <Text style={s.small}>หน้าร้าน · บิลเก็บไว้บนอุปกรณ์นี้</Text>}<ScrollView keyboardShouldPersistTaps="handled" style={[s.cartItems, wide && { marginTop: 2 }]}>{cart.lines.length === 0 ? <View style={s.empty}><Text style={s.emptyIcon}>＋</Text><Text style={s.sectionTitle}>พร้อมรับออเดอร์ใหม่</Text><Text style={s.muted}>แตะสินค้าเพื่อเริ่มบิล</Text></View> : cart.lines.map(line => <View key={line.key} style={[s.cartLine, wide && bs.lineRow]}><View style={wide ? bs.lineText : null}><View style={[s.rowBetween, wide && cartWidth < 380 && { rowGap: 0 }]}><Text style={s.lineName}>{line.name}</Text><Text style={s.linePrice}>{line.passId ? 'ใช้แพ็ก' : money(line.quantity * line.unitSatang)}</Text></View>{line.choiceLabel ? <Text style={s.small}>{line.choiceLabel}</Text> : null}{line.note ? <Text style={s.small}>หมายเหตุ: {line.note}</Text> : null}</View><View style={[s.quantityRow, wide && { marginTop: 0, gap: 8 }]}><Pressable accessibilityRole="button" accessibilityLabel={`ลด ${line.name}`} disabled={busy || workflowLocked || !!pending} style={s.step} onPress={() => void run(() => change(setQuantity(cart, line.key, line.quantity - 1)))}><Text>−</Text></Pressable><Text style={s.quantity}>{line.quantity}</Text><Pressable accessibilityRole="button" accessibilityLabel={`เพิ่ม ${line.name}`} disabled={busy || workflowLocked || !!pending} style={s.step} onPress={() => void run(() => change(setQuantity(cart, line.key, line.quantity + 1)))}><Text>＋</Text></Pressable></View></View>)}</ScrollView><View style={[s.cartFooter, wide && { paddingTop: 8, gap: 8 }]}>{/* ลูกค้า/คูปอง กับ ส่วนลดท้ายบิล แยกเป็นสองปุ่มแบบเว็บ ปุ่มโชว์สิ่งที่เลือกไว้แล้ว */}<View style={bs.toolRow}><View style={{ flex: 1 }}><Button dense={wide} secondary label="ลูกค้า / คูปอง" detail={salesDetail} disabled={busy || workflowLocked || !!pending || !cart.lines.length} onPress={()=>openSales('cart')} /></View><View style={{ flex: 1 }}><Button dense={wide} secondary label="ส่วนลดท้ายบิล" detail={summary.manualDiscountSatang ? `-${money(summary.manualDiscountSatang)}` : undefined} disabled={busy || workflowLocked || !!pending || !cart.lines.length} onPress={()=>openDiscount('cart')} /></View>{appsInline && <View style={{ flex: 1 }}>{deliveryApps}</View>}</View>{appsInline ? null : deliveryApps}{/* ยอดสรุปอยู่ล่างสุดติดปุ่มรับชำระ: ยอดรวม → ส่วนลด → คูปอง → สุทธิ */}<BillSummary summary={summary} discountLabel={discountLabel} totalLabel={summary.manualDiscountSatang || summary.couponCode ? 'ยอดสุทธิ' : 'ยอดรวม'} />{tableTarget ? <Button primary label={`ส่งเข้าโต๊ะ ${tableTarget.label}`} disabled={busy || workflowLocked || !!pending || !cart.lines.length || !boot.permissions.sell} onPress={() => void run(sendToTable)} /> : <Button primary label={pending ? 'รอตรวจสอบบิลเดิม' : isDemo ? 'ชำระบิลสาธิต' : 'รับชำระเงิน'} disabled={busy || workflowLocked || !!pending || !cart.lines.length || !boot.permissions.sell} onPress={() => void run(openPayment)} />}{!compact && (!wide || !!tableTarget) && <Button secondary label="พักบิล / เรียกบิลกลับ" disabled={busy || !!pending} onPress={() => { setSheet(null); openWork('tickets'); }} />}{FEATURES.ai && <Button label="AI ช่วยเพิ่มสินค้า" secondary disabled={busy || workflowLocked || !!pending} onPress={() => { setProposal(null); setSheet('ai'); }} />}</View></View>;
  return <SafeAreaView style={s.safe}><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}><View style={[s.shell, !rail && { flexDirection: 'column-reverse' }]}>{!(searching && !rail) && <NavBar rail={rail} compact={compact} width={sidebarWidth}>{rail && !compact && <View style={s.logo}><LogoMark height={60} /></View>}{navTabs.map(([id, label, icon]) => <Pressable accessibilityRole="button" accessibilityState={{ selected: tab === id || (id === 'more' && moreActive) }} key={id} disabled={busy} onPress={() => { openWork(id); }} style={[s.nav, compact && { paddingVertical: 8, gap: 2, minHeight: 48 }, (tab === id || (id === 'more' && moreActive)) && s.navActive, !rail && { flex: 1 }]}><Text style={[s.navIcon, (tab === id || (id === 'more' && moreActive)) && { color: '#fff' }]}>{icon}</Text><Text style={[s.navLabel, (tab === id || (id === 'more' && moreActive)) && { color: '#fff' }]}>{label}</Text>{id === 'more' && <Badge corner count={moreCount} label="มีงานรอทำ" />}</Pressable>)}</NavBar>}<View style={[s.main, sideCart && { paddingRight: cartWidth }]}><View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>{header}</View>{musicBar && !barInHeader && <View style={{ height: MUSIC_BAR_HEIGHT }} />}{busy && <ActivityIndicator color={theme.primary} />}{message ? <ScreenTransition motionKey={message} variant="toast"><Pressable onPress={() => setMessage('')}><Text accessibilityRole="alert" style={s.notice}>{message}</Text></Pressable></ScreenTransition> : null}{parity?.online && !isDemo && <OnlineAlert key={`online.${cart.userId}.${cart.storeId}`} request={workflowRequest} viewingOnline={tab === 'online'} onOpen={() => openWork('online')} onAccepted={orderId => void printKitchen(orderId)} />}{parity?.qrAlert && parity.kitchen && !isDemo && <QrAlert key={`qr.${cart.userId}.${cart.storeId}`} request={workflowRequest} viewingOnline={tab === 'kitchen'} onOpen={() => openWork('kitchen')} />}{pending && !isBeamPending(pending) && <View style={{ paddingHorizontal: 22, gap: 8, marginBottom: 12 }}><Text style={s.error}>บิล {pending.orderId ?? pending.operationId} รอตรวจสอบ · หากสร้างบิลแล้ว ให้จัดการบิลเดิมผ่าน StoreOS</Text><Button secondary label="ตรวจสอบ / ทำต่อด้วยบิลเดิม" disabled={busy} onPress={() => void run(checkout)} /><Button secondary label="ยุติคำขอที่ยังไม่สร้างบิล" disabled={busy || !session} onPress={() => void run(async () => { if (!session || !pending) return; const result = await api<{ outcome: string; orderId?: string }>(session, cart.storeId, 'cancel-operation', { operationId: pending.operationId }); if (result.outcome === 'not_created') { await change(cart.checkoutOperationId ? emptyDraft(cart.storeId, cart.userId) : cart, null); setMessage('เซิร์ฟเวอร์ยืนยันว่าไม่สร้างบิลและป้องกันคำขอเดิมแล้ว'); } else { setMessage(`มีบิล ${result.orderId} แล้ว กรุณาจัดการบิลเดิมใน StoreOS`); } })} /></View>}
    {workflowLocked && <View style={{ paddingHorizontal:22,gap:8,marginBottom:12 }}><Text style={s.error}>มีคำขอบิลพักรอตรวจสอบ รายการยังเก็บไว้ ห้ามเริ่มขายซ้ำ</Text><Button label="ตรวจคำขอบิลพัก" disabled={busy} onPress={() => openWork('tickets')} /></View>}
    {!isDemo && <BillingBanner disabled={busy} onRetry={() => void run(async () => { if (!session) return; await enter(await api<NativeBootstrap>(session, cart.storeId, 'bootstrap'), false); })} text={billingBlock ? billingBlockText(billingBlock.canManage) : billingNoticeText(parity?.billingNotice, !!parity?.canManageBilling)} />}
    {tab === 'sale' && parity && !isDemo && <SalesTargetBar key={`target.${cart.userId}.${cart.storeId}`} request={workflowRequest} compact={compact} />}
    {tab === 'sale' && parity?.stock && !isDemo && <StockLowBar key={`stock.${cart.userId}.${cart.storeId}`} text={lowBarText(stockBadge)} onOpen={() => openWork('stock')} />}
    <View style={{ flex: 1 }} onLayout={event => setContentTop(event.nativeEvent.layout.y)}><ScreenTransition motionKey={tab} style={{ flex: 1 }}>{tab === 'sale' && cashGate === 'needed' && !isDemo ? <ScrollView contentContainerStyle={s.page}><View style={s.orderCard}><Text accessibilityRole="header" style={s.sectionTitle}>{CASH_GATE_TEXT.title}</Text><Text style={s.muted}>{CASH_GATE_TEXT.body}</Text><Button label={CASH_GATE_TEXT.open} disabled={busy} onPress={() => openWork('cash')} /><Button secondary label={CASH_GATE_TEXT.retry} disabled={busy} onPress={() => void run(checkCashGate)} /></View></ScrollView> : tab === 'sale' ? <View style={[s.workspace, !wide && { flexDirection: 'column' }]}><ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={s.catalog} contentContainerStyle={{ paddingBottom: 16 }} onLayout={event => setCatalogWidth(Math.max(128, event.nativeEvent.layout.width - 32))}><View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: inline ? 8 : 0 }}><TextInput ref={searchInput} accessibilityLabel="ค้นหาสินค้า" placeholder="ค้นหาชื่อสินค้า…" value={search} onChangeText={setSearch} onFocus={searchKeyboard.focus} onBlur={searchKeyboard.blur} onSubmitEditing={finishSearch} returnKeyType="done" style={[s.search, inline ? { width: 170 } : { flex: 1 }]} />{inline && categoryChips}{searching ? <Button secondary label="เสร็จ" onPress={finishSearch} /> : <Pressable accessibilityRole="button" accessibilityLabel={`ขนาดการ์ดเมนู: ${TILE_SIZE_LABEL[tileSize]} แตะเพื่อเปลี่ยน`} onPress={cycleTileSize} style={s.tileToggle}><Text style={s.tileToggleText}>▦ {TILE_SIZE_LABEL[tileSize]}</Text></Pressable>}</View>{!inline && categoryChips}<View style={s.productGrid}>{visibleProducts.map(p => <MenuCard key={p.id} name={p.name} imageUrl={p.imageUrl} category={boot.categories.find(c => c.id === p.categoryId)?.name} price={money(p.priceSatang)} width={cardWidth} short={compact && width >= 820} count={counts[p.id]} favorite={favorites.includes(p.id)} available={p.available} disabled={busy || workflowLocked || !!pending || !boot.permissions.sell} onAdd={() => openProduct(p)} onFavorite={() => toggleFavorite(p.id)} />)}{!visibleProducts.length && <Text style={s.emptyText}>{category === 'favorites' ? 'แตะดาวบนสินค้าเพื่อเก็บเมนูที่ขายบ่อย' : 'ไม่พบสินค้า ลองเปลี่ยนหมวดหรือคำค้นหา'}</Text>}</View></ScrollView>{searching && !wide ? <View style={[s.saleFooter, { paddingVertical: 8 }]}><Text style={s.muted}>{cart.lines.reduce((sum, line) => sum + line.quantity, 0)} ชิ้น · {money(summary.totalSatang)} · ปิดคีย์บอร์ดเพื่อรับชำระ</Text></View> : wide ? null : <View style={s.saleFooter}><View style={s.rowBetween}><View><Text style={s.sectionTitle}>{cart.lines.reduce((sum, line) => sum + line.quantity, 0)} ชิ้น</Text>{summary.manualDiscountSatang ? <Text style={bs.footerDiscount}>ส่วนลด -{money(summary.manualDiscountSatang)}</Text> : null}</View><Text style={s.total}>{money(summary.totalSatang)}</Text></View><View style={s.footerActions}><View style={{ flex: 1 }}><Button secondary label="ดูตะกร้า" onPress={() => setSheet('cart')} /></View><View style={{ flex: 1 }}>{tableTarget ? <Button primary label={`ส่งเข้าโต๊ะ ${tableTarget.label}`} disabled={busy || workflowLocked || !!pending || !cart.lines.length || !boot.permissions.sell} onPress={() => void run(sendToTable)} /> : <Button primary label="รับชำระเงิน" disabled={busy || workflowLocked || !!pending || !cart.lines.length || !boot.permissions.sell} onPress={() => void run(openPayment)} />}</View></View></View>}</View> : <ScrollView contentContainerStyle={s.page}>
    {tab === 'more' && <><Text style={s.sectionTitle}>เพิ่มเติม</Text><MoreMenu sections={moreSections(parity, { demo: isDemo, ai: FEATURES.ai })} busy={busy} aiDisabled={busy || workflowLocked || !!pending || !boot.permissions.sell} pendingApprovals={pendingApprovals} stockDue={stockTodo(stockBadge)} opsDue={opsDue} onOpen={id => { if (id === 'home') setScreen('home'); else if (id === 'ai') { setProposal(null); setSheet('ai'); } else openWork(id); }} /></>}
    {FEATURES.delivery && tab === 'delivery' && <><View style={s.rowBetween}><View><Text style={s.sectionTitle}>ออเดอร์จาก JDC</Text><Text style={s.muted}>สถานะจากระบบที่ร้านเชื่อมอยู่ · อัปเดตเมื่อกดโหลด</Text></View><Button label="โหลดออเดอร์" secondary disabled={busy} onPress={() => void run(() => refresh())} /></View>{delivery.map(order => <View style={s.orderCard} key={order.id}><View style={s.rowBetween}><Text style={s.sectionTitle}>{order.number}</Text><Text style={s.productPrice}>{money(order.totalSatang)}</Text></View><Text style={s.status}>{deliveryLabel(order.status)}</Text>{order.lines.map(l => <Text style={s.muted} key={l.key}>{l.quantity} × {l.name} {l.choiceLabel} {l.note}</Text>)}<View style={s.actionRow}>{(order.lines.length ? availableDeliveryActions(order.status) : []).map(next => <Button key={next} label={next === 'cancelled' ? 'ยกเลิกออเดอร์' : deliveryLabel(next)} secondary={next === 'cancelled'} disabled={busy} onPress={() => void run(async () => { if (isDemo) { setDelivery(delivery.map(o => o.id === order.id ? { ...o, status: next } : o)); return; } if (!session) return; await api(session, cart.storeId, 'delivery-status', { id: order.id, next }); await refresh(); })} />)}</View></View>)}{!delivery.length && <Text style={s.emptyText}>กดโหลดออเดอร์เพื่อดูคิวของร้าน</Text>}{nextPage !== null && <Button secondary label="โหลดรายการถัดไป" disabled={busy} onPress={() => void run(() => refresh(nextPage))} />}<Text style={s.small}>สถานะปิดงานของ JDC อาจหมายถึงส่งต่อไรเดอร์แล้ว · ไม่มีการพิมพ์อัตโนมัติข้ามอุปกรณ์</Text></>}
    {tab === 'tables' && parity?.tables && <Tables key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} promptpay={!!parity.promptpay} kitchen={!!parity.kitchen} quickPrint={FEATURES.tableQuickPrint && !isDemo && !!parity.tableQuickPrint} floorPlan={FEATURES.floorPlan && !isDemo && !!parity.floorPlan} perform={run} onAddItems={target => { if (cart.lines.length && !tableTarget) { setMessage('มีรายการค้างในบิลหน้าร้าน — รับชำระหรือล้างก่อนสั่งเข้าโต๊ะ'); return; } setTableTarget(target); openWork('sale'); }} />}
    {tab === 'kitchen' && parity?.kitchen && <KitchenQueue key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} />}
    {tab === 'online' && parity?.online && <OnlineOrders key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} onAccepted={orderId => void printKitchen(orderId)} />}
    {tab === 'rider' && parity?.rider && !isDemo && <RiderJobs key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} />}
    {tab === 'approvals' && parity?.approvals && !isDemo && <Approvals key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} onPending={setPendingApprovals} />}
    {tab === 'leave' && parity?.leave && !isDemo && <MyLeave key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} />}
    {tab === 'finance' && parity?.finance && !isDemo && <Finance key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} />}
    {tab === 'stock' && parity?.stock && !isDemo && <Stock key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} onChanged={() => checkStock.current()} ownUse={!!parity?.ownUse} />}
    {tab === 'ops' && parity?.ops && !isDemo && <Ops key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} onChanged={() => checkOps.current()} onOpenAttendance={parity?.attendance ? () => openWork('attendance') : undefined} />}
    {tab === 'advance' && parity?.advance && !isDemo && <MyAdvance key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} />}
    {tab === 'attendance' && parity?.attendance && !isDemo && <Attendance key={`${cart.userId}.${cart.storeId}`} request={workflowRequest} busy={busy} perform={run} onOpenCash={() => openWork('cash')} onOpenOps={parity?.ops ? () => openWork('ops') : undefined} />}
    {['cash', 'tickets', 'orders'].includes(tab) && <PosWorkflow key={`${cart.userId}.${cart.storeId}`} mode={tab as 'cash' | 'tickets' | 'orders'} request={workflowRequest} cart={cart} pending={!!pending} busy={busy} demo={isDemo} storeName={boot.store.name} receiptHeader={isDemo?null:parity?.receipt} printReceipt={printReceipt} prints={receiptPrints} perform={run} park={parkBill} resume={resumeBill} abandon={abandonClaimedBill} />}
    {tab === 'printers' && <><Text style={s.sectionTitle}>เชื่อมต่อเครื่องพิมพ์</Text><Text style={s.muted}>พิมพ์ผ่าน AirPrint, เครื่องพิมพ์ใบเสร็จ Bluetooth หรือ WiFi ในเครือข่ายร้าน · ไม่มีเครื่องพิมพ์ก็ขายและดูใบเสร็จบนจอได้</Text><View style={s.orderCard}><Text style={s.sectionTitle}>{Platform.OS === 'ios' ? 'AirPrint' : 'ระบบพิมพ์ของอุปกรณ์'}</Text><Text style={s.muted}>เปิดหน้าต่างเลือกรุ่นที่ระบบมองเห็น แล้วทดสอบเอกสารภาษาไทย</Text><Button label="เลือกเครื่องและพิมพ์ทดสอบ" disabled={busy} onPress={() => void run(printTest)} /></View><SunmiPrinterSettings />{FEATURES.bluetoothPrinter && <React.Suspense fallback={<Text>กำลังโหลด Bluetooth…</Text>}><DeferredBluetoothSettings /></React.Suspense>}<AutoPrintSetting />{FEATURES.lanPrinter && <PrinterSettings />}</>}
    {tab === 'display' && !isDemo && session && <NetworkDisplaySettings featureOn={displayConfig ? displayConfig.enabled : null} base={session.base} links={network.links} deviceId={network.deviceId} request={workflowRequest} onChanged={network.refresh} />}
    {tab === 'settings' && <><Text style={s.sectionTitle}>{boot.store.name}</Text><CustomerDisplaySettings status={screenStatus} onRetry={() => secondScreen.current?.retry()} enabled={displayOn} featureOn={isDemo ? true : displayConfig ? displayConfig.enabled : null} onToggle={next => { setDisplayOn(next); void AsyncStorage.setItem(CUSTOMER_DISPLAY_KEY, next ? '1' : '0').catch(() => undefined); }} />{!isDemo && session && <NetworkDisplaySettings featureOn={displayConfig ? displayConfig.enabled : null} base={session.base} links={network.links} deviceId={network.deviceId} request={workflowRequest} onChanged={network.refresh} />}<Text style={s.muted}>{isDemo ? 'ข้อมูลสาธิต' : 'เชื่อมต่อกับบัญชี StoreOS ของร้าน'}</Text><AppVersionCard load={isDemo ? undefined : () => workflowRequest<NativeParityConfig>('parity-config')} /><View style={s.orderCard}><Text style={s.sectionTitle}>บิลอยู่กับร้านและผู้ใช้</Text><Text style={s.muted}>การสลับหน้าและออกจากแอปจะเก็บบิลไว้ในอุปกรณ์ บิลนี้ยังไม่ใช่ออเดอร์ที่บันทึกในเซิร์ฟเวอร์จนกว่าจะรับชำระสำเร็จ</Text></View><Button label="เปลี่ยนร้าน / กลับหน้าเริ่มต้น" secondary disabled={busy} onPress={() => void run(async () => { await writes.current.idle(); setBoot(null); setCart(null); cartRef.current = null; setSheet(null); setDemo(false); if (session) setBoot(await api<NativeBootstrap>(session, null, 'bootstrap')); })} /><Button label="ออกจากระบบ" secondary disabled={busy} onPress={() => void run(async () => { await writes.current.idle(); await leavePush(); await saveSession(null); setSession(null); setBoot(null); setCart(null); cartRef.current = null; setDemo(false); setPassword(''); })} /><View style={s.orderCard}><Text style={s.sectionTitle}>ข้อมูลและความเป็นส่วนตัว</Text>{LEGAL_LINKS.map(([label, url]) => <Button key={url} secondary label={label} onPress={() => void Linking.openURL(url)} />)}</View></>}
    </ScrollView>}</ScreenTransition></View>{sideCart && <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: cartWidth, flexDirection: 'row' }}>{cartPanel}</View>}{parity?.music && !isDemo && session && <MusicPlayer key={`music.${cart.userId}.${cart.storeId}`} request={workflowRequest} base={session.base} storeName={boot.store.name} open={tab === 'music'} pageTop={contentTop} bar={barInHeader ? { top: Math.max(0, (headerHeight - MUSIC_BAR_HEIGHT) / 2), right: (sideCart ? cartWidth : 0) + 8, width: musicBarWidth(mainWidth) } : { top: headerHeight, left: 0, right: sideCart ? cartWidth : 0 }} onBar={setMusicBar} onOpen={() => openWork('music')} />}{tab === 'sale' && isBeamPending(pending) && pending && <BeamCard pending={pending} busy={busy} demo={isDemo} onCheck={()=>void run(checkBeam)} onChangeMethod={FEATURES.beamChangeMethod ? askChangeBeamMethod : undefined} />}</View></View></KeyboardAvoidingView>
    <Modal visible={sheet !== null && sheet !== 'cart' && !(sheet === 'payment' && isBeamPending(pending))} transparent animationType="fade" onRequestClose={() => !busy && setSheet(null)}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.scrim}><ScreenTransition motionKey={String(sheet)} variant="pop" style={[s.modal, sheet === 'payment' && width >= 1024 && { maxWidth: 760 }, sheet === 'product' && { maxWidth: productSheet.maxWidth, gap: 12 }]}><View style={s.rowBetween}><Text style={[s.sectionTitle, sheet === 'product' && { flex: 1 }]}>{sheet === 'product' ? `${product?.name ?? ''} · ${money(product?.priceSatang ?? 0)}` : sheet === 'payment' ? 'ตรวจสอบและรับชำระ' : sheet === 'own-use' ? 'ใช้เอง ไม่รับเงิน' : sheet === 'sales' ? 'ลูกค้า / คูปอง' : sheet === 'discount' ? 'ส่วนลดท้ายบิล' : sheet === 'receipt' ? 'ใบเสร็จ' : sheet === 'paid' ? 'บิลเรียบร้อย' : sheet === 'ai' ? 'AI ช่วยเพิ่มสินค้า' : ''}</Text><Button secondary label="ปิด" disabled={busy} onPress={() => setSheet(null)} /></View><ScrollView ref={sheetScroll} keyboardShouldPersistTaps="handled">{message && sheet !== 'payment' && sheet !== 'product' ? <Text style={s.error}>{message}</Text> : null}
    {sheet === 'discount' && <DiscountTools subtotalSatang={summary.subtotalSatang} valueSatang={gpApp ? summary.manualDiscountSatang : sales.manualDiscountSatang ?? 0} couponCode={sales.couponCode} disabled={busy || workflowLocked || !!pending} apply={applyDiscount} />}
    {sheet === 'sales' && <SalesTools onConfirm={confirmSales} value={sales} customer={customer} disabled={busy || workflowLocked || !!pending} demo={isDemo} change={changeSales} request={workflowRequest} perform={run} />}
    {sheet === 'sales' && parity?.memberCode && !isDemo && <MemberPasses value={sales} cart={cart} disabled={busy || workflowLocked || !!pending} member={member} setMember={next => { memberRef.current = next; setMember(next); }} change={changeSales} changeCart={draft => change(draft)} request={workflowRequest} perform={run} />}
    {sheet === 'paid' && paidBill && <PaidPanel key={paidBill.orderId} bill={paidBill} print={receiptPrints[paidBill.orderId]} onPrint={() => printReceipt(paidBill.orderId)} onView={() => { setReceiptOrderId(paidBill.orderId); setSheet('receipt'); }} onClose={() => setSheet(null)} />}
    {sheet === 'receipt' && receiptOrderId && <Receipt key={`${cart.userId}.${cart.storeId}.${receiptOrderId}`} orderId={receiptOrderId} request={workflowRequest} demo={isDemo} storeName={boot.store.name} header={isDemo?null:parity?.receipt}/>}
    {sheet === 'product' && product && <ProductOptions product={product} columns={productSheet.columns} variantId={variantId} optionIds={optionIds} note={note} onVariant={setVariant} onOptions={setOptions} onNote={setNote} onKeyboard={() => sheetScroll.current?.scrollToEnd({ animated: true })} />}
    {sheet === 'own-use' && !ownUseBlocked(cart, { pending: !!pending, table: !!tableTarget }) && <OwnUseBill request={workflowRequest} busy={busy} perform={run} items={ownUseItems(cart)} requestId={ownUseId(cart)} onSaved={finishOwnUse} />}
    {sheet === 'payment' && <>
      {/* ปุ่มแก้อยู่บน ยอดสรุปอยู่ล่างติดยอดที่ต้องชำระ (เดิมบรรทัดส่วนลดตัวเล็กอยู่บนสุด มองยาก) */}
      <View style={bs.toolRow}><View style={{ flex: 1 }}><Button secondary label="ลูกค้า / คูปอง" detail={salesDetail} disabled={busy||!!pending} onPress={()=>openSales('payment')} /></View><View style={{ flex: 1 }}><Button secondary label="ส่วนลดท้ายบิล" detail={summary.manualDiscountSatang ? `-${money(summary.manualDiscountSatang)}` : undefined} disabled={busy||!!pending} onPress={()=>openDiscount('payment')} /></View></View>
      <View style={[s.paymentSummary, height < 900 && { padding: 14, marginTop: 10 }]}><BillSummary summary={pending && !freshQuote ? { subtotalSatang: total, manualDiscountSatang: 0, couponCode: null, couponDiscountSatang: 0, totalSatang: total, confirmed: false } : summary} discountLabel={discountLabel} totalLabel="ยอดที่ต้องชำระ" large /></View>
      {isBeamPending(pending) ? null : <>
        <View style={s.actionRow}><Button label={gpApp?'ไรเดอร์จ่ายสด':'เงินสด'} disabled={busy||!!pending} secondary={method!=='cash'} onPress={()=>setMethod('cash')} />{gpApp&&<Button label={`${gpApp.name} โอนให้ร้าน`} disabled={busy||!!pending} secondary={method!=='delivery_app'} onPress={()=>{setMethod('delivery_app');setReceived((total/100).toFixed(2));}} />}<Button label="โอนธนาคาร" disabled={busy||!!pending} secondary={method!=='bank_transfer'} onPress={()=>setMethod('bank_transfer')} />{beamEnabled&&<Button label="Beam QR" disabled={busy||!!pending} secondary={method!=='beam'} onPress={()=>setMethod('beam')} />}{parity?.promptpay&&total>0&&<Button label="QR พร้อมเพย์" disabled={busy||!!pending} secondary={method!=='qr_promptpay'} onPress={()=>{setMethod('qr_promptpay');setReceived((total/100).toFixed(2));if(ppQr?.totalSatang!==total)void run(async()=>{const result=await workflowRequest<{qr:NativePromptPayQr}>('promptpay-qr',{totalSatang:total});setPpQr(result.qr);});}} />}{parity?.ownUse&&!isDemo&&!ownUseBlocked(cart,{pending:!!pending,table:!!tableTarget})&&<Button label="ใช้เอง" disabled={busy} secondary onPress={()=>setSheet('own-use')} />}</View>
        {method==='delivery_app'?<><Text style={s.small}>ปิดบิลโดยไม่รับเงินตอนนี้ · {gpApp?.name??'แอปเดลิเวอรี'} จะโอน {money(total)} ให้ร้านทีหลัง ยอดนี้ไม่เข้าลิ้นชักเงินสด</Text></>:method==='qr_promptpay'?<>{ppQr&&ppQr.totalSatang===total?<View style={{alignItems:'center',gap:8}}><QrImage label="QR พร้อมเพย์ของร้าน" source={{uri:ppQr.imageUri}} style={{width:240,height:240}} /><Text style={s.small}>ให้ลูกค้าสแกนจ่าย {money(total)} · ตรวจเงินเข้าบัญชีร้าน (แอปธนาคาร) ก่อนกดยืนยัน ระบบไม่ตรวจสลิปอัตโนมัติ</Text></View>:<Text style={s.small}>กำลังสร้าง QR…</Text>}</>:method==='beam'?<><Text style={s.small}>สร้าง QR ตามยอดที่ระบบตรวจแล้ว · ต้องรอ Beam ยืนยันรับเงินก่อนปิดบิล</Text></>:<>
          {method==='cash'?<CashReceived label="เงินรับ" value={received} totalSatang={total} allowRounding={!!gpApp} disabled={busy||!!pending} onChange={setReceived} />:<><Text style={s.fieldLabel}>ตรวจสอบยอดเข้าบัญชีร้านก่อนกดยืนยัน</Text><TextInput accessibilityLabel="เงินรับ" style={s.input} keyboardType="decimal-pad" value={received} onChangeText={setReceived} /></>}
          <Text style={s.small}>{isDemo?'บิลนี้เป็นการสาธิต ไม่มีการรับเงินจริง':'เงินสดต้องเปิดรอบเงินสดใน StoreOS ก่อน · การโอนไม่มีระบบตรวจสลิปอัตโนมัติ'}</Text>
        </>}
      </>}
    </>}
    {FEATURES.ai && sheet === 'ai' && <><Text style={s.muted}>พิมพ์คำสั่งเพิ่มสินค้า โดยระบุชื่อ จำนวน และตัวเลือกให้ครบ AI เสนอ แล้วคุณตรวจและยืนยัน</Text><TextInput accessibilityLabel="คำสั่ง AI" style={[s.input, { minHeight: 90 }]} multiline maxLength={500} value={utterance} onChangeText={text => { setUtterance(text); setProposal(null); }} placeholder="เพิ่มบราวนี 2 ชิ้น" /><Button label="ให้ AI เสนอรายการ" disabled={busy || !utterance.trim()} onPress={() => void run(askAi)} />{proposal && <View style={s.orderCard}>{proposal.lines.map((line, i) => <Text style={s.sectionTitle} key={i}>{line.quantity} × {line.name} · {line.choiceLabel}</Text>)}<Button label="ตรวจแล้ว เพิ่มลงบิล" disabled={busy} onPress={() => void run(async () => { if (!cartRef.current) return; await change(acceptAiProposal(cartRef.current, proposal)); setProposal(null); setSheet(null); })} /></View>}<Text style={s.small}>รุ่นนี้รับข้อความก่อน ยังไม่เปิดไมโครโฟน · ไม่อนุญาตให้ AI รับชำระ ลดราคา หรือยกเลิกบิล</Text></>}
    </ScrollView>{sheet === 'payment' && !isBeamPending(pending) ? <View style={bs.payFooter}>{message ? <Text accessibilityRole="alert" style={[s.error, { marginBottom: 0 }]}>{message}</Text> : null}{method === 'cash' ? <Text style={bs.payCash}>{cashSummary(received, total, !!gpApp)}</Text> : null}<Button primary label={payAction.label} disabled={payAction.off} onPress={() => void run(payAction.go)} /></View> : null}{sheet === 'product' && product ? <View style={bs.payFooter}>{message ? <Text accessibilityRole="alert" style={[s.error, { marginBottom: 0 }]}>{message}</Text> : null}<Button primary label="เพิ่มลงบิล" disabled={busy || workflowLocked} onPress={() => void run(addProduct)} /></View> : null}</ScreenTransition></KeyboardAvoidingView></Modal>
    <Modal visible={sheet === 'cart'} transparent animationType="slide" onRequestClose={() => !busy && setSheet(null)}><SafeAreaView style={s.scrim}><View style={[s.modal, { flex: 1 }]}><View style={s.rowBetween}><Text style={s.sectionTitle}>ตรวจรายการ</Text><Button secondary label="กลับไปเลือกสินค้า" disabled={busy} onPress={() => setSheet(null)} /></View>{cartPanel}</View></SafeAreaView></Modal>
    <ReceiptPrinter job={receiptJobs[0] ?? null} request={workflowRequest} storeName={boot.store.name} header={parity?.receipt} onDone={(job, result) => { printGuard.current.end(job.orderId); setReceiptPrints(all => ({ ...all, [job.orderId]: { busy: false, ...result } })); setReceiptJobs(queue => queue.filter(item => item.id !== job.id)); }} />
    <StationPrinter job={stationJobs[0] ?? null} request={workflowRequest} onDone={text => { if (text) setMessage(previous => previous ? `${previous} · ${text}` : text); setStationJobs(queue => queue.slice(1)); }} /></SafeAreaView>;
}
/** แถบเมนูหลัก: ข้างจอเลื่อนได้เมื่อปุ่มยาวกว่าจอ (แท็บเล็ต 7 นิ้วแนวนอน) · จอแคบเป็นแถบล่าง */
function NavBar({ rail, compact, width, children }: { rail: boolean; compact: boolean; width: number; children: React.ReactNode }) {
  if (!rail) return <View style={[s.sidebar, s.bottomNav]}>{children}</View>;
  return <ScrollView showsVerticalScrollIndicator={compact} keyboardShouldPersistTaps="handled" style={[s.sidebar, { width, flexGrow: 0, flexShrink: 0, padding: 0 }]} contentContainerStyle={{ padding: compact ? 6 : 12, gap: 10 }}>{children}</ScrollView>;
}
export default function App() {
  // หน้าโหลดซ้อนอยู่บนแอป จนกู้ session เสร็จ แล้วจางหายเผยหน้าเข้าสู่ระบบ/หน้าขายข้างใต้
  const [ready, setReady] = useState(false); const [splashDone, setSplashDone] = useState(false);
  return <SafeAreaProvider><PosApp onReady={() => setReady(true)} />{!splashDone && <AppSplash ready={ready} onFinish={() => setSplashDone(true)} />}</SafeAreaProvider>;
}

const s = StyleSheet.create({
  saleFooter: { padding: 16, gap: 12, backgroundColor: theme.surface, borderTopWidth: 1, borderColor: theme.border }, footerActions: { flexDirection: 'row', gap: 12 }, favorite: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  safe: { flex: 1, backgroundColor: theme.background }, shell: { flex: 1, flexDirection: 'row' }, main: { flex: 1, minWidth: 0 }, sidebar: { width: 88, backgroundColor: '#fff', padding: 12, gap: 10, borderRightWidth: 1, borderColor: theme.border }, bottomNav: { flexDirection: 'row', width: '100%', padding: 6, gap: 3, borderTopWidth: 1 }, logo: { alignItems: 'center', paddingVertical: 8, marginBottom: 20 }, nav: { paddingVertical: 15, borderRadius: 16, alignItems: 'center', gap: 7, minHeight: 60 }, navActive: { backgroundColor: theme.strong }, navIcon: { fontSize: 25, color: theme.muted }, navLabel: { color: theme.muted, fontSize: 12, fontWeight: '600' }, eyebrow: { color: theme.muted, fontSize: 10, fontWeight: '700', letterSpacing: 2, marginBottom: 7 }, muted: { color: theme.muted, fontSize: 14, lineHeight: 23 }, small: { color: theme.muted, fontSize: 12, lineHeight: 20 }, workspace: { flex: 1, flexDirection: 'row', minHeight: 0 }, catalog: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingHorizontal: 16, minHeight: 0 }, tileToggle: { minHeight: 50, minWidth: 50, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: theme.border, borderRadius: 13, backgroundColor: '#fff' }, tileToggleText: { color: theme.primary, fontSize: 15, fontWeight: '600' }, search: { flexShrink: 0, backgroundColor: '#fff', borderWidth: 1, borderColor: theme.border, borderRadius: 13, paddingHorizontal: 18, height: 50, fontSize: 15, color: theme.text }, categories: { flexGrow: 0, flexShrink: 0, height: 58, marginVertical: 12 }, chip: { minHeight: 48, justifyContent: 'center', borderWidth: 1, borderColor: theme.border, borderRadius: 24, paddingHorizontal: 20, paddingVertical: 11, backgroundColor: '#fff' }, chipActive: { backgroundColor: theme.strong, borderColor: theme.strong }, chipText: { color: theme.muted, fontSize: 16 }, chipTextActive: { color: '#fff', fontSize: 16 }, productGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingBottom: 25 }, product: { backgroundColor: '#fff', borderRadius: 16, padding: 12, minHeight: 140, borderWidth: 1, borderColor: theme.border, minWidth: 110 }, productArt: { height: 106, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 10, gap: 4 }, productMonogram: { color: theme.muted, fontSize: 37, fontWeight: '300' }, productKind: { fontSize: 10, color: theme.muted }, productName: { fontSize: 18, color: theme.text, fontWeight: '600', minHeight: 44, paddingHorizontal: 3 }, productPrice: { fontWeight: '700', color: theme.primary, fontSize: 16 }, plus: { fontSize: 21, color: theme.primary, backgroundColor: theme.soft, borderRadius: 9, paddingHorizontal: 7 }, rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }, cart: { backgroundColor: '#fff', borderLeftWidth: 1, borderColor: theme.border, padding: 16, flex: 1, maxWidth: 400, minHeight: 0 }, cartItems: { flex: 1, marginTop: 18 }, cartLine: { paddingVertical: 15, borderBottomWidth: 1, borderColor: theme.border }, lineName: { fontSize: 15, fontWeight: '600', color: theme.text, flexShrink: 1 }, linePrice: { color: theme.text, fontSize: 14, fontWeight: '600' }, quantityRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 10 }, step: { minWidth: 44, height: 44, borderRadius: 10, backgroundColor: theme.soft, alignItems: 'center', justifyContent: 'center' }, quantity: { fontSize: 15, fontWeight: '600' }, cartFooter: { gap: 10, paddingTop: 18, borderTopWidth: 1, borderColor: theme.border }, total: { color: theme.text, fontSize: 25, fontWeight: '700' }, sectionTitle: { color: theme.text, fontSize: 18, fontWeight: '600', lineHeight: 28 }, button: { backgroundColor: theme.strong, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center', minHeight: 48 }, buttonText: { color: '#fff', fontWeight: '600', fontSize: 14 }, secondary: { backgroundColor: theme.soft }, disabled: { opacity: .4 }, empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 70, gap: 7 }, emptyIcon: { fontSize: 40, color: theme.borderStrong, marginBottom: 10 }, notice: { color: theme.primary, backgroundColor: theme.soft, marginHorizontal: 22, marginBottom: 12, padding: 15, borderRadius: 12, lineHeight: 23 }, error: { color: theme.danger, backgroundColor: theme.soft, padding: 14, borderRadius: 10, lineHeight: 23, marginBottom: 12 }, page: { padding: 25, gap: 18, maxWidth: 1050 }, orderCard: { backgroundColor: '#fff', padding: 22, borderWidth: 1, borderColor: theme.border, borderRadius: 16, gap: 12 }, status: { color: theme.warning, fontWeight: '600', marginVertical: 8 }, actionRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginVertical: 12 }, emptyText: { textAlign: 'center', color: theme.muted, padding: 70 }, scrim: { flex: 1, backgroundColor: 'rgba(52,43,36,0.55)', justifyContent: 'center', alignItems: 'center', padding: 20 }, modal: { backgroundColor: '#fff', borderRadius: 22, padding: 16, width: '100%', maxWidth: 570, maxHeight: '95%', gap: 20 }, fieldLabel: { fontSize: 14, color: theme.text, fontWeight: '600', marginTop: 20, marginBottom: 12 }, input: { borderWidth: 1, borderColor: theme.border, backgroundColor: theme.background, borderRadius: 11, padding: 15, fontSize: 16, color: theme.text, minHeight: 50, marginBottom: 14 }, paymentSummary: { backgroundColor: theme.soft, borderRadius: 15, padding: 25, alignItems: 'center', marginTop: 15 }, paymentTotal: { fontSize: 40, color: theme.primary, fontWeight: '700', marginTop: 10 }, welcome: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 30, backgroundColor: theme.soft }, brand: { color: theme.primary, fontSize: 23, fontWeight: '800', letterSpacing: 1 }, welcomeTitle: { color: theme.text, fontSize: 36, fontWeight: '700', marginTop: 35, marginBottom: 13, textAlign: 'center' }, subtitle: { color: theme.muted, fontSize: 16, lineHeight: 27, textAlign: 'center', marginBottom: 30 }, loginCard: { maxWidth: 430, width: '100%', backgroundColor: '#fff', borderRadius: 22, padding: 25, gap: 12 },
});
/** ปุ่มแบบใหม่: หลัก (เด่นสุด) / ปกติ (ทึบ) / รอง (พื้นขาวมีขอบ) */
const bs = StyleSheet.create({
  solid: { gap: 2 },
  dense: { minHeight: 44, paddingVertical: 4, paddingHorizontal: 6 },
  text: { fontSize: 15, fontWeight: '700' },
  outline: { backgroundColor: '#fff', borderWidth: 1.5, borderColor: theme.borderStrong },
  primary: { backgroundColor: theme.primary, minHeight: 58, borderRadius: 14, shadowColor: theme.strong, shadowOpacity: 0.28, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  primaryText: { fontSize: 18, fontWeight: '800', color: '#fff' },
  primaryDisabled: { backgroundColor: theme.borderStrong, shadowOpacity: 0, elevation: 0 },
  detail: { fontSize: 13, fontWeight: '700', color: '#fff' },
  // บิลกว้าง: ปุ่มจำนวนอยู่แถวเดียวกับชื่อ เห็นรายการพร้อมกันได้มากขึ้น
  lineRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  lineText: { flex: 1, minWidth: 0 },
  toolRow: { flexDirection: 'row', gap: 10 },
  payCash: { color: theme.text, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  payFooter: { gap: 10, paddingTop: 12, borderTopWidth: 1, borderColor: theme.border },
  footerDiscount: { color: theme.success, fontWeight: '700', fontSize: 14 },
});
