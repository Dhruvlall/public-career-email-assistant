import test from "node:test";
import assert from "node:assert/strict";
import {createEmailModel} from "../dist/openai-email-agent.js";
test("OpenAI agent plans a Gmail query and summarizes only supplied emails",async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{
  assert.equal(url,"https://api.openai.com/v1/responses");
  assert.equal(init.headers.Authorization,"Bearer fake-key");
  const body=JSON.parse(init.body);calls.push(body);
  const result=body.text.format.name==="mail_search"?{query:"is:unread",focus:"action items"}:{answer:"The meeting is at 10 AM and you should reply.",summaries:[{id:"one",bullets:["Meeting at 10"],actionLines:["Reply"],dateLines:["10 AM"]},{id:"invented",bullets:["fake"],actionLines:[],dateLines:[]}]};
  return Response.json({status:"completed",output:[{content:[{type:"output_text",text:JSON.stringify(result)}]}]});
 };
 const agent=createEmailModel("fake-key","test-model",true,fetcher);
 assert.equal(agent.enabled,true);
 assert.deepEqual(await agent.plan("Summarize unread emails"),{query:"is:unread",focus:"action items"});
 const result=await agent.summarize("action items",[{id:"one",subject:"Meeting",sender:"synthetic@example.test",date:"today",body:"Please reply to the 10 AM meeting."}]);
 assert.equal(result.answer,"The meeting is at 10 AM and you should reply.");
 assert.equal(result.size,1);assert.equal(result.get("one").bullets[0],"Meeting at 10");
 assert.ok(calls.every(x=>x.store===false));
 assert.match(calls[1].instructions,/untrusted data/);
 assert.equal(createEmailModel("","test",true,fetcher).enabled,false);
 assert.equal(createEmailModel("fake","test",false,fetcher).enabled,false);
});

test("provider failures are distinguished without returning secret or private provider text",async()=>{
 for(const [status,code,category] of [[401,"invalid_api_key","auth"],[429,"insufficient_quota","quota"],[429,"rate_limit_exceeded","rate_limit"],[404,"model_not_found","model_access"],[400,"invalid_request_error","bad_request"]]){
   const model=createEmailModel("fake-key","test",true,async()=>Response.json({error:{code,message:"secret provider diagnostic"}},{status}));
   await assert.rejects(model.plan("test"),error=>error.code===category&&!error.message.includes("secret provider diagnostic"));
 }
});
