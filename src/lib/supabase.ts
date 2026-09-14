import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export type Gallery = {
  id: string;
  name: string;
  date: string;
  venue: string;
  description: string;
  cover_url: string;
  published: boolean;
  drive_folder_id: string | null;
  created_at: string;
  updated_at: string;
};

export type GalleryPhoto = {
  id: string;
  gallery_id: string;
  title: string;
  preview_url: string;
  original_url: string;
  sort_order: number;
  media_type: string;
  video_url: string | null;
  created_at: string;
};

export type PortfolioSettings = {
  id: number;
  title: string;
  description: string;
};

export type PortfolioImage = {
  id: string;
  title: string;
  description: string;
  image_url: string;
  sort_order: number;
  media_type: string;
  video_url: string | null;
  created_at: string;
};

export type DriveFolder = {
  id: string;
  name: string;
};

export type SiteSettings = {
  id: number;
  hero_title: string;
  hero_subtitle: string;
  about_title: string;
  about_subtitle: string;
  about_instagram: string;
  about_email: string;
  about_phone: string;
  updated_at: string;
};

export type GalleryLink = {
  id: string;
  gallery_id: string;
  token: string;
  created_at: string;
};
