import { z } from 'zod';
import {
  addStoreSongAction,
  advancePlayerAction,
  getPlayHistoryAction,
  getPlayerStateAction,
  playBaseTrackAction,
  playPreviousAction,
  playQueueItemAction,
  removeQueueItemAction,
  removeStoreSongAction,
  reportPlaybackAction,
  searchPlayerMusicAction,
} from '@/app/player/[storeSlug]/actions';
import { getOrganizationBillingState } from '@/modules/billing/billing-service';
import { DEFAULT_BILLING_STATE, getPlanFeatures, type BillingState } from '@/modules/billing/types';
import { getMusicPlayerSettings } from '@/modules/music-requests/repository';
import { getStore } from '@/modules/stores/repository';
import { logSystemEvent } from '@/modules/system/event-log';
import type { NativeMusicOpen, NativeMusicState, NativeMusicTrack } from './parity-contracts';

/**
 * เครื่องเล่นเพลงในแอป POS — ใช้ action ชุดเดียวกับ /player/[storeSlug] ของเว็บ
 * ด่านเดียวกับหน้าเว็บ: สิทธิ์ orders.manage_qr + แพ็กเกจมีขอเพลง + ใบอนุญาตขอเพลงอนุมัติแล้ว
 */
export interface NativeMusicScope { storeId: string; organizationId: string; userId: string; can: (permission: string) => boolean }
type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (error: string, status = 400): Result => ({ status, body: { error } });

const GATE_TTL_MS = 60_000;
const gates = new Map<string, { allowed: boolean; at: number }>();

/** แพ็กเกจ + ใบอนุญาต — จำผล 60 วิ ต่อ instance (ช่วยลดคำถาม ไม่ใช่ที่เก็บกลาง) เพราะแอปถามสถานะเพลงทุก 10 วิ */
export async function isNativeMusicAllowed(scope: NativeMusicScope, billing?: BillingState): Promise<boolean> {
  if (!scope.can('orders.manage_qr')) return false;
  const key = `${scope.organizationId}:${scope.storeId}`;
  const hit = gates.get(key);
  if (hit && Date.now() - hit.at < GATE_TTL_MS) return hit.allowed;
  const state = billing ?? (await getOrganizationBillingState(scope.organizationId)) ?? DEFAULT_BILLING_STATE;
  let allowed = false;
  if (getPlanFeatures(state).musicRequest) {
    const store = await getStore(scope.storeId);
    if (store.error) return false; // อ่านไม่ได้ = ยังไม่ให้ แต่ไม่จำผลไว้
    allowed = store.data?.musicLicenseStatus === 'approved';
  }
  gates.set(key, { allowed, at: Date.now() });
  return allowed;
}

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
const title = z.string().max(300);
const control = z.discriminatedUnion('action', [
  z.object({ action: z.literal('next'), interrupted: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('previous') }).strict(),
  z.object({ action: z.literal('play-request'), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('remove-request'), id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('play-song'), videoId, title }).strict(),
  z.object({ action: z.literal('add-song'), videoId, title }).strict(),
  z.object({ action: z.literal('remove-song'), videoId }).strict(),
  z.object({ action: z.literal('report'), videoId, state: z.enum(['playing', 'paused']), positionSeconds: z.number().finite().min(0).max(21600) }).strict(),
]);

const trackDto = (next: Awaited<ReturnType<typeof advancePlayerAction>>['next']): NativeMusicTrack | null =>
  next ? { videoId: next.youtubeVideoId, title: next.title ?? '', source: next.source === 'base' ? 'base' : 'request' } : null;

export async function nativeMusic(operation: string, body: unknown, scope: NativeMusicScope): Promise<Result> {
  if (!scope.can('orders.manage_qr')) return fail('ไม่มีสิทธิ์ใช้เครื่องเล่นเพลง', 403);
  if (!(await isNativeMusicAllowed(scope))) return fail('แพ็กเกจหรือใบอนุญาตขอเพลงของร้านยังไม่พร้อมใช้เครื่องเล่นเพลง', 403);

  switch (operation) {
    case 'music-open': {
      const settings = await getMusicPlayerSettings(scope.storeId, scope.organizationId);
      if (settings.error) return fail('โหลดการตั้งค่าเครื่องเล่นไม่สำเร็จ', 502);
      const playerEnabled = settings.data?.playerEnabled ?? false;
      await logSystemEvent({ level: 'info', source: 'native-pos.music', action: 'musicOpen', message: 'เปิดเครื่องเล่นเพลงในแอป POS', organizationId: scope.organizationId, storeId: scope.storeId, actorUserId: scope.userId, context: { playerEnabled } }).catch(() => undefined);
      return ok({ playerEnabled } satisfies NativeMusicOpen);
    }
    case 'music-state': {
      const state = await getPlayerStateAction();
      if (state.error) return fail(state.error, 409);
      return ok({
        upcoming: state.upcoming,
        basePlaylist: state.basePlaylist,
        interrupt: state.interrupt,
        waitingOnBase: state.waitingOnBase,
        interruptBaseOnRequest: state.interruptBaseOnRequest,
        customerScreenEnabled: state.customerScreenEnabled,
      } satisfies NativeMusicState);
    }
    case 'music-history': {
      const result = await getPlayHistoryAction();
      if (result.error) return fail(result.error, 409);
      return ok({ history: result.history.map((h) => ({ id: h.id, videoId: h.youtubeVideoId ?? null, title: h.title ?? h.youtubeVideoId ?? '—', source: h.source === 'base' ? 'base' : 'request', playedAt: h.playedAt })) });
    }
    case 'music-search': {
      const parsed = z.object({ query: z.string().trim().min(1).max(100) }).strict().safeParse(body);
      if (!parsed.success) return fail('พิมพ์ชื่อเพลงหรือศิลปินที่ต้องการค้นหา');
      const result = await searchPlayerMusicAction(parsed.data.query);
      if (result.error) return fail(result.error, 409);
      return ok({ results: result.results });
    }
    case 'music-control': {
      const parsed = control.safeParse(body);
      if (!parsed.success) return fail('คำสั่งเครื่องเล่นเพลงไม่ถูกต้อง');
      const input = parsed.data;
      if (input.action === 'next' || input.action === 'previous' || input.action === 'play-request' || input.action === 'play-song') {
        const result =
          input.action === 'next' ? await advancePlayerAction({ interrupted: input.interrupted === true })
          : input.action === 'previous' ? await playPreviousAction()
          : input.action === 'play-request' ? await playQueueItemAction(input.id)
          : await playBaseTrackAction(input.videoId, input.title);
        if (result.error) return fail(result.error, 409);
        return ok({ next: trackDto(result.next) });
      }
      const result =
        input.action === 'remove-request' ? await removeQueueItemAction(input.id)
        : input.action === 'add-song' ? await addStoreSongAction(input.videoId, input.title)
        : input.action === 'remove-song' ? await removeStoreSongAction(input.videoId)
        : await reportPlaybackAction({ videoId: input.videoId, state: input.state, positionSeconds: input.positionSeconds });
      if (result.error) return fail(result.error, 409);
      return ok({ done: true });
    }
    default:
      return fail('ไม่พบคำสั่งเครื่องเล่นเพลง', 404);
  }
}
