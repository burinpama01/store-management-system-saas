import { NextResponse } from "next/server";
import { getPublicFloorPlan } from "@/modules/store-website/public-floor-plan-repository";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const headers = { "Cache-Control": "no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params;
    const snapshot = await getPublicFloorPlan(slug);
    if (!snapshot) return NextResponse.json({ error: "not_available" }, { status: 404, headers });
    return NextResponse.json(snapshot, { headers });
  } catch {
    return NextResponse.json({ error: "not_available" }, { status: 503, headers });
  }
}
