import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type ExportResult = 'shared' | 'saved' | 'cancelled';

/**
 * Hands a text file to the user.
 * - Android app: writes it to the app's cache and opens the system share sheet
 *   (Save to Files / Drive / WhatsApp / Gmail…). The WebView can't do browser downloads.
 * - Browser: Web Share if available, else a normal download.
 */
export async function exportTextFile(name: string, content: string, mime: string): Promise<ExportResult> {
  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: name, files: [written.uri], dialogTitle: 'Save or send your SubiPulse file' });
      return 'shared';
    } catch (e) {
      // Closing the share sheet throws "Share canceled" — not an error for the user.
      if (e instanceof Error && /cancel/i.test(e.message)) return 'cancelled';
      throw e;
    }
  }
  const file = new File([content], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && navigator.share) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'saved';
}
