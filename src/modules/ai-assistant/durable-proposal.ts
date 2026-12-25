// P1 — ที่เก็บข้อเสนอรอยืนยันแบบ durable (ตาราง ai_assistant_proposals)
//
// ระหว่าง "เสนอ" กับ "ยืนยัน" มีคนละ request คั่นอยู่ และบน serverless อาจคนละ instance
// ข้อเสนอจึงอยู่ในหน่วยความจำไม่ได้ — ผู้ใช้จะกดยืนยันแล้วเจอ "ไม่พบข้อเสนอ" เป็นระยะ
// โดยไม่มีรูปแบบที่อธิบายได้

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/server/integrations/supabase/database.types";
import type { ProposalRecord, ProposalStore } from "./proposal";

// ตารางไม่มีช่องเก็บคำตอบ จึงห่อรวมไว้ใน args เฉพาะการ์ดที่มีคำตอบจากใบก่อน
const PACKED_KEY = "$proposal";

function packArgs(record: ProposalRecord): Json {
  const args = (record.args ?? null) as Json;
  if (!record.answers || Object.keys(record.answers).length === 0) return args;
  return { [PACKED_KEY]: { args, answers: { ...record.answers } } };
}

function unpackArgs(raw: Json): Pick<ProposalRecord, "args" | "answers"> {
  if (raw && typeof raw === "object" && !Array.isArray(raw) && PACKED_KEY in raw) {
    const packed = raw[PACKED_KEY] as unknown as { args: unknown; answers: Record<string, string> };
    return { args: packed.args, answers: packed.answers };
  }
  return { args: raw };
}

export class DurableProposalStore implements ProposalStore {
  constructor(private readonly client: SupabaseClient<Database>) {}

  async save(record: ProposalRecord): Promise<void> {
    const { error } = await this.client.from("ai_assistant_proposals").insert({
      id: record.id,
      organization_id: record.organizationId,
      store_id: record.storeId,
      user_id: record.userId,
      session_id: record.sessionId,
      tool: record.tool,
      args: packArgs(record),
      draft_fingerprint: record.draftFingerprint,
      expires_at: new Date(record.expiresAt).toISOString(),
    });
    // เก็บไม่ได้ = ห้ามคืนการ์ดให้ผู้ใช้ เพราะกดยืนยันแล้วจะหาข้อเสนอไม่เจอ
    if (error) throw new Error("Assistant proposal save failed");
  }

  async load(id: string): Promise<ProposalRecord | null> {
    const { data, error } = await this.client
      .from("ai_assistant_proposals")
      .select("*")
      .eq("id", id)
      // ใช้ไปแล้วถือว่าไม่มี — ผู้เรียกจัดการเหมือนกันหมด (เสนอใหม่)
      .is("consumed_at", null)
      .maybeSingle();
    if (error) throw new Error("Assistant proposal lookup failed");
    if (!data) return null;
    return {
      id: data.id,
      organizationId: data.organization_id,
      storeId: data.store_id,
      userId: data.user_id,
      sessionId: data.session_id,
      tool: data.tool,
      ...unpackArgs(data.args),
      draftFingerprint: data.draft_fingerprint,
      expiresAt: Date.parse(data.expires_at),
    };
  }

  /**
   * ทำเครื่องหมายว่าใช้แล้ว แบบมีเงื่อนไข `consumed_at is null` ในคำสั่งเดียว
   *
   * ได้ 0 แถว = มีคนกดยืนยันชนะเราไปแล้ว (กดรัว/สองแท็บ) ⇒ คืน false และผู้เรียกจะไม่
   * execute — ไม่มีช่องว่างระหว่าง "ตรวจว่ายังไม่ถูกใช้" กับ "ทำเครื่องหมายว่าใช้แล้ว"
   */
  async consume(id: string): Promise<boolean> {
    const { data, error } = await this.client
      .from("ai_assistant_proposals")
      .update({ consumed_at: new Date().toISOString() })
      .eq("id", id)
      .is("consumed_at", null)
      .select("id")
      .maybeSingle();
    if (error) return false;
    return Boolean(data);
  }
}
