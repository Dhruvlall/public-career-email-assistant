# MOT AI — Career & Email Assistant

A deployable starter for a multi-user career assistant exposed through an MCP server.

## What is included

- MCP tools for resume-to-role matching, job comparison, email summarization, and recruiter email drafting.
- Bearer-token protection for the initial private/beta endpoint.
- Health endpoint and Docker/Railway deployment files.
- PostgreSQL schema starter for users, resume profiles, job matches, and email summaries.

## Important launch limitation

This is a **starter**, not a finished public SaaS. The public guest tools, individual basic sign-in, and per-user Gmail test authorization are implemented. Before opening Gmail to the public, finish Google verification, privacy/terms pages, monitoring, and a security review. If durable Google tokens are needed later, implement encrypted token storage and revocation. Do not use one shared Gmail credential for all users. The included bearer token is suitable only for a controlled beta; it is not a replacement for per-user identity.

The app does not scrape LinkedIn. Use job-alert emails supplied by a user, an authorized job API, or job URLs/details the user provides. Do not bypass a site's access controls.

The private MCP email tools only summarize or draft. The browser Gmail beta sends only after separate per-user send authorization and approval of an exact recipient, subject and body.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set a long random `MCP_BEARER_TOKEN`.
3. Install dependencies: `npm install`.
4. Run: `npm run dev`.
5. Test: `GET /health` and connect an MCP client to `/mcp` with the bearer token.

## Railway

Deploy this repository as a Node service. Set:
- `MCP_BEARER_TOKEN` to a strong random secret.
- `PORT` is supplied by Railway automatically.
- `DATABASE_URL` as a private connection reference to the PostgreSQL account database.
- `PUBLIC_ORIGIN` to the exact HTTPS origin of the public website (for example,
  `https://career-email-assistant-api-production.up.railway.app`).
  This is required for guest PDF/DOCX uploads and is independent of Google OAuth.

Generate a Railway public domain after the service is healthy. Keep the MCP endpoint private until user-level authentication and OAuth are implemented.

## MCP tools

- `match_resume_to_jobs`: compares resume text with supplied job descriptions.
- `summarize_email_text`: summarizes email text supplied by the user.
- `draft_recruiter_email`: creates a draft; it never sends.
- `health_check`: service status.

## Next production milestones

1. Google OAuth authorization per user (Gmail read-only first).
2. Secure token encryption and refresh-token lifecycle.
3. Tenant isolation and data deletion/export.
4. PDF resume upload and robust text extraction.
5. Authorized job-source integration and job-alert parsing.
6. Approval-gated Gmail send action.
7. Privacy policy, terms, consent screens, monitoring, and abuse controls.


## Gmail read-only browser test

Open /gmail on the service's HTTPS domain and choose Connect Gmail. Configure
GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in Railway only.
The redirect URI must end in /auth/google/callback and match Google's web-client
configuration exactly. Enable Gmail API, add Gmail readonly to the consent
configuration, and use an authorized Google OAuth test account.

The test uses state, PKCE, a one-time authorization attempt, Secure HttpOnly
SameSite cookies, and separate short-lived server-side sessions. Tokens are
kept in memory, no refresh token is requested, and email content is fetched
on demand. A restart ends every session. Signing out deletes the local
session; removing the OAuth grant in Google account settings revokes app access.
Only a single service replica is supported during this test.

Gmail pages can list the inbox, search email, list likely LinkedIn job alerts,
display safe plain email text or a snippet, and produce local extractive summaries.
The optional sending beta is described below. No existing email is deleted or edited. The shared private MCP
bearer token **cannot** access Gmail sessions. A production MCP OAuth flow,
durable encrypted storage if needed, Google verification, privacy notices,
and security review of the send-approval flow remain necessary.


## Local NLP and résumé matching beta

The signed-in /gmail/message/:id page extracts key sentences, possible actions,
and dates/times from readable email text. It is extractive, not generative AI.
HTML-only messages are converted to escaped text and no email HTML is rendered.

The /gmail/match page accepts pasted résumé text or a text PDF (4 MB maximum,
first 30 pages, 50,000 characters maximum). Poppler extracts PDF text locally
without saving the original document. A scanned/image PDF may need OCR before
upload. The extracted text can be reviewed in the results. The matcher obtains
up to ten recent LinkedIn job-alert emails through the user's Gmail consent.
It extracts canonical LinkedIn job links, ranks actual named skill and title
overlap, and compares explicitly stated experience when available. It does not
invent salary, location, employer or experience requirements. Alert-only
entries and sparse evidence are marked insufficient information. It doesn't
verify whether roles are still open, and named-skill detection is not exhaustive.

No external AI API receives email or résumé text; this phase uses local NLP only.
The private MCP tools accept user-supplied text and do not access Gmail sessions.
A per-user OAuth-protected ChatGPT integration remains a separate milestone.
The Gmail test deployment uses temporary sessions; sending requires the separate approval flow described below.

`npm test` builds the server and runs tests (Poppler/pdftotext must be installed).
The Docker build installs Poppler and runs the tests before packaging the app.

## Public guest workspace

The service root hosts a public, account-free workspace. Upload a PDF, DOCX or
TXT résumé or paste its text. The guest job finder uses existing role titles
and recognized skills to propose relevant searches, prioritizing explicit
experience and respecting an optional preferred role and location. Suggestions
are computed in the browser. To activate the embedded listings, create a free
Google Programmable Search Engine restricted to `*.linkedin.com/jobs/view/*`
with SafeSearch enabled, then set its public search engine ID in Railway as
`LINKEDIN_SEARCH_ENGINE_ID`. Do not set it to an unrelated or whole-web
engine. Clicking "Find LinkedIn jobs" or a recommended role loads indexed
individual postings in an opaque, sandboxed iframe. Users can refine results by job title, location and experience range without re-uploading the résumé. Experience is a keyword-based approximation, not verified requirements. Only selected role keywords, optional location, and experience filter terms are sent to Google; the full résumé and inbox are isolated
from third-party scripts. Search terms appear in the frame URL. Results may
include ads, missing company/location/pay details, or expired postings. A
direct LinkedIn search link is available for fresh results. Without an engine
ID the site explicitly shows that embedded listings are not configured.
The app does not scrape LinkedIn, verify or fabricate vacancies, or require a
LinkedIn API key, Gmail connection or external model for this job feature.
The optional pasted-description comparison, recruiter drafts, and Gmail
assistant remain available. PDF and DOCX document text extraction occurs
temporarily on the server; TXT is read in the browser. No document or text is
intentionally retained. The separate Gmail beta remains restricted to
authorized OAuth accounts. The /health diagnostic and authenticated /mcp
endpoint are unchanged. The public workspace is not a substitute for OAuth
verification or production multi-user MCP authorization.

## Individual account preview

Set `DATABASE_URL` on the API service using a private PostgreSQL connection
reference. With the existing HTTPS Google OAuth web client, `/account` offers
Google OpenID Connect sign-in with only `openid email`. It reuses the registered
`/auth/google/callback` URI but uses a distinct single-use state namespace,
PKCE, and a validated ID token with nonce. The Google subject, verified email,
optional role/location settings, and expiring hashes of random session tokens
are stored in PostgreSQL. No passwords, Google tokens, résumés or inbox content
are stored by the account service.

User settings are scoped to the current authenticated session. Sign-out
invalidates it; account deletion removes all associated workspace sessions and
preferences. Signing in or out of the workspace clears the separate Gmail beta
session in the browser. Deleting an app account does not revoke Google grants.
The guest workspace remains usable even if the database is unavailable.
Check readiness at `/health/account`; no account details are exposed there.
Google OAuth app verification and live multi-user Gmail integration are still
separate production milestones.

## Approval-gated Gmail sending beta

After read-only Gmail connection, choose Compose email, then Authorize email
sending. The app requests the existing Gmail readonly and additional gmail.send
scope. The callback must belong to the same Gmail session and mailbox. If the
new permission is not granted or another account is chosen, the original
read-only session remains. Google may require the send scope to be configured
and the OAuth application verified before public availability.

Compose a plain-text message to one recipient, review the exact From, To,
Subject and Body, and confirm approval. The server uses only the reviewed,
single-use draft, never replacement fields submitted at approval time. A draft
expires within ten minutes and is discarded on cancellation/sign-out. The
service rejects cross-origin requests and limits send attempts to three per
Gmail mailbox per hour in memory. No retries are automatic: if Gmail does not
confirm, check Sent in Gmail before attempting again. No attachment, bulk send,
automated scheduler, MCP send tool, or account-wide automatic replies are
implemented. No OAuth tokens or email content are saved in PostgreSQL. A
service restart clears the short-lived Gmail sessions and beta counters.

## Resume documents and direct email summaries

Guest uploads automatically extract text from PDF, DOCX or TXT (4 MB limit). TXT remains in the browser; PDFs and DOCX are processed temporarily on the server. DOCX extracts the main document, not images or embedded objects. Review the extracted text before matching. Gmail resume matching also accepts these formats. Python 3 is required alongside Poppler for DOCX extraction.

Set `PUBLIC_ORIGIN` in the server environment to the website's origin (scheme,
host, and optional port). Do not include an OAuth callback path. Local testing
can use `http://localhost:3000`; deployed sites must use HTTPS. A missing or
invalid setting disables only server-side guest document uploads; TXT and
pasted text remain available. Requests from other or missing origins are rejected.

The Gmail beta now offers Ask for summaries: enter a sender, topic, unread-email request, date phrase or Gmail search query and receive extractive summaries of up to ten matching messages, with links to their sources. Date phrases use rolling time windows. This is a limited natural-language parser, not a generative model. Google test-account restrictions remain unchanged.

## All-email summary agent

The Gmail Ask for summaries and Summarize all emails actions now follow Gmail pagination automatically in batches of ten. The agent displays one extractive summary per message, progress, source links, and errors; users can pause or resume/retry. Processing lasts only while the page is open and the Gmail session remains authorized. Normal searches cover inbox, archived and sent mail; specify in:anywhere to include Spam and Trash. No new scopes, permanent email storage or automatic sending are introduced.

## OpenAI email agent (optional)

The dedicated /gmail/agent screen offers AI-driven Gmail query planning and distinct summaries for each retrieved message. It is disabled unless a project administrator sets OPENAI_API_KEY as a sealed server variable and AI_GMAIL_ENABLED=true after reviewing Google Limited Use and OpenAI data controls. OPENAI_MODEL defaults to gpt-4.1-mini. The app requires a signed-in Gmail test account and explicit per-run consent before sending requested email text and metadata to OpenAI; it does not send Gmail tokens or attachments. Model requests use store:false. Each run is capped at 50 batches of ten messages and model input at 6,000 characters per email. There is a shared daily beta limit of 100 model batches per process; configure project budget controls separately. Test first using synthetic email data. Local summaries remain usable when the model is disabled.


## Self-hosted Qwen with Ollama (optional)

The administrator can select the private Ollama model adapter with `EMAIL_MODEL_PROVIDER=ollama`, `AI_GMAIL_ENABLED=true`, `OLLAMA_BASE_URL=http://ollama.railway.internal:11434`, and `OLLAMA_MODEL=qwen3:4b`. The model must already be installed and reachable on the private network. For local development only, `http://127.0.0.1:11434` is also supported. No OpenAI API key is used in Ollama mode. Keep Ollama private and disable cloud features. Do not expose its unauthenticated API to the public Internet. Provision enough memory and CPU for the selected model, and review hosting costs before deploying. Test with synthetic email content first.

## Free on-device Qwen for the public website

Set `EMAIL_MODEL_PROVIDER=browser` on the application service to use Qwen 2.5 1.5B via WebLLM. No separate Ollama service or paid model API is required. Initial model load downloads public model weights to the user's device and needs compatible WebGPU graphics acceleration and sufficient memory. The Gmail endpoints require an authorized Gmail session and per-request consent; bounded message bodies go to that browser and are summarized in a dedicated worker. Model distribution downloads do not contain mailbox text. This is a read-only beta; the separate compose flow still requires explicit sending approval. Existing website hosting remains subject to Railway's free usage limits.

Quick-summary optimization: ordinary inbox, unread, today and yesterday summaries are answered with bounded extractive key points without loading Qwen. Detailed questions still use the on-device model. Quick summaries fetch up to ten messages per page; advanced Qwen requests fetch up to four and use shorter generated answers plus source evidence. No new model API charges are introduced.
