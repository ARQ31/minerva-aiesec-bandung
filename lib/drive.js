// Read-only Google Drive access for the Brand Assets folder, via a service
// account (no SDK: signed JWT -> access token -> Drive v3 REST).
// Env: GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY,
//      DRIVE_FOLDER_ID (defaults to the official Brand Assets folder),
//      CTA_DRIVE_ROOT_ID (the "Integrated" folder used for CTA tracking).
import { createSign } from "node:crypto";

export const DEFAULT_FOLDER_ID = "1u-084cyMwLEqBNTs5S8jriyQdiEPquoD";
const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const FILES_URL = "https://www.googleapis.com/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export function getDriveConfig(env = process.env) {
  const email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
  if (!email || !key) return null;
  return {
    email,
    // .env files usually store the PEM with literal "\n".
    privateKey: key.replace(/\\n/g, "\n"),
    folderId: env.DRIVE_FOLDER_ID || DEFAULT_FOLDER_ID,
  };
}

const b64url = (input) => Buffer.from(input).toString("base64url");

export function signServiceAccountJwt({ email, privateKey }, nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  return `${header}.${claim}.${signer.sign(privateKey, "base64url")}`;
}

let tokenCache = { key: "", token: "", expiresAt: 0 };
export function clearDriveTokenCache() {
  tokenCache = { key: "", token: "", expiresAt: 0 };
}

async function getAccessToken(cfg, signal) {
  if (tokenCache.key === cfg.email && tokenCache.expiresAt - 60_000 > Date.now()) return tokenCache.token;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signServiceAccountJwt(cfg),
    }),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(`Google token error ${res.status}`);
  tokenCache = { key: cfg.email, token: data.access_token, expiresAt: Date.now() + (data.expires_in || 3600) * 1000 };
  return data.access_token;
}

const esc = (id) => String(id).replace(/['\\]/g, "");

async function listFiles(cfg, q, { pageSize = 50, orderBy = "folder,name", signal } = {}) {
  const token = await getAccessToken(cfg, signal);
  const params = new URLSearchParams({
    q,
    pageSize: String(pageSize),
    orderBy,
    fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const res = await fetch(`${FILES_URL}?${params}`, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!res.ok) throw new Error(`Drive API error ${res.status}`);
  return (await res.json()).files || [];
}

// ---------------- CTA progress tracking ----------------
// The "Integrated" folder (sub-functional -> product -> one folder per CTA),
// shared with the service account as Viewer. Env: CTA_DRIVE_ROOT_ID.
const DRIVE_ID = /^[A-Za-z0-9_-]{10,80}$/;
export const isDriveId = (v) => typeof v === "string" && DRIVE_ID.test(v);

export function getCtaDriveRoot(env = process.env) {
  const id = String(env.CTA_DRIVE_ROOT_ID || "").trim();
  return isDriveId(id) ? id : null;
}

const CHILD_FIELDS =
  "nextPageToken,files(id,name,mimeType,createdTime,modifiedTime,size,webViewLink,parents," +
  "shortcutDetails(targetId,targetMimeType),owners(emailAddress,displayName),lastModifyingUser(emailAddress,displayName))";

async function driveGet(cfg, url, signal) {
  const token = await getAccessToken(cfg, signal);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
  if (!res.ok) throw new Error(`Drive API error ${res.status}`);
  return res;
}

// Direct children of a folder (all pages, capped at `max`).
export async function listFolderChildren(cfg, folderId, { foldersOnly = false, max = 300, signal } = {}) {
  if (!isDriveId(folderId)) throw new Error("Invalid folder id");
  const q = `'${esc(folderId)}' in parents and trashed = false${foldersOnly ? ` and mimeType = '${FOLDER_MIME}'` : ""}`;
  const out = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q,
      pageSize: "100",
      orderBy: "folder,name",
      fields: CHILD_FIELDS,
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    const data = await (await driveGet(cfg, `${FILES_URL}?${params}`, signal)).json();
    out.push(...(data.files || []));
    pageToken = data.nextPageToken || "";
  } while (pageToken && out.length < max);
  return out.slice(0, max);
}

// Files in a CTA folder and its subfolders (e.g. "Output", "Rawmat"), each
// tagged with the subfolder name it was found in. Shortcuts are listed as
// links and never followed, so the search can't leave the CTA folder.
export async function listFilesDeep(cfg, folderId, { maxDepth = 2, maxFiles = 200, signal } = {}) {
  const files = [];
  const queue = [{ id: folderId, path: "", depth: 0 }];
  let folders = 0;
  while (queue.length && files.length < maxFiles && folders < 30) {
    const { id, path, depth } = queue.shift();
    folders++;
    for (const f of await listFolderChildren(cfg, id, { signal })) {
      if (f.mimeType === FOLDER_MIME) {
        if (depth < maxDepth) queue.push({ id: f.id, path: path ? `${path}/${f.name}` : f.name, depth: depth + 1 });
      } else if (files.length < maxFiles) {
        files.push({ ...f, folderPath: path });
      }
    }
  }
  return files;
}

// Parents of a file/folder (to check a folder is inside the CTA root).
export async function getFileParents(cfg, fileId, { signal } = {}) {
  if (!isDriveId(fileId)) throw new Error("Invalid file id");
  const params = new URLSearchParams({ fields: "id,name,mimeType,parents", supportsAllDrives: "true" });
  return (await driveGet(cfg, `${FILES_URL}/${esc(fileId)}?${params}`, signal)).json();
}

// Folder names from below rootId down to folderId (e.g. ["03. Braman",
// "01. LFYI", "Feeds Des"]), or null when folderId is not a folder inside
// rootId. Walks up at most 8 levels. [] means folderId is the root itself.
export async function folderPathInside(cfg, folderId, rootId, { signal } = {}) {
  if (!isDriveId(folderId) || !isDriveId(rootId)) return null;
  const names = [];
  let current = folderId;
  for (let i = 0; i < 8 && current; i++) {
    if (current === rootId) return names;
    const meta = await getFileParents(cfg, current, { signal });
    if (meta.mimeType !== FOLDER_MIME) return null;
    names.unshift(String(meta.name || "").slice(0, 80));
    current = meta.parents?.[0];
  }
  return null;
}

// Google Doc -> plain text (Drive export, capped).
export async function exportDocText(cfg, fileId, { maxChars = 20000, signal } = {}) {
  if (!isDriveId(fileId)) throw new Error("Invalid file id");
  const res = await driveGet(cfg, `${FILES_URL}/${esc(fileId)}/export?mimeType=text%2Fplain`, signal);
  return (await res.text()).slice(0, maxChars);
}

// Raw bytes of a small uploaded file (e.g. a .docx rawmat).
export async function downloadFile(cfg, fileId, { maxBytes = 5 * 1024 * 1024, signal } = {}) {
  if (!isDriveId(fileId)) throw new Error("Invalid file id");
  const res = await driveGet(cfg, `${FILES_URL}/${esc(fileId)}?alt=media&supportsAllDrives=true`, signal);
  const len = Number(res.headers.get("content-length") || 0);
  if (len > maxBytes) throw new Error("File too large");
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) throw new Error("File too large");
  return buf;
}

function toItem(f) {
  return {
    name: String(f.name || "").slice(0, 150),
    type: f.mimeType === FOLDER_MIME ? "folder" : String(f.mimeType || "file").split("/").pop().replace("vnd.google-apps.", ""),
    modified: f.modifiedTime ? f.modifiedTime.slice(0, 10) : null,
    link: typeof f.webViewLink === "string" && f.webViewLink.startsWith("https://") ? f.webViewLink : null,
  };
}

// { folder?: name to look inside, recentDays?: list files changed recently }
export async function browseDrive(cfg, { folder, recentDays, signal } = {}) {
  const root = await listFiles(cfg, `'${esc(cfg.folderId)}' in parents and trashed = false`, { signal });
  const folders = root.filter((f) => f.mimeType === FOLDER_MIME);

  if (folder) {
    const needle = String(folder).toLowerCase().trim();
    const match = folders.find((f) => f.name.toLowerCase() === needle) || folders.find((f) => f.name.toLowerCase().includes(needle));
    if (!match) return { error: `Folder "${String(folder).slice(0, 60)}" not found.`, folders: folders.map((f) => f.name) };
    const files = await listFiles(cfg, `'${esc(match.id)}' in parents and trashed = false`, { pageSize: 30, orderBy: "modifiedTime desc", signal });
    return { folder: toItem(match), items: files.map(toItem) };
  }

  if (recentDays) {
    const days = Math.min(90, Math.max(1, Number(recentDays) || 7));
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const lists = await Promise.all(
      folders.slice(0, 16).map((f) =>
        listFiles(cfg, `'${esc(f.id)}' in parents and trashed = false and modifiedTime > '${since}'`, { pageSize: 5, orderBy: "modifiedTime desc", signal })
          .then((files) => files.map((x) => ({ ...toItem(x), folder: f.name })))
          .catch(() => [])
      )
    );
    const rootRecent = root.filter((f) => f.mimeType !== FOLDER_MIME && f.modifiedTime > since).map(toItem);
    const items = [...rootRecent, ...lists.flat()].sort((a, b) => (b.modified || "").localeCompare(a.modified || "")).slice(0, 15);
    return { recentDays: days, items };
  }

  return { items: root.map(toItem) };
}
