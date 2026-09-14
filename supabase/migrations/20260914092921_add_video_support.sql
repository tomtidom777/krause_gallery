/*
# Add video support to gallery photos and portfolio images

1. Modified Tables
- `gallery_photos`: Added `media_type` column (text, default 'photo') to distinguish photos from videos. Added `video_url` column (text, nullable) for video proxy URLs.
- `portfolio_images`: Added `media_type` column (text, default 'photo') and `video_url` column (text, nullable).

2. Security
- No new tables. Existing RLS policies cover the new columns automatically.

3. Notes
- `media_type` defaults to 'photo' so existing rows are treated as photos.
- For videos, `preview_url` stores a thumbnail/poster image, `original_url` stores the video stream URL, and `video_url` stores the same video URL for explicit video playback.
*/

ALTER TABLE gallery_photos
  ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT 'photo',
  ADD COLUMN IF NOT EXISTS video_url text;

ALTER TABLE portfolio_images
  ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT 'photo',
  ADD COLUMN IF NOT EXISTS video_url text;
