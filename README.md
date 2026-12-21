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
and display plain email text or a snippet. They do not perform semantic AI
summarization or send, delete, or edit any email. The shared private MCP
bearer token **cannot** access Gmail sessions. A production MCP OAuth flow,
durable encrypted storage if needed, Google verification, privacy notices,
and an independently reviewed send-approval flow remain necessary.
