# Public launch and Google OAuth verification packet

Updated December 21, 2026.

**Release state:** Public guest workspace is live. Connected Gmail is a limited
Google OAuth test, not an approved production integration. Do not publish the
OAuth project or submit compliance declarations until the launch gates below
are satisfied. The project owner has chosen to keep Gmail in Testing for now.

## Verified configuration and evidence

- Railway deployment `c7ec8c00-e010-42aa-a032-2fc371012148`: SUCCESS; deployed
  source commit `5786a8509826e9434a40fa683984d290b5273fbe`.
- Google Search Console: ownership verified using the HTML tag method for the
  exact Railway URL-prefix property (not the parent Railway domain).
- Google Auth Platform project: Mail Identifier; existing Web client 1 callback
  points to the Railway application.
- Branding: the exact Railway hostname is registered as an authorized domain;
  homepage, privacy notice and terms links saved successfully. This is not
  production brand approval.
- Data Access: four declared scopes saved, as listed below.
- Verification Center: Testing publishing status; verification not submitted.
- Latest local application regression suite: 10 tests passed, covering OAuth
  state, PKCE and nonce, account/inbox isolation, PDF extraction, evidence-based
  matching, extractive summaries, guest privacy, ownership tag validation, MIME
  validation, and one-time send approval. This is not an independent audit.

## URLs

- Homepage: https://career-email-assistant-api-production.up.railway.app/
- Privacy notice: https://career-email-assistant-api-production.up.railway.app/privacy
- Beta usage terms: https://career-email-assistant-api-production.up.railway.app/terms
- Account controls: https://career-email-assistant-api-production.up.railway.app/account
- Connected Gmail beta: https://career-email-assistant-api-production.up.railway.app/gmail
- Google OAuth callback: https://career-email-assistant-api-production.up.railway.app/auth/google/callback

Keep the `GOOGLE_SITE_VERIFICATION` service variable and homepage tag in place.
Do not change the production callback or publish any personal contact details.
If Google's final brand review requires a different domain, coordinate its
ownership, DNS, HTTPS, Google authorized domain and callback, Railway callback,
and regression testing before switching.

## Draft scope justifications (review before submission)

| Scope | Actual purpose | Classification |
|---|---|---|
| `openid` | Validate the Google sign-in identity and associate it with the user's private workspace account | Basic |
| `https://www.googleapis.com/auth/userinfo.email` (requested as `email`) | Obtain the verified account email for workspace identification | Basic |
| `https://www.googleapis.com/auth/gmail.readonly` | Let the connected user list/search their own inbox, read chosen messages, obtain extractive summaries, and compare existing job-alert emails with a provided résumé | Restricted |
| `https://www.googleapis.com/auth/gmail.send` | Send one plain-text email composed, reviewed, and explicitly approved by the connected user; requested separately | Sensitive |

Read-only access is necessary to retrieve the chosen messages and job-alert
contents; metadata alone does not contain the full text required for these
operations. The send-only permission is needed only for the optional approved
send. The application does not request full mailbox scope, settings, deletion,
draft management, or offline refresh tokens. Basic sign-in does not request
mailbox access. Intended application type: email productivity assistant; the
Google review team determines eligibility.

Do not describe current alert matching as a live LinkedIn job search or the
local extractive summarizer as an external generative AI model.

## Demonstration recording outline (not yet recorded)

Record using a dedicated authorized test account controlled by the responsible
project operator, containing synthetic messages only. Never show actual
personal inboxes, passwords, OAuth tokens, private addresses, credentials, or
other users' data. Use a test mailbox under the operator's control for the
send demonstration.

| Segment | Demonstrate and narrate |
|---|---|
| 0:00–0:30 | Open homepage; use a fictional résumé and job description; show guest tools and privacy notice. Explain that guest processing stays in the browser. |
| 0:30–1:15 | Open My account and show Google sign-in with basic identity permission only; save fictional role/location preferences. |
| 1:15–2:15 | Open the Gmail beta and separately grant Gmail read-only access; show test inbox list, search, one selected synthetic message and its extractive summary. |
| 2:15–3:00 | Show existing job alerts and résumé-text/PDF matching. Explain that the app compares content already received in the inbox; it does not scrape LinkedIn or guarantee vacancies. If synthetic alerts do not match the real LinkedIn sender filter, state this accurately rather than fabricating a result. |
| 3:00–4:00 | Start composing, separately authorize the send scope, review the exact recipient, subject and body, then send a harmless approved message to a controlled test address. Show the result and explain one-time approval and no automated retry. |
| 4:00–4:45 | Show Gmail disconnect, Google grant management, account sign-out and workspace account deletion controls using disposable test data. |

Suggested synthetic guest résumé: "Sample candidate. 3 years of data analysis
experience; Python, SQL, Excel, reporting, and dashboard development."
Suggested sample vacancy: "Data Analyst. Requires 2 years of experience with
Python, SQL and dashboards. Location: Remote. Salary: not stated."
Suggested synthetic email: "Subject: Interview schedule. Please confirm whether
you can attend an interview on 15 January at 10:00. Bring your project portfolio."
No recipient address is supplied in this packet. Do not send until a test
recipient has been approved. Record a truthful demonstration and provide the
review team the video link through the official verification form.

## Security assessment preparation

The app processes restricted Gmail content through a hosted server; Google
requires an independent approved security assessment and recurring review for
production restricted-scope access. The following inventory is preparation,
not a completed assessment or certification.

| Area | Current implementation | Remaining review |
|---|---|---|
| Data flow | Guest text remains browser-local. Google OAuth and Gmail APIs communicate with Railway; restricted content is displayed or processed on user request. | Verify network flows, ensure no unintended copies or third-party disclosure, document service providers. |
| Identity and scopes | Separate basic account sign-in, Gmail read and optional send. OAuth state, PKCE, verified identity and nonce for account sign-in. | Review production OAuth configuration, token lifecycle and authentication/authorization edge cases. |
| Sessions | Secure HttpOnly session cookies; server Gmail tokens held in memory for at most about 55 minutes; workspace session hashes in PostgreSQL. | Independently test session rotation, account isolation, expiry, concurrent access and revocation. |
| Data storage | Workspace identity and optional preferences in PostgreSQL; no intentionally persisted Gmail message content, résumé text or Gmail tokens. | Verify backups, infrastructure logging, access permissions, retention and deletion. |
| Email sending | Single-recipient validation; short-lived approval, explicit confirmation, one-time consumption, per-account beta rate limit; no automatic resend. | Confirm authorization, duplicate submission, misuse controls and abuse handling. |
| Input and browser security | Bounded inputs and PDF extraction; escaped rendered text; CSP and same-origin checks; guest form submissions/network requests disabled by CSP. | Independent security testing of uploads, parsing, resource exhaustion, cross-site scripting, request forgery and dependency vulnerabilities. |
| Operations and incidents | Railway app and database; application source and regression tests. | Establish responsible administrator, escalation contact, monitoring, incident response, recovery and recurring dependency review. |
| User control | Guest clear controls; workspace deletion; Gmail disconnect and Google grant-management links. | Validate deletion, token revocation, backup policy and actual retention with the reviewer. |

Do not copy private messages, tokens or user records into evidence files.
The public app must not claim CASA assessment, verification, or compliance
certification until the responsible reviewer and Google have confirmed it.

## Launch gates

- [x] Public guest website deployed and homepage policy links available.
- [x] Verified the exact Railway URL-prefix property in Search Console.
- [x] Saved homepage/privacy/terms and registered domain in OAuth Branding.
- [x] Confirmed existing callback and declared the four actual scopes in Data Access.
- [x] Account controls and review-gated Gmail send implemented.
- [x] Regression tests pass.
- [ ] Dedicated, monitored **project support email** that may appear on the Google
      consent screen; responsible project administrator approves use of that contact.
      Update public privacy/support disclosures and review production terms.
- [ ] Record the synthetic-data demonstration and confirm all descriptions.
- [ ] Responsible administrator reviews Google requirements, finalizes the app
      identity, and coordinates the independent restricted-scope assessment.
- [ ] Submit accurate branding and scope verification materials in the Google
      Auth Platform Verification Center using the official process; follow up
      on Google's findings. Keep Gmail in Testing until launch criteria are met.
- [ ] After approval, validate production authorization, account isolation,
      deletion/revocation, quotas, error handling, and an approved send with
      separate authorized test users. Confirm actual production availability.

## Official references

- https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
- https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/workspace/workspace-api-user-data-developer-policy
- https://support.google.com/cloud/answer/15549049
- https://support.google.com/cloud/answer/15549945
