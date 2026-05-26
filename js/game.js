'use strict';

const STATE = {
  phase: 'idle',   // idle | name-quiz | capital-quiz
  selectedId: null,
  correctCount: 0,
  completed: {},   // id -> 'correct'
};

// 遅延タイマー管理（県切り替え時にキャンセル）
let _pendingTimer = null;
function _clearTimer() {
  if (_pendingTimer) { clearTimeout(_pendingTimer); _pendingTimer = null; }
}

// ---- Prefecture click handler ----

function onPrefClick(id) {
  if (STATE.completed[id] === 'correct') return;
  if (STATE.phase !== 'idle' && id === STATE.selectedId) return;

  _clearTimer(); // 前のクイズの遅延タイマーをキャンセル

  STATE.selectedId = id;
  STATE.phase = 'name-quiz';

  document.querySelectorAll('.prefecture').forEach(el => el.classList.remove('selected'));
  const el = document.getElementById('pref-' + id);
  el.classList.remove('wrong-pref');
  el.classList.add('selected');

  zoomToPref(id);
  showNameQuiz(id);
}

// ---- Quiz steps ----

function showNameQuiz(id) {
  const pref = getPrefectureById(id);
  const choices = getRandomChoices(pref, PREFECTURES, 6, p => p.name);
  showChoices(
    'この都道府県の名前はどれ？',
    choices,
    pref.name,
    () => {
      // 正解時のみ呼ばれる
      showFeedback('正解！　次は県庁所在地を選ぼう', 'correct');
      _pendingTimer = setTimeout(() => {
        _pendingTimer = null;
        if (STATE.selectedId !== id) return; // 切り替え済みなら何もしない
        STATE.phase = 'capital-quiz';
        showCapitalQuiz(id);
      }, 1100);
    }
  );
}

function showCapitalQuiz(id) {
  const pref = getPrefectureById(id);
  const choices = getCapitalChoices(pref, 6);
  showChoices(
    '「' + pref.name + '」の県庁所在地はどれ？',
    choices,
    pref.capital,
    () => {
      // 正解時のみ呼ばれる
      markCorrect(id);
      showFeedback('正解！　「' + pref.capital + '」', 'correct');
      _pendingTimer = setTimeout(() => {
        _pendingTimer = null;
        if (STATE.selectedId !== id) return; // 切り替え済みなら何もしない
        resetPanel();
      }, 1500);
    }
  );
}

// ---- Choice UI（正解のみコールバック・間違いはボタンを赤に残す）----

function showChoices(question, choices, correctAnswer, onCorrect) {
  const panel = document.getElementById('quiz-panel');
  panel.innerHTML = '';

  const q = document.createElement('p');
  q.className = 'question-text';
  q.textContent = question;
  panel.appendChild(q);

  const grid = document.createElement('div');
  grid.className = 'choices-grid';

  choices.forEach(choice => {
    const btn = document.createElement('button');
    btn.className = 'choice-btn';
    btn.textContent = choice;
    btn.addEventListener('click', () => {
      if (choice === correctAnswer) {
        // 正解：全ボタン無効化・正解を緑に
        document.querySelectorAll('.choice-btn').forEach(b => b.disabled = true);
        btn.classList.add('correct');
        onCorrect();
      } else {
        // 不正解：このボタンだけ赤く無効化、他は押せるまま
        btn.disabled = true;
        btn.classList.add('wrong');
        // 正解は色付けしない・自動リセットしない
      }
    });
    grid.appendChild(btn);
  });

  panel.appendChild(grid);
}

// ---- Feedback ----

function showFeedback(msg, type) {
  document.querySelector('.feedback-msg')?.remove();
  const fb = document.createElement('p');
  fb.className = 'feedback-msg ' + type;
  fb.textContent = (type === 'correct' ? '✓ ' : '') + msg;
  document.getElementById('quiz-panel').appendChild(fb);
}

// ---- 県庁所在地の選択肢（県名＋市を必ず含む）----

function getCapitalChoices(pref, count) {
  const correct = pref.capital;
  const namePart = pref.name.replace(/[都道府県]$/, '');
  const nameDistractor = namePart + '市';
  const useDistractor = nameDistractor !== correct;

  const randomCount = count - 1 - (useDistractor ? 1 : 0);
  const others = PREFECTURES
    .filter(p => p.capital !== correct && p.capital !== nameDistractor)
    .sort(() => Math.random() - 0.5)
    .slice(0, randomCount)
    .map(p => p.capital);

  const all = [correct];
  if (useDistractor) all.push(nameDistractor);
  all.push(...others);
  return all.sort(() => Math.random() - 0.5);
}

// ---- State changes ----

function markCorrect(id) {
  STATE.completed[id] = 'correct';
  STATE.correctCount++;
  const el = document.getElementById('pref-' + id);
  el.classList.remove('selected', 'wrong-pref');
  el.classList.add('correct-pref');
  document.getElementById('correct-count').textContent = STATE.correctCount;
  if (STATE.correctCount === 47) setTimeout(showComplete, 900);
}

function resetPanel() {
  STATE.phase = 'idle';
  STATE.selectedId = null;
  document.querySelectorAll('.prefecture').forEach(el => el.classList.remove('selected'));
  document.getElementById('quiz-panel').innerHTML =
    "<p class='hint-text'>地図の都道府県をタップしよう！</p>";
  zoomOut();
}

function showComplete() {
  document.getElementById('game-complete').classList.remove('hidden');
}

function resetGame() {
  _clearTimer();
  Object.assign(STATE, { phase: 'idle', selectedId: null, correctCount: 0, completed: {} });
  document.getElementById('correct-count').textContent = '0';
  document.getElementById('game-complete').classList.add('hidden');
  document.querySelectorAll('.prefecture').forEach(el => {
    el.setAttribute('class', 'prefecture');
  });
  resetPanel();
  zoomOut();
}

// ---- Init ----

window.addEventListener('DOMContentLoaded', async () => {
  resetPanel();
  await buildMap();
});
