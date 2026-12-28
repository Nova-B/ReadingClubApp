/**
 * 체험 모드: 구글 시트 대신 이 브라우저 안에 저장합니다.
 * server/Code.js 를 그대로 실행하기 위해 구글 기능만 흉내 냅니다. test/ 에서도 같은 것을 씁니다.
 */
(function (root) {
  'use strict';
  var KEY = 'rc:demo-sheets2';
  var store = root.localStorage;
  var sheets = JSON.parse((store && store.getItem(KEY)) || '{}');
  var props = { SECRET: 'demo' };
  var cache = {};

  function persist() { if (store) store.setItem(KEY, JSON.stringify(sheets)); }

  function Sheet(name) { this.name = name; }
  Sheet.prototype = {
    getLastRow: function () { return sheets[this.name].length; },
    setFrozenRows: function () {},
    deleteRow: function (n) { sheets[this.name].splice(n - 1, 1); persist(); },
    getDataRange: function () {
      var rows = sheets[this.name];
      return this.getRange(1, 1, Math.max(rows.length, 1), rows.length ? rows[0].length : 1);
    },
    getRange: function (row, col, height, width) {
      var name = this.name;
      return {
        getDisplayValues: function () {
          var out = [];
          for (var r = 0; r < height; r++) {
            var source = sheets[name][row - 1 + r] || [];
            var line = [];
            for (var c = 0; c < width; c++) line.push(source[col - 1 + c] || '');
            out.push(line);
          }
          return out;
        },
        setValues: function (values) {
          values.forEach(function (line, r) {
            var target = sheets[name][row - 1 + r] || (sheets[name][row - 1 + r] = []);
            line.forEach(function (value, c) {
              var text = String(value);
              // 진짜 시트처럼 앞의 ' 하나는 "글자로 저장" 표시로 쓰이고 사라집니다.
              if (text[0] === "'") text = text.slice(1);
              else if (text[0] === '=') text = '#수식 실행됨';
              target[col - 1 + c] = text;
            });
          });
          persist();
        }
      };
    }
  };

  function hash(text) {
    var bytes = [];
    for (var round = 0; round < 4; round++) {
      var h = 2166136261 ^ round;
      for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      bytes.push(h >>> 0);
    }
    return bytes;
  }

  root.SpreadsheetApp = {
    flush: function () {},
    getActiveSpreadsheet: function () {
      return {
        getSheetByName: function (name) { return sheets[name] ? new Sheet(name) : null; },
        insertSheet: function (name) { sheets[name] = []; return new Sheet(name); }
      };
    }
  };
  root.PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return props[k] || null; },
        setProperty: function (k, v) { props[k] = v; }
      };
    }
  };
  root.CacheService = {
    getScriptCache: function () {
      return {
        get: function (k) { return cache[k] || null; },
        put: function (k, v) { cache[k] = v; },
        remove: function (k) { delete cache[k]; }
      };
    }
  };
  root.LockService = {
    getScriptLock: function () {
      return { tryLock: function () { return true; }, releaseLock: function () {} };
    }
  };
  var serial = 0;
  root.Utilities = {
    Charset: { UTF_8: 'UTF-8' },
    getUuid: function () { return 'demo' + (++serial) + '-' + Math.random().toString(16).slice(2, 14); },
    computeHmacSha256Signature: function (text, key) { return hash(key + text); },
    base64EncodeWebSafe: function (bytes) { return bytes.map(function (b) { return b.toString(36); }).join(''); }
  };
  // 체험용 책 찾기. 진짜 서버는 예스24 Open API를 씁니다.
  var library = [
    { title: '메밀꽃 필 무렵', author: '이효석 저', publisher: '체험 출판사', publishDate: '1936-10-01', contentDetail: { bookIntroduction: '달빛 아래 메밀밭 길을 걷는<br/>장돌뱅이들의 하룻밤 이야기.' } },
    { title: '날개', author: '이상 저', publisher: '체험 출판사', publishDate: '1936-09-01', contentDetail: { bookIntroduction: '방 안에 갇힌 듯 살던 한 사람이 거리로 나와 날고 싶어지기까지.' } },
    { title: '동백꽃', author: '김유정 저', publisher: '체험 출판사', publishDate: '1936-05-01', contentDetail: null }
  ];
  root.UrlFetchApp = {
    fetch: function (url) {
      var query = decodeURIComponent(url.split('query=')[1]);
      var found = library.filter(function (b) { return (b.title + b.author).indexOf(query) >= 0; });
      return {
        getResponseCode: function () { return 200; },
        getContentText: function () { return JSON.stringify({ success: true, data: { items: found.length ? found : library } }); }
      };
    }
  };
  root.ContentService = {
    MimeType: { JSON: 'json' },
    createTextOutput: function (text) {
      return { text: text, setMimeType: function () { return this; } };
    }
  };

  root.Demo = {
    call: function (request) {
      return JSON.parse(root.doPost({ postData: { contents: JSON.stringify(request) } }).text);
    },
    seed: function () {
      if (sheets['설정']) return;
      root.setup();
      new Sheet('설정').getRange(1, 1, 2, 2).setValues([['초대 코드', 'DEMO'], ['예스24 API 키 (책 찾기)', 'demo']]);
      var call = root.Demo.call;
      function join(name, avatar) {
        return call({ action: 'join', code: 'DEMO', name: name, pin: '0000', avatar: avatar, confirmNew: true }).data.token;
      }
      var a = join('지훈', 'cat'), b = join('소영', 'sprout'), c = join('민재', 'ghost');
      var soon = new Date(Date.now() + 12 * 864e5);
      var day = soon.getFullYear() + '-' + ('0' + (soon.getMonth() + 1)).slice(-2) + '-' + ('0' + soon.getDate()).slice(-2);
      call({ action: 'saveBook', token: a, id: 'b1', title: '어린 왕자', author: '앙투안 드 생텍쥐페리', date: day, reading: true, about: '사막에 불시착한 조종사가 작은 별에서 온 왕자를 만나 나누는 이야기. 왕자가 떠나온 장미와 길에서 만난 여우를 통해 관계 맺는 일을 묻는다.' });
      call({ action: 'saveBook', token: b, id: 'b2', title: '운수 좋은 날', author: '현진건', date: '2026-11-21', reading: false });
      call({ action: 'saveTopic', token: a, id: 't1', bookId: 'b1',
        question: '길들인 것에는 끝까지 책임이 있을까요?',
        quote: '네가 길들인 것에 대해 너는 영원히 책임이 있어.', place: '21장',
        reason: '관계를 끝내는 것도 책임지는 방식일 수 있는지 이야기해 보고 싶습니다.' });
      call({ action: 'saveTopic', token: b, id: 't2', bookId: 'b1',
        question: '내가 만난 어른 중 숫자로만 세상을 보지 않던 사람은 누구였나요?',
        quote: '어른들은 숫자를 좋아한다.', place: '4장', reason: '' });
      call({ action: 'saveTopic', token: c, id: 't3', bookId: 'b1',
        question: '어린 왕자는 정말 별로 돌아갔을까요?', quote: '', place: '', reason: '' });
      call({ action: 'saveTopic', token: b, id: 't4', bookId: 'b2',
        question: '김 첨지는 아내의 상태를 언제부터 짐작했을까요?',
        quote: '설렁탕을 사다 놓았는데 왜 먹지를 못하니, 왜 먹지를 못하니…….', place: '마지막 장면', reason: '' });
      [[a, 't1'], [b, 't1'], [c, 't1'], [a, 't2'], [b, 't4']].forEach(function (v) {
        call({ action: 'vote', token: v[0], topicId: v[1], on: true });
      });
      call({ action: 'saveAnswer', id: 'a1', token: a, topicId: 't1', shared: true,
        text: '책임이 있다고 생각합니다. 다만 끝까지 곁에 있는 것과는 다릅니다. 떠나더라도 상대가 나를 만나기 전보다 나빠지지 않게 마음 쓰는 일이 책임에 가깝습니다.' });
      call({ action: 'saveAnswer', id: 'a2', token: b, topicId: 't1', shared: true,
        text: '영원히라는 말이 걸립니다. 여우도 어린 왕자를 붙잡지 않았으니까요. 붙잡지 않는 것까지가 길들임이 아닐까요?' });
      call({ action: 'saveAnswer', id: 'a3', token: c, topicId: 't2', shared: true,
        text: '외할머니요. 성적을 묻지 않고 요즘 뭐가 재미있냐고 물으셨어요.' });
      call({ action: 'saveAnswer', id: 'a4', token: a, topicId: 't4', shared: true,
        text: '아침에 나가지 말라는 말을 들었을 때부터요. 돈을 벌수록 집에 가기 싫어하는 걸 보면요.' });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
