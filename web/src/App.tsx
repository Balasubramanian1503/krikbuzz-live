
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  CircleHelp,
  MessageCircle,
  Radio,
  Send,
  ShieldCheck,
  Target,
  Trophy,
  X
} from 'lucide-react';
import { api, socketUrl } from './api';

type User = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type Ball = {
  seq: number;
  over: number;
  ball: number;
  runs: number;
  extras: number;
  wickets: number;
  batter: string;
  bowler: string;
  kind: string;
  commentary?: string;
  legal: boolean;
};

export default function App() {
  const [user, setUser] = useState<User | null>(() => {
    try {
      return JSON.parse(localStorage.getItem('krikbuzz_user') || 'null');
    } catch {
      return null;
    }
  });

  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [authError, setAuthError] = useState('');

  const [balls, setBalls] = useState<Ball[]>([]);
  const [score, setScore] = useState({
    runs: 0,
    wickets: 0,
    overs: '0.0',
    runRate: 0
  });

  const [connected, setConnected] = useState(false);
  const [chat, setChat] = useState<any[]>([]);
  const [chatText, setChatText] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('commentary');
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [prediction, setPrediction] = useState('');
  const [toast, setToast] = useState('');

  const notify = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(''), 3000);
  };

  // Load initial match information.
  useEffect(() => {
    let live = true;

    api.get('/matches/demo/score')
      .then((response) => {
        if (live) {
          setScore(response.data);
          setBalls(response.data.balls.slice(-40));
        }
      })
      .catch(() => {});

    api.get('/matches/demo/chat')
      .then((response) => {
        if (live) setChat(response.data.messages || []);
      })
      .catch(() => {});

    api.get('/matches/demo/leaderboard')
      .then((response) => {
        if (live) setLeaderboard(response.data.leaderboard || []);
      })
      .catch(() => {});

    return () => {
      live = false;
    };
  }, []);

  // Connect to the live ball-by-ball feed.
  useEffect(() => {
    let s: Socket | undefined;
    let stopped = false;
    let last = 0;

    const connect = async () => {
      try {
        const response = await api.get('/matches/demo/balls?since=0');

        if (stopped) return;

        const initial: Ball[] = response.data.balls;
        last = initial.length > 0 ? initial[initial.length - 1].seq : 0;

        setBalls(initial.slice(-40));

        s = io(socketUrl, {
          path: '/ws',
          transports: ['websocket', 'polling'],
          query: {
            matchId: 'demo',
            since: String(last)
          }
        });

        s.on('connect', () => setConnected(true));
        s.on('disconnect', () => setConnected(false));

        s.on('commentary', (commentary: any) => {
          setBalls((previous) =>
            previous.map((ball) =>
              ball.seq === commentary.seq
                ? { ...ball, commentary: commentary.commentary }
                : ball
            )
          );
        });

        s.on('ball', (ball: Ball) => {
          if (ball.seq <= last) return;

          last = ball.seq;

          setBalls((previous) =>
            [...previous, ball].slice(-40)
          );

          setScore((previous) => {
            const totalRuns =
              previous.runs + ball.runs + ball.extras;

            const totalWickets =
              previous.wickets + ball.wickets;

            const oldLegalBalls =
              Math.floor(Number(previous.overs.split('.')[0]) * 6) +
              Number(previous.overs.split('.')[1]);

            const legalBalls =
              oldLegalBalls + (ball.legal ? 1 : 0);

            return {
              runs: totalRuns,
              wickets: totalWickets,
              overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
              runRate: legalBalls
                ? Number((totalRuns / (legalBalls / 6)).toFixed(2))
                : 0
            };
          });
        });

        s.on('chat', (message: any) => {
          setChat((previous) =>
            [...previous, message].slice(-60)
          );
        });
      } catch {
        setConnected(false);
      }
    };

    connect();

    return () => {
      stopped = true;
      s?.disconnect();
    };
  }, []);

  // Calculate runs in the current over.
  const overRuns = useMemo(() => {
    const currentOver = balls.length > 0 ? balls[balls.length - 1].over : 0;

    return balls
      .filter((ball) => ball.over === currentOver)
      .reduce(
        (total, ball) => total + ball.runs + ball.extras,
        0
      );
  }, [balls]);

  // Login and signup.
  async function auth(event: FormEvent) {
    event.preventDefault();
    setAuthError('');

    try {
      const path =
        authMode === 'login'
          ? '/auth/login'
          : '/auth/signup';

      const response = await api.post(
        path,
        authMode === 'login'
          ? { email, password }
          : { email, password, name }
      );

      localStorage.setItem(
        'krikbuzz_token',
        response.data.token
      );

      localStorage.setItem(
        'krikbuzz_user',
        JSON.stringify(response.data.user)
      );

      setUser(response.data.user);
      setAuthOpen(false);
      setPassword('');

      notify('Welcome to Krikbuzz Live');
    } catch (error: any) {
      setAuthError(
        error.response?.data?.error ||
        'Unable to authenticate. Please try again.'
      );
    }
  }

  // Logout.
  function logout() {
    localStorage.removeItem('krikbuzz_token');
    localStorage.removeItem('krikbuzz_user');

    setUser(null);
    notify('You have been signed out');
  }

  // Send a match chat message.
  async function sendChat(event: FormEvent) {
    event.preventDefault();

    if (!user) {
      setAuthOpen(true);
      return;
    }

    if (!chatText.trim()) {
      notify('Please enter a message');
      return;
    }

    try {
      await api.post('/matches/demo/chat', {
        text: chatText.trim()
      });

      setChatText('');
    } catch (error: any) {
      notify(
        error.response?.data?.error ||
        'Could not send message'
      );
    }
  }

  // Ask the AI match assistant.
  async function ask(event: FormEvent) {
    event.preventDefault();

    if (question.trim().length < 3) return;

    setBusy(true);
    setAnswer('');

    try {
      const response = await api.post(
        '/matches/demo/ask',
        { question: question.trim() }
      );

      setAnswer(response.data.answer);
    } catch {
      setAnswer(
        'Unable to reach the match assistant right now.'
      );
    } finally {
      setBusy(false);
    }
  }

  // Submit a prediction for the next over.
  async function predict() {
    if (!user) {
      setAuthOpen(true);
      return;
    }

    if (!prediction) return;

    const currentOver =
      balls.length > 0
        ? balls[balls.length - 1].over
        : -1;

    const nextOver = currentOver + 1;

    try {
      await api.post('/matches/demo/predictions', {
        innings: 1,
        over: nextOver,
        bucket: prediction
      });

      notify('Prediction locked in. Good luck!');
      setPrediction('');

      const response = await api.get(
        '/matches/demo/leaderboard'
      );

      setLeaderboard(
        response.data.leaderboard || []
      );
    } catch (error: any) {
      notify(
        error.response?.data?.error ||
        'Prediction unavailable'
      );
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#">
          <span className="brand-mark">K</span>
          <span>
            krikbuzz
            <span className="brand-light"> live</span>
          </span>
        </a>

        <nav>
          <a className="nav-active" href="#matches">Matches</a>
          <a href="#predictions">Predictions</a>
          <a href="#community">Community</a>
        </nav>

        <div className="top-actions">
          <span className="live-pill"><i /> LIVE</span>

          {user ? (
            <button className="user-chip" onClick={logout}>
              <span className="avatar">
                {user.name[0]?.toUpperCase()}
              </span>
              {user.name.split(' ')[0]}
              <ChevronDown size={14} />
            </button>
          ) : (
            <button
              className="login-btn"
              onClick={() => {
                setAuthMode('login');
                setAuthOpen(true);
              }}
            >
              Log in <ArrowUpRight size={15} />
            </button>
          )}
        </div>
      </header>

      <main className="page">
        <div className="eyebrow">
          <span>CRICKET, AS IT HAPPENS</span>
          <span className="muted">/ MATCH CENTRE</span>
        </div>

        <section className="hero" id="matches">
          <div className="hero-top">
            <span className="series">INTERNATIONAL · T20</span>
            <span className="live-label"><i /> LIVE NOW</span>
          </div>

          <h1>
            India <span className="versus">vs</span> Australia
          </h1>

          <p className="match-meta">
            1st T20I <b>·</b> Demo match <b>·</b> Always live
          </p>

          <div className="score-row">
            <div className="team-score">
              <div className="team-flag india">IND</div>
              <div>
                <strong>
                  {score.runs}<small>/{score.wickets}</small>
                </strong>
                <span>INDIA</span>
              </div>
            </div>

            <div className="score-divider">
              <span>VS</span>
            </div>

            <div className="team-score right">
              <div>
                <strong>—<small>/—</small></strong>
                <span>AUSTRALIA</span>
              </div>
              <div className="team-flag aus">AUS</div>
            </div>
          </div>

          <div className="match-stats">
            <div>
              <span>OVERS</span>
              <strong>{score.overs}</strong>
            </div>
            <div>
              <span>RUN RATE</span>
              <strong>{score.runRate.toFixed(2)}</strong>
            </div>
            <div>
              <span>LAST OVER</span>
              <strong>{overRuns} runs</strong>
            </div>
            <div>
              <span>STATUS</span>
              <strong className="status-live">In progress</strong>
            </div>
          </div>

          <div className="hero-foot">
            <span>
              <Radio size={14} />
              {connected
                ? 'Live connection active'
                : 'Connecting to live feed...'}
            </span>
            <span>Updates every few seconds</span>
          </div>
        </section>

        <div className="content-grid">
          <section className="main-column">
            <div className="section-heading">
              <div>
                <span className="kicker">THE ACTION</span>
                <h2>Ball-by-ball</h2>
              </div>
              <span className="subtle-tag">
                <Activity size={14} /> Auto-updating
              </span>
            </div>

            <div className="tabs">
              <button
                className={tab === 'commentary' ? 'selected' : ''}
                onClick={() => setTab('commentary')}
              >
                Commentary
              </button>

              <button
                className={tab === 'scorecard' ? 'selected' : ''}
                onClick={() => setTab('scorecard')}
              >
                Scorecard
              </button>
            </div>

            {tab === 'commentary' ? (
              <div className="feed">
                {balls.slice().reverse().map((ball) => (
                  <article className="delivery" key={ball.seq}>
                    <div className="ball-number">
                      {ball.over}.{ball.ball}
                    </div>

                    <div className="delivery-body">
                      <div className="delivery-title">
                        <strong>
                          {ball.kind === 'WICKET'
                            ? 'Wicket'
                            : ball.kind === 'SIX'
                              ? 'Six!'
                              : ball.kind === 'FOUR'
                                ? 'Four'
                                : ball.kind === 'WIDE'
                                  ? 'Wide'
                                  : `${ball.runs + ball.extras} run${ball.runs + ball.extras === 1 ? '' : 's'}`}
                        </strong>

                        <span className="seq">
                          BALL {ball.seq}
                        </span>
                      </div>

                      <p>
                        {ball.commentary ||
                          `${ball.batter} · ${ball.bowler} · ${ball.runs + ball.extras} run(s)`}
                      </p>

                      <small>
                        {ball.batter} facing {ball.bowler}
                      </small>
                    </div>

                    <span className={`run-badge ${ball.wickets ? 'wicket' : ''}`}>
                      {ball.wickets ? 'W' : ball.runs + ball.extras}
                    </span>
                  </article>
                ))}

                {!balls.length && (
                  <div className="empty">
                    Waiting for the first delivery…
                  </div>
                )}
              </div>
            ) : (
              <div className="scorecard">
                <div className="scorecard-line">
                  <span>Team total</span>
                  <strong>{score.runs}/{score.wickets}</strong>
                </div>

                <div className="scorecard-line">
                  <span>Overs completed</span>
                  <strong>{score.overs}</strong>
                </div>

                <div className="scorecard-line">
                  <span>Run rate</span>
                  <strong>{score.runRate}</strong>
                </div>

                <p className="note">
                  Score calculated from stored deliveries.
                  Only legal balls count towards overs.
                </p>
              </div>
            )}

            <section className="ask-card">
              <div className="ask-icon">
                <CircleHelp />
              </div>

              <div className="ask-content">
                <span className="kicker">MATCH INTELLIGENCE</span>
                <h3>Ask the match</h3>
                <p>
                  Get an answer grounded in the deliveries recorded so far.
                </p>

                <form onSubmit={ask} className="ask-form">
                  <input
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    placeholder="e.g. Who is the top scorer?"
                    aria-label="Ask a question about the match"
                  />

                  <button disabled={busy || question.length < 3}>
                    {busy ? 'Thinking…' : 'Ask'}
                  </button>
                </form>

                {answer && (
                  <div className="answer">
                    <b>Match assistant</b>
                    <p>{answer}</p>
                  </div>
                )}
              </div>
            </section>
          </section>

          <aside className="side-column">
            <section className="side-card" id="predictions">
              <div className="side-heading">
                <div className="mini-icon">
                  <Target size={17} />
                </div>

                <div>
                  <span className="kicker">MAKE YOUR CALL</span>
                  <h3>Over prediction</h3>
                </div>
              </div>

              <p className="side-copy">
                How many runs will come in the next over?
              </p>

              <div className="prediction-options">
                {['0-5', '6-10', '11+'].map((value) => (
                  <button
                    key={value}
                    className={prediction === value ? 'chosen' : ''}
                    onClick={() => setPrediction(value)}
                  >
                    {value}
                    <small>
                      {value === '0-5'
                        ? 'Quiet'
                        : value === '6-10'
                          ? 'Steady'
                          : 'Big over'}
                    </small>
                  </button>
                ))}
              </div>

              <button
                className="primary-btn"
                disabled={!prediction}
                onClick={predict}
              >
                Lock prediction <ArrowUpRight size={15} />
              </button>

              <p className="fine-print">
                10 points for an exact bucket · 3 for the next closest.
              </p>
            </section>

            <section className="side-card leaderboard">
              <div className="side-heading">
                <div className="mini-icon">
                  <Trophy size={17} />
                </div>

                <div>
                  <span className="kicker">FAN STANDINGS</span>
                  <h3>Leaderboard</h3>
                </div>
              </div>

              {leaderboard.length ? (
                leaderboard.slice(0, 5).map((entry, index) => (
                  <div className="leader-row" key={index}>
                    <span className="rank">
                      {String(index + 1).padStart(2, '0')}
                    </span>

                    <span className="leader-avatar">
                      {entry.user?.[0] || 'F'}
                    </span>

                    <strong>{entry.user}</strong>

                    <b>
                      {entry.points} <small>pts</small>
                    </b>
                  </div>
                ))
              ) : (
                <div className="leader-empty">
                  Predictions are open. Be the first on the board.
                </div>
              )}
            </section>

            <section className="side-card chat-card" id="community">
              <div className="side-heading">
                <div className="mini-icon">
                  <MessageCircle size={17} />
                </div>

                <div>
                  <span className="kicker">THE FAN ZONE</span>
                  <h3>Match chat</h3>
                </div>

                <span className="chat-live">
                  <i /> LIVE
                </span>
              </div>

              <div className="chat-list">
                {chat.slice(-5).map((message) => (
                  <div className="chat-message" key={message.id}>
                    <b>{message.user?.name || 'Fan'}</b>
                    <p>{message.text}</p>
                  </div>
                ))}

                {!chat.length && (
                  <div className="leader-empty">
                    No messages yet. Start the conversation.
                  </div>
                )}
              </div>

              <form className="chat-form" onSubmit={sendChat}>
                <input
                  value={chatText}
                  onChange={(event) => setChatText(event.target.value)}
                  placeholder="Say something…"
                  maxLength={500}
                  aria-label="Chat message"
                />

                <button aria-label="Send message">
                  <Send size={16} />
                </button>
              </form>

              <small className="fine-print">
                Keep it respectful. 5 messages per 10 seconds.
              </small>
            </section>
          </aside>
        </div>

        <footer>
          <div className="footer-brand">
            <span className="brand-mark">K</span>
            <b>krikbuzz live</b>
          </div>

          <span>Made for the love of the game.</span>

          <span className="secure">
            <ShieldCheck size={14} /> Secure by design
          </span>
        </footer>
      </main>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

      {authOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setAuthOpen(false);
            }
          }}
        >
          <section className="auth-modal">
            <button
              className="modal-close"
              onClick={() => setAuthOpen(false)}
              aria-label="Close"
            >
              <X />
            </button>

            <span className="kicker">WELCOME TO THE FAN STAND</span>

            <h2>
              {authMode === 'login'
                ? 'Good to have you back.'
                : 'Join the conversation.'}
            </h2>

            <p className="modal-sub">
              Your seat for every ball, every moment.
            </p>

            <form onSubmit={auth}>
              {authMode === 'signup' && (
                <label>
                  Your name
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                    minLength={2}
                    maxLength={60}
                    placeholder="How should we call you?"
                  />
                </label>
              )}

              <label>
                Email address
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </label>

              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  minLength={authMode === 'signup' ? 10 : 1}
                  autoComplete={
                    authMode === 'signup'
                      ? 'new-password'
                      : 'current-password'
                  }
                  placeholder={
                    authMode === 'signup'
                      ? 'At least 10 characters'
                      : 'Your password'
                  }
                />
              </label>

              {authError && (
                <p className="form-error" role="alert">
                  {authError}
                </p>
              )}

              <button className="primary-btn modal-submit">
                {authMode === 'login'
                  ? 'Log in'
                  : 'Create account'}
                <ArrowUpRight size={15} />
              </button>
            </form>

            <p className="switch-auth">
              {authMode === 'login'
                ? 'New around here?'
                : 'Already have an account?'}

              <button
                onClick={() => {
                  setAuthMode(
                    authMode === 'login' ? 'signup' : 'login'
                  );
                  setAuthError('');
                }}
              >
                {authMode === 'login'
                  ? 'Create an account'
                  : 'Log in'}
              </button>
            </p>

            <small className="fine-print">
              Passwords are securely hashed.
              We never display your password.
            </small>
          </section>
        </div>
      )}
    </div>
  );
}
