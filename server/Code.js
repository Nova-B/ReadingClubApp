/**
 * 독서토론 앱 서버 (Google Apps Script)
 *
 * 구글 시트 > 확장 프로그램 > Apps Script 에 이 파일 내용을 전부 붙여넣고
 * setup 함수를 한 번 실행한 뒤 웹 앱으로 배포합니다. 자세한 순서는 "설치 안내.md"에 있습니다.
 *
 * @OnlyCurrentDoc
 */

var TABLES = {
  '멤버': ['닉네임', 'PIN확인값', '가입일', '캐릭터'],
  '책': ['id', '제목', '저자', '모임날짜', '상태', '등록자', '등록일', '출판사', '소개', '표지', '링크'],
  '주제': ['id', '책id', '질문', '구절', '위치', '이유', '제안자', '등록일'],
  '생각': ['id', '주제id', '작성자', '내용', '공개', '작성일', '수정일'],
  '공감': ['id', '주제id', '닉네임']
};
var VERSION = 2;
var SETTINGS = '설정';
var READING = '읽는 중';
var DONE = '지난 책';
var SHARED = '공유';
var PRIVATE = '나만';

/** 처음 한 번 실행: 시트 탭과 초대 코드를 만듭니다. 다시 실행해도 기존 기록은 지워지지 않습니다. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(TABLES).forEach(function (name) {
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    // 이미 있는 탭이면 새로 생긴 칸의 이름만 채워집니다.
    sheet.getRange(1, 1, 1, TABLES[name].length).setValues([TABLES[name]]);
    sheet.setFrozenRows(1);
  });
  var settings = ss.getSheetByName(SETTINGS) || ss.insertSheet(SETTINGS);
  if (settings.getLastRow() === 0) {
    var code = Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
    settings.getRange(1, 1, 1, 2).setValues([['초대 코드', "'" + code]]);
  }
  settings.getRange(2, 1, 1, 1).setValues([['예스24 API 키 (책 찾기)']]);
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET')) {
    props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  }
  console.log('준비가 끝났습니다. 초대 코드: ' + inviteCode_());
}

/** 책 찾기가 안 될 때 편집기에서 실행합니다. 빠진 권한을 다시 묻고, 원인을 실행 로그에 적습니다. */
function checkBookSearch() {
  if (ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var key = setting_(2);
  if (!key) return console.log('설정 탭의 B2 칸이 비어 있습니다. 예스24 키를 넣으세요.');
  if (!/^[\x21-\x7e]+$/.test(key)) return console.log('B2 칸에 키가 아닌 글자(한글, 띄어쓰기 등)가 섞여 있습니다. 키만 다시 붙여넣으세요.');
  var response = askYes24_('어린 왕자', key);
  console.log('예스24 응답 코드: ' + response.getResponseCode());
  console.log('응답 앞부분: ' + response.getContentText().slice(0, 300));
  console.log('찾은 책: ' + searchBook_({ query: '어린 왕자' }).map(function (b) { return b.title; }).join(' / '));
}

function doGet() {
  return json_({ ok: true, version: VERSION, message: '독서토론 서버가 켜져 있습니다.' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    return json_({ ok: true, data: handle_(req) });
  } catch (err) {
    if (err && err.userMessage) {
      return json_({ ok: false, code: err.code, message: err.userMessage });
    }
    console.error(err && err.stack || err);
    return json_({ ok: false, code: 'SERVER', message: '서버에서 문제가 생겼습니다. 잠시 뒤 다시 시도하세요.' });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code, message) {
  var err = new Error(message);
  err.code = code;
  err.userMessage = message;
  return err;
}

// ---------- 요청 처리 ----------

var ACTIONS = {
  saveBook: saveBook_,
  deleteBook: deleteBook_,
  saveTopic: saveTopic_,
  deleteTopic: deleteTopic_,
  vote: vote_,
  saveAnswer: saveAnswer_,
  deleteAnswer: deleteAnswer_,
  saveAvatar: saveAvatar_
};

function handle_(req) {
  if (req.action === 'state') return state_(auth_(req.token));
  if (req.action === 'searchBook') {
    auth_(req.token);
    return searchBook_(req);
  }

  var change = Object.prototype.hasOwnProperty.call(ACTIONS, req.action) ? ACTIONS[req.action] : null;
  if (!change && req.action !== 'join') throw fail_('BAD', '알 수 없는 요청입니다. 앱을 새로 고치세요.');

  // 여러 명이 동시에 저장해도 서로 덮어쓰지 않도록 한 번에 하나씩 처리합니다.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) throw fail_('BUSY', '다른 사람이 저장하는 중입니다. 잠시 뒤 다시 시도하세요.');
  try {
    var result;
    if (req.action === 'join') {
      result = join_(req);
    } else {
      var me = auth_(req.token);
      change(me, req);
      result = state_(me);
    }
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

// ---------- 참여 ----------

function join_(req) {
  var name = line_(req.name, 12, '닉네임', true);
  var pin = String(req.pin || '');
  if (!/^\d{4}$/.test(pin)) throw fail_('BAD', 'PIN은 숫자 4자리로 입력하세요.');

  guard_('code', 30, function () {
    return String(req.code || '').trim().toUpperCase() === inviteCode_().toUpperCase();
  }, '초대 코드가 맞지 않습니다. 모임장에게 코드를 확인하세요.');

  var member = rows_('멤버').filter(function (m) { return sameName_(m['닉네임'], name); })[0];

  if (!member) {
    if (!req.confirmNew) return { needConfirm: true, name: name };
    member = { '닉네임': name, 'PIN확인값': sign_('pin|' + name + '|' + pin), '가입일': now_(), '캐릭터': avatar_(req.avatar) };
    append_('멤버', member);
  } else {
    name = member['닉네임'];
    var hash = sign_('pin|' + name + '|' + pin);
    if (!member['PIN확인값']) {
      // 모임장이 시트에서 PIN 칸을 비워 두면 다음 참여 때 새 PIN으로 정해집니다.
      member['PIN확인값'] = hash;
      update_('멤버', member);
    } else {
      guard_('pin|' + name, 5, function () { return member['PIN확인값'] === hash; },
        '이미 쓰는 닉네임인데 PIN이 다릅니다. 처음 참여한다면 다른 닉네임을 쓰세요.');
    }
  }
  return { token: name + '|' + tokenKey_(member), state: state_(name) };
}

/** 틀린 횟수가 limit에 닿으면 10분 동안 막습니다. */
function guard_(key, limit, check, message) {
  var cache = CacheService.getScriptCache();
  var cacheKey = 'fail|' + key;
  var count = Number(cache.get(cacheKey) || 0);
  if (count >= limit) throw fail_('LOCKED', '여러 번 틀려서 잠시 막혔습니다. 10분 뒤에 다시 시도하세요.');
  if (!check()) {
    cache.put(cacheKey, String(count + 1), 600);
    throw fail_('DENIED', message);
  }
  cache.remove(cacheKey);
}

function auth_(token) {
  var text = String(token || '');
  var cut = text.lastIndexOf('|');
  var name = text.slice(0, cut);
  var key = text.slice(cut + 1);
  var member = cut > 0 && rows_('멤버').filter(function (m) { return m['닉네임'] === name; })[0];
  if (!member || !member['PIN확인값'] || tokenKey_(member) !== key) {
    throw fail_('AUTH', '다시 참여해 주세요. 쓰던 닉네임과 PIN을 넣으면 기록이 그대로 있습니다.');
  }
  return member['닉네임'];
}

function tokenKey_(member) {
  return sign_('token|' + member['닉네임'] + '|' + member['PIN확인값']);
}

function sign_(text) {
  var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret) throw fail_('SETUP', '서버 준비가 덜 됐습니다. 모임장이 setup 함수를 실행해야 합니다.');
  return Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(text, secret, Utilities.Charset.UTF_8));
}

function inviteCode_() {
  var code = setting_(1);
  if (!code) throw fail_('SETUP', '초대 코드가 비어 있습니다. 모임장이 시트의 설정 탭을 확인해야 합니다.');
  return code;
}

function setting_(row) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS);
  return sheet ? sheet.getRange(row, 2, 1, 1).getDisplayValues()[0][0].trim() : '';
}

// ---------- 화면에 보낼 내용 ----------

function state_(me) {
  var votes = rows_('공감');
  var answers = rows_('생각').sort(function (a, b) { return a['작성일'] < b['작성일'] ? -1 : 1; });
  return {
    version: VERSION,
    me: me,
    members: rows_('멤버').map(function (m) { return { name: m['닉네임'], avatar: m['캐릭터'] }; }),
    books: rows_('책').map(function (b) {
      return {
        id: b['id'], title: b['제목'], author: b['저자'], date: date_(b['모임날짜']),
        reading: b['상태'] !== DONE, by: b['등록자'], createdAt: b['등록일'],
        publisher: b['출판사'], about: b['소개'], cover: b['표지'], link: b['링크']
      };
    }),
    topics: rows_('주제').map(function (t) {
      var here = answers.filter(function (x) {
        return x['주제id'] === t['id'] && (x['작성자'] === me || x['공개'] === SHARED);
      });
      var open = here.some(function (x) { return x['작성자'] === me; });
      return {
        id: t['id'], bookId: t['책id'], question: t['질문'], quote: t['구절'], place: t['위치'],
        reason: t['이유'], by: t['제안자'], createdAt: t['등록일'],
        votes: votes.filter(function (v) { return v['주제id'] === t['id']; }).map(function (v) { return v['닉네임']; }),
        open: open,
        // 내 답변을 쓰기 전에는 다른 사람의 글을 아예 보내지 않습니다.
        answers: here.map(function (x) {
          var answer = { id: x['id'], by: x['작성자'], createdAt: x['작성일'], edited: x['작성일'] !== x['수정일'] };
          if (open) {
            answer.text = x['내용'];
            answer.shared = x['공개'] === SHARED;
          }
          return answer;
        })
      };
    })
  };
}

// ---------- 책 찾기 (예스24 Open API) ----------

function searchBook_(req) {
  var query = line_(req.query, 100, '찾을 책', true);
  var key = setting_(2);
  if (!key) throw fail_('NOKEY', '아직 책 찾기가 켜지지 않았습니다. 모임장이 시트의 설정 탭에 예스24 키를 넣으면 됩니다. 지금은 직접 입력하세요.');
  var response;
  try {
    response = askYes24_(query, key);
  } catch (e) {
    console.error('예스24 연결 실패: ' + e);
    throw fail_('BAD', '예스24에 연결하지 못했습니다. 모임장이 Apps Script에서 checkBookSearch를 실행하면 원인을 볼 수 있습니다. 지금은 직접 입력하세요.');
  }
  var body;
  try { body = JSON.parse(response.getContentText()); } catch (e) { body = {}; }
  if (body.errorCode === 'SEARCH_001') return [];
  if (/^AUTH/.test(body.errorCode || '')) throw fail_('NOKEY', '예스24 키가 맞지 않습니다. 모임장이 설정 탭의 키를 확인해야 합니다.');
  if (!body.success || !body.data) {
    console.error('예스24 응답 ' + response.getResponseCode() + ' ' + (body.errorCode || ''));
    throw fail_('BAD', '책을 찾지 못했습니다. 잠시 뒤 다시 시도하거나 직접 입력하세요.');
  }
  return (body.data.items || []).map(function (item) {
    var detail = item.contentDetail || {};
    return {
      title: plain_(item.title, 100),
      author: plain_(item.author, 60).replace(/^([^\/]+?)\s*저$/, '$1'),
      publisher: plain_(item.publisher, 60),
      year: String(item.publishDate || '').slice(0, 4),
      about: plain_(detail.bookIntroduction || detail.bookSummary, 1500),
      cover: cover_(item.cover),
      link: link_(item.link)
    };
  });
}

function askYes24_(query, key) {
  return UrlFetchApp.fetch(
    'https://apis.yes24.com/v1/goods/itemList?category=BOOK&pageSize=10&query=' + encodeURIComponent(query),
    { headers: { 'X-Api-Key': key }, muteHttpExceptions: true });
}

/** HTML이 섞인 글을 보통 글로 바꾸고, 길면 줄입니다. */
function plain_(html, max) {
  var names = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' };
  var text = String(html || '').replace(/\r\n?/g, '\n').replace(/<(br|\/p|\/div)\b[^>]*>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(?:#(\d{1,6})|(lt|gt|quot|apos|nbsp|amp));/g, function (all, code, name) {
      return code ? String.fromCharCode(code) : names[name];
    })
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > max ? text.slice(0, max - 1).trim() + '…' : text;
}

/** 예스24 주소만 받습니다. */
function cover_(url) {
  var text = String(url || '').replace(/^(http:)?\/\//, 'https://');
  return /^https:\/\/image\.yes24\.com\/[\w\/.-]{1,200}$/.test(text) ? text : '';
}

function link_(url) {
  var text = String(url || '').replace(/^http:/, 'https:');
  return /^https:\/\/www\.yes24\.com\/product\/goods\/\d+$/i.test(text) ? text : '';
}

// ---------- 저장과 삭제 ----------

function saveBook_(me, req) {
  var fields = {
    '제목': line_(req.title, 100, '책 제목', true),
    '저자': line_(req.author, 60, '저자', false),
    '모임날짜': /^\d{4}-\d{2}-\d{2}$/.test(req.date || '') ? req.date : '',
    '상태': req.reading === false ? DONE : READING,
    '출판사': line_(req.publisher, 60, '출판사', false),
    '소개': body_(req.about, 3000, '책 소개', false),
    '표지': cover_(req.cover),
    '링크': link_(req.link)
  };
  upsert_('책', req.id, fields, { '등록자': me, '등록일': now_() });
}

function deleteBook_(me, req) {
  var book = find_('책', req.id);
  if (!book) return;
  if (rows_('주제').some(function (t) { return t['책id'] === book['id']; })) {
    throw fail_('BAD', '토론 주제가 있는 책은 지울 수 없습니다. 대신 지난 책으로 옮기세요.');
  }
  remove_('책', book);
}

function saveTopic_(me, req) {
  var existing = find_('주제', req.id);
  if (existing && existing['제안자'] !== me) throw fail_('BAD', '제안한 사람만 주제를 고칠 수 있습니다.');
  if (!existing && !find_('책', req.bookId)) throw fail_('BAD', '책을 찾을 수 없습니다. 앱을 새로 고치세요.');
  upsert_('주제', req.id, {
    '질문': body_(req.question, 300, '질문', true),
    '구절': body_(req.quote, 1000, '책 속 구절', false),
    '위치': line_(req.place, 40, '위치', false),
    '이유': body_(req.reason, 1000, '제안한 이유', false)
  }, { '책id': req.bookId, '제안자': me, '등록일': now_() });
}

function deleteTopic_(me, req) {
  var topic = find_('주제', req.id);
  if (!topic) return;
  if (topic['제안자'] !== me) throw fail_('BAD', '제안한 사람만 주제를 지울 수 있습니다.');
  var here = rows_('생각').filter(function (x) { return x['주제id'] === topic['id']; });
  if (here.some(function (x) { return x['작성자'] !== me; })) {
    throw fail_('BAD', '다른 사람이 생각을 남긴 주제는 지울 수 없습니다.');
  }
  here.forEach(function (x) { remove_('생각', x); });
  rows_('공감').filter(function (v) { return v['주제id'] === topic['id']; })
    .reverse().forEach(function (v) { remove_('공감', v); });
  remove_('주제', topic);
}

function vote_(me, req) {
  var topic = needTopic_(req.topicId);
  var id = topic['id'] + '|' + me;
  var existing = find_('공감', id);
  if (req.on && !existing) append_('공감', { 'id': id, '주제id': topic['id'], '닉네임': me });
  if (!req.on && existing) remove_('공감', existing);
}

function saveAnswer_(me, req) {
  var topic = needTopic_(req.topicId);
  var existing = find_('생각', req.id);
  if (existing && existing['작성자'] !== me) throw fail_('BAD', '내가 쓴 답변만 고칠 수 있습니다.');
  upsert_('생각', req.id, {
    '내용': body_(req.text, 5000, '답변', true),
    '공개': req.shared ? SHARED : PRIVATE,
    '수정일': now_()
  }, { '주제id': topic['id'], '작성자': me, '작성일': now_() });
}

function deleteAnswer_(me, req) {
  var answer = find_('생각', req.id);
  if (!answer) return;
  if (answer['작성자'] !== me) throw fail_('BAD', '내가 쓴 답변만 지울 수 있습니다.');
  remove_('생각', answer);
}

function saveAvatar_(me, req) {
  var member = rows_('멤버').filter(function (m) { return m['닉네임'] === me; })[0];
  member['캐릭터'] = avatar_(req.avatar);
  update_('멤버', member);
}

function avatar_(value) {
  return /^[a-z]{1,20}$/.test(value || '') ? value : '';
}

function needTopic_(id) {
  var topic = find_('주제', id);
  if (!topic) throw fail_('GONE', '이 주제는 지워졌습니다.');
  return topic;
}

// ---------- 입력 확인 ----------

function body_(value, max, label, required) {
  var text = String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
  if (required && !text) throw fail_('BAD', label + '을(를) 입력하세요.');
  if (text.length > max) throw fail_('BAD', label + '은(는) ' + max + '자까지 쓸 수 있습니다.');
  return text;
}

function line_(value, max, label, required) {
  return body_(String(value == null ? '' : value).normalize('NFC').replace(/[\s|]+/g, ' '), max, label, required);
}

function sameName_(a, b) {
  return a.toLowerCase() === b.toLowerCase();
}

function now_() {
  return new Date().toISOString();
}

/** 시트에서 날짜를 직접 고쳐 "2027. 1. 10"처럼 보여도 앱에서 읽을 수 있게 맞춥니다. */
function date_(text) {
  var m = /^(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(text);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

// ---------- 시트 읽고 쓰기 ----------

function sheet_(name) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sheet) throw fail_('SETUP', '시트에 "' + name + '" 탭이 없습니다. 모임장이 setup 함수를 실행해야 합니다.');
  return sheet;
}

function rows_(name) {
  var values = sheet_(name).getDataRange().getDisplayValues();
  var columns = TABLES[name];
  var result = [];
  for (var r = 1; r < values.length; r++) {
    if (!values[r][0]) continue;
    var row = { _row: r + 1 };
    for (var c = 0; c < columns.length; c++) row[columns[c]] = values[r][c] || '';
    result.push(row);
  }
  return result;
}

function find_(name, id) {
  return rows_(name).filter(function (row) { return row['id'] === id; })[0];
}

/** 앞에 '를 붙여 언제나 글자로 저장합니다. "=..."로 시작하는 글이 수식으로 실행되지 않습니다. */
function cells_(name, row) {
  return [TABLES[name].map(function (column) {
    var value = row[column];
    return value ? "'" + value : '';
  })];
}

function append_(name, row) {
  var sheet = sheet_(name);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, TABLES[name].length).setValues(cells_(name, row));
}

function update_(name, row) {
  sheet_(name).getRange(row._row, 1, 1, TABLES[name].length).setValues(cells_(name, row));
}

function remove_(name, row) {
  sheet_(name).deleteRow(row._row);
}

function upsert_(name, id, fields, onCreate) {
  if (!id || String(id).length > 80) throw fail_('BAD', '저장할 수 없는 요청입니다. 앱을 새로 고치세요.');
  var row = find_(name, id);
  if (row) {
    Object.keys(fields).forEach(function (key) { row[key] = fields[key]; });
    update_(name, row);
  } else {
    row = { 'id': id };
    Object.keys(onCreate).forEach(function (key) { row[key] = onCreate[key]; });
    Object.keys(fields).forEach(function (key) { row[key] = fields[key]; });
    append_(name, row);
  }
}
