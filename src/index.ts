import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { createGmailHandler } from "./gmail.js";
import { handlePublic } from "./public-page.js";
import {createGuestApi} from "./guest-api.js";
import { createAccountsHandler, makeAccountStore } from "./accounts.js";
import { matchJob, summarizeEmail } from "./career.js";
import { buildLinkedInJobSearch, recommendLinkedInRoles } from "./analysis.js";

const port = Number(process.env.PORT ?? 3000);
const bearerToken = process.env.MCP_BEARER_TOKEN;

if (!bearerToken || bearerToken.length < 32) {
  throw new Error("MCP_BEARER_TOKEN must be set to a random value of at least 32 characters.");
}

function createMcpServer() {
  const server = new McpServer({
    name: "MOT AI · Career & Email Assistant",
    version: "0.2.0"
  });

  server.tool(
    "health_check",
    "Check whether the MOT AI MCP service is running.",
    {},
    async () => ({
      content: [{ type: "text", text: JSON.stringify({ status: "ok", service: "career-email-assistant", brand: "MOT AI" }) }]
    })
  );

  server.tool(
    "match_resume_to_jobs",
    "Compare the actual resume with user-supplied job descriptions using named skills, title words and explicitly stated experience. Treat missing evidence as unknown; this tool does not scrape job boards.",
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
      const results = jobs.map((job, i) => {
        const evidence = matchJob(resume_text,{sourceId:String(i),title:job.title,context:job.description,url:job.url??null,sourceDate:"",sourceKind:"job"});
        const { matches, missing, titleMatches, skillOverlap, classification, score, candidateExperience, requiredExperience, experienceComparison, salary }=evidence;
        return { ...job, matches, missing, titleMatches, skillOverlap, classification, score, candidateExperience, requiredExperience, experienceComparison, salary,
          note:"Evidence-based comparison of the supplied text, not a verified job listing or hiring prediction. Manually review role relevance and requirements." };
      }).sort((a,b)=>b.score-a.score);
      return { content: [{ type: "text", text: JSON.stringify(results, null, 2) }] };
    }
  );

  server.tool(
    "summarize_email_text",
    "Summarize email text supplied by the user. No inbox access. Do not submit passwords, one-time codes, or highly sensitive information.",
    {
      email_text: z.string().min(10).max(30000),
      subject: z.string().max(500).optional()
    },
    async ({ email_text, subject }) => {
      const result = summarizeEmail(email_text,subject??"");
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            ...result,
            character_count: email_text.length,
            note: "Local extractive summary with original evidence sentences; this tool has no mailbox access and is not a generative model."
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

  // These tools use public, account-independent data only. No access to
  // website sessions, OAuth credentials, databases or Gmail is provided.
  server.tool(
    "get_mot_ai_website",
    "Get the MOT AI website and its available features. The connected Gmail beta requires separate website sign-in.",
    {},
    async () => ({content:[{type:"text",text:JSON.stringify({
      website:"https://career-email-assistant-api-production.up.railway.app/",
      privacy:"https://career-email-assistant-api-production.up.railway.app/privacy",
      features:["Resume-based role recommendations","LinkedIn indexed search links","Resume-to-job comparisons","Supplied email-text summaries","Recruiter email drafts"],
      gmail:"Open the website and connect an authorized Google test account. The MCP tools cannot read or send Gmail."
    })}]})
  );
  server.tool(
    "prepare_linkedin_search",
    "Prepare LinkedIn job-search links based on a supplied resume or preferred role, optional location and experience. Returns search links, not fetched or verified vacancies.",
    {
      resume_text:z.string().max(50000).optional(),
      preferred_role:z.string().max(100).optional(),
      location:z.string().max(100).optional(),
      experience:z.enum(["any","internship","0-2","3-5","6-10","10-plus"]).default("any")
    },
    async ({resume_text,preferred_role,location,experience})=>{
      const role=preferred_role?.trim()??"",place=location?.trim()??"";
      const profile=recommendLinkedInRoles(resume_text??"",role);
      const searches=profile.roles.flatMap(r=>{
        const search=buildLinkedInJobSearch(r.title,place,experience);
        if(!search)return [];
        const indexed=new URL("https://career-email-assistant-api-production.up.railway.app/job-search-results");
        indexed.searchParams.set("q",search.query);
        return [{role:search.role,location:search.location,experience:search.experienceLabel,basis:r.basis,matched_skills:r.evidence,website_results:indexed.href,linkedin_search:search.url}];
      });
      return {content:[{type:"text",text:JSON.stringify({
        searches,stated_experience:profile.experience,skills:profile.skills,
        note:searches.length?"Review the suggested role and location before opening a link. Opening the MOT AI results page uses Google-indexed listings; results can include ads or expired listings. Check the original posting. The experience filter is an indexed-text query, not verified job requirements.":"Enter a valid role title or provide a resume excerpt with relevant skills and role titles."
      })}]};
    }
  );

  return server;
}

const googleConfig={
  clientId: process.env.GOOGLE_CLIENT_ID ?? "",
  clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  redirectUri: process.env.GOOGLE_REDIRECT_URI ?? ""
};
let publicOrigin="";
try {const u=new URL(googleConfig.redirectUri);if(u.protocol==="https:")publicOrigin=u.origin;}catch{}
const guestApi=createGuestApi(publicOrigin);
const gmailHandler = createGmailHandler(googleConfig);
const accountsHandler = createAccountsHandler(googleConfig, process.env.DATABASE_URL?makeAccountStore(process.env.DATABASE_URL):undefined, gmailHandler.clearSession);

// The public connector has the same bounded text-only functions as the
// guest website. It never accesses private sessions or Gmail. The original
// protected MCP endpoint remains protected. Bound aggregate resource use.
let guestWindow=0,guestRequests=0,guestActive=0;
const maxGuestBody=1024*1024;
function guestError(res:ServerResponse,status:number,message:string){
  if(res.destroyed||res.headersSent)return;
  res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store",...(status===429?{"Retry-After":"60"}:{})});
  res.end(JSON.stringify({jsonrpc:"2.0",id:null,error:{code:-32000,message}}));
}
async function publicMcpBody(req:IncomingMessage):Promise<unknown>{
  const chunks:Buffer[]=[];let total=0;
  for await(const chunk of req){
    const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
    total+=b.length;
    if(total>maxGuestBody)throw new Error("Request too large");
    chunks.push(b);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
const httpServer = createServer(async (req, res) => {
  const requestUrl = new URL(req.url ?? "/", "http://localhost");
  const pathname = requestUrl.pathname.replace(/\/+$/, "") || "/";

  // Public diagnostics remain at /health; / is the guest workspace.
  if (pathname === "/health" && req.method === "GET") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ status: "ok", service: "career-email-assistant", path: pathname }));
    return;
  }

  if (handlePublic(req, res, pathname)) return;
  if (await guestApi(req,res,pathname)) return;

  // Account sign-in shares the registered callback, with a separate state namespace.
  if (await accountsHandler.handle(req, res, requestUrl)) return;
  if (await gmailHandler.handle(req, res, requestUrl)) return;

  const guestMcp=pathname==="/mcp/guest";
  if (pathname !== "/mcp" && !guestMcp) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }

  const auth = req.headers.authorization ?? "";
  if (!guestMcp && auth !== `Bearer ${bearerToken}`) {
    res.writeHead(401, { "content-type": "application/json", "www-authenticate": "Bearer" });
    res.end(JSON.stringify({ error: "Unauthorized" }));
    return;
  }

  if (req.method !== "POST" && req.method !== "GET" && req.method !== "DELETE") {
    res.writeHead(405);
    res.end("Method not allowed");
    return;
  }

  let body:unknown=undefined;
  if(guestMcp){
    if(req.method!=="POST"){res.writeHead(405,{"Allow":"POST","Cache-Control":"no-store"});res.end();return;}
    if(!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"]??"")){guestError(res,415,"Use application/json.");return;}
    const length=Number(req.headers["content-length"]??0);
    if(!Number.isSafeInteger(length)||length<0||length>maxGuestBody){guestError(res,413,"Request too large.");return;}
    const now=Date.now();if(now-guestWindow>=60_000){guestWindow=now;guestRequests=0;}
    if(guestRequests>=120||guestActive>=8){guestError(res,429,"MOT AI is busy. Please retry shortly.");return;}
    guestRequests++;guestActive++;
    let released=false;
    const release=()=>{if(!released){released=true;guestActive--;}};
    res.once("close",release);res.once("finish",release);
    const timer=setTimeout(()=>req.destroy(),15000);timer.unref();
    try{body=await publicMcpBody(req);}
    catch{guestError(res,400,"Invalid or oversized JSON body.");release();return;}
    finally{clearTimeout(timer);}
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
    await transport.handleRequest(req, res, body);
  } catch (error) {
    console.error("MCP request failed", guestMcp?"Guest protocol error":error);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "Internal server error" }));
    }
  }
});

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Career Assistant MCP server listening on ${port}`);
});
