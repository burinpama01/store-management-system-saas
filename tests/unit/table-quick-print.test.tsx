// @vitest-environment jsdom
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {beforeEach,describe,expect,it,vi} from "vitest";
import "../setup/react";
import type {ReceiptData} from "@/modules/printing/types";
import {tablePrintFingerprint,tableQuickPrintMessage} from "@/modules/printing/table-quick-print";
import {buildTableBillReceipt} from "@/modules/printing/table-bill-receipt";
const m=vi.hoisted(()=>({load:vi.fn(),copy:vi.fn(),print:vi.fn()}));
vi.mock("@/app/pos/table-quick-print-actions",()=>({loadTableQuickPrintAction:m.load,loadTableKitchenCopyAction:m.copy}));
vi.mock("@/modules/printing/receipt-printer",()=>({autoPrintReceipt:m.print}));
import {TableQuickPrintModal} from "@/app/pos/TableQuickPrintModal";
const doc=(total:number):ReceiptData=>({storeName:"test",showTaxId:false,orderNumber:"TABLE-A1",tableNumber:"A1",items:[],subtotal:total,discount:0,total,payments:[],paymentStatus:"unpaid",showQrPayment:false,paperWidth:"80mm",printedAt:"2026-12-27T00:00:00Z"});
const result=(total:number)=>({ok:true,snapshot:{storeId:"s",tableId:"a",tableLabel:"A1",sessionStartedAt:"x",fingerprint:"same",qr:null,unpaid:doc(total),printers:[],kitchenCopies:[]}});
async function open(){await act(async()=>{render(<TableQuickPrintModal storeId="s" tableId="a" tableLabel="A1" onClose={vi.fn()}/>);});}
async function press(){await act(async()=>fireEvent.click(screen.getByRole("button",{name:/พิมพ์ใบตรวจรายการ/})));}
describe("quick print from table",()=>{
 beforeEach(()=>{m.load.mockReset();m.copy.mockReset();m.print.mockReset().mockResolvedValue({channel:"configured",hubOnline:false});});
 it("prints the freshly loaded unpaid receipt, not a paid receipt; queued is not confirmed paper",async()=>{m.load.mockResolvedValue(result(125));await open();await press();expect(m.print).toHaveBeenCalledTimes(1);expect(m.print.mock.calls[0][0].browser.paymentStatus).toBe("unpaid");expect(screen.getByText(/Hub ออฟไลน์/)).toBeVisible();});
 it("detects bill changes between display and print; review new amount before retry",async()=>{m.load.mockResolvedValueOnce(result(125)).mockResolvedValue(result(150));await open();await press();expect(m.print).not.toHaveBeenCalled();expect(screen.getByText(/ยอดเปลี่ยนแล้ว/)).toBeVisible();expect(screen.getByRole("button",{name:/150/})).toBeVisible();await press();expect(m.print.mock.calls[0][0].browser.total).toBe(150);});
 it("requires review if order identity changes even when printed amount is identical",async()=>{m.load.mockResolvedValueOnce(result(125)).mockResolvedValue({ok:true,snapshot:{...result(125).snapshot,fingerprint:"new"}});await open();await press();expect(m.print).not.toHaveBeenCalled();expect(screen.getByText(/ข้อมูลรอบโต๊ะหรือยอดเปลี่ยนแล้ว/)).toBeVisible();});
 it("never retries a failed or unknown print automatically",async()=>{m.load.mockResolvedValue(result(125));m.print.mockRejectedValue(new Error("timeout"));await open();await press();expect(m.print).toHaveBeenCalledTimes(1);expect(screen.getByText(/ยังยืนยันผลพิมพ์ไม่ได้/)).toBeVisible();expect(screen.getByRole("button",{name:/พิมพ์ใบตรวจรายการ/})).toBeDisabled();});
 it("requires explicit order selection for kitchen copy; does not call print before selection",async()=>{m.load.mockResolvedValue({ok:true,snapshot:{...result(125).snapshot,kitchenCopies:[{orderId:"ord",orderNumber:"42"}]}});m.copy.mockResolvedValue({ok:true,data:{...doc(0),ticketMode:"kitchen",stationName:"สำเนา COPY",isReprint:true},printers:[]});await open();expect(screen.getByRole("button",{name:/พิมพ์สำเนา/})).toBeDisabled();fireEvent.change(screen.getByRole("combobox"),{target:{value:"ord"}});await act(async()=>fireEvent.click(screen.getByRole("button",{name:/พิมพ์สำเนา/})));expect(m.copy).toHaveBeenCalledWith({storeId:"s",tableId:"a",orderId:"ord"});expect(m.print.mock.calls[0][0].browser.isReprint).toBe(true);});
 it("fingerprints ignore printedAt but include document total and payment state",()=>{expect(tablePrintFingerprint({...doc(125),printedAt:"new"})).toBe(tablePrintFingerprint(doc(125)));expect(tablePrintFingerprint(doc(125))).not.toBe(tablePrintFingerprint(doc(150)));expect(tableQuickPrintMessage({channel:"pdf"})).toContain("หน้าต่างพิมพ์");});
 it("shared receipt builder hides QR for Beam and paid documents",()=>{const bill={tableId:"a",tableNumber:"A1",qrOrders:[],tickets:[],qrTotal:125,ticketTotal:0,grandTotal:125};const settings={promptpayId:"0812345678",paperWidth:"80mm"} as Parameters<typeof buildTableBillReceipt>[1];expect(buildTableBillReceipt(bill,settings,"s",{status:"unpaid"},true).promptpayId).toBeUndefined();expect(buildTableBillReceipt(bill,settings,"s",{status:"paid",method:"cash"}).showQrPayment).toBe(false);});
});
