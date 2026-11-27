// ============================================================================
// Đặt cơm / poll — toàn bộ phần chỉ liên quan poll/đặt cơm.
// - /poll: ≤10 món → native poll ; >10 món → nút bấm inline (đặt cơm)
// - /stoppoll: dừng poll, trả kết quả dạng block code
// - Callback nút bấm: pick (chọn/bỏ món), chot (chốt đơn), gui (gửi), huy (hủy)
// ============================================================================

// ---------- Native poll: /poll + /stoppoll ----------

function cmd_poll(data) {
  const lines = (data.message.content || "").split("\n");
  const question = lines[0].replace(/^\/poll\s*/, "").trim();
  const options = lines.slice(1)
    .map(l => l.replace(/^\s*[-•]\s*/, "").trim())
    .filter(Boolean);

  if (options.length < 2) {
    return { actions: [{ action: "send_mess", message: "Cần ít nhất 2 món để đặt cơm nhé a!" }] };
  }

  const res = sendPoll(String(data.chat_box.id), question, options);
  if (res && res.ok) return { actions: [] };
  const desc = res && (res.description || res.error) || "unknown";
  return { actions: [{ action: "send_mess", message: "Lỗi tạo poll: " + desc }] };
}

function cmd_stoppoll(data) {
  const fromId = data.from_user.id;
  if (!ADMIN_CHAT_IDS.includes(fromId)) {
    return { actions: [{ action: "send_mess", message: "A không có quyền dừng poll này." }] };
  }

  const replyId = data.parent_mess && data.parent_mess !== "None" ? data.parent_mess.id : null;
  if (!replyId) {
    return { actions: [{ action: "send_mess", message: "Hãy reply vào poll để dừng." }] };
  }

  const res = stopPoll(String(data.chat_box.id), replyId);
  if (!res || !res.ok) {
    const desc = res && (res.description || res.error) || "unknown";
    return { actions: [{ action: "send_mess", message: "Lỗi dừng poll: " + desc }] };
  }

  const total = (res.result && res.result.total_voter_count) || 0;
  // Chỉ hiện món có phiếu > 0 — món qty=0 không cần copy.
  const lines = res.result.options.filter(o => o.voter_count > 0).map(o => o.text + ": " + o.voter_count);
  const msg = "📊 Kết quả (tổng " + total + " lượt chọn):\n<code>" + lines.join("\n") + "</code>";
  return { actions: [{ action: "send_mess", message: msg }] };
}

// ---------- Parser menu ----------
// Giá tùy chọn cuối dòng: 40, 40k, - 40k, -40k, : 40k
const PRICE_RE = /\s*[:–.\-]?\s*(\d+)\s*k?\s*$/i;
// Giá tùy chọn giữa dòng: "Cari gà - 45k - bánh mì" → 45
const INLINE_PRICE_RE = /\s*-\s*(\d+)\s*k\b/i;

function parseMenu(content) {
  const lines = (content || "").split("\n")
    .map(l => l.replace(/\r$/, "").trim())
    .filter(Boolean);

  const title = (lines[0] || "").replace(/^\/poll\s*/i, "").trim() || "Đặt cơm";

  const dishes = [];
  const extraLines = [];

  lines.forEach((raw, i) => {
    if (raw.indexOf("-") === 0) {
      const m = raw.match(PRICE_RE);
      let name = raw, price = 40;
      if (m) {
        name = raw.substring(0, raw.length - m[0].length);
        price = Number(m[1]) || 40;
      } else {
        // "Cari gà - 45k - bánh mì": giá nằm giữa dòng, lấy luôn cả dòng làm tên
        const im = raw.match(INLINE_PRICE_RE);
        if (im) price = Number(im[1]) || 40;
      }
      name = name.replace(/^[-•]\s*/, "").trim();
      if (name) dishes.push({ name: name, price: price });
      else extraLines.push(raw);
    } else {
      if (i !== 0) extraLines.push(raw);
    }
  });

  return { title: title, dishes: dishes, extraLines: extraLines };
}

// ---------- Đặt cơm nút bấm (>10 món) ----------
var ORDER_TTL = 1800; // 30 phút

function orderKey(chatId, messageId) { return "order:" + chatId + ":" + messageId; }

function renderOrderText(order) {
  var nameById = order.nameById || {};
  var lines = [ "🍚 " + (order.title || "Đặt cơm") ];
  var any = false;
  Order.entries(order.picks).forEach(function (e) {
    var idx = e[0], users = e[1];
    if (!users.length) return;
    var dish = order.dishes[idx];
    var names = users.map(function (uid) { return nameById[uid] || uid; });
    lines.push(dish.name + " " + dish.price + "k → " + names.join(", "));
    any = true;
  });
  if (!any) lines.push("(chưa ai chọn)");
  return lines.join("\n");
}
function orderKeyboard(order) {
  var rows = [];
  var row = [];
  order.dishes.forEach(function (d, i) {
    var count = (order.picks[i] || []).length;
    row.push({ text: d.name + (count ? " (" + count + ")" : ""), callback_data: "pick:" + i });
    if (row.length === 2) { rows.push(row); row = []; }
  });
  if (row.length) rows.push(row);
  // Chỉ Chốt đơn — không thêm hàng nào khác (giới hạn 8 hàng Telegram)
  rows.push([ { text: "✅ Chốt đơn", callback_data: "chot:" } ]);
  return rows;
}
function Order() {}
Order.entries = function (obj) { return Object.keys(obj).map(function (k) { return [Number(k), obj[k]]; }); };

function cmd_order(data) {
  var parsed = parseMenu(data.message.content);
  if (parsed.dishes.length === 0) {
    return { actions: [{ action: "send_mess", message: "Chưa thấy món nào. Gõ /poll kèm menu, mỗi món 1 dòng." }] };
  }
  if (parsed.dishes.length <= 10) {
    var res = sendPoll(String(data.chat_box.id), parsed.title, parsed.dishes.map(function (d) { return d.name; }), { shuffle: false, allows_multiple_answers: false });
    if (res && res.ok) return { actions: [] };
    return { actions: [{ action: "send_mess", message: "Lỗi tạo poll: " + ((res && (res.description || res.error)) || "unknown") }] };
  }
  // >10 → inline buttons
  var order = { title: parsed.title, dishes: parsed.dishes, picks: {}, nameById: {}, extraLines: parsed.extraLines };
  var chatId = String(data.chat_box.id);
  var sent = sendInlineKeyboard(chatId, renderOrderText(order), orderKeyboard(order));
  if (sent && sent.ok && sent.result && sent.result.message_id) {
    CacheService.getScriptCache().put(orderKey(chatId, sent.result.message_id), JSON.stringify(order), ORDER_TTL);
  }
  return { actions: [] };
}

function cmd_cb_pick(data) {
  var d = data.message.callback_query.data; // "pick:0"
  var index = Number(d.split(":")[1]);
  var userId = data.from_user.id;
  var chatId = String(data.chat_box.id);
  var messageId = data.message.id;
  var key = orderKey(chatId, messageId);
  var cbId = data.message.callback_query.id;
  var cache = CacheService.getScriptCache();

  // Đọc nhanh để quyết định answer — nút hết loading sớm nhất có thể.
  var order = JSON.parse(cache.get(key) || "null");
  if (!order) {
    answerCallbackQuery(cbId, { text: "Căn đã hết hạn.", show_alert: true });
    return { actions: [] };
  }
  // Guard: index ngoài danh sách món (cache cũ/sai lệch giữa 2 lần /poll) → bỏ qua, không crash
  if (!order.dishes || isNaN(index) || index < 0 || index >= order.dishes.length) {
    answerCallbackQuery(cbId, { text: "Món không còn trong căn.", show_alert: true });
    return { actions: [] };
  }

  // Answer TRƯỚC → nút hết quay ngay, message cập nhật sau (Telegram chỉ hết quay khi nhận answer).
  answerCallbackQuery(cbId);

  // Lock quanh read-modify-write: 2 người bấm gần như cùng lúc → không mất pick (lost update).
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return { actions: [] }; // bận → bỏ qua, không chặn
  try {
    order = JSON.parse(cache.get(key) || "null"); // đọc lại dưới lock
    if (!order) return { actions: [] };
    var picks = order.picks || {};
    var list = picks[index] || [];
    var pos = list.indexOf(userId);
    if (pos >= 0) list.splice(pos, 1); else list.push(userId);
    picks[index] = list;
    order.picks = picks;
    order.nameById = order.nameById || {};
    var fullName = (data.from_user.first_name || "") + (data.from_user.last_name ? " " + data.from_user.last_name : "");
    order.nameById[userId] = fullName || userId;
    cache.put(key, JSON.stringify(order), ORDER_TTL);
    editMessageText(chatId, messageId, renderOrderText(order), orderKeyboard(order));
  } finally {
    lock.releaseLock();
  }
  return { actions: [] };
}

function cmd_cb_chot(data) {
  var chatId = String(data.chat_box.id);
  var messageId = data.message.id;
  var key = orderKey(chatId, messageId);
  var order = JSON.parse(CacheService.getScriptCache().get(key) || "null");
  if (!order) { answerCallbackQuery(data.message.callback_query.id, { text: "Căn đã hết hạn.", show_alert: true }); return { actions: [] }; }
  var lines = [];
  var total = 0;
  Order.entries(order.picks).forEach(function (e) {
    var idx = e[0], users = e[1];
    if (!users.length) return;
    if (!order.dishes || idx < 0 || idx >= order.dishes.length) return; // bỏ qua index lạ
    var dish = order.dishes[idx];
    lines.push(String(users.length) + "p " + dish.name + " " + dish.price + "k");
    total += users.length * dish.price;
  });
  if (!lines.length) { lines.push("(chưa có ai chọn)"); }
  lines.push("Tổng: " + total + "k");
  // Kết quả để trong block <code> để a copy gọn, không lẫn lộn.
  var text = "🍚 Chốt đơn — " + order.title + "\n<code>" + lines.join("\n") + "</code>";
  // Answer trước → nút hết quay ngay, message cập nhật sau.
  answerCallbackQuery(data.message.callback_query.id);
  editMessageText(chatId, messageId, text, [
    [ { text: "✅ Gửi", callback_data: "gui:send" }, { text: "❌ Hủy", callback_data: "huy:" } ]
  ]);
  return { actions: [] };
}

function cmd_cb_gui(data) {
  var chatId = String(data.chat_box.id);
  var messageId = data.message.id;
  var key = orderKey(chatId, messageId);
  // gui:send — gửi tổng kết (dựng lại từ order), xoá trạng thái
  var current = JSON.parse(CacheService.getScriptCache().get(key) || "null");
  if (current) {
    var body = [];
    var subtotal = 0;
    Order.entries(current.picks).forEach(function (e) {
      var idx = e[0], users = e[1];
      if (!users.length) return;
      if (!current.dishes || idx < 0 || idx >= current.dishes.length) return; // bỏ qua index lạ
      var dish = current.dishes[idx];
      body.push(String(users.length) + "p " + dish.name + (dish.price ? " " + dish.price + "k" : ""));
      subtotal += users.length * (dish.price || 0);
    });
    if (!body.length) body.push("(chưa có ai chọn)");
    body.push("Tổng: " + subtotal + "k");
    var summary = "🍚 Chốt đơn — " + (current.title || "Đặt cơm") + "\n<code>" + body.join("\n") + "</code>";
    // Answer trước → nút hết quay ngay.
    answerCallbackQuery(data.message.callback_query.id);
    sendText(chatId, summary, null, null);
    CacheService.getScriptCache().remove(key);
  }
  return { actions: [] };
}

function cmd_cb_huy(data) {
  var chatId = String(data.chat_box.id); var messageId = data.message.id;
  // Answer trước → nút hết quay ngay.
  answerCallbackQuery(data.message.callback_query.id, { text: "Đã hủy đơn." });
  CacheService.getScriptCache().remove(orderKey(chatId, messageId));
  return { actions: [] };
}
