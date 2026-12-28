(function () {
  'use strict';

  var CLUB = window.CLUB || {};
  var DEMO = !CLUB.apiUrl;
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
  var confirmed = token ? load('state') : null; // 서버가 마지막으로 확인해 준 내용
  var state = confirmed;                        // 화면에 보이는 내용
  var pending = 0;
  var busy = null;        // 저장 중인 버튼 이름
  var joinDraft = null;   // 처음 온 사람 확인 단계
  var justOpened = null;  // 방금 펼쳐진 주제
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
      keep('state', data);
      if (!pending) state = data;
    }, function (err) {
      pending--;
      if (request.token !== token) throw err;
      if (!pending) state = confirmed;
      if (err.code === 'AUTH') signOut(false);
      throw err;
    });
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
    keep('token', null); keep('state', null);
    if (clearAll) {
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
  function topicsOf(bookId) {
    return state.topics.filter(function (t) { return t.bookId === bookId; }).sort(function (a, b) {
      return b.votes.length - a.votes.length || (a.createdAt < b.createdAt ? -1 : 1);
    });
  }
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
  function peopleWrote(topic) { return topic.others.length + (topic.mine && topic.mine.shared ? 1 : 0); }

  function frame(tab, body) {
    var link = function (name, href, label) {
      return html`<a href="${href}" ${tab === name ? html`aria-current="page"` : ''}>${label}</a>`;
    };
    return html`
      ${DEMO ? html`<p class="notice">체험 모드입니다. 쓴 글은 이 기기에만 남습니다.</p>` : ''}
      ${loadError ? html`<p class="notice" role="alert">${loadError} <button data-do="refresh">다시 불러오기</button></p>` : ''}
      <main>${body}</main>
      <nav aria-label="주 메뉴">${link('book', '#/', '이번 책')}${link('shelf', '#/shelf', '책장')}${link('mine', '#/mine', '내 기록')}</nav>`;
  }

  function back(href, label) { return html`<a class="back" href="${href}">${label}</a>`; }

  // ---------- 화면 ----------

  function joinView(code) {
    var d = joinDraft || { code: code || (DEMO ? 'DEMO' : ''), name: '', pin: '' };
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
        <p class="hint">휴대폰을 바꿨을 때 같은 닉네임과 PIN으로 이어서 씁니다. 은행이나 잠금 화면에 쓰는 번호는 피하세요.</p>
        <button class="primary" ${busy ? 'disabled' : ''}>${busy ? '확인하는 중' : '참여하기'}</button>
      </form>
      ${!DEMO && !standalone ? html`<p class="hint">홈 화면에 먼저 추가한 뒤 거기서 참여하세요. 아이폰은 브라우저와 홈 화면 앱의 참여 정보가 따로 저장됩니다.</p>` : ''}
    </main>`;
  }

  function bookView(book, isHome) {
    var topics = topicsOf(book.id);
    var others = isHome ? readingBooks().filter(function (b) { return b.id !== book.id; }) : [];
    return frame(isHome ? 'book' : 'shelf', html`
      <header class="cover tone${hue(book)}">
        ${isHome ? '' : back('#/shelf', '책장')}
        <h1>${book.title}</h1>
        ${book.author ? html`<p>${book.author}</p>` : ''}
        <div class="when">
          <span>${book.reading ? (book.date ? dayText(book.date) + ' 모임' : '모임 날짜 미정') : '지난 책' + (book.date ? ', ' + dayText(book.date) : '')}</span>
          ${book.reading && countdown(book.date) ? html`<strong>${countdown(book.date)}</strong>` : ''}
          <a href="#/book/${book.id}/edit">책 정보 고치기</a>
        </div>
      </header>
      ${others.length ? html`<p class="also">함께 읽는 책 ${others.map(function (b) { return html`<a href="#/book/${b.id}">${b.title}</a>`; })}</p>` : ''}
      ${topics.length ? html`<ol class="topics">${topics.map(topicRow)}</ol>`
        : html`<div class="empty"><h2>아직 건의된 주제가 없습니다</h2><p>읽다가 멈춘 문장이나 남들에게 묻고 싶은 것부터 적어 보세요.</p></div>`}
      <div class="dock"><a class="button primary" href="#/book/${book.id}/new">주제 건의하기</a></div>`);
  }

  function topicRow(t) {
    var count = peopleWrote(t);
    return html`<li>
      <a href="#/topic/${t.id}"><span class="question ${t.mine ? 'marked' : ''}"><span>${t.question}</span></span></a>
      <div class="meta"><span>${t.by} 제안</span><span>${count ? count + '명이 생각을 남김' : '첫 생각을 기다리는 중'}</span>${t.mine ? html`<span>나도 씀</span>` : ''}</div>
      ${voteButton(t)}
    </li>`;
  }

  function voteButton(t) {
    var on = t.votes.indexOf(state.me) >= 0;
    return html`<button class="vote" data-do="vote" data-id="${t.id}" aria-pressed="${on ? 'true' : 'false'}" aria-label="이 주제로 얘기하고 싶어요, ${t.votes.length}명"><b>${t.votes.length}</b><span>얘기하고 <br>싶어요</span></button>`;
  }

  function topicView(t) {
    var book = byId(state.books, t.bookId);
    var draft = load('draft:thought:' + t.id);
    var text = draft ? draft.text : t.mine ? t.mine.text : '';
    var shared = draft ? draft.shared : t.mine ? t.mine.shared : true;
    var saving = busy === 'thought';
    var names = t.others.map(function (o) { return o.by; });
    return frame('book', html`
      <article class="topic">
        ${back(book.reading && readingBooks()[0] === book ? '#/' : '#/book/' + book.id, book.title)}
        ${t.quote ? html`<blockquote><p>${t.quote}</p>${t.place ? html`<footer>${t.place}</footer>` : ''}</blockquote>` : ''}
        <h1>${t.question}</h1>
        ${t.reason ? html`<p class="reason">${t.reason}</p>` : ''}
        <div class="meta"><span>${t.by} 제안</span>${t.by === state.me ? html`<a href="#/topic/${t.id}/edit">주제 고치기</a>` : ''}</div>
        ${voteButton(t)}

        <form class="mine" data-form="thought" data-id="${t.id}">
          <label for="thought">내 생각</label>
          <textarea id="thought" name="text" rows="6" maxlength="5000" ${saving ? 'readonly' : ''} placeholder="결론이 없어도 됩니다. 떠오른 대로 적어 보세요.">${text}</textarea>
          <fieldset ${saving ? 'disabled' : ''}><legend class="sr">누가 볼 수 있나요</legend>
            <label><input type="radio" name="shared" value="1" ${shared ? 'checked' : ''}><span>모임에 공유</span></label>
            <label><input type="radio" name="shared" value="" ${shared ? '' : 'checked'}><span>나만 보기</span></label>
          </fieldset>
          <p class="hint" data-private ${shared ? 'hidden' : ''}>앱에서는 나에게만 보입니다. 다만 구글 시트 주인은 시트를 열면 볼 수 있습니다.</p>
          <div class="actions">
            <button class="primary" ${saving ? 'disabled' : ''}>${saving ? '저장하는 중' : '저장하기'}</button>
            ${t.mine ? html`<button type="button" data-do="deleteThought" data-id="${t.id}" data-sure>내 생각 지우기</button>` : ''}
          </div>
          <p class="hint" data-unsaved ${draft ? '' : 'hidden'}>아직 저장하지 않은 글입니다. 이 휴대폰에는 남아 있습니다.</p>
        </form>

        <section class="others ${t.mine ? 'open' : ''} ${justOpened === t.id ? 'unfold' : ''}">
          <h2>${names.length ? '다른 사람의 생각' : '아직 다른 사람의 생각이 없습니다'}</h2>
          ${names.length && !t.mine ? html`<p>내 생각을 저장하면 접힌 종이 ${names.length}장이 펼쳐집니다.</p>` : ''}
          ${t.others.map(function (o, i) {
            return html`<div class="sheet" style="--i:${i}"><h3>${o.by}</h3>${o.text != null ? html`<div class="fold"><p>${o.text}</p></div>` : html`<span class="sr">접혀 있음</span>`}</div>`;
          })}
        </section>
      </article>`);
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
      <form data-form="book" data-draft="${key}" data-id="${b ? b.id : ''}">
        <label>제목<input name="title" value="${d.title}" maxlength="100" required></label>
        <label>저자 <small>없어도 됩니다</small><input name="author" value="${d.author}" maxlength="60"></label>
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
        return html`<li><a class="spine tone${hue(b)}" href="#/book/${b.id}"><span>${b.title}</span></a></li>`;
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
      return { book: b, topics: topicsOf(b.id).filter(function (t) { return t.mine; }) };
    }).filter(function (g) { return g.topics.length; }).reverse();
    return frame('mine', html`<section class="page">
      <h1>${state.me}의 기록</h1>
      ${groups.length ? html`<div class="actions"><button data-do="copyMine">마크다운으로 모두 복사</button></div>`
        : html`<p>아직 남긴 생각이 없습니다. 이번 책의 주제를 열어 한 줄부터 적어 보세요.</p>`}
      ${groups.map(function (g) {
        return html`<h2>${g.book.title}</h2>${g.topics.map(function (t) {
          return html`<a class="record" href="#/topic/${t.id}"><h3>${t.question}</h3><p>${t.mine.text}</p>${t.mine.shared ? '' : html`<small>나만 보기</small>`}</a>`;
        })}`;
      })}
      <div class="account"><p>함께하는 사람: ${state.members.join(', ')}</p>
      <button data-do="signOut" data-sure>이 휴대폰에서 나가기</button></div>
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
    if (path[0] === 'shelf') return shelfView();
    if (path[0] === 'mine') return mineView();
    if (path[0] === 'book') {
      if (path[1] === 'new') return bookForm(null);
      var book = byId(state.books, path[1]);
      if (!book) return missing();
      return path[2] === 'edit' ? bookForm(book) : path[2] === 'new' ? topicForm(book, null) : bookView(book, false);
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

  /** gentle: 글을 쓰는 중이면 화면을 다시 그리지 않습니다. (한글 조합이 끊기지 않도록) */
  function render(gentle) {
    var active = document.activeElement;
    if (gentle && active && /^(INPUT|TEXTAREA)$/.test(active.tagName)) return;
    app.innerHTML = view().text;
    Array.prototype.forEach.call(app.querySelectorAll('textarea'), grow);
    var heading = app.querySelector('h1');
    document.title = (heading ? heading.textContent + ' | ' : '') + (CLUB.name || '독서토론');
    var opened = justOpened && app.querySelector('.unfold');
    if (opened) {
      if (document.activeElement) document.activeElement.blur();
      opened.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    justOpened = null;
  }

  function grow(area) {
    area.style.height = 'auto';
    area.style.height = area.scrollHeight + 2 + 'px';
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
    send({ action: 'join', code: joinDraft.code, name: joinDraft.name, pin: joinDraft.pin, confirmNew: confirmNew })
      .then(function (data) {
        busy = null;
        if (data.needConfirm) {
          joinDraft.confirm = true;
          joinDraft.name = data.name;
        } else {
          token = data.token;
          state = confirmed = data.state;
          keep('token', token);
          keep('state', state);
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
    if (form.dataset.form === 'thought') {
      data.shared = !!data.shared;
      var mine = byId(state.topics, form.dataset.id).mine;
      var same = mine ? mine.text === data.text && mine.shared === data.shared : !data.text.trim();
      keep('draft:thought:' + form.dataset.id, same ? null : data);
      form.querySelector('[data-unsaved]').hidden = same;
      form.querySelector('[data-private]').hidden = data.shared;
    } else if (form.dataset.draft) {
      // 새로 만드는 것의 id를 미리 정해 두면, 연결이 끊겨 다시 보내도 두 번 저장되지 않습니다.
      data.id = form.dataset.id || (load(form.dataset.draft) || {}).id || newId();
      keep(form.dataset.draft, data);
    }
    return data;
  }

  var FORMS = {
    join: function (form) {
      joinDraft = values(form);
      join(false);
    },
    thought: function (form) {
      var data = values(form);
      var id = form.dataset.id;
      if (!data.text.trim()) return toast('내 생각을 먼저 적어 주세요.');
      data.shared = !!data.shared;
      keep('draft:thought:' + id, data);
      var first = !byId(state.topics, id).mine;
      commit('thought', 'saveThought', { topicId: id, text: data.text, shared: data.shared }, function () {
        keep('draft:thought:' + id, null);
        if (first) justOpened = id;
        toast(data.shared ? '저장했습니다. 모임에 공유됩니다.' : '저장했습니다. 앱에서는 나만 봅니다.');
      });
    },
    topic: function (form) {
      var data = saveDraft(form);
      var key = form.dataset.draft;
      commit('topic', 'saveTopic', Object.assign({ bookId: form.dataset.book }, data), function (here) {
        keep(key, null);
        if (here) go('#/topic/' + data.id);
        toast(form.dataset.id ? '주제를 고쳤습니다.' : '주제를 건의했습니다.');
      });
    },
    book: function (form) {
      var data = saveDraft(form);
      var key = form.dataset.draft;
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
    deleteThought: function (id) {
      commit('delete', 'deleteThought', { topicId: id }, function () {
        keep('draft:thought:' + id, null);
        toast('내 생각을 지웠습니다.');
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
        var topics = topicsOf(b.id).filter(function (t) { return t.mine; });
        if (!topics.length) return '';
        return '# ' + b.title + (b.author ? ' (' + b.author + ')' : '') + '\n\n' + topics.map(function (t) {
          var quote = t.quote ? '> ' + t.quote.replace(/\n/g, '\n> ') + (t.place ? '\n> (' + t.place + ')' : '') + '\n\n' : '';
          return '## ' + t.question.replace(/\n/g, ' ') + '\n\n' + quote + t.mine.text;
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
  document.addEventListener('submit', function (event) {
    event.preventDefault();
    FORMS[event.target.dataset.form](event.target);
  });
  document.addEventListener('input', function (event) {
    if (event.target.tagName === 'TEXTAREA') grow(event.target);
    if (event.target.form && event.target.form.dataset.form !== 'join') saveDraft(event.target.form);
  });
  window.addEventListener('hashchange', function () {
    render();
    window.scrollTo(0, 0);
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });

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
