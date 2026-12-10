<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/1233189a-c976-4514-9cd3-36298299c2d8

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy to Vercel

The app's `/api/*` endpoints are served by a Next.js API route that connects to MongoDB.
Set `MONGODB_URI` in the Vercel project's Environment Variables before deploying; the
local in-memory MongoDB fallback is intentionally disabled in production. Set a stable
`AUTH_SECRET` as well so encrypted data and signed links remain valid across function
instances.
