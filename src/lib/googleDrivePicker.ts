// Loads Google's native Picker widget on demand and wraps it in small typed
// helpers. This replaces the old two-<select> folder/file browsing UI with
// the real Google Drive file browser (breadcrumbs, search, thumbnails,
// arbitrary-depth folder navigation, Shared Drive support).
//
// Requires GOOGLE_API_KEY configured server-side in addition to the OAuth
// client id/secret already needed to connect Drive — see driveApi.pickerConfig().
import { driveApi } from '@/lib/api';

// Minimal shape of the bits of the Picker API's own (untyped) global objects
// that this file actually calls — not worth pulling in @types/google.picker
// for five method calls.
interface PickerDoc {
  id: string;
  name: string;
  mimeType: string;
}

interface PickerCallbackData {
  action: string;
  docs?: PickerDoc[];
}

interface PickerView {
  setSelectFolderEnabled: (enabled: boolean) => PickerView;
  setIncludeFolders: (include: boolean) => PickerView;
  setMimeTypes: (mimeTypes: string) => PickerView;
  setMode: (mode: string) => PickerView;
}

interface PickerInstance {
  setVisible: (visible: boolean) => void;
}

interface PickerBuilder {
  setOAuthToken: (token: string) => PickerBuilder;
  setDeveloperKey: (key: string) => PickerBuilder;
  enableFeature: (feature: string) => PickerBuilder;
  setTitle: (title: string) => PickerBuilder;
  setLocale: (locale: string) => PickerBuilder;
  addView: (view: PickerView) => PickerBuilder;
  setCallback: (cb: (data: PickerCallbackData) => void) => PickerBuilder;
  build: () => PickerInstance;
}

interface GooglePickerNamespace {
  PickerBuilder: new () => PickerBuilder;
  DocsView: new (viewId: string) => PickerView;
  Feature: { SUPPORT_DRIVES: string; MULTISELECT_ENABLED: string };
  Action: { PICKED: string; CANCEL: string };
  ViewId: { FOLDERS: string; DOCS: string };
  DocsViewMode: { GRID: string };
}

interface GapiGlobal {
  load: (api: string, options: { callback: () => void; onerror: () => void }) => void;
}

declare global {
  interface Window {
    gapi?: GapiGlobal;
    google?: { picker: GooglePickerNamespace };
  }
}

let pickerLoadPromise: Promise<void> | null = null;

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Konnte ${src} nicht laden.`));
    document.head.appendChild(script);
  });
}

function ensurePickerLoaded(): Promise<void> {
  if (!pickerLoadPromise) {
    pickerLoadPromise = loadScriptOnce('https://apis.google.com/js/api.js').then(
      () =>
        new Promise<void>((resolve, reject) => {
          window.gapi!.load('picker', {
            callback: () => resolve(),
            onerror: () => reject(new Error('Google Picker konnte nicht geladen werden.')),
          });
        }),
    );
  }
  return pickerLoadPromise;
}

async function showPicker(view: PickerView, multiSelect: boolean, title: string): Promise<PickerDoc[] | null> {
  await ensurePickerLoaded();
  const { apiKey, accessToken } = await driveApi.pickerConfig();
  const google = window.google!;

  return new Promise((resolve, reject) => {
    try {
      const builder = new google.picker.PickerBuilder()
        .setOAuthToken(accessToken)
        .setDeveloperKey(apiKey)
        .enableFeature(google.picker.Feature.SUPPORT_DRIVES)
        .setTitle(title)
        .setLocale('de')
        .addView(view)
        .setCallback((data: PickerCallbackData) => {
          if (data.action === google.picker.Action.PICKED) {
            resolve(data.docs ?? []);
          } else if (data.action === google.picker.Action.CANCEL) {
            resolve(null);
          }
        });
      if (multiSelect) builder.enableFeature(google.picker.Feature.MULTISELECT_ENABLED);
      builder.build().setVisible(true);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Google Picker konnte nicht geöffnet werden.'));
    }
  });
}

export type PickedFolder = { id: string; name: string };
export type PickedFile = { id: string; name: string; mimeType: string };

/** Opens the native Drive browser for picking a single folder (at any depth). */
export async function openFolderPicker(): Promise<PickedFolder | null> {
  await ensurePickerLoaded();
  const google = window.google!;
  const view = new google.picker.DocsView(google.picker.ViewId.FOLDERS)
    .setSelectFolderEnabled(true)
    .setIncludeFolders(true)
    .setMimeTypes('application/vnd.google-apps.folder');
  const docs = await showPicker(view, false, 'Ordner wählen');
  if (!docs || docs.length === 0) return null;
  return { id: docs[0].id, name: docs[0].name };
}

/** Opens the native Drive browser for picking one or more photos/videos (at any depth). */
export async function openMediaPicker(options: {
  mediaFilter?: 'all' | 'image' | 'video';
  multiple?: boolean;
} = {}): Promise<PickedFile[]> {
  await ensurePickerLoaded();
  const google = window.google!;
  const mimeTypes =
    options.mediaFilter === 'image' ? 'image/*' : options.mediaFilter === 'video' ? 'video/*' : 'image/*,video/*';
  const view = new google.picker.DocsView(google.picker.ViewId.DOCS)
    .setIncludeFolders(true)
    .setSelectFolderEnabled(false)
    .setMimeTypes(mimeTypes)
    .setMode(google.picker.DocsViewMode.GRID);
  const docs = await showPicker(view, options.multiple ?? false, 'Fotos & Videos auswählen');
  return docs ?? [];
}
