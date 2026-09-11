# gjkulwzg

Source lives in [`website/`](./website), a Next.js app. See [website/README.md](./website/README.md)
for details on running it locally, environment variables, and the chat API.

Quick start:

```bash
cd website
npm install
npm run dev
```

Deploy on Vercel: import this repo, set the **Root Directory** to `website`, and deploy. No
environment variables are required — without `OPENAI_API_KEY` the chat runs in a scripted demo mode.
