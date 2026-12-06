# Product Demo Studio

A complete single-owner product-photo-to-video starter using the existing Magic Hour AI SDK provider. Upload a photo, choose a hero/demo/ad preset, approve a credit estimate, follow asynchronous status, and preview/download the saved MP4. Repeated clicks return the same receipt. A refresh, interrupted wait or failed download never automatically buys another generation.

## Try the free demo

Requires Node.js 22 or newer. From this directory:

```sh
node server.mjs
```

Open http://localhost:3000. No dependencies or API credentials are needed in demo mode. Upload a PNG, JPEG or WebP, get the zero-credit quote, approve, and download the result. The result is a clearly labeled, illustrative locally rendered fixture. It is independent of your uploaded image and is not Magic Hour generation-quality evidence. The fixture contains original geometric artwork created for this MIT-licensed example.

```sh
npm test
```

Tests cover upload/quote/download, authorization, quote tampering, duplicate submissions, uncertain submission, accepted-project recovery and restart persistence. They use an injected fake backend and never call Magic Hour.

## Generate with your own account

```sh
npm install
cp .env.example .env
```

In `.env`, set:

```ini
STUDIO_MODE=live
MAGIC_HOUR_API_KEY=your-own-server-side-key
STUDIO_PASSWORD=at-least-24-random-characters
STUDIO_DATA_DIR=/absolute/path/to/persistent/studio-data
PORT=3000
```

Create your key in the [Magic Hour developer dashboard](https://magichour.ai/developer?tab=api-keys). Keep it in the server environment only. Never prefix it with `NEXT_PUBLIC_`, paste it into a public v0 chat, commit `.env`, or include it in client JavaScript. Start with `npm start`. Your browser asks for username `owner` and your `STUDIO_PASSWORD`.

The server uses `@magichourhq/ai-sdk-provider@0.5.1` and AI SDK 7. It checks that account details can be read, then estimates one five-second LTX 2.5 image-to-video at 480p. An estimate does not guarantee plan eligibility or the final charge. The API still enforces the account's current plan, model availability and balance. Each click approving a live request can spend credits. Review product identity, text and logos before using any output.

## Deployment

Run one Node process behind HTTPS on a host with a private persistent disk mounted at `STUDIO_DATA_DIR`. Basic owner sign-in protects the entire live studio. Public demo mode needs no key. The process must be allowed to keep running during generation; `node server.mjs` is the start command. Configure the host's normal restart policy and protect/back up the mounted volume. Keep one instance and one data directory per owner's Magic Hour account. Changing the connected account requires a separate data directory.

This example does not supply a cloud deployment, public unauthenticated generation, an OAuth implementation, multi-tenant key storage, queues or transactional multi-instance budget accounting. Ephemeral/serverless filesystems, including a default Vercel function deployment, do not provide its receipt/output durability. Use an existing durable database/object store and worker before moving the live backend to serverless. The UI can be remixed in v0 while the supported live backend remains on the persistent Node host. No native v0 fork, deployment, live paid generation or marketplace acceptance is claimed by the source checks.

For a private v0 source chat, import this repository and select `examples/product-demo-studio`. Keep the gallery preview in demo mode. See [SUBMISSION.md](SUBMISSION.md) for prepared listing copy and the release checklist. The same Node starter can be used in a GitHub template or an existing developer sandbox without another provider implementation.

## Request and recovery behavior

- A quote expires after five minutes and is signed for the image digest, preset, brief, model, duration and resolution. Editing any input requires a new quote and approval.
- The server claims a durable receipt before calling the provider. The accepted Magic Hour project ID is saved synchronously in `onProjectCreated` before proceeding with the wait.
- Receipts and output bytes are private files under `STUDIO_DATA_DIR`. Receipts contain settings, brief and the source digest, not the uploaded photo or API key. They are operational state, not analytics. Restrict filesystem access and set a retention policy appropriate for your own deployment.
- A completed output is copied into that directory. Preview/download uses those saved bytes and continues working after the original provider URL expires.
- A failed wait/download with a known project ID offers **Recover saved project**. Recovery reads that same project, refreshes the output URL and saves its bytes. It never invokes generation.
- A submission with no known ID becomes **uncertain**. The same request cannot be submitted again. Reconcile it in the Magic Hour dashboard; do not edit the brief just to bypass this protection. This starter does not implement a manual reconciliation interface or automatically replay the API's 24-hour idempotency window.
- Restart marks interrupted work as recoverable when an ID was saved, otherwise uncertain. Open the saved receipt and recover. Closing the browser or stopping a local wait does not cancel the remote job.
- Rejected output quality does not authorize another paid request. Start a deliberate revised creative request only after review and fresh approval.

The receipt ID is saved in browser local storage for convenience. Copy it before switching browsers or clearing site data. Output quality, actual charging, account ownership, provider URL refresh and native deployment require a bounded live test by the existing integration owner before publication.
