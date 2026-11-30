# File Drop

A Cloudflare Worker upload page that stores files as assets in a public GitHub Release and returns their direct download URLs.

## How it works

1. Open the deployed Worker URL.
2. Choose a file up to **90 MiB** and click **Upload & get direct link**.
3. Copy the direct GitHub download link.

Uploads are attached to one release with the tag `file-drop-uploads`. Every asset gets a unique name so repeated uploads of the same filename do not overwrite each other.

## Limits

- This app accepts files up to **90 MiB** per upload.
- GitHub Releases supports individual assets under 2 GiB, but the Cloudflare Free/Pro request-body limit is 100 MB. This Worker uses a 90 MiB application limit to leave room below that platform limit.
- Files remain available until the release asset or the release is deleted.
- The repository must be public for anonymous direct downloads.
- GitHub allows up to 1,000 assets on a single release.

## Required secret

GitHub requires authentication to create releases and upload assets. Set one Cloudflare Worker secret:

- `GITHUB_TOKEN`: a GitHub fine-grained personal access token limited to this repository, with **Contents: Read and write** permission.

Do not put this token in the browser, `wrangler.toml`, or a committed source file. The browser never receives the token. The old `UPLOAD_KEY` is no longer used.

### Create the token

1. Open GitHub **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Generate a token with access to **only** `potatorman/file-drop`.
3. Under Repository permissions, set **Contents** to **Read and write**. No other repository permissions are needed.
4. Create the token and copy it.

### Add it to Cloudflare

1. Open Cloudflare Dashboard → **Workers & Pages** → `file-drop`.
2. Open **Settings → Variables and Secrets** (the label may appear as **Settings → Variables**).
3. Add a secret named `GITHUB_TOKEN` and paste the token as its value.
4. Save, then deploy/redeploy the Worker.

The repository's `wrangler.toml` already sets `GITHUB_OWNER` and `GITHUB_REPO` to `potatorman/file-drop`. No `UPLOAD_KEY` is required.

## Deploy

Connect this repository to the Worker using Cloudflare's Git integration, or deploy with Wrangler:

```sh
npm install --save-dev wrangler
npx wrangler login
npx wrangler deploy
```

## Security and abuse

The upload page has no public upload-key prompt, so anyone who can reach the Worker can use its GitHub token indirectly to add public assets. Configure a Cloudflare rate-limiting rule for `POST /api/upload` and monitor the release. Uploaded files are public; do not upload confidential data. GitHub API secondary rate limits may temporarily reject bursts of uploads.
