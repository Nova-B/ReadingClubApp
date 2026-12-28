(function () {
  'use strict';

  var CLUB = window.CLUB || {};
  var DEMO = !CLUB.apiUrl || /[?&]demo\b/.test(location.search);
  var Characters = window.Characters;
  var PREFIX = DEMO ? 'rc:demo:' : 'rc:';
  var app = document.getElementById('app');
  var toastBox = document.getElementById('toast');

  // ---------- 이 휴대폰에 두는 것: 참여 정보, 마지막 화면 내용, 쓰다 만 글 ----------

  function load(key) {
    try { return JSON.parse(localStorage.getItem(PREFIX + key)); } catch (e) { return null; }
  }
  function keep(key, value) {
    try {
      if (value == null) localStorage.removeItem(PREFIX + key);
      else localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) { /* 저장 공간이 막혀 있어도 앱은 계속 씁니다. */ }
  }

  var token = load('token');
  var confirmed = token ? load('state2') : null; // 서버가 마지막으로 확인해 준 내용
  var state = confirmed;                        // 화면에 보이는 내용
  var pending = 0;
  var busy = null;        // 저장 중인 버튼 이름
  var joinDraft = null;   // 처음 온 사람 확인 단계
  var justOpened = null;  // 방금 펼쳐진 주제
  var editing = null;     // 고치는 중인 내 답변 id
  var picked = null;      // 눌러서 메뉴가 열린 내 답변 id
  var search = {};        // 책 찾기
  var sortBy = load('sort') || 'time';
  var lastHtml = '';
  var lastPath = null;

  // 보낸 말은 서버 답을 기다리지 않고 바로 보여 주고, 실패하면 다시 보낼 수 있게 남겨 둡니다.
  var outbox = (load('outbox') || []).map(function (item) { item.failed = true; return item; });
  var loadError = '';

  // ---------- 서버 ----------

  function send(request) {
    if (DEMO) {
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(window.Demo.call(request)); }, 250);
      }).then(unwrap);
    }
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 40000);
    return fetch(CLUB.apiUrl, { method: 'POST', body: JSON.stringify(request), signal: controller.signal })
      .then(function (res) { return res.json(); })
      .catch(function () {
        throw { code: 'NETWORK', message: '연결되지 않았습니다. 인터넷을 확인하고 다시 시도하세요.' };
      })
      .then(unwrap)
      .finally(function () { clearTimeout(timer); });
  }
  function unwrap(res) {
    if (!res.ok) throw { code: res.code, message: res.message };
    return res.data;
  }

  // 요청을 차례로 보내서, 늦게 온 옛 응답이 새 내용을 덮지 않게 합니다.
  var queue = Promise.resolve();
  function sync(action, body) {
    pending++;
    var request = Object.assign({ action: action, token: token }, body);
    var run = queue.then(function () { return send(request); });
    queue = run.catch(function () {});
    return run.then(function (data) {
      pending--;
      if (request.token !== token) return;
      confirmed = data;
      loadError = '';
      keep('state2', data);
      if (!pending) settle(data);
    }, function (err) {
      pending--;
      if (request.token !== token) throw err;
      if (!pending) settle(confirmed);
      if (err.code === 'AUTH') signOut(false);
      throw err;
    });
  }

  /** 서버가 확인한 내용을 화면에 반영하고, 이미 도착한 말은 보낼 목록에서 뺍니다. */
  function settle(data) {
    state = data;
    if (!data) return;
    saveOutbox(outbox.filter(function (item) {
      return !data.topics.some(function (t) {
        return t.id === item.id || t.answers.some(function (a) { return a.id === item.id; });
      });
    }));
  }

  function saveOutbox(items) {
    outbox = items;
    keep('outbox', items.length ? items : null);
  }

  function post(item) {
    item.failed = false;
    saveOutbox(outbox.filter(function (x) { return x.id !== item.id; }).concat(item));
    render(true);
    toEnd();
    var topic = item.topicId && byId(state.topics, item.topicId);
    var first = topic && !topic.open;
    sync(item.topicId ? 'saveAnswer' : 'saveTopic', item).then(function () {
      if (first) justOpened = item.topicId;
      render(true);
      if (!first) toEnd();
    }, function (err) {
      item.failed = true;
      saveOutbox(outbox);
      toast(err.message);
      render(true);
    });
  }

  function toEnd() {
    var log = app.querySelector('.log');
    if (log) log.scrollTop = log.scrollHeight;
  }

  function refresh() {
    if (!token || pending) return;
    sync('state').then(function () { render(true); }, function (err) {
      loadError = err.message;
      if (err.code === 'AUTH') toast(err.message);
      render(true);
    });
  }

  function signOut(clearAll) {
    token = null; state = null; confirmed = null;
    keep('token', null); keep('state', null); keep('state2', null);

    if (clearAll) {
      saveOutbox([]);
      Object.keys(localStorage).forEach(function (key) {
        if (key.indexOf(PREFIX + 'draft:') === 0) localStorage.removeItem(key);
      });
    }
  }

  // ---------- 화면 조각 ----------

  function Raw(text) { this.text = text; }
  function out(value) {
    if (value instanceof Raw) return value.text;
    if (Array.isArray(value)) return value.map(out).join('');
    if (value == null || value === false) return '';
    return String(value).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
  }
  /** 끼워 넣는 값은 모두 안전하게 바꿔서 HTML을 만듭니다. */
  function html(strings) {
    var values = arguments;
    return new Raw(strings.reduce(function (sum, part, i) { return sum + out(values[i]) + part; }));
  }

  function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
  function topicsOf(bookId, byVotes) {
    return state.topics.filter(function (t) { return t.bookId === bookId; }).sort(function (a, b) {
      return (byVotes ? b.votes.length - a.votes.length : 0) || (a.createdAt < b.createdAt ? -1 : 1);
    });
  }
  function mineIn(t) { return t.answers.filter(function (a) { return a.by === state.me && a.text != null; }); }
  function readingBooks() {
    return state.books.filter(function (b) { return b.reading; }).sort(function (a, b) {
      return (a.date || '9999') < (b.date || '9999') ? -1 : 1;
    });
  }
  function dayText(iso) {
    if (!iso) return '';
    var p = iso.split('-').map(Number);
    var date = new Date(p[0], p[1] - 1, p[2]);
    var year = p[0] === new Date().getFullYear() ? '' : p[0] + '년 ';
    return year + p[1] + '월 ' + p[2] + '일 ' + '일월화수목금토'[date.getDay()] + '요일';
  }
  function countdown(iso) {
    if (!iso) return '';
    var p = iso.split('-').map(Number);
    var now = new Date();
    var days = Math.round((Date.UTC(p[0], p[1] - 1, p[2]) -
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
    return days > 0 ? days + '일 남음' : days === 0 ? '오늘 모입니다' : '';
  }
  function hue(book) {
    var sum = 0;
    for (var i = 0; i < book.title.length; i++) sum += book.title.charCodeAt(i);
    return sum % 5;
  }
  function clock(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return (d.getHours() < 12 ? '오전 ' : '오후 ') + (d.getHours() % 12 || 12) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function dayOf(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function face(name) {
    var member = state.members.filter(function (m) { return m.name === name; })[0];
    return html`<span class="face">${new Raw(Characters.svg(Characters.get(member && member.avatar, name)))}</span>`;
  }
  function picker(chosen) {
    return html`<div class="faces">${Characters.list.map(function (c) {
      return html`<label><input type="radio" name="avatar" value="${c.id}" ${c.id === chosen ? 'checked' : ''}><span class="face">${new Raw(Characters.svg(c))}</span><span>${c.name}</span></label>`;
    })}</div>`;
  }
  /** 홈 화면에 추가할 때 고른 캐릭터가 아이콘이 되게 합니다. */
  function useIcon(id) {
    var c = id && Characters.get(id);
    if (!c || c.id !== id) return;
    document.querySelector('link[rel=manifest]').setAttribute('href', 'manifests/' + id + '.webmanifest');
    document.querySelector('link[rel=apple-touch-icon]').setAttribute('href', 'icons/c/' + id + '-180.png');
    document.querySelector('link[rel=icon]').setAttribute('href', 'icons/c/' + id + '-192.png');
  }
  function myAvatar() {
    var me = state && state.members.filter(function (m) { return m.name === state.me; })[0];
    return me ? Characters.get(me.avatar, me.name).id : load('avatar');
  }

  function frame(tab, body, chat) {
    var link = function (name, href, label) {
      return html`<a href="${href}" ${tab === name ? html`aria-current="page"` : ''}>${label}</a>`;
    };
    return html`
      ${DEMO ? html`<p class="notice">체험 모드입니다. 쓴 글은 이 기기에만 남습니다.</p>` : ''}
      ${loadError ? html`<p class="notice" role="alert">${loadError} <button data-do="refresh">다시 불러오기</button></p>` : ''}
      <main class="${chat || ''}">${body}</main>
      ${tab ? html`<nav aria-label="주 메뉴">${link('book', '#/', '이번 책')}${link('shelf', '#/shelf', '책장')}${link('mine', '#/mine', '내 기록')}</nav>` : ''}`;
  }

  function back(href, label) { return html`<a class="back" href="${href}">${label}</a>`; }

  // ---------- 화면 ----------

  function joinView(code) {
    var d = joinDraft || { code: code || (DEMO ? 'DEMO' : ''), name: '', pin: '', avatar: load('avatar') || Characters.list[Math.floor(Math.random() * Characters.list.length)].id };
    if (!joinDraft) joinDraft = d;
    var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (joinDraft && joinDraft.confirm) {
      return html`<main class="join"><h1>${d.name}님, 처음 오셨네요</h1>
        <p>이 닉네임으로 글이 남고, 나중에 바꿀 수 없습니다. 전에 참여한 적이 있다면 그때 쓴 닉네임을 넣으세요.</p>
        <div class="actions"><button class="primary" data-do="confirmJoin" ${busy ? 'disabled' : ''}>${busy ? '참여하는 중' : d.name + '(으)로 참여하기'}</button>
        <button data-do="editJoin">닉네임 고치기</button></div></main>`;
    }
    return html`<main class="join">
      <h1>${CLUB.name || '독서토론'}</h1>
      <p>토론하고 싶은 주제를 건의하고, 만나기 전에 내 생각을 적어 두는 곳입니다.</p>
      ${DEMO ? html`<p class="hint">체험 모드입니다. 아무 닉네임과 숫자 4자리를 넣으면 됩니다.</p>` : ''}
      <form data-form="join">
        <label>초대 코드<input name="code" value="${d.code}" autocomplete="off" autocapitalize="characters" required></label>
        <label>닉네임<input name="name" value="${d.name}" maxlength="12" autocomplete="nickname" required></label>
        <label>PIN 숫자 4자리<input name="pin" value="${d.pin}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" title="숫자 4자리" required></label>
        <fieldset class="pick"><legend>내 캐릭터</legend>${picker(d.avatar)}</fieldset>
        <p class="hint">대화에 보이는 얼굴이고, 홈 화면에 추가하면 앱 아이콘이 됩니다. 나중에 바꿀 수 있습니다.</p>
        <p class="hint">휴대폰을 바꿨을 때 같은 닉네임과 PIN으로 이어서 씁니다. PIN은 은행이나 잠금 화면에 쓰는 번호는 피하세요.</p>
        <button class="primary" ${busy ? 'disabled' : ''}>${busy ? '확인하는 중' : '참여하기'}</button>
      </form>
      ${!DEMO && !standalone ? html`<p class="hint">홈 화면에 먼저 추가한 뒤 거기서 참여하세요. 아이폰은 브라우저와 홈 화면 앱의 참여 정보가 따로 저장됩니다.</p>` : ''}
    </main>`;
  }

  /** 같은 사람이 이어서 쓴 말은 얼굴과 이름을 한 번만 보여 줍니다. */
  function message(item, before, body, extra) {
    var mine = item.by === state.me;
    var day = dayOf(item.createdAt);
    var newDay = !before || dayOf(before.createdAt) !== day;
    var joined = !newDay && before.by === item.by;
    return html`${newDay && day && !(extra && extra.noDay) ? html`<p class="day">${dayText(day)}</p>` : ''}
      <div class="msg ${mine ? 'me' : ''} ${joined ? 'joined' : ''} ${extra && extra.fold ? 'unfold' : ''}">
        ${mine ? '' : joined ? html`<span class="face"></span>` : face(item.by)}
        <div class="said">${mine || joined ? '' : html`<b class="who">${item.by}</b>`}
          <div class="line">${body}<small class="at">${item.out ? (item.out.failed ? '' : '보내는 중') : html`${item.edited ? '고침 ' : ''}${clock(item.createdAt)}`}</small></div>
          ${item.out && item.out.failed ? html`<div class="retry">보내지 못했습니다 <button data-do="resend" data-id="${item.id}">다시 보내기</button><button data-do="unsend" data-id="${item.id}">지우기</button></div>` : ''}
        </div>
      </div>`;
  }

  function topicBubble(t, before, byVotes) {
    var names = t.answers.map(function (a) { return a.by; }).filter(function (n, i, all) { return all.indexOf(n) === i; });
    var inside = html`${t.quote ? html`<span class="quote">${t.quote}</span>` : ''}
      <span class="question">${t.question}</span>`;
    if (t.out) return message(t, before, html`<div class="bubble topic">${inside}</div>`);
    return message(t, before, html`<div class="bubble topic"><a href="#/topic/${t.id}">${inside}
        <span class="replies">${names.length ? html`<span class="stack">${names.slice(0, 5).map(face)}</span>${names.length}명이 답함` : '첫 답변 남기기'}</span></a>
        ${voteButton(t)}</div>`, { noDay: byVotes });
  }

  function voteButton(t) {
    var on = t.votes.indexOf(state.me) >= 0;
    return html`<button class="vote" data-do="vote" data-id="${t.id}" aria-pressed="${on ? 'true' : 'false'}">얘기하고 싶어요 <b>${t.votes.length}</b></button>`;
  }

  function cover(book) {
    return book.cover ? html`<img class="cover" src="${book.cover}" alt="" loading="lazy" referrerpolicy="no-referrer">`
      : html`<span class="cover tone${hue(book)}"></span>`;
  }

  function bookView(book, isHome) {
    var byVotes = sortBy === 'votes';
    var topics = topicsOf(book.id, byVotes).concat(outbox.filter(function (x) { return !x.topicId && x.bookId === book.id; })
      .map(function (x) { return Object.assign({ by: state.me, votes: [], answers: [], out: x }, x); }));
    var others = isHome ? readingBooks().filter(function (b) { return b.id !== book.id; }) : [];
    var draft = load('draft:new:' + book.id) || {};
    var when = book.reading ? [book.date ? dayText(book.date) : '모임 날짜 미정', countdown(book.date)].filter(Boolean).join(', ') : '지난 책';
    return frame(isHome ? 'book' : 'shelf', html`
      <header class="bar">${isHome ? '' : html`<a class="back" href="#/shelf" aria-label="책장으로"></a>`}
        <a class="title" href="#/book/${book.id}/info">${cover(book)}<span><h1>${book.title}</h1><small>${when}</small></span></a>
        ${topics.length > 1 ? html`<button data-do="sort">${byVotes ? '공감순' : '시간순'}</button>` : ''}</header>
      <div class="log">
        ${others.length ? html`<p class="also">함께 읽는 책 ${others.map(function (b) { return html`<a href="#/book/${b.id}">${b.title}</a>`; })}</p>` : ''}
        ${topics.length ? topics.map(function (t, i) { return topicBubble(t, topics[i - 1], byVotes); })
          : html`<div class="empty"><h2>아직 이야깃거리가 없습니다</h2><p>읽다가 멈춘 문장이나 묻고 싶은 것을 아래에 남겨 보세요.</p></div>`}
      </div>
      <form class="composer" data-form="say" data-draft="draft:new:${book.id}" data-book="${book.id}">
        <a class="plus" href="#/book/${book.id}/new" aria-label="책 속 구절과 함께 남기기">구절</a>
        <textarea name="question" rows="1" maxlength="300" aria-label="토론 주제" placeholder="같이 얘기하고 싶은 주제">${draft.question}</textarea>
        <button class="send" aria-label="보내기"></button>
      </form>`, 'chat');
  }

  function topicView(t) {
    var book = byId(state.books, t.bookId);
    var answers = t.answers.concat(outbox.filter(function (x) { return x.topicId === t.id; }).map(function (x) {
      return { id: x.id, by: state.me, text: x.text, shared: x.shared, createdAt: x.createdAt, out: x };
    }));
    var folded = t.answers.filter(function (a) { return a.text == null; }).length;
    var old = editing && t.answers.filter(function (a) { return a.id === editing; })[0];
    var draft = old ? load('draft:edit:' + old.id) || old : load('draft:answer:' + t.id) || { shared: true };
    var opening = justOpened === t.id;
    return frame('', html`
      <header class="bar"><a class="back" href="${book.reading && readingBooks()[0] === book ? '#/' : '#/book/' + book.id}" aria-label="${book.title} 대화로"></a>
        <span class="title"><span><b>${book.title}</b><small>${t.by}의 주제</small></span></span>
        ${t.by === state.me ? html`<a class="edit" href="#/topic/${t.id}/edit">고치기</a>` : ''}</header>
      <div class="log">
        <article class="pinned">
          ${t.quote ? html`<blockquote><p>${t.quote}</p>${t.place ? html`<footer>${t.place}</footer>` : ''}</blockquote>` : ''}
          <h1>${t.question}</h1>
          ${t.reason ? html`<p class="reason">${t.reason}</p>` : ''}
          ${voteButton(t)}
        </article>
        ${folded ? html`<p class="day">내 답변을 남기면 접힌 답변 ${folded}개가 펼쳐집니다</p>` : ''}
        ${answers.map(function (a, i) {
          var mine = a.by === state.me;
          var body = a.text == null ? html`<div class="bubble folded"><span class="sr">접힌 답변</span></div>`
            : mine && !a.out ? html`<button class="bubble" data-do="pick" data-id="${a.id}" aria-expanded="${picked === a.id ? 'true' : 'false'}">${a.shared ? '' : html`<small class="lock">나만 보기</small>`}${a.text}</button>`
            : html`<div class="bubble">${a.shared === false ? html`<small class="lock">나만 보기</small>` : ''}${a.text}</div>`;
          return html`${message(a, answers[i - 1], body, { fold: opening && !mine })}
            ${mine && picked === a.id ? html`<div class="menu"><button data-do="edit" data-id="${a.id}">고치기</button><button data-do="deleteAnswer" data-id="${a.id}" data-sure>지우기</button></div>` : ''}`;
        })}
        ${answers.length ? '' : html`<div class="empty"><p>아직 답변이 없습니다. 결론이 없어도 되니 떠오른 대로 남겨 보세요.</p></div>`}
      </div>
      <form class="composer" data-form="answer" data-id="${t.id}" data-draft="${old ? 'draft:edit:' + old.id : 'draft:answer:' + t.id}">
        <div class="options">
          <label><input type="checkbox" name="private" value="1" ${draft.shared === false ? 'checked' : ''}><span>나만 보기</span></label>
          <small data-private ${draft.shared === false ? '' : 'hidden'}>구글 시트 주인은 시트에서 볼 수 있습니다</small>
          ${old ? html`<button type="button" data-do="cancelEdit">고치기 취소</button>` : ''}
        </div>
        <textarea name="text" rows="1" maxlength="5000" aria-label="내 답변" placeholder="${old ? '답변 고치기' : '내 생각'}">${draft.text}</textarea>
        <button class="send" aria-label="${old ? '고친 답변 저장하기' : '보내기'}" ${busy ? 'disabled' : ''}></button>
      </form>`, 'chat');
  }

  function infoView(b) {
    return frame('shelf', html`<section class="page info">
      ${back(b.reading && readingBooks()[0] === b ? '#/' : '#/book/' + b.id, '대화로 돌아가기')}
      ${b.cover ? cover(b) : ''}
      <h1>${b.title}</h1>
      <p>${[b.author, b.publisher].filter(Boolean).join(', ')}</p>
      <p class="hint">${b.date ? dayText(b.date) + ' 모임' : '모임 날짜 미정'}</p>
      ${b.about ? html`<h2>책 소개</h2><p class="about">${b.about}</p>` : ''}
      ${b.link ? html`<p class="hint">도서 정보 출처: <a href="${b.link}" target="_blank" rel="noopener">예스24에서 이 책 보기</a></p>` : ''}
      <div class="actions"><a class="button" href="#/book/${b.id}/edit">책 정보 고치기</a></div>
    </section>`);
  }

  function topicForm(book, t) {
    var key = t ? 'draft:topic:' + t.id : 'draft:new:' + book.id;
    var d = load(key) || t || {};
    return frame('book', html`<section class="page">
      ${back(t ? '#/topic/' + t.id : '#/book/' + book.id, t ? '주제로 돌아가기' : book.title)}
      <h1>${t ? '주제 고치기' : '어떤 얘기를 해 볼까요?'}</h1>
      <form data-form="topic" data-draft="${key}" data-id="${t ? t.id : ''}" data-book="${book.id}">
        <label>질문<textarea name="question" rows="3" maxlength="300" required placeholder="예: 우연히 겪은 일이 계획보다 오래 남은 적이 있나요?">${d.question}</textarea></label>
        <label>책 속 구절 <small>없어도 됩니다</small><textarea name="quote" rows="3" maxlength="1000">${d.quote}</textarea></label>
        <label>구절의 위치 <small>없어도 됩니다</small><input name="place" value="${d.place}" maxlength="40" placeholder="예: 22쪽, 3장"></label>
        <label>이 주제를 고른 이유 <small>없어도 됩니다</small><textarea name="reason" rows="3" maxlength="1000">${d.reason}</textarea></label>
        <div class="actions"><button class="primary" ${busy ? 'disabled' : ''}>${busy ? '저장하는 중' : t ? '저장하기' : '건의하기'}</button>
        ${t ? html`<button type="button" data-do="deleteTopic" data-id="${t.id}" data-sure>주제 지우기</button>` : ''}</div>
      </form></section>`);
  }

  function bookForm(b) {
    var key = b ? 'draft:book:' + b.id : 'draft:book';
    var d = load(key) || b || { reading: true };
    var reading = d.reading !== false && d.reading !== '';
    return frame('shelf', html`<section class="page">
      ${back(b ? '#/book/' + b.id : '#/shelf', b ? b.title : '책장')}
      <h1>${b ? '책 정보 고치기' : '책 추가하기'}</h1>
      <form class="find" data-form="search" role="search"><label>책 찾기<input type="search" name="query" value="${search.query}" maxlength="100" enterkeyhint="search" placeholder="제목이나 저자"></label><button ${search.busy ? 'disabled' : ''}>${search.busy ? '찾는 중' : '찾기'}</button></form>
      ${search.error ? html`<p class="hint" role="status">${search.error}</p>` : ''}
      ${search.items ? html`<ul class="found">${search.items.map(function (x, i) {
        return html`<li><button data-do="choose" data-id="${i}">${cover(x)}<span><b>${x.title}</b><small>${[x.author, x.publisher, x.year].filter(Boolean).join(', ')}</small></span></button></li>`;
      })}</ul><p class="hint">도서 정보 출처: 예스24</p>` : ''}
      <form data-form="book" data-draft="${key}" data-id="${b ? b.id : ''}">
        <label>제목<input name="title" value="${d.title}" maxlength="100" required></label>
        <label>저자 <small>없어도 됩니다</small><input name="author" value="${d.author}" maxlength="60"></label>
        <label>책 소개 <small>없어도 됩니다</small><textarea name="about" rows="4" maxlength="3000">${d.about}</textarea></label>
        ${['publisher', 'cover', 'link'].map(function (name) { return html`<input type="hidden" name="${name}" value="${d[name]}">`; })}
        <label>모임 날짜 <small>정해지면 적어도 됩니다</small><input type="date" name="date" value="${d.date}"></label>
        <fieldset><legend class="sr">상태</legend>
          <label><input type="radio" name="reading" value="1" ${reading ? 'checked' : ''}><span>읽는 중</span></label>
          <label><input type="radio" name="reading" value="" ${reading ? '' : 'checked'}><span>지난 책</span></label>
        </fieldset>
        <div class="actions"><button class="primary" ${busy ? 'disabled' : ''}>${busy ? '저장하는 중' : b ? '저장하기' : '추가하기'}</button>
        ${b && !topicsOf(b.id).length ? html`<button type="button" data-do="deleteBook" data-id="${b.id}" data-sure>책 지우기</button>` : ''}</div>
      </form></section>`);
  }

  function shelfView() {
    var reading = readingBooks();
    var past = state.books.filter(function (b) { return !b.reading; })
      .sort(function (a, b) { return (a.date || a.createdAt) < (b.date || b.createdAt) ? 1 : -1; });
    var row = function (books) {
      return html`<ul class="shelf">${books.map(function (b) {
        return html`<li>${b.cover ? html`<a class="spine front" href="#/book/${b.id}"><img src="${b.cover}" alt="${b.title}" loading="lazy" referrerpolicy="no-referrer"></a>` : html`<a class="spine tone${hue(b)}" href="#/book/${b.id}"><span>${b.title}</span></a>`}</li>`;
      })}</ul>`;
    };
    return frame('shelf', html`<section class="page">
      <h1>책장</h1>
      <div class="shelves">
        ${reading.length ? html`<div><h2>읽는 중</h2>${row(reading)}</div>` : ''}
        ${past.length ? html`<div><h2>지난 책</h2>${row(past)}</div>` : ''}
      </div>
      ${state.books.length ? '' : html`<p>첫 책을 꽂아 보세요.</p>`}
      <div class="actions"><a class="button primary" href="#/book/new">책 추가하기</a></div>
    </section>`);
  }

  function mineView() {
    var groups = state.books.map(function (b) {
      return { book: b, topics: topicsOf(b.id).filter(function (t) { return mineIn(t).length; }) };
    }).filter(function (g) { return g.topics.length; }).reverse();
    return frame('mine', html`<section class="page">
      <div class="profile">${face(state.me)}<div><h1>${state.me}의 기록</h1><a href="#/face">캐릭터 바꾸기</a></div></div>
      ${groups.length ? html`<div class="actions"><button data-do="copyMine">마크다운으로 모두 복사</button></div>`
        : html`<p>아직 남긴 생각이 없습니다. 이번 책의 주제를 열어 한 줄부터 남겨 보세요.</p>`}
      ${groups.map(function (g) {
        return html`<h2>${g.book.title}</h2>${g.topics.map(function (t) {
          return html`<a class="record" href="#/topic/${t.id}"><h3>${t.question}</h3>${mineIn(t).map(function (a) { return html`<p>${a.text}</p>${a.shared ? '' : html`<small>나만 보기</small>`}`; })}</a>`;
        })}`;
      })}
      <div class="account"><p>함께하는 사람: ${state.members.map(function (m) { return m.name; }).join(', ')}</p>
      <button data-do="signOut" data-sure>이 휴대폰에서 나가기</button></div>
    </section>`);
  }

  function faceView() {
    return frame('mine', html`<section class="page">${back('#/mine', '내 기록')}<h1>내 캐릭터</h1>
      <form data-form="face"><fieldset class="pick"><legend class="sr">캐릭터</legend>${picker(myAvatar())}</fieldset>
      <div class="actions"><button class="primary" ${busy ? 'disabled' : ''}>${busy ? '바꾸는 중' : '이 캐릭터로 바꾸기'}</button></div></form>
      <h2>홈 화면 아이콘도 바꾸려면</h2>
      <p>아이콘은 홈 화면에 추가하는 순간 정해집니다. 캐릭터를 바꾼 뒤 이 주소를 브라우저에서 열어 참여하고, 홈 화면에 새로 추가하세요. 전에 만든 아이콘은 지워도 글은 그대로 남습니다.</p>
    </section>`);
  }

  function missing() {
    return frame('book', html`<section class="page"><h1>찾는 내용이 없습니다</h1><p>지워졌거나 주소가 바뀌었습니다.</p><div class="actions"><a class="button" href="#/">이번 책으로 가기</a></div></section>`);
  }

  function view() {
    var path = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    if (!token) return joinView(path[0] === 'join' ? path[1] : '');
    if (!state) {
      return html`<main class="join"><p role="status">${loadError || '책장을 여는 중입니다.'}</p>${loadError ? html`<button data-do="refresh">다시 불러오기</button>` : ''}</main>`;
    }
    if (!(state.version >= 2)) {
      return html`<main class="join"><h1>서버를 새 버전으로 바꿔 주세요</h1><p>모임장이 Apps Script에 새 코드를 붙여넣고 새 버전으로 배포하면 열립니다. 전에 쓴 글은 그대로 있습니다.</p><div class="actions"><button data-do="refresh">다시 불러오기</button></div></main>`;
    }
    if (path[0] === 'face') return faceView();
    if (path[0] === 'shelf') return shelfView();
    if (path[0] === 'mine') return mineView();
    if (path[0] === 'book') {
      if (path[1] === 'new') return bookForm(null);
      var book = byId(state.books, path[1]);
      if (!book) return missing();
      return path[2] === 'edit' ? bookForm(book) : path[2] === 'info' ? infoView(book) : path[2] === 'new' ? topicForm(book, null) : bookView(book, false);
    }
    if (path[0] === 'topic') {
      var topic = byId(state.topics, path[1]);
      if (!topic || !byId(state.books, topic.bookId)) return missing();
      return path[2] === 'edit' && topic.by === state.me ? topicForm(byId(state.books, topic.bookId), topic) : topicView(topic);
    }
    var current = readingBooks()[0];
    if (current) return bookView(current, true);
    return frame('book', html`<div class="empty first"><h1>지금 읽는 책이 없습니다</h1><p>다음에 함께 읽을 책을 정했다면 추가하세요.</p><a class="button primary" href="#/book/new">책 추가하기</a></div>`);
  }

  /**
   * gentle: 저절로 새로 고칠 때 씁니다. 바뀐 것이 없으면 그대로 두고,
   * 글을 쓰는 중이면 대화만 바꾸고 입력칸은 건드리지 않습니다. (한글 조합이 끊기지 않도록)
   */
  function render(gentle) {
    var next = view().text;
    var log = app.querySelector('.log');
    var atEnd = log && log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    var top = log ? log.scrollTop : 0;
    var samePath = log && lastPath === location.hash;
    var active = document.activeElement;
    if (gentle && next === lastHtml) return;
    if (gentle && active && app.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)) {
      var box = document.createElement('template');
      box.innerHTML = next;
      var fresh = box.content.querySelector('.log');
      if (!log || !fresh) return;
      log.innerHTML = fresh.innerHTML;
      lastHtml = '';
    } else {
      app.innerHTML = next;
      lastHtml = next;
      document.body.classList.toggle('chatting', !!app.querySelector('.chat'));
      Array.prototype.forEach.call(app.querySelectorAll('textarea'), grow);
      log = app.querySelector('.log');
    }
    useIcon(token ? myAvatar() : joinDraft && joinDraft.avatar);
    var heading = app.querySelector('h1');
    document.title = (heading ? heading.textContent + ' | ' : '') + (CLUB.name || '독서토론');
    if (log) {
      var room = !app.querySelector('.pinned') && sortBy === 'time';
      if (samePath) log.scrollTop = atEnd && !justOpened ? log.scrollHeight : top;
      else log.scrollTop = room ? log.scrollHeight : 0;
      var opened = app.querySelector('.unfold');
      if (opened) opened.scrollIntoView({ block: 'center' });
    }
    lastPath = location.hash;
    justOpened = null;
  }

  function grow(area) {
    area.style.height = 'auto';
    area.style.height = area.scrollHeight + area.offsetHeight - area.clientHeight + 1 + 'px';
  }

  function toast(message) {
    toastBox.textContent = message;
    toastBox.className = 'show';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { toastBox.className = ''; }, 4000);
  }

  // ---------- 동작 ----------

  /** 저장하고 나서 화면을 새로 그립니다. 실패하면 쓴 글은 그대로 둡니다. */
  function commit(name, action, body, done) {
    if (busy) return;
    var from = location.hash;
    busy = name;
    render();
    sync(action, body).then(function () {
      busy = null;
      done(from === location.hash);
      render();
    }).catch(function (err) {
      busy = null;
      toast(err.message || '저장하지 못했습니다. 다시 시도하세요.');
      render();
    });
  }

  function go(hash) { location.replace(hash); }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function join(confirmNew) {
    if (busy) return;
    busy = 'join';
    render();
    send({ action: 'join', code: joinDraft.code, name: joinDraft.name, pin: joinDraft.pin, avatar: joinDraft.avatar, confirmNew: confirmNew })
      .then(function (data) {
        busy = null;
        if (data.needConfirm) {
          joinDraft.confirm = true;
          joinDraft.name = data.name;
        } else {
          token = data.token;
          state = confirmed = data.state;
          keep('token', token);
          keep('state2', state);
          joinDraft = null;
          if (/^#\/join/.test(location.hash)) go('#/');
        }
        render();
      }).catch(function (err) {
        busy = null;
        joinDraft.confirm = false;
        toast(err.message);
        render();
      });
  }

  function values(form) {
    var data = {};
    new FormData(form).forEach(function (value, key) { data[key] = value; });
    return data;
  }

  function saveDraft(form) {
    var data = values(form);
    if (form.dataset.form === 'answer') {
      data.shared = !data.private;
      delete data.private;
      form.querySelector('[data-private]').hidden = data.shared;
    } else {
      // 새로 만드는 것의 id를 미리 정해 두면, 연결이 끊겨 다시 보내도 두 번 저장되지 않습니다.
      var before = load(form.dataset.draft) || {};
      data.id = form.dataset.id || before.id || newId();
      // 대화창에서 쓰다가 구절 화면으로 가도 나머지 칸이 사라지지 않게 합칩니다.
      if (form.dataset.form === 'say') data = Object.assign(before, data);
    }
    keep(form.dataset.draft, data);
    return data;
  }

  /** 키보드를 그대로 둔 채 입력칸만 비웁니다. */
  function clearComposer(form) {
    keep(form.dataset.draft, null);
    var area = form.querySelector('textarea');
    area.value = '';
    grow(area);
  }

  var FORMS = {
    join: function (form) {
      joinDraft = values(form);
      keep('avatar', joinDraft.avatar);
      join(false);
    },
    say: function (form) {
      var data = saveDraft(form);
      if (!data.question.trim()) return toast('얘기하고 싶은 주제를 적어 주세요.');
      clearComposer(form);
      post(Object.assign(data, { bookId: form.dataset.book, createdAt: new Date().toISOString() }));
    },
    answer: function (form) {
      var data = saveDraft(form);
      if (!data.text.trim()) return toast('내 생각을 적어 주세요.');
      if (editing) {
        var id = editing;
        return commit('answer', 'saveAnswer', { id: id, topicId: form.dataset.id, text: data.text, shared: data.shared }, function () {
          keep('draft:edit:' + id, null);
          editing = picked = null;
          toast('답변을 고쳤습니다.');
        });
      }
      clearComposer(form);
      keep(form.dataset.draft, data.shared ? null : { shared: false, text: '' });
      post({ id: newId(), topicId: form.dataset.id, text: data.text.trim(), shared: data.shared, createdAt: new Date().toISOString() });
    },
    search: function (form) {
      var query = values(form).query.trim();
      if (!query) return;
      search = { query: query, busy: true };
      if (document.activeElement) document.activeElement.blur();
      render();
      send({ action: 'searchBook', token: token, query: query }).then(function (items) {
        search = items.length ? { query: query, items: items } : { query: query, error: '찾은 책이 없습니다. 다른 말로 찾거나 아래에 직접 입력하세요.' };
      }, function (err) {
        search = { query: query, error: err.message };
      }).then(function () { render(); });
    },
    face: function (form) {
      var avatar = values(form).avatar;
      commit('face', 'saveAvatar', { avatar: avatar }, function () {
        keep('avatar', avatar);
        toast('캐릭터를 바꿨습니다.');
      });
    },
    topic: function (form) {
      var data = saveDraft(form);
      var key = form.dataset.draft;
      commit('topic', 'saveTopic', Object.assign({ bookId: form.dataset.book }, data), function (here) {
        keep(key, null);
        if (here) go(form.dataset.id ? '#/topic/' + data.id : readingBooks()[0] && readingBooks()[0].id === form.dataset.book ? '#/' : '#/book/' + form.dataset.book);
        toast(form.dataset.id ? '주제를 고쳤습니다.' : '주제를 건의했습니다.');
      });
    },
    book: function (form) {
      var data = saveDraft(form);
      var key = form.dataset.draft;
      search = {};
      commit('book', 'saveBook', Object.assign({}, data, { reading: !!data.reading }), function (here) {
        keep(key, null);
        if (here) go('#/book/' + data.id);
        toast(form.dataset.id ? '책 정보를 고쳤습니다.' : '책을 추가했습니다.');
      });
    }
  };

  var ACTIONS = {
    refresh: function () { loadError = ''; render(); refresh(); },
    confirmJoin: function () { join(true); },
    editJoin: function () { joinDraft.confirm = false; render(); },
    vote: function (id) {
      var topic = byId(state.topics, id);
      var on = topic.votes.indexOf(state.me) < 0;
      // 응답을 기다리지 않고 먼저 숫자를 바꿉니다. 실패하면 되돌립니다.
      state = Object.assign({}, state, {
        topics: state.topics.map(function (t) {
          if (t.id !== id) return t;
          var votes = t.votes.filter(function (name) { return name !== state.me; });
          return Object.assign({}, t, { votes: on ? votes.concat(state.me) : votes });
        })
      });
      Array.prototype.forEach.call(app.querySelectorAll('.vote'), function (button) {
        if (button.dataset.id !== id) return;
        button.setAttribute('aria-pressed', String(on));
        button.querySelector('b').textContent = byId(state.topics, id).votes.length;
      });
      sync('vote', { topicId: id, on: on }).catch(function (err) { toast(err.message); render(true); });
    },
    sort: function () {
      sortBy = sortBy === 'votes' ? 'time' : 'votes';
      keep('sort', sortBy);
      lastPath = null;
      render();
    },
    pick: function (id) { picked = picked === id ? null : id; render(); },
    edit: function (id) {
      editing = id;
      picked = null;
      render();
      var area = app.querySelector('.composer textarea');
      area.focus();
      area.setSelectionRange(area.value.length, area.value.length);
    },
    cancelEdit: function () { keep('draft:edit:' + editing, null); editing = null; render(); },
    resend: function (id) { post(byId(outbox, id)); },
    unsend: function (id) {
      saveOutbox(outbox.filter(function (x) { return x.id !== id; }));
      render();
    },
    choose: function (i) {
      var form = app.querySelector('[data-form=book]');
      var book = search.items[i];
      ['title', 'author', 'publisher', 'about', 'cover', 'link'].forEach(function (name) { form.elements[name].value = book[name]; });
      saveDraft(form);
      search = {};
      render();
      app.querySelector('[data-form=book]').scrollIntoView({ block: 'start' });
    },
    deleteAnswer: function (id) {
      commit('delete', 'deleteAnswer', { id: id }, function () {
        picked = editing = null;
        toast('답변을 지웠습니다.');
      });
    },
    deleteTopic: function (id) {
      var bookId = byId(state.topics, id).bookId;
      commit('delete', 'deleteTopic', { id: id }, function (here) {
        keep('draft:topic:' + id, null);
        if (here) go('#/book/' + bookId);
        toast('주제를 지웠습니다.');
      });
    },
    deleteBook: function (id) {
      commit('delete', 'deleteBook', { id: id }, function (here) {
        keep('draft:book:' + id, null);
        if (here) go('#/shelf');
        toast('책을 지웠습니다.');
      });
    },
    copyMine: function () {
      var text = state.books.map(function (b) {
        var topics = topicsOf(b.id).filter(function (t) { return mineIn(t).length; });
        if (!topics.length) return '';
        return '# ' + b.title + (b.author ? ' (' + b.author + ')' : '') + '\n\n' + topics.map(function (t) {
          var quote = t.quote ? '> ' + t.quote.replace(/\n/g, '\n> ') + (t.place ? '\n> (' + t.place + ')' : '') + '\n\n' : '';
          return '## ' + t.question.replace(/\n/g, ' ') + '\n\n' + quote + mineIn(t).map(function (a) { return a.text; }).join('\n\n');
        }).join('\n\n');
      }).filter(Boolean).join('\n\n');
      if (!navigator.clipboard) return toast('이 브라우저에서는 복사할 수 없습니다.');
      navigator.clipboard.writeText(text).then(
        function () { toast('복사했습니다. 노트 앱에 붙여 넣으세요.'); },
        function () { toast('복사하지 못했습니다. 다시 눌러 보세요.'); });
    },
    signOut: function () { signOut(true); go('#/'); render(); }
  };

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-do]');
    if (!button) return;
    // 되돌릴 수 없는 일은 한 번 더 눌러야 합니다.
    if ('sure' in button.dataset && !button.classList.contains('sure')) {
      var label = button.textContent;
      button.classList.add('sure');
      button.textContent = '한 번 더 누르면 ' + (button.dataset.do === 'signOut' ? '나갑니다' : '지워집니다');
      setTimeout(function () { button.classList.remove('sure'); button.textContent = label; }, 4000);
      return;
    }
    ACTIONS[button.dataset.do](button.dataset.id);
  });
  // 보내기를 눌러도 키보드가 닫히지 않게 합니다.
  document.addEventListener('mousedown', function (event) {
    if (event.target.closest('.send')) event.preventDefault();
  });
  document.addEventListener('submit', function (event) {
    event.preventDefault();
    FORMS[event.target.dataset.form](event.target);
  });
  document.addEventListener('input', function (event) {
    if (event.target.tagName === 'TEXTAREA') grow(event.target);
    var form = event.target.form;
    if (form && form.dataset.draft) saveDraft(form);
    if (form && form.dataset.form === 'join') {
      joinDraft = values(form);
      keep('avatar', joinDraft.avatar);
      useIcon(joinDraft.avatar);
    }
  });
  window.addEventListener('hashchange', function () {
    editing = picked = null;
    search = {};
    render();
    window.scrollTo(0, 0);
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });

  // 대화 화면을 보고 있으면 20초마다 새 글을 가져옵니다.
  setInterval(function () {
    if (!document.hidden && !busy && document.body.classList.contains('chatting')) refresh();
  }, 20000);

  // 키보드가 올라오면 남은 높이에 대화 화면을 맞춥니다.
  function fit() {
    var v = window.visualViewport;
    if (!v) return;
    var log = app.querySelector('.log');
    var atEnd = log && log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    document.documentElement.style.setProperty('--vh', v.height + 'px');
    document.documentElement.style.setProperty('--vt', v.offsetTop + 'px');
    document.body.classList.toggle('typing', v.height < window.innerHeight * 0.8);
    if (atEnd) log.scrollTop = log.scrollHeight;
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fit);
    window.visualViewport.addEventListener('scroll', fit);
    fit();
  }

  // ---------- 시작 ----------

  function start() { render(); refresh(); }

  if (DEMO) {
    var files = ['demo.js', 'server/Code.js'];
    (function next() {
      if (!files.length) { window.Demo.seed(); return start(); }
      var script = document.createElement('script');
      script.src = files.shift();
      script.onload = next;
      script.onerror = function () { app.textContent = '체험 모드 파일을 불러오지 못했습니다. config.js에 서버 주소를 넣으세요.'; };
      document.head.appendChild(script);
    })();
  } else {
    start();
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
