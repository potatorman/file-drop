const MAX_FILE_BYTES = 90 * 1024 * 1024;
const RELEASE_TAG = "file-drop-uploads";
const API_VERSION = "2022-11-28";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname === "/api/upload" && request.method === "POST") {
      return upload(request, env, url);
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
};

async function upload(request, env, url) {
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) {
    return Response.json({ error: "Cross-origin requests are not allowed" }, { status: 403 });
  }

  if (!env.GITHUB_TOKEN) {
    return Response.json({
      error: "The server is missing its GITHUB_TOKEN secret. Add a fine-grained GitHub token with Contents: Read and write access to this repository in Cloudflare Worker settings.",
    }, { status: 503 });
  }

  const owner = env.GITHUB_OWNER || "potatorman";
  const repo = env.GITHUB_REPO || "file-drop";
  const filename = safeFilename(url.searchParams.get("filename") || "");
  if (!filename) {
    return Response.json({ error: "Choose a file first" }, { status: 400 });
  }

  const size = Number(request.headers.get("content-length") || 0);
  if (!Number.isSafeInteger(size) || size <= 0) {
    return Response.json({ error: "The upload size could not be determined. Please retry the upload." }, { status: 411 });
  }
  if (size > MAX_FILE_BYTES) {
    return Response.json({ error: "File exceeds the 90 MiB limit" }, { status: 413 });
  }
  if (!request.body) {
    return Response.json({ error: "The upload body is empty" }, { status: 400 });
  }

  let release;
  try {
    release = await getOrCreateRelease(env, owner, repo);
  } catch (error) {
    return Response.json({ error: error.message || "Could not prepare the GitHub release" }, { status: 502 });
  }

  if (!release.upload_url) {
    return Response.json({ error: "GitHub did not return a release upload URL" }, { status: 502 });
  }

  const assetName = `${crypto.randomUUID()}-${filename}`;
  const uploadUrl = release.upload_url.replace(/\{.*$/, "") +
    `?name=${encodeURIComponent(assetName)}&label=${encodeURIComponent(filename)}`;

  const headers = githubHeaders(env);
  headers.set("content-type", request.headers.get("content-type") || "application/octet-stream");

  let assetResponse;
  try {
    // Forward the request body as a fixed-length stream to avoid buffering large files in memory.
    const fixedLength = new FixedLengthStream(size);
    const assetUpload = fetch(uploadUrl, {
      method: "POST",
      headers,
      body: fixedLength.readable,
    });
    const forwardBody = request.body.pipeTo(fixedLength.writable);
    [assetResponse] = await Promise.all([assetUpload, forwardBody]);
  } catch {
    return Response.json({ error: "The upload was interrupted while sending the file to GitHub. Please retry." }, { status: 502 });
  }

  let asset;
  try {
    asset = await assetResponse.json();
  } catch {
    return Response.json({ error: "GitHub returned an invalid response while saving the file" }, { status: 502 });
  }

  if (!assetResponse.ok) {
    const message = assetResponse.status === 401 || assetResponse.status === 403
      ? "GitHub rejected the token. Check that GITHUB_TOKEN has Contents: Read and write permission for this repository."
      : assetResponse.status === 413
        ? "GitHub rejected this file because it is too large."
        : assetResponse.status === 422
          ? "GitHub could not attach this file to the release. Try another filename or retry."
          : "GitHub could not save this file. Please retry.";
    return Response.json({ error: message }, { status: 502 });
  }

  if (typeof asset.browser_download_url !== "string") {
    return Response.json({ error: "GitHub saved the file but did not return a download link" }, { status: 502 });
  }

  return Response.json({
    name: filename,
    size,
    url: asset.browser_download_url,
    release: RELEASE_TAG,
  }, { status: 201 });
}

async function getOrCreateRelease(env, owner, repo) {
  const apiRoot = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  const releaseUrl = `${apiRoot}/releases/tags/${encodeURIComponent(RELEASE_TAG)}`;

  let response = await fetch(releaseUrl, {
    headers: githubHeaders(env),
  });

  if (response.ok) return response.json();
  if (response.status !== 404) {
    throw new Error(response.status === 401 || response.status === 403
      ? "GitHub rejected the token. Give it Contents: Read and write access to this repository."
      : "Could not check the GitHub uploads release.");
  }

  response = await fetch(`${apiRoot}/releases`, {
    method: "POST",
    headers: githubHeaders(env),
    body: JSON.stringify({
      tag_name: RELEASE_TAG,
      name: "File Drop Uploads",
      body: "Files uploaded through the File Drop service.",
      draft: false,
      prerelease: false,
    }),
  });

  if (response.ok) return response.json();

  // Another upload may have created the release at the same time.
  if (response.status === 422) {
    const retry = await fetch(releaseUrl, { headers: githubHeaders(env) });
    if (retry.ok) return retry.json();
  }

  throw new Error(response.status === 401 || response.status === 403
    ? "GitHub rejected the token. Give it Contents: Read and write access to this repository."
    : "Could not create the GitHub uploads release.");
}

function githubHeaders(env) {
  return new Headers({
    authorization: `Bearer ${env.GITHUB_TOKEN}`,
    accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": API_VERSION,
    "content-type": "application/json",
    "user-agent": "file-drop-worker",
  });
}

function safeFilename(name) {
  const normalized = name.normalize("NFKC")
    .replace(/[\\/\0\r\n]/g, "_")
    .replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120);
  return normalized || "upload.bin";
}

const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>File Drop</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f5f7;color:#20242a;font:16px system-ui,sans-serif;min-height:100vh;display:grid;place-items:center;padding:24px}
.card{background:white;width:min(100%,520px);padding:32px;border:1px solid #e1e4e8;border-radius:16px;box-shadow:0 8px 30px #20242a0d}
h1{margin:0 0 8px;font-size:28px}
p{color:#5b6470;line-height:1.5}
.field{display:block;margin:20px 0 8px;font-weight:600}
input[type=file]{width:100%;padding:12px;border:1px solid #c9ced6;border-radius:8px;background:white}
button{margin-top:20px;width:100%;border:0;border-radius:8px;background:#1769e0;color:white;padding:13px;font-weight:700;font-size:16px;cursor:pointer}
button:disabled{opacity:.6;cursor:wait}
#result{margin-top:20px;overflow-wrap:anywhere;line-height:1.6}
#result a{color:#145ac0}
#result .copy{margin-top:12px}
small{color:#697381}
</style>
<main class="card">
  <h1>File Drop</h1>
  <p>Upload a file and get a direct download link. Files are stored in a public GitHub Release.</p>
  <form id="form">
    <label class="field" for="file">File</label>
    <input id="file" type="file" required>
    <small>Maximum file size: 90 MiB. Anyone with the link can download your file.</small>
    <button id="submit" type="submit">Upload &amp; get direct link</button>
  </form>
  <div id="result" aria-live="polite"></div>
</main>
<script>
const form=document.querySelector('#form');
const fileInput=document.querySelector('#file');
const button=document.querySelector('#submit');
const result=document.querySelector('#result');
const maxBytes=90*1024*1024;

form.addEventListener('submit',async event=>{
  event.preventDefault();
  const file=fileInput.files[0];
  if(!file)return;
  if(file.size>maxBytes){
    result.textContent='This file is larger than the 90 MiB limit.';
    return;
  }

  button.disabled=true;
  result.textContent='Uploading to GitHub Releases…';

  try{
    const endpoint='/api/upload?filename='+encodeURIComponent(file.name);
    const response=await fetch(endpoint,{
      method:'POST',
      headers:{'content-type':file.type||'application/octet-stream'},
      body:file
    });
    const body=await response.json();
    if(!response.ok)throw new Error(body.error||'Upload failed');

    result.replaceChildren(document.createTextNode('Upload complete. Direct download link: '));
    const link=document.createElement('a');
    link.href=body.url;
    link.textContent=body.url;
    link.target='_blank';
    link.rel='noopener';
    result.append(link);

    const copy=document.createElement('button');
    copy.type='button';
    copy.className='copy';
    copy.textContent='Copy direct link';
    copy.addEventListener('click',async()=>{
      try{
        await navigator.clipboard.writeText(body.url);
        copy.textContent='Copied!';
      }catch{
        copy.textContent='Copy failed — select the link above';
      }
    });
    result.append(copy);
  }catch(error){
    result.textContent=error.message;
  }finally{
    button.disabled=false;
  }
});
</script>
</html>`;
