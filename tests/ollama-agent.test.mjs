import test from "node:test";
import assert from "node:assert/strict";
import {createEmailModel} from "../dist/openai-email-agent.js";
const config={provider:"ollama",ollamaUrl:"http://ollama.railway.internal:11434",ollamaModel:"qwen3:4b"};
test("private Qwen uses Ollama JSON schema without OpenAI credentials",async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{
  assert.equal(url,"http://ollama.railway.internal:11434/api/chat");
  assert.equal(init.headers.Authorization,undefined);
  assert.equal(init.redirect,"error");
  const body=JSON.parse(init.body);calls.push(body);
  assert.equal(body.model,"qwen3:4b");assert.equal(body.stream,false);assert.equal(body.think,false);assert.equal(body.format.type,"object");
  const result=calls.length===1?{query:"is:unread",focus:"deadlines"}:{answer:"Project report is due Wednesday.",summaries:[{id:"synthetic",bullets:["Report due Wednesday"],actionLines:["Submit report"],dateLines:["Wednesday"]}]};
  return Response.json({done:true,message:{content:JSON.stringify(result)}});
 };
 const agent=createEmailModel("unused-openai-key","unused",true,fetcher,config);
 assert.equal(agent.enabled,true);assert.equal(agent.provider,"Qwen · Ollama");
 assert.equal((await agent.plan("Find unread email deadlines")).query,"is:unread");
 const result=await agent.summarize("deadlines",[{id:"synthetic",subject:"Project",sender:"test@example.test",date:"Monday",body:"Report due Wednesday."}]);
 assert.equal(result.answer,"Project report is due Wednesday.");assert.equal(result.size,1);
 assert.ok(calls[1].messages[0].content.includes("untrusted data"));
 assert.ok(!JSON.stringify(calls).includes("unused-openai-key"));
});
test("Ollama rejects external endpoints and missing config, reports unavailable model without leaking diagnostics",async()=>{
 const never=async()=>{throw Error("No network call allowed")};
 for(const url of ["https://example.com","http://u:p@ollama.railway.internal:11434",""]){
  const agent=createEmailModel("unused","unused",true,never,{...config,ollamaUrl:url});
  assert.equal(agent.enabled,false);await assert.rejects(agent.plan("mail"),e=>e.code==="configuration");
 }
 const missing=createEmailModel("","",true,async()=>Response.json({error:"private diagnostic"},{status:404}),config);
 await assert.rejects(missing.plan("mail"),e=>e.code==="model_access"&&!e.message.includes("private diagnostic"));
});
