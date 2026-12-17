import { it } from 'node:test';
import assert from 'node:assert/strict';
import { buildDraftSnapshot } from '../src/lib/card-builder/state.mjs';
import { cardOpenings } from '../src/lib/card-builder/workDesign.mjs';
import { trialCases, trialInput, runTrials, trialRevision, responseEvidence } from '../src/lib/chatRuntime/workLab.mjs';
import { saveChatSession, loadChatSession, openingSessionId, deleteChatSession } from '../src/lib/chatRuntime/chatSession.mjs';

const card = {
  charName:'港口', firstMes:'码头见面', altGreetings:['城内见面'], greetingInitAlts:[{金币:12}],
  worldbookEntries:[{id:'a',comment:'钟楼',content:'午夜钟声响起',enabled:true,strategy:'constant',position:0}],
  workDesign:{idea:'私人构思',records:[{id:'s',type:'scene',title:'寻人',prompt:'你是谁？',expected:'船长',avoid:'凶手'}]},
};
const options = {rounds:2,limit:32768,maxTokens:600,model:'test'};
it('uses the selected opening and its initial variables without leaking design notes',()=>{
  const alt = cardOpenings(card)[1].id;
  const testCard=structuredClone(card);
  testCard.workDesign.records[0].opening=alt;
  const cases=trialCases(testCard);
  assert.equal(cases.length,3);
  const input=trialInput(testCard,cases[2],options);
  assert.match(input.first,/城内见面[\s\S]*金币.*12/);
  assert.ok(input.tokens>0);
  assert.ok(input.active.includes('钟楼'));
  assert.doesNotMatch(JSON.stringify(input.messages),/私人构思|码头见面|凶手/);
  assert.equal(trialRevision(card),trialRevision({...buildDraftSnapshot(card),updatedAt:'changed'}));
  assert.notEqual(trialRevision(card),trialRevision({...card,firstMes:'new'}));
});
it('isolates trial histories and returns literal evidence for each turn',async()=>{
  const sent=[], progress=[];
  const tests=trialCases(card).filter(t=>t.expected);
  const results=await runTrials(card,tests,options,async messages=>{
    sent.push(JSON.stringify(messages));
    return '船长回复'+sent.length;
  },null,(_,n)=>progress.push(n));
  assert.deepEqual(progress,[1,2,3,4]);
  assert.match(sent[1],/船长回复1/);
  assert.doesNotMatch(sent[2],/船长回复|码头见面/);
  assert.match(sent[3],/船长回复3/);
  assert.ok(results.every(r=>r.checks.length===2 && r.checks.every(c=>c.pass)));
  assert.equal(responseEvidence(tests[0],'船长是凶手').status,'需要复核');
  assert.equal(responseEvidence({},'').status,'待人工判断');
});
it('rejects oversized plans, empty responses and stops after cancellation',async()=>{
  const tests=trialCases(card);
  await assert.rejects(runTrials(card,Array(21).fill(tests[0]),options),/40/);
  await assert.rejects(runTrials(card,tests,options,async()=>''),/空内容/);
  let count=0;
  const ac=new AbortController();
  await assert.rejects(runTrials(card,tests,options,async()=>String(++count),ac.signal,()=>ac.abort()),{name:'AbortError'});
  assert.equal(count,1);
});
it('keeps the original main session and only removes sibling openings on deletion of the card',t=>{
  const store=new Map();
  const prev=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    get length(){ return store.size; }, key:i=>[...store.keys()][i], getItem:k=>store.get(k),
    setItem:(k,v)=>store.set(k,v), removeItem:k=>store.delete(k),
  }});
  t.after(()=>prev?Object.defineProperty(globalThis,'localStorage',prev):delete globalThis.localStorage);
  const main=openingSessionId('x','main'), alt=openingSessionId('x','alt-2'), other=openingSessionId('x:2','alt-2');
  assert.equal(main,'x');
  for (const id of [main,alt,other]) saveChatSession(id,{messages:[{id,content:id}],selection:{messageIds:[id]}});
  assert.equal(loadChatSession(alt).messages[0].id,alt);
  assert.deepEqual(loadChatSession(main).selection.messageIds,[main]);
  deleteChatSession(main);
  assert.equal(store.size,1);
  assert.equal(loadChatSession(other).messages[0].id,other);
});
