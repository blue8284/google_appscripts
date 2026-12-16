// ============================================================
// MAPPING HELPERS (Google Sheet Mapping / Statistic)
// ============================================================

function getMappedONP(payTo, ss) {
  var mapSheet = ss.getSheetByName('Mapping');

  // Cột O: REGEXMATCH(lower(payTo), lower(Mapping!A)) -> INDEX Mapping!B (khớp đầu tiên)
  var lastRowA = mapSheet.getRange('A2:A').getValues().filter(function (r) { return r[0] !== ''; }).length;
  var rangeAB = lastRowA > 0 ? mapSheet.getRange(2, 1, lastRowA, 2).getValues() : [];
  var colO = '';
  var lowerPayTo = (payTo || '').toLowerCase();
  for (var i = 0; i < rangeAB.length; i++) {
    var pattern = rangeAB[i][0];
    if (pattern && new RegExp(String(pattern).toLowerCase()).test(lowerPayTo)) {
      colO = rangeAB[i][1];
      break;
    }
  }

  // Cột P: VLOOKUP(colO, Mapping!E:F, 2, 0) -> "Unknown" nếu không khớp
  var lastRowE = mapSheet.getRange('E2:E').getValues().filter(function (r) { return r[0] !== ''; }).length;
  var rangeEF = lastRowE > 0 ? mapSheet.getRange(2, 5, lastRowE, 2).getValues() : [];
  var colP = 'Unknown';
  var lowerColO = String(colO).toLowerCase().trim();
  for (var j = 0; j < rangeEF.length; j++) {
    if (String(rangeEF[j][0]).toLowerCase().trim() === lowerColO) {
      colP = rangeEF[j][1];
      break;
    }
  }

  return { colO: colO, colP: colP };
}

function getStatisticMap(payTo, ss) {
  var statSheet = ss.getSheetByName('Statistic');
  var lastRowA = statSheet.getRange('A2:A').getValues().filter(function (r) { return r[0] !== ''; }).length;
  var rangeAC = lastRowA > 0 ? statSheet.getRange(2, 1, lastRowA, 3).getValues() : [];

  var lowerPayTo = String(payTo).toLowerCase().trim();
  for (var i = 0; i < rangeAC.length; i++) {
    if (String(rangeAC[i][0]).toLowerCase().trim() === lowerPayTo) {
      return rangeAC[i][2];
    }
  }
  return 'Unknown';
}
