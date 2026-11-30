# File Drop

A small Cloudflare Worker upload page. Choose a file and get a direct download link. **No Cloudflare Worker secrets, GitHub token, account, or upload key are required.**

Files are stored by [TempFile.org](https://tempfile.org/) through its public upload API. The Worker returns a direct download URL.

## How it works

1. Open the deployed Worker URL.
2. Choose a file and click **Upload file**.
3. Copy the direct download link.

The page does not ask for an upload key. The Worker does not use GitHub's API or require `GITHUB_TOKEN` / `UPLOAD_KEY`.

## Limits and expiry

- This Worker accepts files up to **10 MiB**.
- Uploaded files are stored on TempFile.org and automatically deleted after **48 hours**.
- Returned links point to the direct download endpoint.
- TempFile.org documents a 100 MB per-file API maximum, a 200-request-per-hour per-IP limit, and automatic deletion after 1–48 hours. This app deliberately keeps its lower 10 MiB limit.
- TempFile.org may reject unsafe or prohibited files. Its service and API availability are outside this project's control.

**These are temporary links, not permanent hosting.** Do not use this service for backups or confidential files. Anyone with the URL can download the uploaded file until it expires.

## Deploy

1. Clone this repository.
2. Install Wrangler:

   ```sh
   npm install --save-dev wrangler
   ```

3. Log in to Cloudflare:

   ```sh
   npx wrangler login
   ```

4. Deploy:

   ```sh
   npx wrangler deploy
   ```

That's it. There are no `wrangler secret put` commands and no Worker variables to configure. The Worker proxies uploads to TempFile.org so the browser does not need to call the storage API directly.

## Local development

Run:

```sh
npx wrangler dev
```

No local secrets or `.dev.vars` file are needed.

## Abuse and availability

The upload endpoint is intentionally public because it has no shared upload key. Do not expose it as a general-purpose public upload service without monitoring usage. Configure a Cloudflare rate-limiting rule for `POST /api/upload` if the Worker URL will be shared publicly. TempFile.org also applies its own rate limits and may change or discontinue its free API.
