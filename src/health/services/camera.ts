import { Capacitor } from '@capacitor/core';
import { Camera, CameraDirection, CameraResultType, CameraSource } from '@capacitor/camera';

/** Opens the native camera in the app; returns null if cancelled. On web, callers fall back to <input type=file>. */
export async function takePhoto(source: 'camera' | 'gallery' = 'camera', front = false): Promise<Blob | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const photo = await Camera.getPhoto({
      resultType: CameraResultType.Uri,
      source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
      quality: 80,
      width: 1600,
      correctOrientation: true,
      direction: front ? CameraDirection.Front : CameraDirection.Rear,
    });
    if (!photo.webPath) return null;
    return await (await fetch(photo.webPath)).blob();
  } catch {
    return null; // user cancelled or denied
  }
}

export const isNative = () => Capacitor.isNativePlatform();
