import { authorExample,libraryKey } from './workLibrary.mjs';
import { getActionEngine, withActionScope } from '../actionEngine/helpers.mjs';
import { appFeedback } from '../ui/appMessage.mjs';
import { manualToken,validateVariables,manualLayout } from '../statusBar/manual.mjs';
import { applyDelivery } from './workProduction.mjs';
import { normalizeDesign } from './workDesign.mjs';
import { idbGetJson, idbSetJson } from '../idbStore.mjs';
import { mergeSource, workCheckpoint, publishedSource } from './workHistory.mjs';
import { buildDraftSnapshot } from './state.mjs';
import { runTrials, trialRevision, exportRevision } from '../chatRuntime/workLab.mjs';
import { setCardKey, setCardKeys } from '../store/cardStore.mjs';
import { flushDraftsPersist, getDraftsPersistError } from '../draftsStore.mjs';

export function attachWorkDesign(ctx) {
  const engine = getActionEngine();
  for (const id of ['card.design.save','card.design.apply','card.design.variables','card.design.restore','card.design.test']) engine?.register({ id });
  const ensure = id => {
    if (!id || id !== ctx.state.draftId) throw new Error('当前卡已切换，请重新选择。');
  };
  async function run(action, id, fn, message) {
    try {
      await withActionScope('card.design.' + action, async () => {
        ensure(id);
        await fn();
      });
      if (message) appFeedback(null, { level:'success',message });
      return true;
    } catch (e) {
      appFeedback(null, { level:'error', message:e.message || '操作未完成' });
      return false;
    }
  }
  async function persist() {
    const result = ctx.sm.flushSave();
    if (!result?.saved) throw new Error('草稿未保存，请检查本机存储。');
    await flushDraftsPersist();
    if (getDraftsPersistError()) throw new Error('写入失败，请检查本机存储。');
    window.dispatchEvent(new CustomEvent('card-builder-data-changed'));
  }
  let evidence = {};
  function remember(id, local) {
    if (id !== ctx.state.draftId) return;
    evidence = {id, playtested:local.playtested, exportChecked:local.exportChecked};
    window.dispatchEvent(new CustomEvent('card-work-progress'));
  }
  function changeLocal(id,change) {
    const update = async () => {
      const local = await window.__workDesign__.local(id);
      ensure(id);
      change(local);
      await idbSetJson('workLab:card:' + id,local);
      remember(id,local);
      window.dispatchEvent(new CustomEvent('card-work-changed',{ detail:{id} }));
    };
    return navigator.locks ? navigator.locks.request('workLab:' + id,update) : update();
  }
  window.__workDesign__ = {
    example(id,item,remove) {
      return run('save',id,() => {
        const list = JSON.parse(localStorage.getItem(libraryKey) || '[]');
        const next = list.filter(row=>row.id!==item.id);
        if (!remove) next.unshift({...authorExample(item),id:item.id || crypto.randomUUID()});
        localStorage.setItem(libraryKey,JSON.stringify(next));
      },remove ? '已移除样稿' : '已保存本机样稿');
    },
    options() {
      const model = document.getElementById('modelSelect');
      return { ...window.__workTrialOptions__?.(), model:model?.value || '',
        limit:Number(model?.dataset?.assistantWindow) || 32768, maxTokens:600 };
    },
    async local(id) {
      ensure(id);
      const local = (await idbGetJson('workLab:card:' + id)) || { branches:[], reports:[] };
      remember(id,local);
      return local;
    },
    progress() {
      if (evidence.id !== ctx.state.draftId || (!evidence.playtested && !evidence.exportChecked)) return {};
      const revision = trialRevision(ctx.state);
      return { playtested:evidence.playtested === revision, exportChecked:evidence.exportChecked === exportRevision(ctx.state) };
    },
    checkpoint(id,name,parent) {
      return run('save',id,async () => {
        const item = workCheckpoint(ctx.state,name,parent);
        await changeLocal(id, local => local.branches.unshift(item));
      },'已建立本机分支快照');
    },
    discard(id,branchId) {
      return run('save',id,()=>changeLocal(id,local=>{
        local.branches = local.branches.filter(b=>b.id!==branchId);
      }),'已移除本机分支快照');
    },
    restore(id,sourceId,selected,revision) {
      return run('restore',id,async () => {
        const local = await this.local(id);
        const version = ctx.state.versions?.find(v=>'version:' + v.ver === sourceId);
        const source = version ? publishedSource(version) : local.branches.find(b=>b.id===sourceId);
        if (!source) throw new Error('找不到来源，请重新载入。');
        ensure(id);
        ctx.panels.cardManager.syncBeforeMerge();
        mergeSource(ctx.state,source,selected,revision);
        const backup = workCheckpoint(ctx.state,'合并前 · ' + new Date().toLocaleString());
        await changeLocal(id,cache => cache.branches.unshift(backup));
        ensure(id);
        const latest = version ? ctx.state.versions?.find(v=>'version:' + v.ver === sourceId)
          : (await this.local(id)).branches.find(b=>b.id===sourceId);
        ensure(id);
        if (!latest) throw new Error('来源已移除，请重新比较。');
        ctx.panels.cardManager.syncBeforeMerge();
        setCardKeys(mergeSource(ctx.state,version ? publishedSource(latest) : latest,selected,revision));
        // Refresh form values synchronously before any pending DOM-based autosave can run.
        await Promise.all([ctx.panels.cardManager.refreshDesignFields(), persist()]);
      },'选中内容已恢复，修改前的快照已保留');
    },
    evidence(id,kind) {
      const revision = kind === 'exportChecked' ? exportRevision(ctx.state) : trialRevision(ctx.state);
      return run('save',id,()=>changeLocal(id,local=>{
        local[kind] = revision;
      }));
    },
    trial(id,tests,opts,progress) {
      return run('test',id,async () => {
        const options = { ...this.options(), rounds:opts.rounds, followup:opts.followup };
        const card = structuredClone(buildDraftSnapshot(ctx.state));
        const url = ctx.val('apiUrl').trim().replace(/\/$/,'');
        if (!url || !options.model) throw new Error('请先在 AI 配置选择模型。');
        if (options.model !== opts.model || opts.revision !== trialRevision(card)) throw new Error('卡面或模型已变化，请重新检查。');
        const headers = { 'Content-Type':'application/json' };
        const secret = ctx.val('apiKey').trim();
        if (secret) headers.Authorization = 'Bearer ' + secret;
        const send = async (messages,signal) => {
          ensure(id);
          const res = await ctx.fetchAIContent({ context:'作品试玩',url:url + '/chat/completions',headers,model:options.model,
            messages,temperature:0.3,extraBody:{max_tokens:options.maxTokens},signal });
          if (res.finishReason === 'length') throw new Error('试玩回复被截断，未计入检查。');
          return res.content;
        };
        const results = [];
        const total = tests.length * options.rounds;
        await ctx.runTracked({type:'design_trial',target:'card:'+id,title:'作品试玩'},async task => {
          try {
            await runTrials(card,tests,options,send,task.signal,(result,n)=>{
              results.push(result);
              progress(n);
              window.__aiTaskCenter__?.setProgress?.(task.id,n/total,result.label);
            });
          } finally {
            if (results.length) await changeLocal(id,local=>{
              const complete = results.length === total;
              if (complete) local.playtested = trialRevision(card);
              local.reports = [{id:crypto.randomUUID(),at:Date.now(),complete,results}, ...local.reports].slice(0,20);
            });
          }
        });
      },'试玩已结束，请核对实际回复与规则');
    },

    variables(id,token,rows,plain) {
      return run('variables',id,async()=>{
        const variables=validateVariables(rows);
        const layout=plain?manualLayout(variables):null;
        const api=window.__statusBarApi__;
        if (!api?.applyManual) throw Error('请先打开状态栏。');
        if (manualToken(ctx.state)!==token) throw Error('卡面变量或规则已改动，请重新载入。');
        const backup=workCheckpoint(ctx.state,'变量写入前 · '+new Date().toLocaleString());
        await changeLocal(id,cache=>cache.branches.unshift(backup));
        ensure(id);
        if (manualToken(ctx.state)!==token) throw Error('原稿已更新，请重新载入。');
        try {
          api.applyManual(variables,layout);
          await persist();
        } catch(e) {
          const prev=backup.data;
          setCardKeys({cardBuilderExtensions:prev.cardBuilderExtensions,worldbookEntries:prev.worldbookEntries,
            regexScripts:prev.regexScripts,tavernHelperScripts:prev.tavernHelperScripts});
          await ctx.panels.cardManager.refreshDesignFields();
          throw e;
        }
      },'变量已写入，已保留修改前快照');
    },
    apply(id,request) {
      return run('apply',id,async () => {
        ctx.panels.cardManager.syncBeforeMerge();
        applyDelivery(ctx.state,request);
        const backup=workCheckpoint(ctx.state,'落实前 · '+new Date().toLocaleString());
        await changeLocal(id,cache=>cache.branches.unshift(backup));
        ensure(id);
        const prev={worldbookEntries:ctx.state.worldbookEntries,workDesign:ctx.state.workDesign};
        const next=applyDelivery(ctx.state,request);
        try {
          setCardKeys(next);
          await Promise.all([ctx.panels.cardManager.refreshDesignFields(),persist()]);
        } catch (e) {
          setCardKeys(prev);
          await ctx.panels.cardManager.refreshDesignFields();
          throw e;
        }
      },'已写入世界书，原稿可在分支与合并中恢复');
    },
    save(id, original, data) {
      return run('save',id,async () => {
        const current = JSON.stringify(normalizeDesign(ctx.state.workDesign));
        if (current !== original && current !== JSON.stringify(data)) throw new Error('作品设计已更新，请核对后重新编辑。');
        setCardKey('workDesign', normalizeDesign(data));
        await persist();
      },'已保存本卡的作品设计');
    },
  };
}
