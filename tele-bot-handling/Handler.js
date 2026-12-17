// Người được phép /stoppoll (whitelist). Thêm chat_id tại đây.
var ADMIN_CHAT_IDS = [1321470100];   // my_TG_ID

// Router 3-tier + callback. Các handler nằm ở file khác (my_fx_*.js)
// và được gọi qua this[handlerFunction] (top-level function = global).
function handleInput(data) {
  // ── Tier 0: CALLBACKS ──
  if (data.update_type === "callback_query") {
    var cbStr = (data.message && data.message.callback_query && data.message.callback_query.data) || "";
    for (var ci = 0; ci < ROUTING_CONFIG.callbacks.length; ci++) {
      var cb = ROUTING_CONFIG.callbacks[ci];
      if (cbStr.indexOf(cb.data_prefix) === 0) {
        var cf = this[cb.handlerFunction];
        if (typeof cf === "function") return cf(data);
        Logger.log('callback handler "' + cb.handlerFunction + '" không tìm thấy');
        return { actions: [] };
      }
    }
    return { actions: [] };
  }

  if (data.update_type === 'normal_mess' && isPlanCommand_(data.message.content)) return cmd_plan(data);

  // ── Tier 1: COMMANDS ──
  for (const cmd of ROUTING_CONFIG.commands) {
    if (matchConditions(data, cmd.conditions)) {
      const fn = this[cmd.handlerFunction];
      if (typeof fn === "function") return fn(data);
      Logger.log('handler_function "' + cmd.handlerFunction + '" không tìm thấy');
    }
  }

  if (data.update_type === 'normal_mess' && isPlanReply_(data.parent_mess && data.parent_mess.content)) {
    return cmd_planReply(data);
  }

  // ── Tier 2: GROUPS ──
  for (const grp of ROUTING_CONFIG.groups) {
    if (matchConditions(data, grp.conditions)) {
      const fn = this[grp.handlerFunction];
      if (typeof fn === "function") return fn(data);
      Logger.log('handler_function "' + grp.handlerFunction + '" không tìm thấy');
    }
  }

  // ── Tier 3: FALLBACK ──
  if (data.chat_box.id < 0) return { actions: [] };           // group → im lặng
  const raw      = callAIWithFallback(data.message.content, null, "Bạn là trợ lý ảo thông minh.");
  const response = applyGuardrails(raw, null);
  return { actions: [{ action: "send_mess", message: response }] };
}
