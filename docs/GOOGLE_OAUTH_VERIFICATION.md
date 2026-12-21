# Google OAuth public launch preparation

Status: **Preparation only; not submitted or approved.** The Railway-hosted beta
has individual Google sign-in, a separate read-only Gmail connection, explicit
send authorization, and review-gated plain-text sending. Guest tools are public.

## Current URLs

- Homepage: https://career-email-assistant-api-production.up.railway.app/
- Privacy notice: https://career-email-assistant-api-production.up.railway.app/privacy
- Beta usage terms: https://career-email-assistant-api-production.up.railway.app/terms
- Account controls and deletion: https://career-email-assistant-api-production.up.railway.app/account
- Google OAuth callback: https://career-email-assistant-api-production.up.railway.app/auth/google/callback

These are preparation URLs. Google requires domain ownership verification
for OAuth production branding. The project is attempting verification of its exact
assigned Railway URL using a Search Console URL-prefix property; this is not a
guarantee that Google OAuth accepts the hostname as an authorized domain.
The public ownership tag is configured in the service using
`GOOGLE_SITE_VERIFICATION`, not embedded in source. Keep it in place if Google
verifies the website. A dedicated public support contact is not yet configured. Do not change the production
callback or publish private owner contact information until a responsible
project operator has approved the final domain and contact details.

## Scope justification (current source behavior)

| Permission | Purpose | Classification |
|---|---|---|
| `openid` | Validate the Google sign-in identity and bind it to a workspace account | Basic |
| `email` | Display verified account email and identify the workspace | Basic |
| `https://www.googleapis.com/auth/gmail.readonly` | In response to the connected user's actions, list/search emails, display selected messages, produce extractive summaries and compare existing job-alert evidence with a supplied résumé | Restricted |
| `https://www.googleapis.com/auth/gmail.send` | Send a single plain-text message that the connected user explicitly composed, reviewed and approved; requested separately | Sensitive |

The app deliberately does not request full mailbox access, settings, draft
management, delete permission, or offline refresh tokens. Its intended Gmail
application type is an email client/productivity assistant; Google determines
whether the specific use is permitted.

## Before submission

- [x] Public homepage describes the actual app and links to privacy and terms.
- [x] Publish factual beta privacy notice and usage guidelines on preparation URL.
- [x] Account deletion and Google grant revocation controls.
- [x] Guest inputs are client-only; Gmail content and access tokens are not
      persisted to account PostgreSQL.
- [x] Gmail sending uses a separately authorized scope and one-time user approval.
- [ ] Establish a dedicated project operator/support contact; review the beta
      disclosures and finalize production terms with appropriate adult/project
      administrator and professional review as needed.
- [ ] Use a domain the project operator controls, verify its ownership in
      Google Search Console, and configure it on Railway. Check HTTPS before
      changing the OAuth redirect. Update Google OAuth branding and authorized
      redirect URI and the service redirect configuration together; preserve
      existing test functionality until validated.
- [ ] In Google Auth Platform, verify Branding, Audience, Clients, and Data
      Access. Keep testing restrictions until the launch prerequisites are met.
      Use accurate verified homepage, privacy and terms URLs; add a dedicated
      project support contact and developer contact.
- [ ] Declare the actual scopes above and submit truthful scope justifications.
- [ ] Prepare an unlisted demo video showing the login choice, each permission,
      actual requested features, message review and account/data deletion. Use
      synthetic test data; do not record private inbox contents or tokens.
- [ ] Address Google restricted-scope review and the independent Google-approved
      security assessment, including infrastructure, threat model, access controls,
      incident response, retention and deletion, and ongoing review.
- [ ] Submit only after the project operator has checked the final materials
      and can make the required accurate declarations. Do not claim verification
      or compliance certification before Google confirms it.

## References

- https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
- https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/workspace/workspace-api-user-data-developer-policy
- https://support.google.com/cloud/answer/13806988
