// Shared helpers for the three media kinds (photo / video / audio).

/** What the file pickers accept for audio. */
export const AUDIO_ACCEPT =
  'audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/wave,audio/ogg,.mp3,.m4a,.aac,.wav,.ogg';

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg)$/i;

/** Browsers sometimes leave `type` empty for audio files, so also go by extension. */
export const isAudioFile = (f: File) => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);

/** What the file pickers accept for video. */
export const VIDEO_ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-m4v,video/ogg,.mp4,.mov,.webm,.m4v,.ogv';

const VIDEO_EXT = /\.(mp4|mov|webm|m4v|ogv)$/i;

export const isVideoFile = (f: File) => !isAudioFile(f) && (f.type.startsWith('video/') || VIDEO_EXT.test(f.name));

/**
 * An audio/video entry has its "own" cover when its preview image points at
 * something other than the media file itself; otherwise the generated cover
 * (AudioCover) / an early video frame is shown instead.
 */
export function ownCoverUrl(
  previewUrl: string | null | undefined,
  ...mediaUrls: (string | null | undefined)[]
): string | null {
  if (!previewUrl) return null;
  return mediaUrls.some((u) => u && u === previewUrl) ? null : previewUrl;
}
