
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = 'http://localhost:4000';

let fanTokenPromise;

async function getFanToken() {
  if (!fanTokenPromise) {
    fanTokenPromise = (async () => {
      const response = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'fan@krikbuzz.local',
          password: 'DemoFan!2026'
        })
      });

      if (!response.ok) {
        throw new Error(`Test login failed: HTTP ${response.status}`);
      }

      const data = await response.json();
      assert.ok(data.token, 'FAN token should exist');
      return data.token;
    })();
  }

  return fanTokenPromise;
}

// 1. HEALTH CHECK
test('GET /api/health returns status ok', async () => {
  const response = await fetch(`${BASE_URL}/api/health`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.status, 'ok');
});

// 2. MATCH LIST
test('GET /api/matches returns a list', async () => {
  const response = await fetch(`${BASE_URL}/api/matches`);
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(data));
});

// 3. BALL HISTORY
test('GET /api/matches/demo/balls returns ordered deliveries', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/balls?since=0`
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(data.balls));
  assert.ok(data.balls.length <= 500);

  for (let i = 1; i < data.balls.length; i++) {
    assert.ok(data.balls[i].seq > data.balls[i - 1].seq);
  }
});

// 4. SCOREBOARD
test('GET /api/matches/demo/score returns scoreboard data', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/score`
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(typeof data.runs, 'number');
  assert.equal(typeof data.wickets, 'number');
  assert.equal(typeof data.legalBalls, 'number');
  assert.equal(typeof data.overs, 'string');
  assert.equal(typeof data.runRate, 'number');
  assert.ok(Array.isArray(data.balls));
});

// 5. LEADERBOARD
test('GET /api/matches/demo/leaderboard returns a list', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/leaderboard`
  );
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.ok(Array.isArray(data.leaderboard));
});

// 6. SIGNUP VALIDATION
test('Signup rejects invalid details', async () => {
  const response = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'invalid-email',
      password: '123',
      name: 'A'
    })
  });

  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, 'Invalid signup details');
});

// 7. LOGIN VALIDATION
test('Login rejects incorrect password', async () => {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'fan@krikbuzz.local',
      password: 'WrongPassword123!'
    })
  });

  const data = await response.json();

  assert.equal(response.status, 401);
  assert.equal(data.error, 'Email or password is incorrect');
});

// 8. AUTHENTICATION REQUIRED
test('Predictions require authentication', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/predictions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        innings: 1,
        over: 999999,
        bucket: '6-10'
      })
    }
  );

  const data = await response.json();

  assert.equal(response.status, 401);
  assert.equal(data.error, 'Authentication required');
});

// 9. ADMIN AUTHORIZATION
test('FAN cannot access admin simulation', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/simulate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await getFanToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    }
  );

  const data = await response.json();

  assert.equal(response.status, 403);
  assert.equal(data.error, 'Admin access required');
});

// 10. CHAT AUTHENTICATION
test('Chat sending requires authentication', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/chat`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello everyone!' })
    }
  );

  assert.equal(response.status, 401);
});

// 11. CHAT VALIDATION
test('Chat rejects empty messages', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/chat`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await getFanToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ text: '' })
    }
  );

  assert.equal(response.status, 400);
});

// 12. CHAT MODERATION
test('Chat blocks threatening messages with HTTP 422', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/chat`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await getFanToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text: 'I will kill you'
      })
    }
  );

  const data = await response.json();

  assert.equal(response.status, 422);
  assert.equal(
    data.error,
    'Message blocked by community moderation'
  );
});

// 13. AI CURRENT SCORE
test('AI assistant answers current score using recorded data', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/ask`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'What is the current score?'
      })
    }
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.match(
    data.answer,
    /recorded team total is \d+ runs|first innings: \d+ runs.*second innings: \d+ runs/i
  );
});

// 14. AI FUTURE WINNER REFUSAL
test('AI assistant refuses to predict the future winner', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/ask`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Who will win this match tomorrow?'
      })
    }
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.match(data.answer, /cannot predict future match results/i);
});

// 15. AI FUTURE SCORE REFUSAL
test('AI assistant refuses exact future final score predictions', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/ask`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'What will be the exact final score?'
      })
    }
  );

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.match(data.answer, /cannot predict future match results/i);
});

// 16. PREDICTION BUCKET VALIDATION
test('Prediction rejects invalid bucket values', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/predictions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await getFanToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        innings: 1,
        over: 999999,
        bucket: 'INVALID'
      })
    }
  );

  const data = await response.json();

  assert.equal(response.status, 400);
  assert.equal(data.error, 'Invalid prediction');
});

// 17. PREDICTION OVER LOCKING
test('Prediction rejects a locked or invalid over', async () => {
  const response = await fetch(
    `${BASE_URL}/api/matches/demo/predictions`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await getFanToken()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        innings: 1,
        over: 999999,
        bucket: '6-10'
      })
    }
  );

  assert.equal(response.status, 400);
});
