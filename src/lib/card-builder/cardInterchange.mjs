// Opaque imported ST fields. Never merge them into author notes or the builder's system prompt.
export const retainedFields = ['personality','scenario','mes_example','system_prompt','post_history_instructions','creator',
  'nickname','creator_notes_multilingual','source','assets','group_only_greetings','creation_date','modification_date'];
export function retainedData(data) {
  return Object.fromEntries(retainedFields.filter(k => data?.[k] != null && data[k] !== '')
    .map(k => [k,JSON.parse(JSON.stringify(data[k]))]));
}
export function importSnapshot(data) {
  const retained = retainedData(data);
  return Object.keys(retained).length ? { retainedST: retained } : {};
}
