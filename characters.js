/** 모임 사람들이 고르는 캐릭터. 프로필과 홈 화면 아이콘에 같이 씁니다. */
(function (root) {
  'use strict';
  var INK = '#2b2f45';
  function eyes(y, gap, color) {
    var c = color || INK;
    return '<g fill="' + c + '"><ellipse cx="' + (50 - gap) + '" cy="' + y + '" rx="3.4" ry="4.2"/><ellipse cx="' + (50 + gap) + '" cy="' + y + '" rx="3.4" ry="4.2"/></g>' +
      '<g fill="#fff"><circle cx="' + (51.2 - gap) + '" cy="' + (y - 1.6) + '" r="1.2"/><circle cx="' + (51.2 + gap) + '" cy="' + (y - 1.6) + '" r="1.2"/></g>' +
      '<path d="M46 ' + (y + 5) + 'q4 4.5 8 0" fill="none" stroke="' + c + '" stroke-width="2.4" stroke-linecap="round"/>' +
      '<g fill="#ff7d8c" opacity=".55"><ellipse cx="' + (43 - gap) + '" cy="' + (y + 6) + '" rx="4" ry="2.6"/><ellipse cx="' + (57 + gap) + '" cy="' + (y + 6) + '" rx="4" ry="2.6"/></g>';
  }
  var LIST = [
    { id: 'book', name: '책이', bg: '#cfdcff', art:
      '<path d="M18 30q16-7 32 2 16-9 32-2v42q-16-7-32 3-16-10-32-3z" fill="#4c6be0"/><path d="M23 27q14-5 27 4 13-9 27-4v39q-14-5-27 4-13-9-27-4z" fill="#fff"/><path d="M50 31v39" stroke="#d5dcf2" stroke-width="2"/>' + eyes(46, 13) },
    { id: 'ribbon', name: '갈피', bg: '#ffd9de', art:
      '<path d="M29 22q0-7 7-7h28q7 0 7 7v60q0 5-4.500 2L50 72 33.500 84q-4.500 3-4.500-2z" fill="#f0566c"/><path d="M29 27h42" stroke="#ffb3bf" stroke-width="4"/>' + eyes(45, 10) },
    { id: 'pencil', name: '연필이', bg: '#fff0b8', art:
      '<path d="M33 40 50 13l17 27z" fill="#ffe3c2"/><path d="M44.300 22 50 13l5.700 9q-5.700 4-11.400 0z" fill="' + INK + '"/><path d="M33 40q4.200 5 8.500 0 4.200 5 8.500 0 4.200 5 8.500 0 4.200 5 8.500 0v31H33z" fill="#ffc53d"/><path d="M33 71h34v5H33z" fill="#b9c2d6"/><path d="M33 76h34v5q0 7-7 7H40q-7 0-7-7z" fill="#ff8fa0"/>' + eyes(54, 8.500) },
    { id: 'cup', name: '찻잔이', bg: '#c9efe8', art:
      '<path d="M41 24q-5-5 0-10M53 24q-5-5 0-10" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M72 42h5q10 0 10 10T75 63h-6" fill="none" stroke="#239b8b" stroke-width="6"/><path d="M20 32h56v27q0 21-21 21H41q-21 0-21-21z" fill="#35b8a6"/><path d="M20 32h56v6H20z" fill="#8a5a3c"/><path d="M18 84h60" stroke="#239b8b" stroke-width="5" stroke-linecap="round"/><g transform="translate(-2 0)">' + eyes(53, 11) + '</g>' },
    { id: 'bulb', name: '반짝이', bg: '#d9d3ff', art:
      '<path d="M50 13c-18 0-30 13-30 29 0 12 7 18 12 25h36c5-7 12-13 12-25 0-16-12-29-30-29z" fill="#ffd84a"/><path d="M29 38q2-12 13-15" fill="none" stroke="#fff3b8" stroke-width="5" stroke-linecap="round"/><path d="M34 67h32v8H34z" fill="#8f98b3"/><path d="M36 75h28v3q0 9-9 9H45q-9 0-9-9z" fill="#6c7593"/>' + eyes(45, 12) },
    { id: 'cat', name: '야옹이', bg: '#ffe2c7', art:
      '<path d="M20 47 22 18q.500-5 5-2l13 11h20l13-11q4.500-3 5 2l2 29z" fill="#f2914a"/><path d="M27 25v11l9-5zM73 25v11l-9-5z" fill="#ffc9c9"/><ellipse cx="50" cy="55" rx="33" ry="29" fill="#f2914a"/><path d="M50 27v9M42 28l1 7M58 28l-1 7" stroke="#cf6d2a" stroke-width="3.400" stroke-linecap="round"/><ellipse cx="50" cy="65" rx="13" ry="9" fill="#fff" opacity=".85"/>' + eyes(54, 14) + '<path d="M13 56l10 2M13 65l10-1M87 56l-10 2M87 65l-10-1" stroke="#cf6d2a" stroke-width="2" stroke-linecap="round"/>' },
    { id: 'owl', name: '부엉이', bg: '#e6d6f5', art:
      '<path d="M22 20q8 0 14 7h28q6-7 14-7 3 9 0 20v20q0 26-28 26T22 60V40q-3-11 0-20z" fill="#7d57b0"/><path d="M34 62q16-9 32 0-1 19-16 19T34 62z" fill="#c9b0e6"/><circle cx="37" cy="44" r="13" fill="#fff"/><circle cx="63" cy="44" r="13" fill="#fff"/><circle cx="39" cy="45" r="6" fill="' + INK + '"/><circle cx="61" cy="45" r="6" fill="' + INK + '"/><circle cx="41" cy="43" r="2" fill="#fff"/><circle cx="63" cy="43" r="2" fill="#fff"/><path d="M45 53h10l-5 8z" fill="#ffb02e"/>' },
    { id: 'cloud', name: '뭉게', bg: '#a9d8f7', art:
      '<path d="M28 76a18 18 0 0 1-4-35.500A24 24 0 0 1 69 34a21 21 0 0 1 4 42z" fill="#fff"/><path d="M24 69q8 7 20 5" fill="none" stroke="#dbeaf7" stroke-width="4" stroke-linecap="round"/>' + eyes(54, 12) },
    { id: 'sprout', name: '새싹이', bg: '#dff2c6', art:
      '<path d="M50 38V22" stroke="#4c9a3f" stroke-width="5" stroke-linecap="round"/><path d="M50 25Q47 10 29 12q2 16 21 13z" fill="#66b84f"/><path d="M50 23q3-14 20-12-1 15-20 12z" fill="#83cf63"/><path d="M50 34c20 0 31 12 31 27S68 86 50 86 19 76 19 61s11-27 31-27z" fill="#8fd16a"/><path d="M29 52q4-9 13-11" fill="none" stroke="#c3ecaa" stroke-width="5" stroke-linecap="round"/>' + eyes(60, 12) },
    { id: 'moon', name: '달이', bg: '#34406f', art:
      '<circle cx="50" cy="51" r="33" fill="#ffe9a3"/><g fill="#f3d27a"><circle cx="33" cy="33" r="5"/><circle cx="66" cy="29" r="3.500"/><circle cx="68" cy="71" r="5"/></g><g fill="#fff"><circle cx="14" cy="20" r="2.200"/><circle cx="87" cy="26" r="2.600"/><circle cx="12" cy="78" r="2.400"/></g>' + eyes(51, 12) },
    { id: 'ghost', name: '유령이', bg: '#c4c9e8', art:
      '<path d="M50 14c-18 0-28 13-28 31v36q0 6 5 2l5-4q3-2 6 1l4 4q3 3 6 0l3-3q3-3 6 0l3 3q3 3 6 0l4-4q3-3 5 0 3 5 3-1V45c0-18-10-31-28-31z" fill="#fff"/><path d="M26 58q-9 0-10-8M74 58q9 0 10-8" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>' + eyes(43, 11) },
    { id: 'bear', name: '곰이', bg: '#f3dcc4', art:
      '<circle cx="26" cy="28" r="12" fill="#96613c"/><circle cx="74" cy="28" r="12" fill="#96613c"/><circle cx="26" cy="28" r="6" fill="#d9a37c"/><circle cx="74" cy="28" r="6" fill="#d9a37c"/><ellipse cx="50" cy="53" rx="34" ry="31" fill="#96613c"/><ellipse cx="50" cy="65" rx="16" ry="12" fill="#ecc9a8"/><ellipse cx="50" cy="59.500" rx="4.500" ry="3.200" fill="' + INK + '"/><path d="M45 67q5 5 10 0" fill="none" stroke="' + INK + '" stroke-width="2.400" stroke-linecap="round"/><g fill="' + INK + '"><ellipse cx="35" cy="49" rx="3.400" ry="4.200"/><ellipse cx="65" cy="49" rx="3.400" ry="4.200"/></g><g fill="#ff7d8c" opacity=".5"><ellipse cx="27" cy="58" rx="4.500" ry="3"/><ellipse cx="73" cy="58" rx="4.500" ry="3"/></g>' }
  ];
  function get(id, name) {
    var found = LIST.filter(function (c) { return c.id === id; })[0];
    if (found) return found;
    var sum = 0; // 아직 고르지 않았으면 닉네임마다 정해진 캐릭터를 줍니다.
    for (var i = 0; i < String(name || '').length; i++) sum += name.charCodeAt(i);
    return LIST[sum % LIST.length];
  }
  root.Characters = {
    list: LIST,
    get: get,
    /** 바탕색 + 캐릭터. scale로 아이콘 둘레 여백을 조절합니다. */
    svg: function (c, scale) {
      var s = scale || 0.86;
      return '<svg viewBox="0 0 100 100" aria-hidden="true"><path fill="' + c.bg + '" d="M0 0h100v100H0z"/><g transform="translate(' + 50 * (1 - s) + ' ' + 50 * (1 - s) + ') scale(' + s + ')">' + c.art + '</g></svg>';
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
