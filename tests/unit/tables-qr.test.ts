import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("table management + QR codes (Batch 3)", () => {
  it("repository exposes table CRUD scoped to store", () => {
    const repo = read("src/modules/stores/repository.ts");
    expect(repo).toContain("export async function listManagedTables");
    expect(repo).toContain("export async function createTable");
    expect(repo).toContain("export async function updateTable");
    expect(repo).toContain("export async function deleteTable");
    // writes must be scoped by store_id
    expect(repo).toContain('.eq("store_id", storeId)');
  });

  it("settings/tables actions enforce permission + nav link present", () => {
    const actions = read("src/app/(dashboard)/settings/tables/actions.ts");
    expect(actions).toContain('requirePermission("settings.view")');
    expect(actions).toContain("saveTableAction");
    expect(actions).toContain("deleteTableAction");

    const manager = read("src/app/(dashboard)/settings/tables/TablesManager.tsx");
    expect(manager).toContain("/qr/${storeSlug}/${t.id}"); // QR encodes customer URL
    expect(manager).toContain("window.print()");
    expect(manager).toContain("QrCode");

    const layout = read("src/app/(dashboard)/settings/settings-tabs.ts");
    expect(layout).toContain('href: "/settings/tables"');
    expect(layout).toContain('resolved.can("settings.manage_store")');
  });
});

describe("service request reason chooser", () => {
  it("customer can attach a reason (note) and only call-staff via chooser", () => {
    const actions = read("src/app/qr/[storeSlug]/[tableId]/actions.ts");
    expect(actions).toContain("reason?: string");
    expect(actions).toContain("p_note: note");

    const app = read("src/app/qr/[storeSlug]/[tableId]/QrOrderingApp.tsx");
    expect(app).toContain("onService");
    // service buttons are now store-configurable (label + enable/disable)
    expect(app).toContain("serviceButtons");
    const panel = read("src/app/qr/[storeSlug]/[tableId]/TableServicePanel.tsx");
    expect(panel).toContain("buttons.filter((button) => button.enabled)");
    expect(app).toContain("เรียกพนักงาน");

    // default button labels (incl. water / condiment) live in the shared config
    const types = read("src/modules/qr-ordering/types.ts");
    expect(types).toContain("ขอเช็คบิล");
    expect(types).toContain("ขอน้ำเพิ่ม");
    expect(types).toContain("ขอน้ำจิ้มเพิ่ม");

    const board = read("src/app/(dashboard)/qr-orders/QrOrdersBoard.tsx");
    expect(board).toContain("req.note");
  });
});
