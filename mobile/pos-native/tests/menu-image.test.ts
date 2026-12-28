import { expect, it, vi } from 'vitest';
vi.mock('../modules/pos-device', () => ({ posDevice: { thumb: null } }));
import { forgetMenuImage, loadMenuImage } from '../src/menu-image';

const url = (n: number) => `https://cdn.example.test/${n}/image.jpg`;
it('asks the device once per picture, even when many cards ask together', async () => {
  const thumb = vi.fn(async (u: string) => 'file:///' + u.length);
  const both = await Promise.all([loadMenuImage(url(1), thumb), loadMenuImage(url(1), thumb)]);
  expect(both[0]).toBe(both[1]); await loadMenuImage(url(1), thumb);
  expect(thumb).toHaveBeenCalledTimes(1);
});
it('a changed picture has a new URL, so the new picture is fetched', async () => {
  const thumb = vi.fn(async (u: string) => 'file:///' + u); await loadMenuImage(url(2), thumb);
  expect(await loadMenuImage(url(3), thumb)).toBe('file:///' + url(3)); expect(thumb).toHaveBeenCalledTimes(2);
});
it('failure is not remembered, and a cleared file is made again', async () => {
  const thumb = vi.fn<(u: string) => Promise<string>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('file:///a');
  expect(await loadMenuImage(url(4), thumb)).toBeNull(); expect(await loadMenuImage(url(4), thumb)).toBe('file:///a');
  forgetMenuImage(url(4)); await loadMenuImage(url(4), thumb); expect(thumb).toHaveBeenCalledTimes(3);
});
it('devices without the helper and non-https pictures use the URL as before', async () => {
  expect(await loadMenuImage(url(5))).toBeNull(); const thumb = vi.fn(); expect(await loadMenuImage('http://x/y', thumb)).toBeNull(); expect(thumb).not.toHaveBeenCalled();
});
