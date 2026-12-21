import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { createGmailHandler } from "./gmail.js";

const port = Number(process.env.PORT ?? 3000);
const bearerToken = process.env.MCP_BEARER_TOKEN;

if (!bearerToken || bearerToken.length < 32) {
  throw new Error("MCP_BEARER_TOKEN must be set to a random value of at least 32 characters.");
}

function scoreResumeAgainstJob(resume: string, job: string) {
  const words = (value: string) =>
    new Set(value.toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) ?? []);
  const resumeWords = words(resume);
  const jobWords = [...words(job)];
  const matched = jobWords.filter((word) => resumeWords.has(word));
  const missing = jobWords.filter((word) => !resumeWords.has(word));
  const score = jobWords.length ? Math.round((matched.length / jobWords.length) * 100) : 0;
  return { score, matched: matched.slice(0, 40), missing: missing.slice(0, 40) };
}

function createMcpServer() {
  const server = new McpServer({
    name: "Public Career & Email Assistant",
    version: "0.1.0"
  });

  server.tool(
    "health_check",
    "Check whether the Career & Email Assistant MCP service is running.",
    {},
    async () => ({
      content: [{ type: "text", text: JSON.stringify({ status: "ok", service: "career-email-assistant" }) }]
    })
  );

  server.tool(
    "match_resume_to_jobs",
    "Compare a resume with job descriptions supplied by the user. This tool does not scrape job boards.",
    {
      resume_text: z.string().min(30).max(50000),
      jobs: z.array(z.object({
        title: z.string().min(1).max(200),
        company: z.string().max(200).optional(),
        location: z.string().max(200).optional(),
        description: z.string().min(20).max(15000),
        url: z.string().url().optional()
      })).min(1).max(20)
    },
    async ({ resume_text, jobs }) => {
      const results = jobs.map((job) => ({
        ...job,
        ...scoreResumeAgainstJob(resume_text, job.description),
        note: "Keyword overlap is a screening aid, not a hiring prediction. Review requirements and experience manually."
      })).sort((a, b) => b.score - a.score);
      return { content: [{ type: "text", text: JSON.stringify(results, null, 2) }] };
    }
  );

  server.tool(
    "summarize_email_text",
    "Summarize email text provided by the authenticated user. Do not submit passwords, one-time codes, or highly sensitive information.",
    {
      email_text: z.string().min(10).max(30000)
    },
    async ({ email_text }) => {
      const cleaned = email_text.replace(/\s+/g, " ").trim();
      const excerpt = cleaned.slice(0, 1800);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            summary: excerpt,
            character_count: cleaned.length,
            note: "This starter returns a cleaned excerpt. Connect an approved language model for semantic summaries."
          }, null, 2)
        }]
      };
    }
  );

  server.tool(
    "draft_recruiter_email",
    "Draft a recruiter email for the user to review. This tool never sends email.",
    {
      recipient_name: z.string().max(120).optional(),
      role: z.string().min(1).max(200),
      company: z.string().min(1).max(200),
      experience_summary: z.string().min(10).max(3000),
      tone: z.enum(["professional", "friendly", "concise"]).default("professional")
    },
    async ({ recipient_name, role, company, experience_summary, tone }) => {
      const greeting = recipient_name ? `Hello ${recipient_name},` : "Hello,";
      const body = `${greeting}

I am reaching out to express my interest in the ${role} opportunity at ${company}.

${experience_summary}

I would appreciate the opportunity to discuss how my background may align with the role. Thank you for your time and consideration.

Best regards,
[Your name]`;
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            subject: `Interest in ${role} at ${company}`,
            body,
            tone,
            requires_user_review: true,
            sent: false
          }, null, 2)
        }]
      };
    }
  );

  return server;
}

const gmailHandler = createGmailHandler({
  clientId: process.env.GOOGLE_CLIENT_ID ?? "",
  clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  redirectUri: process.env.GOOGLE_REDIRECT_URI ?? ""
});

const httpServer = createServer(async (req, res) => {
  const requestUrl = new URL(req.url ?? "/", "http://localhost");
  const pathname = requestUrl.pathname.replace(/\/+$/, "") || "/";

  // Public diagnostic endpoint. Also serve it at / and /health/ to make
  // browser-based deployment checks unambiguous.
  if ((pathname === "/health" || pathname === "/") && req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ status: "ok", service: "career-email-assistant", path: pathname }));
    return;
  }

  if (await gmailHandler.handle(req, res, requestUrl)) return;

  if (pathname !== "/mcp") {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  const auth = req.headers.authorization ?? "";
  if (auth !== `Bearer ${bearerToken}`) {
    res.writeHead(401, { "content-type": "application/json", "www-authenticate": "Bearer" });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return;
  }

  if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") {
    res.writeHead(405);
    res.end("Method not allowed");
    return;
  }

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  const mcp = createMcpServer();

  res.on("close", () => {
    void transport.close();
    void mcp.close();
  });

  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  } catch (error) {
    console.error("MCP request failed", error);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Internal server error" }));
    }
  }
});

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Career Assistant MCP server listening on ${port}`);
});
