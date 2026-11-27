/**
 * Thực thi script từ file txt trên Drive
 * @param {Object} data - Dữ liệu từ handleInput
 * @param {string} fileName - Tên file trên Drive (VD: "test_action.txt")
 */
function executeScriptFromDrive(data, fileName) {
  const FOLDER_ID = "1P7j9x_AfpdLoy3UouyOluCUiyfnz1wLn";
  
  try {
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const files = folder.getFilesByName(fileName);
    
    if (!files.hasNext()) {
      return { actions: [{ action: 'send_mess', message: `Lỗi: Không thấy file ${fileName}` }] };
    }

    const scriptContent = files.next().getBlob().getDataAsString();

    // Khởi tạo hàm động với tham số 'data'
    // Lưu ý: Code trong file txt phải có lệnh 'return' kết quả.
    const dynamicFunc = new Function('data', scriptContent);
    return dynamicFunc(data);

  } catch (e) {
    Logger.log(`Error Executing Drive Script: ${e.message}`);
    return { actions: [{ action: 'send_mess', message: `Lỗi script Drive: ${e.message}` }] };
  }
}

// function test2(){
//   b = executeScriptFromDrive({}, "test_drive.txt")
//   Logger.log(b)
// }