const ROUTING_CONFIG = {
  commands: [
    {
      name: "/poll",
      description: "Tạo poll / đặt cơm",
      handlerFunction: "cmd_order",
      conditions: [
        { field: "update_type",      op: "eq",          value: "normal_mess" },
        { field: "message.content",  op: "starts_with", value: "/poll" }
      ]
    },
    {
      name: "/stoppoll",
      description: "Dừng poll",
      handlerFunction: "cmd_stoppoll",
      conditions: [
        { field: "update_type",     op: "eq",          value: "normal_mess" },
        { field: "message.content", op: "starts_with", value: "/stoppoll" },
        { field: "parent_mess",     op: "ne",          value: "None" }
      ]
    },
    {
      name: "/mail",
      description: "Quét và tóm tắt email chưa đọc",
      handlerFunction: "cmd_mail",
      conditions: [
        { field: "update_type",     op: "eq",          value: "normal_mess" },
        { field: "message.content", op: "starts_with", value: "/mail" }
      ]
    },
    {
      name: "/remind",
      description: "Tạo nhắc việc (Params hoặc LLM)",
      handlerFunction: "cmd_remind",
      conditions: [
        { field: "update_type",     op: "eq",          value: "normal_mess" },
        { field: "message.content", op: "starts_with", value: "/remind" }
      ]
    }
  ],
  groups: [
    {
      chatId: -1002057319646,
      description: "Nhóm quản lý chi tiêu",
      handlerFunction: "fx_update_cate",
      conditions: [
        { field: "chat_box.id",                op: "in",          value: [-1002057319646] },
        { field: "update_type",                op: "eq",          value: "normal_mess" },
        { field: "parent_mess",                op: "ne",          value: "None" },
        { field: "parent_mess.media_group_id", op: "not_exists" }
      ]
    }
  ],
  callbacks: [
    { data_prefix: "fin:", handlerFunction: "financeCallback_" },
    { data_prefix: "pick:", handlerFunction: "cmd_cb_pick" },
    { data_prefix: "chot:", handlerFunction: "cmd_cb_chot" },
    { data_prefix: "gui:",  handlerFunction: "cmd_cb_gui" },
    { data_prefix: "huy:",  handlerFunction: "cmd_cb_huy" },
    { data_prefix: "ml:",   handlerFunction: "cmd_cb_mail" },
    { data_prefix: "rm:",   handlerFunction: "cmd_cb_remind" },
    { data_prefix: "task:", handlerFunction: "cmd_cb_task" },
    { data_prefix: "plan:", handlerFunction: "cmd_cb_plan" }
  ]
};

/**
 * Đánh giá tất cả điều kiện op-based của một entry config.
 */
function matchConditions(data, conditions) {
  for (const c of conditions) {
    const v = getField(data, c.field);
    switch (c.op) {
      case "eq":          if (v !== c.value) return false; break;
      case "ne":          if (v === c.value) return false; break;
      // So chuỗi cả 2 vế để tránh lệch kiểu (VD: number id trong whitelist)
      case "in":          if (!(c.value || []).map(String).includes(String(v))) return false; break;
      case "not_exists":  if (v !== undefined) return false; break;
      case "starts_with": if (!String(v).startsWith(c.value)) return false; break;
      default: throw new Error("Unknown op: " + c.op);
    }
  }
  return true;
}

/**
 * Lấy field theo dot-notation, trả undefined nếu thiếu.
 */
function getField(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const PLAN_PREVIEW_HEADING = '📝 Bản nháp kế hoạch';

function isPlanCommand_(text) {
  return /^\/plan(?:@\w+)?(?=\s|$)/i.test(text || '');
}

function isPlanReply_(text) {
  return String(text || '').startsWith(PLAN_PREVIEW_HEADING + '\n');
}
