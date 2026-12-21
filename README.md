# Public Career & Email Assistant

A deployable starter for a multi-user career assistant exposed through an MCP server.

## What is included

- MCP tools for resume-to-role matching, job comparison, email summarization, and recruiter email drafting.
- Bearer-token protection for the initial private/beta endpoint.
- Health endpoint and Docker/Railway deployment files.
- PostgreSQL schema starter for users, resume profiles, job matches, and email summaries.

## Important launch limitation

This is a **starter**, not a finished public SaaS. Before inviting the public, implement individual user sign-in, per-user Google OAuth consent, encrypted token storage, tenant-scoped database queries, privacy/terms pages, rate limits, and security review. Do not use one shared Gmail credential for all users. The included bearer token is suitable only for a controlled beta; it is not a replacement for per-user identity.

The app does not scrape LinkedIn. Use job-alert emails supplied by a user, an authorized job API, or job URLs/details the user provides. Do not bypass a site's access controls.

Email tools only summarize or draft. Sending must be a separate, explicitly approved action after the user reviews the recipient, subject, and body.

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
- `DATABASE_URL` only after provisioning PostgreSQL and implementing the database-backed auth/data layer.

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
They do not send, delete, or edit any email. The shared private MCP
bearer token **cannot** access Gmail sessions. A production MCP OAuth flow,
durable encrypted storage if needed, Google verification, privacy notices,
and an independently reviewed send-approval flow remain necessary.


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
The test deployment uses temporary sessions and does not offer email sending.

`npm test` builds the server and runs tests (Poppler/pdftotext must be installed).
The Docker build installs Poppler and runs the tests before packaging the app.

## Public guest workspace

The service root now hosts a public, account-free workspace. Paste résumé and
job descriptions (separate jobs with a line of three hyphens), summarize pasted
email text, or create and copy a recruiter draft. The browser runs the same
extractive matching and summarization functions locally; input is not sent to
the server, saved to browser storage, or sent to an external model. There is no
automatic email sending, live job search, or unauthenticated PDF upload. The
separate Gmail beta remains restricted to authorized Google OAuth accounts.
The /health diagnostic and authenticated /mcp endpoint are unchanged. The
public workspace is not a substitute for OAuth verification, durable per-user
accounts, or the production multi-user MCP authorization flow.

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
