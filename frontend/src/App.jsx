import { useEffect, useState } from 'react';
import { useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import BacklogBoard from './components/BacklogBoard.jsx';
import SprintPlanning from './components/SprintPlanning.jsx';
import ActiveSprintKanban from './components/ActiveSprintKanban.jsx';
import ImpedimentPanel from './components/ImpedimentPanel.jsx';
import RetroBoard from './components/RetroBoard.jsx';
import AnalyticsDashboard from './components/AnalyticsDashboard.jsx';
import { Alert, Avatar, Icon, Spinner } from './components/ui.jsx';

const VIEWS = [
  { id: 'backlog', label: 'Backlog & DoR', icon: 'backlog', component: BacklogBoard },
  { id: 'planning', label: 'Sprint Planning', icon: 'sprint', component: SprintPlanning },
  { id: 'board', label: 'Active Board', icon: 'board', component: ActiveSprintKanban },
  { id: 'impediments', label: 'Impediments', icon: 'blocker', component: ImpedimentPanel },
  { id: 'retro', label: 'Retrospective', icon: 'retro', component: RetroBoard },
  { id: 'analytics', label: 'Analytics', icon: 'analytics', component: AnalyticsDashboard },
];

const DEMO_ROLES = [
  {
    role: 'Product Owner',
    initials: 'PR',
    name: 'Priya Raman',
    email: 'priya@scrumdemo.com',
    description: 'Owns the backlog, DoR quality and sprint scope.',
    tone: 'violet',
  },
  {
    role: 'Scrum Master',
    initials: 'MC',
    name: 'Marcus Chen',
    email: 'marcus@scrumdemo.com',
    description: 'Runs ceremonies, overrides WIP and enforces flow.',
    tone: 'teal',
  },
  {
    role: 'Developer',
    initials: 'AB',
    name: 'Aisha Bello',
    email: 'aisha@scrumdemo.com',
    description: 'Moves cards, raises blockers and resolves delivery work.',
    tone: 'blue',
  },
];

function viewFromHash() {
  const id = window.location.hash.replace('#', '');
  return VIEWS.some((view) => view.id === id) ? id : 'backlog';
}

function LoginPage() {
  const { login, demoLogin } = useAuth();
  const [email, setEmail] = useState('priya@scrumdemo.com');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  const handleCredentials = async (event) => {
    event.preventDefault();
    setError('');
    setBusy('form');
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  const handleDemo = async (role) => {
    setError('');
    setBusy(role);
    try {
      await demoLogin(role);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="login-page">
      <section className="login-visual">
        <div className="login-visual__glow" />
        <div className="brand brand--login">
          <span className="brand__mark">
            <Icon name="shield" size={23} />
          </span>
          <span className="brand__text">
            <strong>ScrumGuard</strong>
            <small>Agile execution &amp; governance</small>
          </span>
        </div>

        <div className="login-copy">
          <span className="eyebrow">Server-enforced Scrum</span>
          <h1>
            Ship the right work.
            <br />
            Guard the system.
          </h1>
          <p>
            One operational workspace for backlog readiness, sprint capacity, WIP limits,
            impediment SLAs and honest delivery analytics.
          </p>
        </div>

        <div className="login-features">
          {[
            ['check', 'Definition of Ready gates', 'Incomplete stories never enter a sprint.'],
            ['board', 'Live WIP limit engine', 'Audited Scrum Master overrides, not silent bypasses.'],
            ['analytics', 'Truthful delivery metrics', 'Burndown, velocity, cycle time and reliability.'],
          ].map(([icon, title, detail]) => (
            <div className="login-feature" key={title}>
              <span className="login-feature__icon">
                <Icon name={icon} size={17} />
              </span>
              <div>
                <strong>{title}</strong>
                <p>{detail}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="login-snapshot">
          <div className="login-snapshot__head">
            <span>
              <span className="pulse-dot" /> Live demo workspace
            </span>
            <span className="login-snapshot__tag">Sprint 23</span>
          </div>
          <div className="login-snapshot__grid">
            <div>
              <small>Commitment reliability</small>
              <strong>95.2%</strong>
            </div>
            <div>
              <small>3-sprint velocity</small>
              <strong>29 pts</strong>
            </div>
            <div>
              <small>WIP guardrails</small>
              <strong>Active</strong>
            </div>
          </div>
          <div className="login-snapshot__bar">
            <span style={{ width: '72%' }} />
          </div>
          <small className="login-snapshot__foot">Sprint 23 · 13 of 28 points completed · 7 days left</small>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <span className="eyebrow">Demo access</span>
          <h2>Enter the governance console</h2>
          <p className="login-card__subtitle">
            Pick a role to explore the exact permissions the server enforces.
          </p>

          <div className="demo-user-list">
            {DEMO_ROLES.map((demo) => (
              <button
                type="button"
                key={demo.role}
                className="demo-user"
                onClick={() => handleDemo(demo.role)}
                disabled={Boolean(busy)}
              >
                <Avatar initials={demo.initials} name={demo.name} tone={demo.tone} />
                <span className="demo-user__main">
                  <span className="demo-user__row">
                    <strong>{demo.name}</strong>
                    <span className={`role-pill role-pill--${demo.tone}`}>{demo.role}</span>
                  </span>
                  <small>{demo.description}</small>
                </span>
                <span className="demo-user__action">
                  {busy === demo.role ? <span className="spinner spinner--sm" /> : <Icon name="arrowRight" size={16} />}
                </span>
              </button>
            ))}
          </div>

          <div className="login-divider">
            <span>or sign in with credentials</span>
          </div>

          <form className="login-form" onSubmit={handleCredentials}>
            <label className="field">
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            {error && (
              <Alert tone="danger" title="Could not sign in">
                {error}
              </Alert>
            )}
            <button type="submit" className="btn btn--primary btn--block" disabled={Boolean(busy)}>
              {busy === 'form' ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="login-card__hint">
            Demo password for all accounts: <code>demo123</code>
          </p>
        </div>
        <p className="login-footnote">
          Local-first · MySQL + FastAPI + React · No external services required
        </p>
      </section>
    </div>
  );
}

export default function App() {
  const { user, booting } = useAuth();
  const [activeView, setActiveView] = useState(viewFromHash);

  useEffect(() => {
    const handleHash = () => setActiveView(viewFromHash());
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const navigate = (id) => {
    setActiveView(id);
    if (window.location.hash !== `#${id}`) window.location.hash = id;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (booting) {
    return (
      <div className="boot-screen">
        <span className="brand__mark">
          <Icon name="shield" size={26} />
        </span>
        <Spinner label="Restoring your governance session…" />
      </div>
    );
  }

  if (!user) return <LoginPage />;

  const ActiveComponent = VIEWS.find((view) => view.id === activeView)?.component || BacklogBoard;

  return (
    <div className="app-shell">
      <Navbar views={VIEWS} activeView={activeView} onNavigate={navigate} />
      <main className="app-main" key={activeView}>
        <ActiveComponent onNavigate={navigate} />
      </main>
      <footer className="app-footer">
        <span>
          <Icon name="shield" size={14} /> Guardrails are enforced server-side, not just in the UI.
        </span>
        <span className="app-footer__meta">ScrumGuard · local demo workspace</span>
      </footer>
    </div>
  );
}
