// 실행: node --test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function server() {
  const box = vm.createContext({ console: { log() {}, error: console.error }, Math, JSON, Date });
  for (const file of ['../demo.js', '../server/Code.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), box, { filename: file });
  }
  box.setup();
  const code = vm.runInContext('inviteCode_()', box);
  const call = (request) => JSON.parse(JSON.stringify(box.Demo.call(request)));
  const ok = (request) => {
    const res = call(request);
    assert.ok(res.ok, JSON.stringify(res));
    return res.data;
  };
  const join = (name, pin = '1234') => ok({ action: 'join', code, name, pin, confirmNew: true }).token;
  return { box, code, call, ok, join, run: (js) => vm.runInContext(js, box) };
}

function withTopic() {
  const s = server();
  const a = s.join('가람'), b = s.join('나래');
  s.ok({ action: 'saveBook', token: a, id: 'b', title: '책', reading: true, date: '2027-01-10' });
  s.ok({ action: 'saveTopic', token: a, id: 't', bookId: 'b', question: '질문?' });
  return { ...s, a, b };
}

test('참여: 코드, 새 닉네임 확인, PIN', () => {
  const s = server();
  assert.equal(s.call({ action: 'join', code: '틀림', name: '가람', pin: '1234' }).code, 'DENIED');
  assert.equal(s.ok({ action: 'join', code: s.code, name: '가람', pin: '1234' }).needConfirm, true);
  const token = s.join('가람');
  assert.equal(s.ok({ action: 'join', code: s.code.toLowerCase(), name: ' 가람 ', pin: '1234' }).token, token);
  for (let i = 0; i < 5; i++) assert.equal(s.call({ action: 'join', code: s.code, name: '가람', pin: '9999' }).code, 'DENIED');
  assert.equal(s.call({ action: 'join', code: s.code, name: '가람', pin: '1234' }).code, 'LOCKED');
});

test('위조한 토큰과 지워진 멤버는 거절', () => {
  const s = server();
  const token = s.join('가람');
  for (const bad of ['', '가람', '가람|x', '|', undefined]) {
    assert.equal(s.call({ action: 'state', token: bad }).code, 'AUTH');
  }
  s.run("remove_('멤버', rows_('멤버')[0])");
  assert.equal(s.call({ action: 'state', token }).code, 'AUTH');
});

test('PIN 칸을 비우면 새 PIN으로 정해지고 옛 토큰은 끊긴다', () => {
  const s = server();
  const old = s.join('가람', '1111');
  s.run("var m = rows_('멤버')[0]; m['PIN확인값'] = ''; update_('멤버', m)");
  assert.equal(s.call({ action: 'state', token: old }).code, 'AUTH');
  const fresh = s.join('가람', '2222');
  assert.equal(s.ok({ action: 'state', token: fresh }).me, '가람');
  assert.equal(s.call({ action: 'join', code: s.code, name: '가람', pin: '1111' }).code, 'DENIED');
});

test('내 생각을 쓰기 전에는 남의 글이 서버에서 나가지 않는다', () => {
  const s = withTopic();
  s.ok({ action: 'saveThought', token: s.a, topicId: 't', text: '비밀 문장', shared: true });
  const before = s.ok({ action: 'state', token: s.b });
  assert.ok(!JSON.stringify(before).includes('비밀 문장'));
  assert.deepEqual(before.topics[0].others, [{ by: '가람' }]);
  const after = s.ok({ action: 'saveThought', token: s.b, topicId: 't', text: '내 글', shared: false });
  assert.equal(after.topics[0].others[0].text, '비밀 문장');
  const again = s.ok({ action: 'deleteThought', token: s.b, topicId: 't' });
  assert.ok(!JSON.stringify(again).includes('비밀 문장'));
});

test('나만 보는 글은 남에게 존재도 보이지 않는다', () => {
  const s = withTopic();
  s.ok({ action: 'saveThought', token: s.a, topicId: 't', text: '혼자 볼 글', shared: false });
  const seen = s.ok({ action: 'saveThought', token: s.b, topicId: 't', text: '내 글', shared: true });
  assert.deepEqual(seen.topics[0].others, []);
});

test('같은 요청을 다시 보내도 중복되지 않는다', () => {
  const s = withTopic();
  s.ok({ action: 'saveTopic', token: s.a, id: 't', bookId: 'b', question: '질문?' });
  s.ok({ action: 'vote', token: s.b, topicId: 't', on: true });
  s.ok({ action: 'vote', token: s.b, topicId: 't', on: true });
  s.ok({ action: 'saveThought', token: s.b, topicId: 't', text: '하나', shared: true });
  s.ok({ action: 'saveThought', token: s.b, topicId: 't', text: '둘', shared: true });
  let state = s.ok({ action: 'state', token: s.b });
  assert.equal(state.topics.length, 1);
  assert.deepEqual(state.topics[0].votes, ['나래']);
  assert.equal(state.topics[0].mine.text, '둘');
  state = s.ok({ action: 'vote', token: s.b, topicId: 't', on: false });
  assert.deepEqual(state.topics[0].votes, []);
});

test('남의 주제는 고치거나 지울 수 없고, 생각이 달리면 본인도 지울 수 없다', () => {
  const s = withTopic();
  assert.equal(s.call({ action: 'saveTopic', token: s.b, id: 't', bookId: 'b', question: '바꿈' }).code, 'BAD');
  assert.equal(s.call({ action: 'deleteTopic', token: s.b, id: 't' }).code, 'BAD');
  s.ok({ action: 'saveThought', token: s.b, topicId: 't', text: '글', shared: false });
  assert.equal(s.call({ action: 'deleteTopic', token: s.a, id: 't' }).code, 'BAD');
  s.ok({ action: 'deleteThought', token: s.b, topicId: 't' });
  s.ok({ action: 'vote', token: s.a, topicId: 't', on: true });
  s.ok({ action: 'vote', token: s.b, topicId: 't', on: true });
  s.ok({ action: 'saveThought', token: s.a, topicId: 't', text: '글', shared: false });
  assert.equal(s.ok({ action: 'deleteTopic', token: s.a, id: 't' }).topics.length, 0);
  assert.equal(s.run("rows_('공감').length + rows_('생각').length"), 0);
});

test('주제가 있는 책은 지울 수 없다', () => {
  const s = withTopic();
  assert.equal(s.call({ action: 'deleteBook', token: s.a, id: 'b' }).code, 'BAD');
  s.ok({ action: 'deleteTopic', token: s.a, id: 't' });
  assert.equal(s.ok({ action: 'deleteBook', token: s.a, id: 'b' }).books.length, 0);
});

test('수식, 따옴표, 줄바꿈이 쓴 그대로 남는다', () => {
  const s = withTopic();
  for (const text of ['=1+1', "'작은따옴표", '+82 10', '첫 줄\n둘째 줄', '2027-01-10', '<b>x</b>']) {
    assert.equal(s.ok({ action: 'saveThought', token: s.a, topicId: 't', text, shared: true }).topics[0].mine.text, text);
  }
});

test('입력 확인', () => {
  const s = withTopic();
  assert.equal(s.call({ action: 'saveThought', token: s.a, topicId: 't', text: '  ' }).code, 'BAD');
  assert.equal(s.call({ action: 'saveThought', token: s.a, topicId: 't', text: '가'.repeat(5001) }).code, 'BAD');
  assert.equal(s.call({ action: 'saveThought', token: s.a, topicId: '없음', text: '글' }).code, 'GONE');
  assert.equal(s.call({ action: 'constructor', token: s.a }).code, 'BAD');
  assert.equal(s.run("date_('2027. 1. 5')"), '2027-01-05');
});
