  // const apiKey = "AIzaSyDxYQX2b7u24jcR0lombp-WHZ7_jP8xFGU"; // Lưu ý: Giữ kín Key này nhé!
  // const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;

function main(topic) {
  const SSID = "15GClAoXEPpVTzoEu9k4y1oj4pYH4fP7zTvzQDDElP9c"; 
  const sheet = SpreadsheetApp.openById(SSID).getSheetByName("Data");
  
  const rssUrl = "https://news.google.com/rss/search?q=" + encodeURIComponent(topic) + "&hl=vi&gl=VN&ceid=VN:vi";
  const xml = UrlFetchApp.fetch(rssUrl).getContentText();
  const doc = XmlService.parse(xml);
  const channel = doc.getRootElement().getChild('channel');
  const items = channel.getChildren('item');

  const hoursLimit = 24;
  const now = new Date();

  const articles = items.map(item => {
    const rawDate = new Date(item.getChildText('pubDate'));
    const formattedDate = Utilities.formatDate(rawDate, "GMT+7", "yyyy-MM-dd HH:mm:ss");
    const googleLink = item.getChildText('link');
    
    // SỬA LỖI Ở ĐÂY: Lấy nội dung trực tiếp
    const fullContent = fetchArticleContent(googleLink);

    return {
      title: item.getChildText('title'),
      source: item.getChild('source') ? item.getChild('source').getText() : "Unknown",
      link: googleLink, 
      pubDate: formattedDate,
      pubTime: rawDate,
      content: fullContent
    };
  })
  .filter(a => (now - a.pubTime) / 36e5 <= hoursLimit)
  .slice(0, 3); 

  articles.forEach(a => {
    sheet.appendRow([
      new Date(), 
      topic, 
      a.title, 
      a.source,
      a.content,
      a.link, 
      a.pubDate
    ]);
  });
}

function getDirectLink(url) {
  const res = UrlFetchApp.fetch(url, {followRedirects: true});
  return res.getUrl();
}


function fetchArticleContent(url) {
  try {
    // Thêm headers giả lập trình duyệt để tránh bị các báo chặn (403 Forbidden)
    const options = {
      "followRedirects": true,
      "muteHttpExceptions": true,
      "headers": {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
      }
    };
    
    const response = UrlFetchApp.fetch(url, options);
    const html = response.getContentText();
    console.log(html)
    // Regex lấy nội dung trong thẻ <p>
    const paragraphs = html.match(/<p[^>]*>([\s\S]*?)<\/p>/g);
    if (paragraphs) {
      return paragraphs
        .map(p => p.replace(/<[^>]*>/g, '').trim()) 
        .filter(text => text.length > 50) 
        .join("\n")
        .substring(0, 1500); // Giới hạn ký tự để cell Sheet không quá tải
    }
  } catch (e) {
    return "Lỗi fetch: " + e.message;
  }
  return "Không tìm thấy nội dung văn bản.";
}
function test() {
  // main("giá vàng");
  a = fetchArticleContent('https://news.google.com/rss/articles/CBMiqgFBVV95cUxQako3eUNWc0RXbEtzYXNRbXhMU1YxSXdHRC1UNWd5SXZfMWNvU0dsUzRtQl93aUFxeHptVWtURUxLdGVIVGhCZkhzNXh5OEFrR2lpT3JVcEhzUnp3NXJEaW1CM2lwUWlDVVNJZ3luYnJSVmdnUFg4U0tCSDcta3R5MTNadmxGSk5PVzdFOEllQm41aDNjT0pCWjBJTTRZOWlTNU92ZGo3VVZjdw?oc=5')
  console.log(a)
}

function getShopeePriceFinal() {
  const url = "https://shopee.vn/-H%E1%BB%8Fa-T%E1%BB%91c-Mi%E1%BA%BFng-D%C3%A1n-Feet-Dots-Ch%E1%BA%A5m-Tr%C3%B2n-Cho-Chu%E1%BB%99t-Gaming-TTKeyboard-i.483025955.25041459196";
  try {
    // Thêm các tham số để giả lập trình duyệt thật
    const options = {
      "method": "get",
      "headers": {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7"
      },
      "muteHttpExceptions": true
    };

    const response = UrlFetchApp.fetch(url, options);
    const html = response.getContentText();

    // Regex tìm đoạn JSON-LD chứa thông tin sản phẩm
    const regex = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/;
    const match = html.match(regex);

    if (match && match[1]) {
      const data = JSON.parse(match[1].trim());
      
      // Shopee có thể để nhiều object trong mảng, tìm object có @type là Product
      const productData = Array.isArray(data) ? data.find(i => i['@type'] === 'Product') : data;

      if (productData && productData.offers) {
        const price = productData.offers.lowPrice || productData.offers.price;
        const name = productData.name;
        
        Logger.log("Tên sản phẩm: " + name);
        Logger.log("Giá: " + price);
        
        return { name, price };
      }
    }
    
    Logger.log("Không tìm thấy dữ liệu JSON-LD. Có thể bị chặn IP hoặc cấu trúc trang thay đổi.");
  } catch (e) {
    Logger.log("Lỗi: " + e.toString());
  }
}