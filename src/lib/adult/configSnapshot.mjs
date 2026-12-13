/** Portable editing settings, independent of local API credentials. */
export function adultConfigSnapshot(state) {
  return {
  schemaVersion: 2,
  affectionEnabled: !!state.affectionEnabled,
  affectionPreset: state.affectionPreset || '6',
  affectionCustomBrief: state.affectionCustomBrief || '',
  affectionExtraNotes: state.affectionExtraNotes || '',
  affectionStageNames: (state.affectionStageNames || []).slice(),
  affectionSelectedNames: (state.affectionSelectedNames || []).slice(),
  affectionSyncStatusBar: state.affectionSyncStatusBar !== false,
  nsfwEnabled: !!state.nsfwEnabled,
  flavorItems: Array.isArray(state.nsfwFlavorItems)
    ? state.nsfwFlavorItems.map(function(it) {
        return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
      }).filter(function(it) { return it.id; })
    : (state.nsfwFlavor ? [{ id: state.nsfwFlavor, note: '' }] : []),
  postureItems: Array.isArray(state.eroticPostureItems)
    ? state.eroticPostureItems.map(function(it) {
        return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
      }).filter(function(it) { return it.id; })
    : [],
  speechItems: Array.isArray(state.eroticSpeechItems)
    ? state.eroticSpeechItems.map(function(it) {
        return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
      }).filter(function(it) { return it.id; })
    : [],
  ntlEnabled: !!state.ntlEnabled,
  ntlTabooItems: Array.isArray(state.ntlTabooItems)
    ? state.ntlTabooItems.map(function(it) {
        return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
      }).filter(function(it) { return it.id; })
    : (Array.isArray(state.ntlTabooTypes) ? state.ntlTabooTypes.map(function(id) { return { id: String(id), note: '' }; }) : []),
  worldviewPresetItems: Array.isArray(state.worldviewPresetItems)
    ? state.worldviewPresetItems.map(function(it) {
        return { id: String((it && it.id) || ''), note: String((it && it.note) || '') };
      }).filter(function(it) { return it.id; })
    : [],
  adultWorldframe: state.adultWorldframe || '',
  adultWorldframeForced: state.adultWorldframeForced || '',
  corruptionEnabled: !!state.corruptionEnabled,
  corruptionPreset: state.corruptionPreset || '5',
  corruptionCustomBrief: state.corruptionCustomBrief || '',
  corruptionExtraNotes: state.corruptionExtraNotes || '',
  corruptionStageNames: Array.isArray(state.corruptionStageNames) ? state.corruptionStageNames.slice() : [],
  corruptionSelectedNames: Array.isArray(state.corruptionSelectedNames) ? state.corruptionSelectedNames.slice() : [],
  corruptionDefaultFemaleOnly: state.corruptionDefaultFemaleOnly !== false,
  corruptionSyncStatusBar: state.corruptionSyncStatusBar !== false,
};
}
