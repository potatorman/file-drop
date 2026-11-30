const MAX_FILE_BYTES = 10 * 1024 * 1024;
const UPLOAD_ENDPOINT = "https://tempfile.org/api/upload/local";
const STORAGE_HOURS = "48";

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(PAGE, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    if (url.pathname === "/api/upload" && request.method === "POST") {
      return upload(request);
    }

    return Response.json({ error: "Not found" }, { status: 404 });
  },
};

async function upload(request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: "Cross-origin requests are not allowed" }, { status: 403 });
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_FILE_BYTES + 128 * 1024) {
    return Response.json({ error: "File exceeds the 10 MiB limit" }, { status: 413 });
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "Choose a non-empty file" }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return Response.json({ error: "File exceeds the 10 MiB limit" }, { status: 413 });
  }

  const filename = safeFilename(file.name);
  const upstreamForm = new FormData();
  upstreamForm.append(
    "files",
    new File([file], filename, { type: file.type || "application/octet-stream" }),
  );
  upstreamForm.append("expiryHours", STORAGE_HOURS);

  let upstream;
  try {
    upstream = await fetch(UPLOAD_ENDPOINT, {
      method: "POST",
      body: upstreamForm,
    });
  } catch {
    return Response.json({ error: "Could not reach the file storage service" }, { status: 502 });
  }

  let result;
  try {
    result = await upstream.json();
  } catch {
    return Response.json({ error: "The file storage service returned an invalid response" }, { status: 502 });
  }

  if (!upstream.ok || !result.success || !Array.isArray(result.files) || !result.files[0]) {
    const message = upstream.status === 429
      ? "The file storage service is rate-limited. Try again later."
      : typeof result.error === "string"
        ? result.error
        : "The file storage service could not save this upload";
    return Response.json({ error: message }, { status: upstream.status === 413 ? 413 : 502 });
  }

  const storedFile = result.files[0];
  if (typeof storedFile.id !== "string" || !/^[A-Za-z0-9_-]{6,64}$/.test(storedFile.id)) {
    return Response.json({ error: "The file storage service returned an invalid file ID" }, { status: 502 });
  }

  const directUrl = `https://tempfile.org/${storedFile.id}/download`;
  return Response.json({
    name: filename,
    size: file.size,
    url: directUrl,
    expiresAt: storedFile.expiryTime || null,
  }, { status: 201 });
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
  <p>Choose a file, upload it, and get a direct download link. No account or upload key required.</p>
  <form id="form">
    <label class="field" for="file">File</label>
    <input id="file" type="file" required>
    <small>Any supported file type. Maximum 10 MiB. Links expire after 48 hours.</small>
    <button id="submit" type="submit">Upload &amp; get direct link</button>
  </form>
  <div id="result" aria-live="polite"></div>
</main>
<script>
const form=document.querySelector('#form');
const fileInput=document.querySelector('#file');
const button=document.querySelector('#submit');
const result=document.querySelector('#result');

form.addEventListener('submit',async event=>{
  event.preventDefault();
  const file=fileInput.files[0];
  if(!file)return;

  button.disabled=true;
  result.textContent='Uploading…';

  try{
    const data=new FormData();
    data.append('file',file);

    const response=await fetch('/api/upload',{
      method:'POST',
      body:data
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

    if(body.expiresAt){
      const expiry=document.createElement('small');
      expiry.style.display='block';
      expiry.textContent='This link expires: '+new Date(body.expiresAt).toLocaleString();
      result.append(expiry);
    }
  }catch(error){
    result.textContent=error.message;
  }finally{
    button.disabled=false;
  }
});
</script>
</html>`;
