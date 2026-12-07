import { afterEach, describe, expect, it, vi } from 'vitest';

const writeFile = vi.fn(async () => ({ uri: 'file:///cache/subipulse-backup.json' }));
const share = vi.fn(async () => ({}));
let native = true;
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native } }));
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile: (...a: unknown[]) => writeFile(...(a as [])) }, Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' } }));
vi.mock('@capacitor/share', () => ({ Share: { share: (...a: unknown[]) => share(...(a as [])) } }));

describe('exportTextFile', () => {
  afterEach(() => {
    vi.clearAllMocks();
    native = true;
  });

  it('in the Android app: writes to cache and opens the share sheet with the file', async () => {
    const { exportTextFile } = await import('./exportFile');
    expect(await exportTextFile('subipulse-backup.json', '{"a":1}', 'application/json')).toBe('shared');
    expect(writeFile).toHaveBeenCalledWith({ path: 'subipulse-backup.json', data: '{"a":1}', directory: 'CACHE', encoding: 'utf8' });
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ files: ['file:///cache/subipulse-backup.json'] }));
  });

  it('closing the share sheet is not an error', async () => {
    share.mockRejectedValueOnce(new Error('Share canceled'));
    const { exportTextFile } = await import('./exportFile');
    expect(await exportTextFile('x.csv', 'a', 'text/csv')).toBe('cancelled');
  });

  it('in a browser: falls back to a download', async () => {
    native = false;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const { exportTextFile } = await import('./exportFile');
    expect(await exportTextFile('x.csv', 'a', 'text/csv')).toBe('saved');
    expect(click).toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
  });
});
