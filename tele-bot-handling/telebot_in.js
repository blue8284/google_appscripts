// ============================================================
// TELEBOT IN — parse update Telegram → {jsonObject, jsonString, file}
// ============================================================

function teleUpdateToJson(inputUpdate) {
  var jOb = {};
  jOb['updated_id'] = inputUpdate.update_id;

  // define mess << =============================================================================
  var updateType = 'nothing';
  var file = null;
  var impactUsers = null;
  var parentMess = null;
  var mess = null;

  if (inputUpdate.edited_message) {
    mess = inputUpdate.edited_message;
    updateType = 'edited_message';
    jOb['updated_at'] = Utilities.formatDate(new Date(mess.edit_date * 1000), "GMT+7", "yyyy-MM-dd HH:mm:ss");
  } else if (inputUpdate.callback_query) {
    mess = inputUpdate.callback_query.message;
    updateType = 'callback_query';
    jOb['updated_at'] = Utilities.formatDate(new Date(mess.date * 1000), "GMT+7", "yyyy-MM-dd HH:mm:ss");
  } else {
    mess = inputUpdate.message;
    updateType = 'via_message';
    jOb['updated_at'] = Utilities.formatDate(new Date(mess.date * 1000), "GMT+7", "yyyy-MM-dd HH:mm:ss");
  }

  if (updateType === 'via_message') {
    if (mess.group_chat_created) {
      updateType = 'created_group';
    } else if (mess.channel_chat_created) {
      updateType = 'created_channel';
    } else if (mess.supergroup_chat_created) {
      updateType = 'created_supergroup';
    }
  }

  // read file << ============================================================================== 
  if (updateType === 'via_message') {
    if (mess.photo && mess.photo.length !== 0) {
      updateType = 'sent_photo';
      file = mess.photo[mess.photo.length - 1];
    } else if (mess.sticker) {
      updateType = 'sent_sticker';
    } else if (mess.document) {
      updateType = 'sent_document';
      file = mess.document;
      if (mess.animation) {
        updateType = 'sent_gif';
      }
    } else if (mess.text) {
      updateType = 'normal_mess';
    } else if (mess.left_chat_member) {
      updateType = 'removed_members';
      impactUsers = mess.left_chat_member;
    } else if (mess.new_chat_members) {
      updateType = 'added_members';
      impactUsers = mess.new_chat_members;
    } else {
      updateType = 'dont_know';
    }
  }
  jOb['update_type'] = updateType;

  // read mess << ============================================================================ 
  var subj = {};
  subj["id"] = mess.message_id;
  var messContent = mess.caption || mess.text || '';
  subj["content"] = messContent;

  if (updateType === 'callback_query') {
    subj["callback_query"] = {
      "id": inputUpdate.callback_query.id,
      "chat_instance": inputUpdate.callback_query.chat_instance,
      "data": inputUpdate.callback_query.data
    };
  }

  var mediaGroupId = mess.media_group_id || '';
  if (mediaGroupId !== '') {
    subj["media_group_id"] = mediaGroupId;
  }
  
  jOb['message'] = subj;

  // read sender << =====================================================================
  // Với callback_query, mess = callback_query.message (message bot tự gửi) nên mess.from = bot.
  // Người bấm thật nằm ở inputUpdate.callback_query.from — ưu tiên lấy người đó.
  var from = updateType === 'callback_query'
      ? inputUpdate.callback_query.from
      : (mess.from || inputUpdate.callback_query.from);
  var fullName = from.first_name + (from.last_name ? ' ' + from.last_name : '');
  jOb['from_user'] = {
    id: from.id,
    first_name: from.first_name,
    last_name: from.last_name,
    username: from.username,
    language_code: from.language_code,
    full_name: fullName
  };

  // read chat box  << =====================================================================
  var chatId = mess.chat.id;
  subj = {};
  subj['id'] = chatId;
  subj["type"] = chatId > 0 ? 'private' : 'public';
  var chatName = chatId > 0 ? from.full_name : mess.chat.title;
  subj['tele_type'] = mess.chat.type;
  subj['chat_name'] = chatName;
  // Logger.log(mess)
  if (mess.message_thread_id) {
    subj['thread_id'] = mess.message_thread_id;
  }
  jOb['chat_box'] = subj;

  // read impacted users << =====================================================================
  if (!impactUsers) {
    if (mess.forward_from) {
      impactUsers = mess.forward_from;
      parentMess = inputUpdate.message;
    } else if (mess.reply_to_message) {
      impactUsers = mess.reply_to_message.from_user;
      parentMess = mess.reply_to_message;
    }
  }

  if (impactUsers) {
    subj = {};
    if (Array.isArray(impactUsers)) {
      for (var i = 0; i < impactUsers.length; i++) {
        subj['user_' + i] = impactUsers[i];
      }
    } else {
      subj['user_0'] = impactUsers;
    }
    jOb['impacted_users'] = subj;
  } else {
    jOb['impacted_users'] = "None";
  }

  // read parent_mess
  if (parentMess) {
    subj = {};
    subj['id'] = parentMess.message_id;
    messContent = parentMess.caption || parentMess.text || '';
    subj['content'] = messContent;
    mediaGroupId = mess.media_group_id || '';
    if (mediaGroupId !== '') {
      subj['media_group_id'] = mediaGroupId;
    }
    jOb["parent_mess"] = subj;
  } else {
    jOb['parent_mess'] = "None";
  }

  // package Json
  var json = JSON.stringify(jOb);
  return { jsonObject: jOb, jsonString: json, file: file };
}
