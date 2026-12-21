/** Public beta disclosures describing implemented behavior, not a verification or audit claim. */
const layout=(title:string,content:string)=>`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Career &amp; Email Assistant</title>
<style>
:root{color-scheme:light;--ink:#152d31;--muted:#526866;--accent:#176b59;--line:#d9e3dd}*{box-sizing:border-box}body{margin:0;background:#f3f7f3;color:var(--ink);font:16px/1.65 system-ui,sans-serif}header{background:white;border-bottom:1px solid var(--line)}.shell{max-width:860px;margin:auto;padding:18px 24px}.brand{font-weight:800;letter-spacing:-.035em;color:var(--ink);text-decoration:none}.top{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}main{padding-top:34px!important;padding-bottom:38px!important}h1{font-size:clamp(2rem,5vw,3rem);letter-spacing:-.045em;line-height:1.15;margin:0 0 12px}h2{font-size:1.28rem;letter-spacing:-.02em;margin:0 0 10px}p{margin:0 0 12px}section{background:white;border:1px solid var(--line);border-radius:12px;padding:22px;margin:14px 0}a{color:var(--accent);font-weight:650;overflow-wrap:anywhere}li+li{margin-top:9px}ul{padding-left:23px}.muted{color:var(--muted)}.notice{background:#e5eee9;border-left:4px solid var(--accent);padding:14px 16px;border-radius:6px;margin:18px 0}.foot{border-top:1px solid var(--line);font-size:.9rem;color:var(--muted)}.links{display:flex;gap:18px;flex-wrap:wrap}a:focus-visible{outline:3px solid #90cabb;outline-offset:3px}@media(max-width:550px){.shell{padding-left:16px;padding-right:16px}section{padding:17px}}
</style></head><body><header><div class="shell top"><a class="brand" href="/">Career &amp; Email Assistant</a><a href="/account">My account</a></div></header><main class="shell">${content}</main><footer class="foot"><div class="shell links"><a href="/">Workspace</a><a href="/privacy">Privacy</a><a href="/terms">Beta terms</a><a href="/account">Account controls</a></div></footer></body></html>`;

export const privacyPage=layout("Privacy notice",`
<h1>Privacy notice</h1>
<p class="muted">Career &amp; Email Assistant · Last updated December 22, 2026</p>
<p>This notice explains how the current beta handles information when you use its guest workspace, sign in with Google, connect Gmail, match a résumé or send an approved email.</p>
<div class="notice"><strong>Beta status.</strong> Guest tools are open to visitors. Connected Gmail tools are limited to authorized Google OAuth test accounts. Public Google OAuth verification and the required security review have not been completed.</div>
<section><h2>Information we access and why</h2>
<ul>
<li><strong>Guest tools:</strong> pasted résumé text, TXT files, job descriptions and recruiter-draft details are processed in your browser. They are not submitted to the server or an external AI model. If you select a PDF or DOCX file, the document is temporarily processed by the Railway server (up to 4 MB, PDF first 30 pages; DOCX main document), and the extracted text is returned to your browser. Neither the document nor extracted text is intentionally retained.</li>
<li><strong>Google account sign-in:</strong> basic identity permissions allow the application to read your stable Google account identifier and verified email address. Those identify your private workspace. You may optionally save preferred role and location.</li>
<li><strong>Gmail read permission:</strong> when you separately connect your inbox, the application requests Gmail read-only access. On your request, it retrieves recent inbox messages, search results, selected and requested matching message bodies (automatically in batches while the summary page remains open) and likely LinkedIn job-alert emails to display messages, produce extractive summaries and compare job-alert evidence with your résumé.</li>
<li><strong>Résumé matching in Gmail:</strong> pasted résumé text or a PDF, DOCX or TXT document is processed on the application server for the requested comparison. The original document and extracted text are not intentionally retained after the request completes.</li>
<li><strong>Gmail send permission:</strong> sending is optional and requires a separate Google consent step. The application processes one recipient, subject and message in order to show a review screen and pass an approved message to the Gmail API. The recipient receives what you approved. No messages are automatically sent by the app.</li>
</ul>
</section>
<section><h2>Storage, retention and security</h2>
<ul>
<li>PostgreSQL stores your workspace's Google account identifier, email, optional preferences and hashed workspace session identifiers. Workspace account records remain until deletion. Sessions expire after seven days; expired session hashes are removed during subsequent sign-ins.</li>
<li>Google OAuth access tokens for Gmail are held in short-lived server memory, not stored in the database. The connected Gmail session lasts up to approximately 55 minutes or until sign-out, expiry or application restart. No Gmail refresh tokens are requested by this beta.</li>
<li>Unsent compose-review drafts are held temporarily in the connected session for up to ten minutes, unless discarded earlier by cancellation, sending, sign-out or restart. In-memory hashed sending-limit identifiers are retained for up to one hour, subject to periodic cleanup.</li>
<li>The application uses HTTPS, secure HTTP-only session cookies, OAuth state, PKCE and server-side authorization checks. The application does not intentionally record emails, résumés, message contents, authorization codes or access tokens in its own logs.</li>
<li>The service is hosted on Railway. Infrastructure and service providers may process network metadata and operational logs to operate and secure the service. The project does not currently promise a specific hosting-provider log or backup retention period.</li>
</ul>
</section>
<section><h2>Google user data use and sharing</h2>
<p>The Gmail features use Google user data only for the requested email and career-assistance functions. The application does not sell Google user data, use it for advertising, or use it to train generalized AI models. The optional AI email agent is disabled unless explicitly configured by the project administrator. If enabled and you affirmatively consent for a particular run, the app sends your search request and bounded text of matching emails, sender, subject and date to the configured model solely to produce the requested summaries. If Qwen is selected, inference runs on a private Ollama server within the project rather than a third-party model API. No Gmail access token or attachments are sent. When OpenAI is selected, OpenAI API data is not used for model training by default; API abuse-monitoring logs may be retained for up to 30 days. Do not use this feature for highly sensitive emails. Local summaries remain available without this transfer. See <a href="https://developers.openai.com/api/docs/guides/your-data">OpenAI API data controls</a>. It does not share mailbox credentials or contents with the owner's personal n8n workflow or the shared private MCP endpoint.</p>
<p>The service communicates with Google's authorization and Gmail APIs, processes information through its Railway-hosted infrastructure, and displays requested results to the connected user. When a user approves a send, Gmail transmits the message to the chosen recipient. The app is designed to follow the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noreferrer">Google API Services User Data Policy</a>, including its Limited Use requirements; public verification is still pending.</p>
</section>
<section><h2>Your controls and deletion</h2>
<ul>
<li><a href="/account">My account</a>: view or change saved role and location preferences, sign out, or delete the workspace account. Deleting the workspace account removes those account records and associated workspace sessions.</li>
<li><a href="/gmail">Gmail connection</a>: sign out of your connected inbox to clear the browser's current Gmail session and any pending draft. Account sign-out or deletion also clears that browser's separate Gmail session. Other independent Gmail sessions expire or must be disconnected separately.</li>
<li><a href="https://myaccount.google.com/connections" rel="noreferrer">Google account permissions</a>: revoke this application's Google authorization. This stops future authorized API access; it does not delete messages from Gmail or automatically delete the stored workspace account.</li>
<li>Guest tools: use the Clear buttons to discard text and generated results. The app does not intentionally persist guest inputs to browser storage.</li>
</ul>
<p>During the beta, use the account and Google permission controls above for privacy and deletion. A dedicated public project support contact has not yet been configured. No private personal contact details are published here.</p>
</section>
<section><h2>Updates</h2><p>If this application changes the Google permissions requested or the ways it uses Google user data, this notice will be updated and any required new consent will be requested before those changes are used.</p></section>
<p><a href="/terms">Read the beta usage terms</a></p>
`);

export const termsPage=layout("Beta terms",`
<h1>Beta terms of use</h1>
<p class="muted">Career &amp; Email Assistant · Last updated December 22, 2026</p>
<div class="notice">These are beta usage guidelines while the project prepares for public launch. Production terms, dedicated support arrangements and Google OAuth verification remain under review.</div>
<section><h2>What this service provides</h2><p>The guest workspace accepts text PDFs, DOCX and TXT résumés, compares supplied job descriptions and creates recruiter email drafts. The inline AI email chat requires a connected Gmail test account and explicit permission for processing by the configured model. Connected Gmail features are limited to authorized Google test accounts. They can read emails, assess existing job-alert evidence and send one explicitly approved message at a time.</p><p>Job rankings are based on recognizable text evidence, not verified live vacancies or hiring decisions. Summaries may omit context. Always check the original job description or email. The app cannot guarantee employment or delivery of an email to a recipient.</p></section>
<section><h2>Use your own information and accounts</h2><p>Only connect accounts you are authorized to use and provide text or files you have permission to process. Do not submit passwords, access tokens, one-time codes, other people's private information without permission, or malicious files. Eligible users must follow applicable account-provider requirements.</p></section>
<section><h2>Sending email</h2><p>Review the recipient, subject and message before approving a send. Use the composer for appropriate individual communications, not spam, impersonation, phishing, unsolicited bulk outreach, harassment or another person's account. If the send outcome is uncertain, check your Gmail Sent folder before trying again.</p></section>
<section><h2>Availability and privacy</h2><p>This is an evolving beta. Features may be temporarily unavailable; Gmail sessions end after a short period or when the service restarts. You can continue using the guest tools without connecting Gmail. You can manage or delete your account and revoke Gmail permissions. See the <a href="/privacy">privacy notice</a> for the implemented data-use controls.</p></section>
<p><a href="/">Return to the workspace</a></p>
`);

export const policyPages:Readonly<Record<string,string>>=Object.freeze({"/privacy":privacyPage,"/terms":termsPage});

