import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';

test('MOT AI guest connector discovers and calls only account-independent tools',async()=>{
 const listener=createServer();
 await new Promise((resolve,reject)=>{listener.on('error',reject);listener.listen(0,'127.0.0.1',resolve)});
 const port=listener.address().port;await new Promise(r=>listener.close(r));
 const origin='http://127.0.0.1:'+port;
 const server=spawn(process.execPath,['dist/index.js'],{env:{...process.env,PORT:String(port),MCP_BEARER_TOKEN:'local-test-only-token-do-not-use-in-production',GOOGLE_CLIENT_ID:'',GOOGLE_CLIENT_SECRET:'',GOOGLE_REDIRECT_URI:'',DATABASE_URL:''},stdio:'pipe'});
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),10000);server.once('exit',c=>{clearTimeout(timer);reject(Error('server exit '+c))});server.stdout.on('data',s=>{if(String(s).includes('listening')){clearTimeout(timer);resolve()}})});
  const client=new Client({name:'test-client',version:'1.0.0'});
  await client.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp/guest')));
  const tools=(await client.listTools()).tools.map(x=>x.name);
  assert.deepEqual(tools.sort(),['draft_recruiter_email','get_mot_ai_website','health_check','match_resume_to_jobs','prepare_linkedin_search','summarize_email_text'].sort());
  const invoke=async(name,args={})=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text);
  assert.equal((await invoke('health_check')).brand,'MOT AI');
  const links=await invoke('prepare_linkedin_search',{preferred_role:'ServiceNow Developer',location:'Delhi',experience:'3-5'});
  assert.equal(links.searches[0].location,'Delhi');assert.match(links.searches[0].website_results,/job-search-results\?q=/);assert.match(decodeURIComponent(links.searches[0].website_results),/3-5\+years/);assert.match(links.searches[0].linkedin_search,/linkedin\.com\/jobs\/search/);
  const draft=await invoke('draft_recruiter_email',{role:'Developer',company:'Example',experience_summary:'Experienced with testing and Python.'});assert.equal(draft.sent,false);
  const match=await invoke('match_resume_to_jobs',{resume_text:'Python developer experienced with SQL, Git and deploying web apps.',jobs:[{title:'Python developer',description:'Requires Python and SQL. Git is useful.'}]});assert.equal(match.length,1);
  const summary=await invoke('summarize_email_text',{subject:'Team meeting',email_text:'Please bring the team notes to the meeting on Friday.'});assert.ok(summary.character_count>10);
  await client.close();
  assert.equal((await fetch(origin+'/mcp',{method:'POST'})).status,401);
  assert.equal((await fetch(origin+'/mcp/guest')).status,405);
  assert.equal((await fetch(origin+'/mcp/guest',{method:'POST',headers:{'Content-Type':'text/plain'},body:'hello'})).status,415);
  assert.equal((await fetch(origin+'/mcp/guest',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}x'})).status,400);
  assert.match(await (await fetch(origin+'/privacy')).text(),/ChatGPT connector/);
 }finally{server.kill();}
});
