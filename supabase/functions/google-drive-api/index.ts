import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

async function getValidAccessToken(): Promise<string | null> {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: tokenRow } = await supabase
    .from("drive_tokens")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  if (!tokenRow) return null;

  const now = new Date();
  const expires = new Date(tokenRow.expires_at);

  if (expires.getTime() - now.getTime() < 300000) {
    const clientId = Deno.env.get("GOOGLE_CLIENT_ID")!;
    const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET")!;

    const refreshRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: tokenRow.refresh_token,
        grant_type: "refresh_token",
      }),
    });

    if (!refreshRes.ok) return null;

    const refreshed = await refreshRes.json();
    const newExpiry = new Date(Date.now() + (refreshed.expires_in ?? 3600) * 1000).toISOString();

    await supabase.from("drive_tokens").update({
      access_token: refreshed.access_token,
      expires_at: newExpiry,
      updated_at: new Date().toISOString(),
    }).eq("id", 1);

    return refreshed.access_token;
  }

  return tokenRow.access_token;
}

function verifyAuth(req: Request): boolean {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7);
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1]));
    if (payload.exp && Date.now() >= payload.exp * 1000) return false;
    return payload.role === "authenticated" || payload.aud?.includes("authenticated");
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const path = url.pathname.replace("/functions/v1/google-drive-api", "");

    // Image proxy is public (loaded by <img> tags, no auth header possible)
    if (path === "/image" && req.method === "GET") {
      const accessToken = await getValidAccessToken();
      if (!accessToken) {
        return new Response("Drive not connected", {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "text/plain" },
        });
      }

      const fileId = url.searchParams.get("file_id");
      const size = url.searchParams.get("size") ?? "full";

      if (!fileId) {
        return new Response("Missing file_id", {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "text/plain" },
        });
      }

      let imageUrl: string;
      let fetchHeaders: Record<string, string> = {};

      if (size === "thumbnail") {
        imageUrl = `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`;
      } else {
        imageUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`;
        fetchHeaders["Authorization"] = `Bearer ${accessToken}`;
      }

      const imgRes = await fetch(imageUrl, { headers: fetchHeaders });

      if (!imgRes.ok) {
        return new Response("Image not found", {
          status: imgRes.status,
          headers: { ...corsHeaders, "Content-Type": "text/plain" },
        });
      }

      const contentType = imgRes.headers.get("Content-Type") ?? "image/jpeg";
      const imageBuffer = await imgRes.arrayBuffer();

      return new Response(imageBuffer, {
        headers: {
          ...corsHeaders,
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    // All other endpoints require authentication
    if (!verifyAuth(req)) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const accessToken = await getValidAccessToken();
    if (!accessToken) {
      return new Response(JSON.stringify({ error: "Google Drive not connected" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // GET /folders — list folders
    if (path === "/folders" && req.method === "GET") {
      const driveRes = await fetch(
        "https://www.googleapis.com/drive/v3/files?q=mimeType%3D'application%2Fvnd.google-apps.folder'&fields=files(id,name)&orderBy=name&pageSize=200",
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );

      if (!driveRes.ok) {
        return new Response(JSON.stringify({ error: "Failed to list folders" }), {
          status: driveRes.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const data = await driveRes.json();
      return new Response(JSON.stringify(data), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // GET /files?q=<query> — list files matching a Drive query
    if (path === "/files" && req.method === "GET") {
      const q = url.searchParams.get("q");
      if (!q) {
        return new Response(JSON.stringify({ error: "Missing q parameter" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const driveRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType)&orderBy=name&pageSize=1000`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      if (!driveRes.ok) {
        return new Response(JSON.stringify({ error: "Failed to list files" }), {
          status: driveRes.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const data = await driveRes.json();
      return new Response(JSON.stringify(data), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // GET /sync?folder_id=X&gallery_id=Y — sync photos from folder to gallery
    if (path === "/sync" && req.method === "GET") {
      const folderId = url.searchParams.get("folder_id");
      const galleryId = url.searchParams.get("gallery_id");

      if (!folderId || !galleryId) {
        return new Response(JSON.stringify({ error: "Missing folder_id or gallery_id" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const query = encodeURIComponent(`'${folderId}' in parents and (mimeType contains 'image/' or mimeType contains 'video/') and trashed=false`);
      const driveRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,mimeType,thumbnailLink,webViewLink)&orderBy=name&pageSize=1000`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );

      if (!driveRes.ok) {
        return new Response(JSON.stringify({ error: "Failed to list files" }), {
          status: driveRes.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const filesData = await driveRes.json();
      const files = (filesData.files ?? []) as Array<{
        id: string;
        name: string;
        mimeType: string;
        thumbnailLink: string;
        webViewLink: string;
      }>;

      const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      );

      const { data: existing } = await supabase
        .from("gallery_photos")
        .select("preview_url")
        .eq("gallery_id", galleryId);

      const existingIds = new Set(
        (existing ?? []).map((p: { preview_url: string }) => p.preview_url),
      );

      const proxyBase = `${url.origin}/functions/v1/google-drive-api/image`;
      const photosToInsert = files
        .filter((f) => !existingIds.has(`${proxyBase}?file_id=${f.id}&size=thumbnail`))
        .map((f, idx) => {
          const isVideo = f.mimeType?.includes("video/") ?? false;
          return {
            gallery_id: galleryId,
            title: f.name.replace(/\.[^/.]+$/, ""),
            preview_url: `${proxyBase}?file_id=${f.id}&size=thumbnail`,
            original_url: `${proxyBase}?file_id=${f.id}&size=full`,
            video_url: isVideo ? `${proxyBase}?file_id=${f.id}&size=full` : null,
            media_type: isVideo ? "video" : "photo",
            sort_order: (existing?.length ?? 0) + idx + 1,
          };
        });

      let inserted = 0;
      if (photosToInsert.length > 0) {
        const { data: insertedRows } = await supabase
          .from("gallery_photos")
          .insert(photosToInsert)
          .select("id");
        inserted = insertedRows?.length ?? 0;
      }

      return new Response(JSON.stringify({
        total: files.length,
        inserted,
        skipped: files.length - inserted,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown endpoint" }), {
      status: 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
