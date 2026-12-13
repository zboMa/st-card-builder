/** Only a provider's explicit context rejection warrants rebuilding a shorter request. */
export function isContextLimit(error) {
  if (![400, 413, 422].includes(error?.status)) return false;
  return /context_length_exceeded|maximum context length|context (?:window|length|limit).{0,40}(?:exceed|too (?:long|large))|exceed.{0,40}context (?:window|length|limit)|too many (?:input )?tokens|prompt is too long|上下文.{0,20}(超过|超出|超限)/i.test(error.body || error.message);
}
